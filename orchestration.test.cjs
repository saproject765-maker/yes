const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path'),os=require('node:os'),fs=require('node:fs')
const {setTimeout:delay}=require('node:timers/promises')
const {session,consume,summarize,hash}=require('./sessions.cjs')
const {createServer}=require('./server.cjs')
const {project}=require('./project.cjs')

const row=(type,payload)=>({timestamp:new Date().toISOString(),type,payload})
const event=(type,props)=>row('event_msg',{type,...props})
const activity=(kind,name)=>event('item_completed',{item:{
  type:'SubAgentActivity',kind,agent_path:'/root/'+name,agent_thread_id:'thread-'+name
}})
const call=(name,args)=>row('response_item',{type:'function_call',name,call_id:name,arguments:JSON.stringify(args)})
const spawn=name=>({parent_thread_id:'thread-lead',agent_path:'/root/'+name,agent_nickname:'Specialist'})

test('the Lead sees worker starts and finishes while retaining the original task',()=>{
  const lead=session({id:'thread-lead'},process.cwd())
  consume(lead,event('task_started'))
  consume(lead,event('user_message',{message:'Build a feature'}))
  consume(lead,call('spawn_agent',{task_name:'qa_tester',message:'private instructions'}))
  consume(lead,activity('started','qa_tester'))
  consume(lead,row('response_item',{type:'function_call_output',call_id:'spawn_agent',output:'private confirmation'}))
  consume(lead,activity('completed','qa_tester'))
  consume(lead,call('wait_agent',{}))
  const result=summarize(lead)
  assert.equal(result.worker,false)
  assert.equal(result.turn.task,'Build a feature')
  assert.equal(result.state,'Waiting')
  const assignments=result.events.filter(e=>/qa tester/i.test(e.detail))
  assert.equal(assignments.length,2)
  assert.notEqual(assignments[0].action,assignments[1].action)
  assert.doesNotMatch(JSON.stringify(result),/private|thread-qa_tester/)
})

test('reusing a worker resets the result until that turn reports a final answer',()=>{
  const worker=session({id:'child',source:{subagent:{thread_spawn:spawn('qa_tester')}}},process.cwd())
  consume(worker,event('task_started'))
  consume(worker,event('agent_message',{message:'Checked the build'}))
  assert.ok(!summarize(worker).turn.result)
  consume(worker,event('item_completed',{item:{type:'AgentMessage',phase:'final_answer',
    content:[{type:'Text',text:'Checked the build'}]}}))
  consume(worker,event('task_complete'))
  assert.equal(summarize(worker).turn.result,true)
  consume(worker,event('task_started'))
  assert.equal(summarize(worker).turn.task,'QA tester')
  consume(worker,event('user_message',{message:'Repeat the checks'}))
  consume(worker,event('task_complete'))
  const latest=summarize(worker)
  assert.equal(latest.turnCount,2)
  assert.equal(latest.turn.task,'Repeat the checks')
  assert.equal(latest.turn.update,'')
  assert.ok(!latest.turn.result)
})

test('forked workers report only their own activity, status and files across monitor and history',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-agents-')),logs=path.join(dir,'logs')
  fs.mkdirSync(logs)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  function write(id,meta,rows){
    const data=[row('session_meta',{cwd:dir,id,...meta}),...rows]
    fs.writeFileSync(path.join(logs,id+'.jsonl'),data.map(r=>JSON.stringify(r)+'\n').join(''))
  }
  write('thread-lead',{},[event('task_started'),activity('started','dashboard_programmer'),
    call('spawn_agent',{task_name:'unconfirmed',message:'private assignment'})])
  // A fork contains older turns with new timestamps. The ordinal counts session_meta as row 0.
  const inherited=[
    event('task_started'),event('user_message',{message:'copied parent text'}),
    event('patch_apply_end',{changes:{'parent.js':{type:'add'}}}),
    event('exec_command_end',{command:'node --test',exit_code:1,aggregated_output:'fail 4'}),
    call('exec_command',{sandbox_permissions:'require_escalated',justification:'copied request'}),
    row('token_usage_record',{thread_token_usage:{total_tokens:12345}}),
    event('turn_aborted'),row('response_item',{type:'message',role:'developer'})
  ]
  function worker(name,...own){
    const thread_spawn=spawn(name)
    write('thread-'+name,{thread_source:'subagent',agent_path:thread_spawn.agent_path,
      source:{subagent:{thread_spawn}},subagent_history_start_ordinal:inherited.length+1},
      [...inherited,event('thread_settings_applied'),event('task_started'),
        row('response_item',{type:'agent_message',author:'/root',recipient:thread_spawn.agent_path,
          content:[{type:'text',text:'private assignment'}]}),...own])
  }
  worker('dashboard_programmer',event('patch_apply_end',{changes:{'dashboard.js':{type:'update'}}}))
  worker('orchestration_engineer',event('task_complete'))
  worker('qa_tester',event('agent_message',{message:'Checking fixture'}),event('task_failed'))

  const server=createServer([dir],logs,dir,()=>({total:4,source:'Fixture'}))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  async function get(route){
    const response=await fetch('http://127.0.0.1:'+server.address().port+route)
    assert.equal(response.status,200)
    const value=await response.json()
    assert.doesNotMatch(JSON.stringify(value),/private assignment|copied|thread-lead|thread-qa_tester|parent\.js/)
    return value
  }
  let s=await get('/monitor')
  for(let i=0;i<100&&!s.health.ready;i++){await delay(30);s=await get('/monitor')}
  assert.equal(s.health.ready,true)
  assert.equal(s.health.issues,0)
  assert.equal(s.agents.length,4)
  assert.equal(s.seating.occupied,4)
  assert.equal(s.seating.available,0)
  assert.equal(s.requests.length,0)
  assert.equal(s.days.reduce((sum,d)=>sum+d.turns,0),4)
  const lead=s.agents.find(a=>!a.worker)
  assert.equal(lead.office,0)
  for(const [role,office,state] of [
    ['dashboard_programmer',2,'Working'],['orchestration_engineer',2,'Completed'],['qa_tester',7,'Error']
  ]){
    const a=s.agents.find(a=>a.id===hash('thread-'+role))
    assert.equal(a.worker,true)
    assert.equal(a.parent,lead.id)
    assert.equal(a.role,role)
    assert.equal(a.office,office)
    assert.equal(a.state,state)
    assert.equal(a.turnCount,1)
    assert.equal(a.turn.task.toLowerCase(),role.replaceAll('_',' '))
    assert.equal(a.errors,state==='Error'?1:0)
    assert.equal(a.tests,undefined)
    assert.equal(a.usage,undefined)
    assert.deepEqual(a.files.map(f=>f.file),role==='dashboard_programmer'?['dashboard.js']:[])
  }
  assert.equal((await get('/history?kind=turns')).total,4)
  assert.equal((await get('/history?q=Checking')).total,1)
  const settings=project(dir,dir)
  settings.update({...settings.read(),hideText:true},[])
  for(const route of ['/monitor','/data','/history','/history?kind=turns']){
    const hidden=await get(route)
    assert.doesNotMatch(JSON.stringify(hidden),/checking fixture|dashboard[ _]programmer|QA[ _]tester|orchestration[ _]engineer/i)
    if(route==='/monitor')assert.deepEqual(hidden.agents.map(a=>a.office).sort(),[0,2,2,7])
  }
  assert.equal((await get('/history?q=Checking')).total,0)
  settings.update({...settings.read(),hideText:false},[])
  assert.equal((await get('/data')).find(a=>a.office===7).role,'qa_tester')
})
