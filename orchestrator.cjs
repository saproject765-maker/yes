const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {excerpt}=require('./sessions.cjs')
const {runWorker,roles,tools}=require('./worker.cjs')

const MAX_WORKERS=29,MAX_TASKS=64,MAX_ATTEMPTS=3,MAX_FIXES=2
const outstanding=job=>['queued','running','retrying'].includes(job.state)
const clock=()=>Date.now()
const active=new Set() // shared across all projects served by this process
const overlapping=(a,b)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/')
function live(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return false
  try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
function atomic(file,data){
  const temp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(temp,JSON.stringify(data),{flag:'wx',mode:0o600,flush:true})
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}

// Claim the project before reading mutable state. A second server cannot
// dispatch against this checkout. Never steal a lock using its age alone.
function lease(base){
  fs.mkdirSync(base,{recursive:true,mode:0o700})
  const lock=path.join(base,'scheduler.lock'),token=process.pid+'-'+randomUUID()
  const source=path.join(base,token)
  fs.writeFileSync(source,token,{flag:'wx',mode:0o600})
  try{
    try{fs.linkSync(source,lock)}
    catch(e){
      if(e.code!=='EEXIST')throw e
      const old=fs.readFileSync(lock,'utf8')
      if(!/^\d+-[a-f0-9-]{36}$/.test(old)||live(Number(old.split('-')[0])))return
      const claim=lock+'.'+old
      try{fs.linkSync(source,claim)}catch(e){if(e.code==='EEXIST')return;throw e}
      try{
        if(fs.readFileSync(lock,'utf8')!==old)return
        fs.renameSync(source,lock)
      }finally{fs.rmSync(claim,{force:true})}
    }
    return ()=>{if(fs.readFileSync(lock,'utf8')===token)fs.unlinkSync(lock)}
  }finally{fs.rmSync(source,{force:true})}
}

function paths(dir,files,limit=20){
  if(!Array.isArray(files)||files.length>limit)throw Error('Invalid paths.')
  return [...new Set(files.map(file=>{
    if(typeof file!=='string'||file.length>240||/[\x00-\x1f:*?"<>|]/.test(file))throw Error('Invalid path.')
    const parts=file.replaceAll('\\','/').split('/')
    let cursor=dir
    for(const part of parts){
      if(!part||/[. ]$/.test(part)||/^\.(?:git|codex|studio-hq|env(?:\..*)?)$/i.test(part)||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))throw Error('Protected path.')
      cursor=path.join(cursor,part)
      if(fs.lstatSync(cursor,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Linked path.')
    }
    return parts.join('/')
  }))]
}
function task(kind,role,title,files=[],dependsOn=[]){
  return {id:randomUUID(),kind,role,title,files,dependsOn,state:'queued',attempts:0,evidence:'',reason:'',
    sessionId:'',sessionIds:[],started:0,ended:0}
}
function qa(deps){
  return task('qa','qa_tester','Verify the combined result against the brief',[],deps)
}
function toolTask(body,title,dependsOn=[]){
  if(!tools.includes(body.kind))throw Error('Unknown tool.')
  if(body.native&& !['unity','ue5'].includes(body.kind))throw Error('Unsupported native operation.')
  const tool=require('./integrations.cjs').validateJob(body)
  return {...task('tool',tool.kind,title,[],dependsOn),tool}
}
function assignments(dir,plan,lead){
  if(!Array.isArray(plan)||!plan.length||plan.length>MAX_TASKS)throw Error('Invalid plan.')
  const result=[]
  for(const item of plan){
    if(!roles.includes(item.role)||typeof item.title!=='string'||!item.title.trim()||item.title.length>500||
      !Array.isArray(item.dependsOn)||item.dependsOn.length>MAX_TASKS||
      !item.dependsOn.every(n=>Number.isInteger(n)&&n>=0&&n<result.length))throw Error('Invalid assignment.')
    const deps=[lead.id,...new Set(item.dependsOn.map(i=>result[i].id))]
    if(tools.includes(item.role)){
      if(item.native||item.preset==='custom')throw Error('Operator only.')
      const tool={kind:item.role}
      if(item.preset)tool.preset=item.preset
      if(item.input)tool.input=item.input
      result.push(toolTask(tool,item.title,deps))
    }else{
      const owned=paths(dir,item.files)
      if(!owned.length)throw Error('Missing file ownership.')
      result.push(task('develop',item.role,item.title,owned,deps))
    }
  }
  return [...result,qa(result.map(t=>t.id))]
}

function createJob(body){
  const {kind='development',brief='',name,preset,input,native}=body
  const allowed=['action','kind','brief']
  if(kind!=='development')allowed.push('name','preset','input','native')
  const custom=['art','sound'].includes(kind)&&preset==='custom'
  if(custom)allowed.push('design')
  if(Object.keys(body).some(key=>!allowed.includes(key)))throw Error('Unsupported job field.')
  if(typeof brief!=='string'||brief.length>32000||brief.includes('\0'))throw Error('Brief must be at most 32,000 characters.')
  const title=brief.trim()
  if(kind==='development'&&!title)throw Error('Enter a development brief.')
  const first=kind==='development'?task('plan','leadership','Plan assignments and acceptance checks'):
    toolTask({kind,name,preset,input,native,design:custom?body.design:undefined},title||'Run '+kind+' integration')
  return {id:randomUUID(),kind,brief:title||first.title,state:'queued',created:clock(),updated:clock(),reason:'',tasks:[first]}
}

// Validate checkpoints before they can launch anything. Dependencies always
// point backwards. A successful combined QA is the only development exit.
function validateQueue(data){
  const ids=new Set(),jobStates=['queued','running','retrying','blocked','completed','cancelled']
  function check(ok){if(!ok)throw Error('Invalid queue.')}
  function unique(id){
    check(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)&&!ids.has(id))
    ids.add(id)
  }
  const time=value=>Number.isSafeInteger(value)&&value>=0
  check(data?.version===1&&typeof data.paused==='boolean'&&Array.isArray(data.jobs)&&data.jobs.length<=50)
  for(const job of data.jobs){
    unique(job.id)
    const dev=job.kind==='development',tasks=job.tasks
    check((dev||tools.includes(job.kind))&&jobStates.includes(job.state)&&time(job.created)&&time(job.updated)&&
      typeof job.brief==='string'&&job.brief.length<=32000&&Array.isArray(tasks)&&tasks.length>0&&tasks.length<=MAX_TASKS+2+2*MAX_FIXES)
    check(dev?tasks[0].kind==='plan':tasks.length===1&&tasks[0].kind==='tool'&&tasks[0].role===job.kind)
    const earlier=new Map(),assigned=[],owned=new Set()
    let checks=0
    for(const [index,t] of tasks.entries()){
      unique(t.id)
      check(jobStates.includes(t.state)||(t.state==='failed'&&t.kind==='qa'&&tasks[index+1]?.kind==='fix'))
      check(Number.isSafeInteger(t.attempts)&&t.attempts>=0&&t.attempts<=MAX_ATTEMPTS&&
        time(t.started)&&time(t.ended)&&(t.next===undefined||time(t.next))&&
        (t.pid===undefined||(Number.isSafeInteger(t.pid)&&t.pid>=0&&t.pid<=2147483647)))
      if(t.state==='running'||t.state==='retrying')check(t.attempts>0)
      if(t.state==='queued')check(t.attempts===0)
      if(t.state==='retrying')check(t.attempts<MAX_ATTEMPTS&&time(t.next))
      check(typeof t.title==='string'&&typeof t.evidence==='string'&&Array.isArray(t.files)&&
        typeof t.sessionId==='string'&&(!t.sessionId||/^[a-f0-9]{64}$/.test(t.sessionId))&&
        t.files.every(f=>typeof f==='string')&&Array.isArray(t.sessionIds)&&t.sessionIds.every(s=>/^[a-f0-9]{64}$/.test(s))&&
        Array.isArray(t.dependsOn)&&t.dependsOn.every(id=>earlier.has(id)))
      const previous=tasks[index-1]
      if(t.kind==='plan'){
        check(index===0&&t.role==='leadership'&&!t.dependsOn.length)
      }else if(t.kind==='develop'||t.kind==='tool'){
        check(!checks&&(!dev||t.dependsOn.includes(tasks[0].id))&&assigned.length<MAX_TASKS)
        if(t.kind==='tool'){
          check(tools.includes(t.role)&&t.tool?.kind===t.role&&(!dev||(!t.tool.native&&t.tool.preset!=='custom')))
          t.tool=require('./integrations.cjs').validateJob(t.tool)
        }else check(roles.includes(t.role)&&!tools.includes(t.role)&&t.files.length>0&&t.files.length<=20)
        assigned.push(t.id)
        for(const f of t.files)owned.add(f)
      }else if(t.kind==='qa'){
        check(t.role==='qa_tester'&&assigned.length>0&&checks<=MAX_FIXES)
        if(checks===0)check(assigned.every(id=>t.dependsOn.includes(id)))
        else check(previous.kind==='fix'&&t.dependsOn.length===1&&t.dependsOn[0]===previous.id)
        checks++
      }else{
        check(t.kind==='fix'&&t.role==='programming'&&previous.kind==='qa'&&previous.state==='failed'&&
          t.dependsOn.length===1&&t.dependsOn[0]===previous.id&&t.files.every(f=>owned.has(f)))
      }
      if(outstanding(job))check(!['blocked','cancelled'].includes(t.state))
      if(t.state==='completed'||t.state==='running'||t.state==='retrying')
        check(t.dependsOn.every(id=>earlier.get(id).state===(t.kind==='fix'?'failed':'completed')))
      earlier.set(t.id,t)
    }
    if(dev&&tasks.length>1)check(tasks[0].state==='completed'&&tasks.at(-1).kind==='qa')
    if(outstanding(job))check(tasks.some(outstanding))
    if(job.state==='completed')check(tasks.at(-1).state==='completed'&&(!dev||checks>0))
    if(job.state==='blocked')check(tasks.some(t=>t.state==='blocked'))
    if(job.state==='cancelled')check(!tasks.some(outstanding))
  }
}

function orchestrator(project,storage,options={}){
  const dir=project.dir
  const base=path.join(storage||path.join(os.homedir(),'.studio-hq'),project.id)
  const file=path.join(base,'orchestration.json')
  const running=new Map(),survivors=new Map()
  let state={version:1,paused:false,jobs:[]}
  let started=false,release,timer,error='',orphan=false,broken=false,slots=0,detected=false
  const busy=()=>!!((started&&(!release||broken))||running.size||orphan||state.jobs.some(outstanding))
  const notify=()=>queueMicrotask(tick)
  function snapshot(hide=false){
    return {paused:state.paused,busy:busy(),error,slots,jobs:state.jobs.map(job=>({
      id:job.id,kind:job.kind,state:job.state,created:job.created,updated:job.updated,
      reason:hide?'':excerpt(job.reason,300),brief:hide?'':excerpt(job.brief,4000),
      tasks:job.tasks.map(t=>({
        id:t.id,kind:t.kind,role:t.role,state:t.state,attempts:t.attempts,started:t.started,ended:t.ended,
        title:hide?'':excerpt(t.title,500),evidence:hide?'':excerpt(t.evidence,1500),reason:hide?'':excerpt(t.reason,300),
        files:hide?[]:t.files.map(f=>t.kind==='tool'&&f.startsWith('HQAssets/')?f:excerpt(f,240)),
        dependsOn:[...t.dependsOn],sessionId:t.sessionId,sessionIds:[...t.sessionIds]
      }))
    }))}
  }
  function failClosed(){
    broken=true
    error='Queue storage unavailable or invalid. Work stopped. Check the project state and restart Studio HQ.'
    for(const item of running.values())item.controller.abort()
  }
  function save(){
    try{atomic(file,state)}catch{failClosed();throw Error(error)}
  }
  function claim(){
    release=lease(base)
    if(!release){error='Another Studio HQ process owns this queue.';return}
    error=''
    if(!fs.existsSync(file))return
    const data=JSON.parse(fs.readFileSync(file,'utf8'))
    validateQueue(data)
    state=data
    reconcile()
  }
  function free(){
    if(!running.size&&release){
      for(const entry of survivors.values())active.delete(entry)
      survivors.clear()
      try{release()}catch{failClosed()}
      release=null
    }
  }
  function start(){
    if(started)return
    started=true
    try{claim()}catch{failClosed()}
    if(options.slots!=null){
      slots=Math.max(0,Math.min(MAX_WORKERS,Math.floor(options.slots)))
      detected=true
    }else{
      Promise.resolve(options.capacity||require('./seating.cjs').detectCapacity(dir)).then(capacity=>{
        if(Number.isSafeInteger(capacity?.total))slots=Math.min(MAX_WORKERS,Math.max(0,capacity.total-1))
      }).catch(()=>{}).finally(()=>{detected=true;notify()})
    }
    timer=setInterval(tick,options.tickMs||1000)
    timer.unref()
    notify()
  }
  function stop(){
    if(!started)return
    started=false
    clearInterval(timer)
    for(const item of running.values())item.controller.abort()
    free()
  }
  function control(body,hide=false){
    if(!started||!release||broken)throw Error(error||'Queue is not active.')
    if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid queue command.')
    if(body.action==='submit'){
      const job=createJob(body)
      if(state.jobs.filter(j=>!['completed','cancelled'].includes(j.state)).length>=40)throw Error('Queue full. Finish or cancel pending jobs.')
      if(state.jobs.length>=50){
        const index=state.jobs.findLastIndex(j=>['completed','cancelled'].includes(j.state)&&!j.tasks.some(t=>t.pid||running.has(t.id)))
        if(index<0)throw Error('Wait for outstanding workers to exit.')
        state.jobs.splice(index,1)
      }
      state.jobs.unshift(job)
    }else if(body.action==='pause'||body.action==='resume'){
      state.paused=body.action==='pause'
    }else{
      const job=state.jobs.find(j=>j.id===body.id)
      if(!job)throw Error('Unknown job.')
      if(body.action==='cancel'&&(outstanding(job)||job.state==='blocked')){
        job.state='cancelled'
        job.reason=''
        for(const t of job.tasks)if(outstanding(t)||t.state==='blocked'){
          t.state='cancelled';t.ended=clock()
          running.get(t.id)?.controller.abort()
        }
      }else if(body.action==='retry'&&job.state==='blocked'&&!job.tasks.some(t=>running.has(t.id)||t.pid)){
        job.state='queued'
        job.reason=''
        for(const t of job.tasks)if(t.state==='blocked'){
          t.state='queued';t.reason='';t.ended=0;t.attempts=0;t.next=0
        }
      }else throw Error('This action is unavailable. Check the current job state.')
      job.updated=clock()
    }
    save()
    notify()
    return snapshot(hide)
  }

  function block(job,t,message){
    job.state=t.state='blocked'
    job.updated=t.ended=clock()
    job.reason=t.reason=message
  }
  function retry(job,t,message){
    if(t.attempts>=MAX_ATTEMPTS)return block(job,t,message+' Attempt limit reached.')
    t.state='retrying';t.reason=message
    if(job.state!=='blocked')job.state='retrying'
    t.next=clock()+(options.backoffMs??5000)*2**Math.max(0,t.attempts-1)
  }
  function finish(job,t,result){
    job.updated=t.ended=clock()
    t.evidence=excerpt(result?.evidence,1500)
    if(result?.status==='blocked')return block(job,t,t.evidence||'Worker reported a blocker.')
    if(t.kind==='plan'){
      try{job.tasks.push(...assignments(dir,result?.tasks,t))}
      catch{return block(job,t,'The planner did not return a safe, valid plan. Review the brief or retry.')}
      t.evidence='Assigned '+(job.tasks.length-2)+' tasks and scheduled QA.'
    }else if(!t.evidence||!['pass','fail'].includes(result?.status)){
      return block(job,t,'Missing worker evidence. Review the result and retry.')
    }else if(result.status==='fail'){
      if(t.kind!=='qa'||job.tasks.filter(x=>x.kind==='fix').length>=MAX_FIXES)
        return block(job,t,t.kind==='qa'?'QA still failing after two fixes. Review the evidence.':t.evidence)
      t.state='failed'
      const owned=[...new Set(job.tasks.filter(x=>x.kind==='develop'||x.kind==='tool').flatMap(x=>x.files))]
      const fix=task('fix','programming','Repair issues identified by QA',owned,[t.id])
      job.tasks.push(fix,qa([fix.id]))
      return
    }
    if(t.kind==='tool')t.files=result.files||[]
    t.state='completed'
    if(t.kind==='qa'||job.kind!=='development'){
      if(job.tasks.every(task=>['completed','failed'].includes(task.state)))job.state='completed'
      else block(job,t,'Outstanding assignments prevent completion. Review and retry.')
    }
  }
  async function work(job,t,entry){
    const {controller}=entry
    let timedOut=false
    const timeout=setTimeout(()=>{timedOut=true;controller.abort()},options.timeoutMs||30*60*1000)
    const context={
      job,dir,base,signal:controller.signal,
      onPid(pid){t.pid=pid;save()},
      onSession(id){t.sessionId=id;t.sessionIds.push(id);save()}
    }
    try{
      let result
      if(t.kind==='tool'){
        const tool=require('./integrations.cjs')
        const output=await tool.runJob(dir,tool.validateJob(t.tool),context)
        result={status:'pass',evidence:output.summary,files:output.files}
      }else result=await (options.run||runWorker)(t,context)
      if(t.state==='running'&&!controller.signal.aborted)finish(job,t,result)
    }catch(e){
      if(t.state==='running'&&!controller.signal.aborted){
        if(t.kind==='tool')block(job,t,excerpt(e.message,300)||'Integration unavailable.')
        else retry(job,t,'Codex stopped before reporting a result.')
      }
    }finally{
      clearTimeout(timeout)
      delete t.pid
      active.delete(entry)
      running.delete(t.id)
      if(t.state==='running')retry(job,t,timedOut?'Task timed out.':'Studio HQ stopped during this task.')
      job.updated=clock()
      if(!broken)try{save()}catch{}
      if(!started)free()
      else notify()
    }
  }
  function resources(t){
    // Native editors can write caches anywhere in the checkout, including
    // independently registered subprojects. Lock that whole project.
    const root=fs.realpathSync(dir)
    const owned=t.tool?.native?['.']:t.kind==='tool'?['HQAssets']:t.files
    return owned.map(f=>path.resolve(root,f).replaceAll('\\','/').toLowerCase())
  }
  function reconcile(){
    // A previous server may have exited before a child. Never signal an
    // inherited PID (it may have been reused) or start a second writer.
    let changed=false
    orphan=false
    for(const job of state.jobs)for(const t of job.tasks){
      if(running.has(t.id)||(!t.pid&&t.state!=='running'))continue
      if(live(t.pid)){
        orphan=true
        if(!survivors.has(t.id)){
          const entry={plan:t.kind==='plan',heavy:t.kind==='tool',resources:resources(t)}
          survivors.set(t.id,entry)
          active.add(entry)
        }
        if(t.state==='running'&&clock()-t.started>(options.timeoutMs||30*60*1000)){
          block(job,t,'A worker from the previous server has not exited. Check it before retrying.')
          changed=true
        }
        continue
      }
      active.delete(survivors.get(t.id))
      survivors.delete(t.id)
      delete t.pid
      if(t.state==='running')retry(job,t,'Interrupted task. Inspect partial work before resuming.')
      changed=true
    }
    error=orphan?'Waiting for a worker from the previous server to exit.':''
    if(changed)save()
  }
  function tick(){
    if(!started||broken)return
    try{
      if(!release)claim()
      if(!release)return
      reconcile()
      if(orphan||state.paused||!detected)return
      const job=state.jobs.find(j=>j.tasks.some(t=>running.has(t.id)))||state.jobs.findLast(outstanding)
      if(!job||!outstanding(job))return
      for(const t of job.tasks){
        if(!outstanding(job))return
        if(!['queued','retrying'].includes(t.state)||t.next>clock())continue
        if(!t.dependsOn.every(id=>{
          const dependency=job.tasks.find(item=>item.id===id)
          return dependency?.state==='completed'||(t.kind==='fix'&&dependency?.state==='failed')
        }))continue
        const plan=t.kind==='plan',isTool=t.kind==='tool'
        if(!slots&&!isTool){block(job,t,'No available Codex workers. Check local capacity and restart.');save();return}
        const pool=[...active]
        if(plan?pool.some(a=>a.plan):pool.filter(a=>!a.plan).length>=MAX_WORKERS)continue
        if(running.size>=Math.max(1,slots))break
        const heavy=isTool&&['blender','unity','ue5'].includes(t.role)
        if(heavy&&pool.some(a=>a.heavy))continue
        const locks=resources(t)
        if(pool.some(a=>a.resources.some(x=>locks.some(y=>overlapping(x,y)))))continue
        // Recently launched children may not yet have allocated their working
        // sets. Reserve headroom while they start, then use observed free RAM.
        const reserve=heavy?1024:isTool||options.run?0:256
        const pending=pool.reduce((sum,a)=>sum+(clock()-a.start<10000?a.reserve:0),0)
        if(reserve&&os.freemem()<(512+reserve+pending)*1024*1024){
          error='Waiting for more free memory before launching another worker.'
          return
        }
        if(t.kind==='develop'||t.kind==='fix'){
          try{
            if(!t.files.length)throw Error('No owned files.')
            paths(dir,t.files,t.kind==='fix'?MAX_TASKS*20:20)
          }catch{block(job,t,'File ownership changed. Review the assignment before retrying.');save();return}
        }
        job.state=t.state='running'
        t.attempts++
        job.updated=t.started=clock()
        t.ended=0;t.reason='';t.evidence='';t.next=0
        save()
        const entry={plan,heavy,resources:locks,reserve,start:clock(),controller:new AbortController()}
        active.add(entry)
        running.set(t.id,entry)
        void work(job,t,entry)
      }
    }catch{failClosed()}
  }
  return {start,stop,busy,snapshot,control}
}

module.exports={orchestrator,lease}
