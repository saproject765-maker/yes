const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os')
const {createIndex,summarize}=require('./sessions.cjs')
const {project,canQueue,queue}=require('./project.cjs')
const {detectCapacity,arrange}=require('./seating.cjs')
const assets=['index.html','forms.css','studio.css','art.js','studio.js','request-view.js','floor.js']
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
function createApp(dirs=[__dirname],root=sessionRoot,storage,capacityFor=detectCapacity,build){
  // Keep a complete build in memory while Git is updating files on disk.
  const files=new Map(assets.map(name=>[name,fs.readFileSync(path.join(__dirname,name))]))
  for(const [name,content] of files){
    if(name.endsWith('.js'))new (require('node:vm').Script)(content.toString(),{filename:name})
  }
  const projects=dirs.map(dir=>project(dir,storage))
  const limits=new Map(dirs.map(dir=>[dir,capacityFor(dir)]))
  const index=createIndex(root,dirs)
  const stop=index.start()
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
      if(req.method==='POST'){
        if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return json({},403)
        let raw=''
        req.setEncoding('utf8')
        for await(const chunk of req){raw+=chunk;if(raw.length>16000)return json({},413)}
        try{
          const body=JSON.parse(raw)
          const {records}=index.snapshot(dir)
          if(pathname==='/settings')return json(target.update(body,records))
          if(pathname==='/requests'){
            if(body.agentId&&!records.some(a=>a.id===body.agentId))throw Error('Unknown agent.')
            if(body.id&&(body.id.startsWith('call_')||records.some(a=>a.permissions.some(r=>r.id===body.id))))throw Error('Log entries are read-only.')
            return json(register.save(body,records.flatMap(a=>a.permissions)))
          }
          if(pathname==='/decision')return json(register.decide(body))
          if(pathname==='/queue'&&await cli)return json(await queue(dir,records.find(a=>a.id===body.id),body.message))
          return json({},404)
        }catch(err){return json({error:err.code||err instanceof SyntaxError?'Could not save. Check project storage.':err.message},400)}
      }
      if(req.method!=='GET')return json({},405)
      const settings=target.read(),hide=settings.hideText
      const {records,health}=index.snapshot(dir)
      if(pathname==='/history')return json(history(records,params,hide))
      if(pathname==='/git')return json(await target.gitStatus())
      if(!['/data','/monitor'].includes(pathname))return json({},404)
      const agents=records.map(a=>{
        const summary=summarize(a)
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
      json({agents,requests,health,settings,seating,build:build?.(),projects:choices,project:target.id,queue:await cli,days:stats(records),now:Date.now()})
    }catch{if(!res.headersSent)json({error:'Unable to load the project.'},503)}
  }
  return {handle,stop}
}
function createServer(...args){
  const app=createApp(...args)
  return http.createServer(app.handle).once('close',app.stop)
}
module.exports={createApp,createServer,history,stats}
if(require.main===module){
  const args=process.argv.slice(2)
  const open=process.platform==='win32'&&args[0]==='--open'
  if(open)args.shift()
  const roots=[...new Set([__dirname,...args.map(p=>fs.realpathSync(p))])]
  const port=Number(process.env.HQ_PORT||43821)
  require('./updates.cjs').launch(roots,port,open).then(url=>{
    console.log('Studio HQ at '+url)
    if(open)require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true})
  })
}
