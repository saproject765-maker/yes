const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {setTimeout:delay}=require('node:timers/promises')
const {createApp,createServer,projectRoots}=require('./server.cjs')
const {orchestrator}=require('./orchestrator.cjs')
const {hash,session,consume,summarize}=require('./sessions.cjs')
const {project}=require('./project.cjs')

function workspace(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hq-jobs-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}))
  const dirs=['Game','Second game','Logs','Storage'].map(n=>path.join(root,n))
  for(const dir of dirs)fs.mkdirSync(dir)
  return dirs
}
async function listen(t,server){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const base='http://127.0.0.1:'+server.address().port
  return {
    get:async route=>(await fetch(base+route)).json(),
    post:(body,headers={},query='')=>fetch(base+'/orchestration'+query,{method:'POST',
      headers:{origin:base,'content-type':'application/json',...headers},body:JSON.stringify(body)})
  }
}
async function until(load,check){
  for(let i=0;i<120;i++){
    const value=await load()
    if(check(value))return value
    await delay(25)
  }
  assert.fail('Timed out waiting for scheduler state')
}
const capacity=()=>Promise.resolve({total:30})

test('older scheduled worker logs stay private without a retained job',()=>{
  const a=session({id:'independent-thread'},process.cwd())
  for(const [type,message] of [
    ['user_message','Studio HQ assignment. You are a scheduled worker. Internal brief'],
    ['agent_message','Internal output']
  ])consume(a,{type:'event_msg',timestamp:new Date().toISOString(),payload:{type,message}})
  assert.equal(a.worker,true)
  assert.equal(a.managed,true)
  assert.doesNotMatch(JSON.stringify(summarize(a)),/Internal/)
})

test('trusted project list survives restarts and probes do not activate queues',t=>{
  const [dir,other,logs,storage]=workspace(t)
  const file=path.join(storage,'projects.json')
  fs.writeFileSync(file,'\uFEFF'+JSON.stringify([dir,other,dir]))
  assert.deepEqual(projectRoots([dir],file),[__dirname,dir,other])
  assert.deepEqual(projectRoots([],file),[__dirname,dir,other])
  const app=createApp([dir,other],logs,storage,capacity)
  assert.deepEqual(fs.readdirSync(storage),['projects.json'])
  app.stop()
  assert.deepEqual(fs.readdirSync(storage),['projects.json'])
})

test('queue mutations require a local JSON request and respect project and update boundaries',async t=>{
  const [dir,other,logs,storage]=workspace(t)
  const app=createApp([dir,other],logs,storage,capacity)
  const server=require('node:http').createServer(app.handle).once('listening',app.start).once('close',app.stop)
  const {post,get}=await listen(t,server)
  const command={action:'submit',kind:'art',preset:'heart'}
  for(const headers of [{origin:'https://example.org'},{'content-type':'text/plain'},{'sec-fetch-site':'cross-site'}])
    assert.equal((await post(command,headers)).status,403)
  assert.equal((await post(command,{},'?project=missing')).status,404)
  assert.equal((await post({action:'shell'})).status,400)
  assert.equal((await post({...command,brief:'x'.repeat(200001)})).status,413)
  app.setUpdating(true)
  assert.equal((await post(command)).status,409)
  app.setUpdating(false)
  assert.equal((await post({action:'pause'})).status,200)
  const long=await post({action:'submit',brief:'A'.repeat(32000)})
  assert.equal(long.status,200)
  assert.equal((await post({action:'cancel',id:(await long.json()).jobs[0].id})).status,200)
  const submitted=await (await post(command)).json()
  assert.equal(submitted.jobs[0].state,'queued')
  assert.equal(submitted.paused,true)
  assert.equal(app.busy(),true)
  const monitor=await get('/monitor')
  assert.equal(monitor.orchestration.slots,29)
  assert.ok(monitor.tools.some(tool=>tool.id==='art'&&tool.available))
  assert.equal((await get('/monitor?project='+monitor.projects[1].id)).orchestration.jobs.length,0)
  assert.equal((await post({action:'resume'})).status,200)
  const done=await until(()=>get('/monitor'),s=>s.orchestration.jobs[0].state==='completed')
  const files=done.orchestration.jobs[0].tasks[0].files
  assert.ok(files.some(f=>f.endsWith('.png')&&fs.existsSync(path.join(dir,f))))
  assert.equal(app.busy(),false)
  assert.equal((await get('/history')).total,0)
  assert.deepEqual(done.agents,[])
  assert.equal((await post({action:'pause'})).status,200)
  const next=await (await post(command)).json()
  const cancelled=await (await post({action:'cancel',id:next.jobs[0].id})).json()
  assert.equal(cancelled.jobs[0].state,'cancelled')
  assert.equal((await post({action:'retry',id:next.jobs[0].id})).status,400)
})

test('managed CLI threads match their assignments without exposing internal prompts',async t=>{
  const [dir,,logs,storage]=workspace(t)
  const run=async(task,{onSession})=>{
    const id='thread-'+task.kind
    onSession(hash(id))
    const row=(type,payload)=>JSON.stringify({type,payload,timestamp:new Date().toISOString()})+'\n'
    fs.writeFileSync(path.join(logs,id+'.jsonl'),row('session_meta',{id,cwd:dir})+
      row('event_msg',{type:'task_started'})+row('event_msg',{type:'user_message',message:'private instructions'})+
      row('event_msg',{type:'agent_message',message:'private result envelope'})+row('event_msg',{type:'task_complete'}))
    if(task.kind==='plan')return {tasks:[{role:'programming',title:'Implement the map',files:['map.js'],dependsOn:[]}]}
    return {status:'pass',evidence:'Public evidence'}
  }
  const scheduler=(pr,base,options)=>orchestrator(pr,base,{...options,run,tickMs:10})
  const server=createServer([dir],logs,storage,capacity,undefined,{scheduler})
  const {get,post}=await listen(t,server)
  assert.equal((await post({action:'submit',brief:'Add the map'})).status,200)
  const monitor=await until(()=>get('/monitor'),s=>s.agents.length===3&&s.orchestration.jobs[0].state==='completed')
  const lead=monitor.agents.find(a=>!a.worker)
  assert.equal(lead.role,'leadership')
  assert.equal(lead.managed,true)
  for(const role of ['programming','qa_tester']){
    const worker=monitor.agents.find(a=>a.role===role)
    assert.equal(worker.parent,lead.id)
    assert.equal(worker.worker,true)
    assert.equal(worker.turn.update,'Public evidence')
    assert.equal(worker.office,role==='programming'?2:7)
  }
  const routes=['/monitor','/data','/history','/history?kind=turns']
  for(const route of routes)assert.doesNotMatch(JSON.stringify(await get(route)),/private|thread-plan/)
  const pr=project(dir,storage)
  pr.update({...pr.read(),hideText:true},[])
  for(const route of routes)assert.doesNotMatch(JSON.stringify(await get(route)),/private|Implement the map|Add the map|Public evidence|map\.js/)
  assert.doesNotMatch(await (await post({action:'pause'})).text(),/map|Public evidence/)
})
