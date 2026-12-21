const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os')
const {createIndex,summarize}=require('./sessions.cjs')
const {project,canQueue,queue}=require('./project.cjs')
const {detectCapacity,arrange}=require('./seating.cjs')
const {orchestrator}=require('./orchestrator.cjs')
const {tools}=require('./integrations.cjs')
const {findCodex}=require('./worker.cjs')
const assets=['index.html','forms.css','studio.css','jobs.css','art.js','studio.js','request-view.js','asset-design.js','jobs.js','floor.js']
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript'}
const sessionRoot=path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions')
function visibleTurn(t,hide){
  if(!t)return
  const {id,...turn}=t
  if(hide){turn.task='';turn.update=''}
  return turn
}
function visibleEvent(e,hide){
  return hide&&['task','update'].includes(e.kind)?{...e,detail:''}:e
}
function history(records,params,hide){
  const turns=params.get('kind')==='turns',id=params.get('agent'),filter=params.get('filter'),q=params.get('q')?.toLowerCase()
  const before=Number(params.get('before')||Date.now()+10000)
  const offset=Math.max(0,Number(params.get('offset'))||0)
  const rows=[]
  for(const a of records){
    if(id&&id!==a.id)continue
    for(const e of turns?a.turns:a.events){
      const time=turns?e.start:e.time
      if(time>before||(filter&&filter!==e.kind))continue
      const item=turns?visibleTurn(e,hide):visibleEvent(e,hide)
      if(turns&&e===a.turn&&!e.end){
        item.state=summarize(a).state
        if(item.state==='Quiet')item.end=a.time
      }
      if(q&&![a.name,item.action,item.detail,item.task,item.update].join(' ').toLowerCase().includes(q))continue
      rows.push({...item,time,agent:a.id,name:a.name})
    }
  }
  rows.sort((a,b)=>b.time-a.time)
  return {rows:rows.slice(offset,offset+35),total:rows.length,before}
}
function stats(records){
  const days={}
  for(const a of records)for(const turn of a.turns){
    const d=new Date(turn.start).toLocaleDateString('sv-SE')
    const row=days[d]??={date:d,turns:0,completed:0,errors:0,ms:0,tools:0}
    row.turns++
    row.errors+=turn.errors
    row.tools+=turn.tools
    if(turn.state==='Completed'){row.completed++;row.ms+=Math.max(0,turn.end-turn.start)}
  }
  return Object.values(days).sort((x,y)=>y.date.localeCompare(x.date))
}
// Codex exec starts independent threads. Only label sessions confirmed by the
// scheduler, and replace its private instructions with the public assignment.
function managedSessions(records,jobs){
  const assigned=new Map()
  for(const job of jobs){
    const lead=job.tasks.find(t=>t.kind==='plan')?.sessionId
    for(const task of job.tasks){
      const worker=task.kind!=='plan'
      for(const id of task.sessionIds||[task.sessionId]){
        if(id)assigned.set(id,{worker,parent:worker?lead:null,role:task.role,
          name:worker?task.role.replaceAll('_',' '):'Lead',title:task.title,evidence:id===task.sessionId?task.evidence:''})
      }
    }
  }
  return records.map(a=>{
    const meta=assigned.get(a.id)
    if(!meta)return a
    const {worker,parent,role,name,title,evidence}=meta
    const turns=a.turns.map(t=>({...t,task:title,update:t===a.turn?evidence:'',result:t===a.turn&&!!evidence}))
    const events=a.events.map(e=>e.kind==='task'?{...e,detail:title}:e.kind==='update'?{...e,detail:''}:e)
    return {...a,worker,parent,role,name,turns,turn:turns.at(-1),events,managed:true}
  })
}
function createApp(dirs=[__dirname],root=sessionRoot,storage,capacityFor=detectCapacity,build,options={}){
  // Keep a complete build in memory while Git is updating files on disk.
  const files=new Map(assets.map(name=>[name,fs.readFileSync(path.join(__dirname,name))]))
  for(const [name,content] of files){
    if(name.endsWith('.js'))new (require('node:vm').Script)(content.toString(),{filename:name})
  }
  const projects=dirs.map(dir=>project(dir,storage))
  const limits=new Map(dirs.map(dir=>[dir,capacityFor(dir)]))
  const queues=new Map(projects.map(p=>[p,(options.scheduler||orchestrator)(p,storage,{capacity:limits.get(p.dir)})]))
  let active=false,updating=false
  const index=createIndex(root,dirs)
  const stopIndex=index.start()
  const gitAvailable=new Promise(resolve=>require('node:child_process').execFile('git',['--version'],
    {windowsHide:true,timeout:4000},err=>resolve(!err)))
  function start(){
    if(active)return
    active=true
    try{for(const runner of queues.values())runner.start()}
    catch(error){deactivate();throw error}
  }
  function deactivate(){
    if(!active)return
    active=false
    for(const runner of queues.values())runner.stop()
  }
  function stop(){
    deactivate()
    stopIndex()
  }
  const cli=canQueue()
  async function handle(req,res){
    const host='127.0.0.1:'+this.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
    function json(value,status=200){
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(value))
    }
    try{
      if(req.headers.host!==host||req.headers['sec-fetch-site']==='cross-site')return json({},403)
      const {pathname,searchParams:params}=new URL(req.url,'http://'+host)
      const asset=pathname==='/'?'index.html':pathname.slice(1)
      if(req.method==='GET'&&assets.includes(asset)){
        res.setHeader('Content-Type',mime[path.extname(asset)]+'; charset=utf-8')
        if(asset==='index.html'&&build){
          const head=build().head||''
          return res.end(files.get(asset).toString().replace('data-build=""','data-build="'+head+'"'))
        }
        return res.end(files.get(asset))
      }
      const target=params.get('project')?projects.find(x=>x.id===params.get('project')):projects[0]
      if(!target)return json({},404)
      const {dir,register}=target
      const runner=queues.get(target)
      if(req.method==='POST'){
        if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return json({},403)
        let raw=''
        req.setEncoding('utf8')
        const limit=pathname==='/orchestration'?200000:16000
        for await(const chunk of req){raw+=chunk;if(raw.length>limit)return json({},413)}
        try{
          const body=JSON.parse(raw)
          if(pathname==='/orchestration'){
            if(!active)return json({error:'Queue is offline. Refresh and retry.'},503)
            if(!body||!['submit','pause','resume','retry','cancel'].includes(body.action))return json({error:'Unknown queue action.'},400)
            if(updating&&['submit','resume','retry'].includes(body.action))
              return json({error:'Checking for a dashboard update. Try again shortly.'},409)
            return json(runner.control(body,target.read().hideText))
          }
          const {records}=index.snapshot(dir)
          if(pathname==='/settings')return json(target.update(body,records))
          if(pathname==='/requests'){
            if(body.agentId&&!records.some(a=>a.id===body.agentId))throw Error('Unknown agent.')
            if(body.id&&(body.id.startsWith('call_')||records.some(a=>a.permissions.some(r=>r.id===body.id))))throw Error('Log entries are read-only.')
            return json(register.save(body,records.flatMap(a=>a.permissions)))
          }
          if(pathname==='/decision')return json(register.decide(body))
          if(pathname==='/queue'&&await cli){
            const agent=managedSessions(records,runner.snapshot(true).jobs).find(a=>a.id===body.id)
            if(agent?.managed)throw Error('Manage this assignment in Jobs.')
            return json(await queue(dir,agent,body.message))
          }
          return json({},404)
        }catch(err){return json({error:err.code||err instanceof SyntaxError?'Could not save. Check project storage.':err.message},400)}
      }
      if(req.method!=='GET')return json({},405)
      const settings=target.read(),hide=settings.hideText
      if(pathname==='/git')return json(await target.gitStatus())
      const orchestration=runner.snapshot(hide)
      const indexed=index.snapshot(dir),{health}=indexed
      const records=managedSessions(indexed.records,orchestration.jobs)
      if(pathname==='/history')return json(history(records,params,hide))
      if(!['/data','/monitor'].includes(pathname))return json({},404)
      const agents=records.map(a=>{
        const summary=summarize(a)
        if(a.managed)summary.managed=true
        summary.turn=visibleTurn(summary.turn,hide)
        summary.events=summary.events.map(e=>visibleEvent(e,hide))
        return summary
      })
      const seating=arrange(agents,settings,await limits.get(dir))
      // Use the task name for seating, but don't send it as a role in privacy mode.
      if(hide)records.forEach((a,i)=>{if(a.roleFromTask)agents[i].role=''})
      if(pathname==='/data')return json(agents)
      let requests=[]
      try{
        requests=register.list(records.flatMap(a=>a.permissions))
        if(requests.some(r=>typeof r?.id!=='string'||!Number.isFinite(Date.parse(r.time))))throw Error()
      }catch{requests=[];health.requestError=true}
      const choices=projects.map(pr=>{
        try{return {id:pr.id,name:pr.read().name}}catch{return {id:pr.id,name:path.basename(pr.dir)}}
      })
      const service={supervised:!!process.connected&&process.env.STUDIO_HQ_SUPERVISED==='1',folder:path.basename(dir),dashboard:dir===__dirname,
        node:process.versions.node,codex:!!findCodex(dir),git:await gitAvailable}
      json({agents,requests,health,settings,seating,service,build:build?.(),projects:choices,project:target.id,
        orchestration,tools:(options.tools||tools)(),queue:await cli,days:stats(records),now:Date.now()})
    }catch{if(!res.headersSent)json({error:'Unable to load the project.'},503)}
  }
  function busy(){
    for(const runner of queues.values())if(runner.busy()||runner.snapshot(true).error)return true
    return false
  }
  return {handle,start,deactivate,stop,busy,setUpdating:value=>{updating=value}}
}
function createServer(...args){
  const app=createApp(...args)
  return http.createServer(app.handle).once('listening',app.start).once('close',app.stop)
}
function projectRoots(args,file=path.join(os.homedir(),'.studio-hq','projects.json')){
  const roots=new Set([__dirname,...args.map(p=>fs.realpathSync(p))])
  try{
    const entries=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    if(!Array.isArray(entries))throw Error()
    for(const entry of entries){
      try{
        if(!path.isAbsolute(entry)||!fs.statSync(entry).isDirectory())throw Error()
        roots.add(fs.realpathSync(entry))
      }catch{console.warn('Skipped an unavailable project in projects.json.')}
    }
  }catch(error){if(error.code!=='ENOENT')console.warn('Could not load the project list from projects.json.')}
  return [...roots]
}
module.exports={createApp,createServer,history,stats,projectRoots}
if(require.main===module){
  const args=process.argv.slice(2)
  const open=process.platform==='win32'&&args[0]==='--open'
  if(open)args.shift()
  const roots=projectRoots(args)
  const port=Number(process.env.HQ_PORT||43821)
  require('./updates.cjs').launch(roots,port,open).then(url=>{
    console.log('Studio HQ at '+url)
    if(open)require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true})
  })
}
