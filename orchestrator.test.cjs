const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {setTimeout:delay}=require('node:timers/promises')
const {orchestrator}=require('./orchestrator.cjs')
const {findCodex}=require('./worker.cjs')

const pass={status:'pass',evidence:'Checked fixture output'}
const fail={status:'fail',evidence:'Fixture output needs repair'}
const assignment=(file='src/main.js',dependsOn=[])=>({title:'Implement '+file,role:'programming',files:[file],dependsOn})
const simple=async t=>t.kind==='plan'?{tasks:[assignment()]}:pass
const submit={action:'submit',brief:'Implement private fixture'}
async function until(check){
  for(let i=0;i<250;i++){
    if(check())return
    await delay(10)
  }
  assert.fail('Condition not reached before timeout')
}
function fixture(test){
  const storage=fs.mkdtempSync(path.join(os.tmpdir(),'hq-queue-'))
  const dir=path.join(storage,'project')
  fs.mkdirSync(dir)
  const queues=[]
  function create(run=simple,options={}){
    const queue=orchestrator({dir,id:'fixture'},storage,{slots:2,tickMs:5,backoffMs:5,run,...options})
    queues.push(queue)
    return queue
  }
  test.after(async()=>{
    for(const queue of queues)queue.stop()
    await delay(10)
    fs.rmSync(storage,{recursive:true,force:true})
  })
  return {create,storage,dir,file:path.join(storage,'fixture','orchestration.json')}
}
const job=q=>q.snapshot().jobs[0]
const aborted=signal=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve(pass),{once:true}))

test('scheduler starts inert, serializes ownership and restores paused submissions without disclosing prompts',async t=>{
  const {create,storage}=fixture(t)
  const first=create(),second=create(async (task,{onSession})=>{
    onSession('a'.repeat(64))
    return simple(task)
  })
  assert.deepEqual(fs.readdirSync(storage),['project'])
  first.start()
  second.start()
  assert.throws(()=>second.control(submit),/owns this queue/)
  first.control({action:'pause'})
  first.control(submit)
  first.stop()
  await until(()=>second.snapshot().paused)
  assert.equal(job(second).state,'queued')
  second.control({action:'resume'})
  await until(()=>!second.busy())
  assert.equal(job(second).state,'completed')
  const hidden=second.snapshot(true)
  assert.equal(hidden.jobs[0].tasks[1].sessionId,'a'.repeat(64))
  assert.doesNotMatch(JSON.stringify(hidden),/private fixture|main\.js|Checked fixture/)
  assert.equal(fs.readdirSync(storage).includes('orchestration.json'),false)
})

test('dispatches up to 29 workers, queues conflicts and waits for dependencies before combined QA',async t=>{
  const {create}=fixture(t)
  const tasks=Array.from({length:31},(_,i)=>assignment('src/'+i+'.js'))
  tasks.push(assignment('SRC'),assignment('README.md',[31]))
  let peak=0,current=0,completed=0,overlap=false,dependency=false
  const q=create(async task=>{
    if(task.kind==='plan')return {tasks}
    if(task.kind==='qa')return completed===tasks.length?pass:fail
    if(task.title==='Implement SRC'&&current)overlap=true
    if(task.title==='Implement README.md')dependency=completed===32
    peak=Math.max(peak,++current)
    await delay(30)
    current--;completed++
    return pass
  },{slots:undefined,capacity:Promise.resolve({total:200})})
  q.start();q.control(submit)
  await until(()=>!q.busy())
  assert.equal(q.snapshot().slots,29)
  assert.equal(peak,29)
  assert.equal(overlap,false)
  assert.ok(dependency)
  assert.equal(job(q).state,'completed')
})

test('failed QA dispatches repairs and retests, bounded at two repair cycles',async t=>{
  const {create}=fixture(t)
  let repaired=false
  const q=create(async task=>task.kind==='qa'&&!repaired?fail:simple(task))
  q.start();q.control(submit)
  await until(()=>!q.busy())
  assert.equal(job(q).state,'blocked')
  assert.deepEqual(job(q).tasks.map(t=>t.kind),['plan','develop','qa','fix','qa','fix','qa'])
  repaired=true
  q.control({action:'retry',id:job(q).id})
  await until(()=>!q.busy())
  assert.equal(job(q).state,'completed')
  assert.equal(job(q).tasks[1].attempts,1)
})

test('worker timeout retries are bounded and cancel holds running ownership until exit',async t=>{
  const {create}=fixture(t)
  let attempts=0
  const q=create(async (task,{signal})=>{
    attempts++
    return aborted(signal)
  },{timeoutMs:20})
  q.start();q.control(submit)
  await until(()=>!q.busy())
  assert.equal(attempts,3)
  assert.equal(job(q).state,'blocked')
  assert.match(job(q).reason,/timed out/)
  q.control({action:'retry',id:job(q).id})
  await until(()=>attempts===4)
  q.control({action:'cancel',id:job(q).id})
  await until(()=>!q.busy())
  assert.equal(job(q).state,'cancelled')
  assert.throws(()=>q.control({action:'retry',id:job(q).id}))
})

test('abrupt restart waits for a surviving child, then retries only unfinished work',async t=>{
  const {create,file}=fixture(t)
  const q=create()
  q.start();q.control(submit);q.stop()
  const state=JSON.parse(fs.readFileSync(file))
  const staged=state.jobs[0]
  staged.state='running'
  Object.assign(staged.tasks[0],{state:'running',pid:process.pid,attempts:1,started:Date.now()})
  fs.writeFileSync(file,JSON.stringify(state))
  const waiting=create()
  waiting.start()
  await until(()=>waiting.snapshot().error.includes('previous server'))
  assert.equal(job(waiting).tasks[0].attempts,1)
  waiting.stop()
  staged.tasks[0].pid=0
  fs.writeFileSync(file,JSON.stringify(state))
  const resumed=create()
  resumed.start()
  await until(()=>!resumed.busy())
  assert.equal(job(resumed).state,'completed')
  assert.equal(job(resumed).tasks[0].attempts,2)
})

test('managed shutdown preserves progress and never repeats completed work',async t=>{
  const {create}=fixture(t)
  const original=create((task,{signal})=>task.kind==='develop'?aborted(signal):simple(task))
  original.start();original.control(submit)
  await until(()=>job(original).tasks[1]?.state==='running')
  original.stop()
  const resumed=create()
  resumed.start()
  await until(()=>resumed.snapshot().jobs[0]?.state==='completed')
  assert.deepEqual(job(resumed).tasks.map(t=>t.attempts),[1,2,1])
})

test('unsafe assignments, invalid graphs, missing evidence and missing CLI capacity fail closed',async t=>{
  const {create,dir}=fixture(t)
  for(const invalid of [assignment('../file'),assignment('C:\\outside'),assignment('.git/config'),
    assignment('self',[0]),{...assignment(),role:'leadership'}]){
    const q=create(async()=>({tasks:[invalid]}))
    q.start();q.control(submit)
    await until(()=>!q.busy())
    assert.equal(job(q).state,'blocked')
    assert.equal(job(q).tasks.length,1)
    q.stop()
  }
  const noEvidence=create(async task=>task.kind==='plan'?simple(task):{status:'pass'})
  noEvidence.start();noEvidence.control(submit)
  await until(()=>!noEvidence.busy())
  assert.equal(job(noEvidence).state,'blocked')
  noEvidence.stop()
  const disabled=create(simple,{slots:0})
  disabled.start();disabled.control(submit)
  await until(()=>!disabled.busy())
  assert.match(job(disabled).reason,/No available Codex workers/)
  assert.equal(findCodex(dir,dir),undefined)
  assert.throws(()=>disabled.control({action:'submit',kind:'shell',brief:'arbitrary command'}))
  assert.throws(()=>disabled.control({...submit,command:'arbitrary command'}))
  assert.throws(()=>disabled.control({action:'submit',kind:'sound',native:true}))
})

test('separate projects share one Lead planning slot and the worker budget',async t=>{
  const fixtures=[fixture(t),fixture(t)]
  let planning=0,planningPeak=0,workers=0,peak=0
  let release
  const barrier=new Promise(resolve=>{release=resolve})
  async function run(task){
    if(task.kind==='plan'){
      planningPeak=Math.max(planningPeak,++planning)
      await delay(20)
      planning--
      return {tasks:Array.from({length:17},(_,i)=>assignment(i+'.js'))}
    }
    if(task.kind==='develop'){
      peak=Math.max(peak,++workers)
      await barrier
      workers--
    }
    return pass
  }
  const queues=fixtures.map(({create})=>create(run,{slots:29}))
  for(const q of queues){q.start();q.control(submit)}
  try{
    await until(()=>peak>=29)
    assert.equal(peak,29)
    assert.equal(planningPeak,1)
    assert.ok(queues.every(q=>job(q).tasks.some(t=>t.kind==='develop'&&t.state==='running')))
  }finally{release()}
  await until(()=>queues.every(q=>!q.busy()))
  assert.ok(queues.every(q=>job(q).state==='completed'))
})

test('corrupt persisted state is preserved without dispatch',t=>{
  const {create,file}=fixture(t)
  fs.mkdirSync(path.dirname(file))
  fs.writeFileSync(file,'bad data')
  const q=create()
  q.start()
  assert.match(q.snapshot().error,/storage/)
  assert.throws(()=>q.control(submit))
  assert.equal(fs.readFileSync(file,'utf8'),'bad data')
})

test('recovery rejects malformed attempts, state and forward dependencies without launching work',t=>{
  const {create,file}=fixture(t)
  const original=create()
  original.start();original.control(submit);original.stop()
  const text=fs.readFileSync(file,'utf8')
  for(const patch of [{attempts:null},{attempts:99},{state:'unknown'},{dependsOn:['missing']}]){
    const saved=JSON.parse(text)
    Object.assign(saved.jobs[0].tasks[0],patch)
    const invalid=JSON.stringify(saved)
    fs.writeFileSync(file,invalid)
    const q=create()
    q.start()
    assert.match(q.snapshot().error,/storage/)
    assert.equal(fs.readFileSync(file,'utf8'),invalid)
    q.stop()
  }
})

test('a stale owner releases on cold restart and large briefs are preserved in full for workers',async t=>{
  const {create,file}=fixture(t)
  const brief='x'.repeat(32000)
  const first=create()
  first.start()
  assert.throws(()=>first.control({...submit,brief:brief+'x'}))
  first.control({...submit,brief})
  first.stop()
  const old=require('node:child_process').spawnSync(process.execPath,['--version'],{windowsHide:true})
  fs.writeFileSync(path.join(path.dirname(file),'scheduler.lock'),old.pid+'-'+require('node:crypto').randomUUID())
  let received
  const q=create(async(task,context)=>{received=context.job.brief;return simple(task)})
  q.start()
  await until(()=>!q.busy())
  assert.equal(job(q).state,'completed')
  assert.equal(received,brief)
})

test('a blocked assignment cannot be masked by another successful worker',async t=>{
  const {create}=fixture(t)
  let qa=0
  const q=create(async task=>{
    if(task.kind==='plan')return {tasks:[assignment('one'),assignment('two')]}
    if(task.files.includes('one'))return {status:'blocked',evidence:'Unavailable tool'}
    if(task.kind==='qa')qa++
    await delay(10)
    return pass
  })
  q.start();q.control(submit)
  await until(()=>!q.busy())
  assert.equal(job(q).state,'blocked')
  assert.equal(qa,0)
})

test('QA repair cannot follow a replaced directory through a junction or symlink',async t=>{
  const {create,storage,dir}=fixture(t)
  let fixes=0
  const target=path.join(storage,'outside')
  fs.mkdirSync(target)
  const q=create(async task=>{
    if(task.kind==='qa'){
      fs.symlinkSync(target,path.join(dir,'src'),process.platform==='win32'?'junction':'dir')
      return fail
    }
    if(task.kind==='fix')fixes++
    return simple(task)
  })
  q.start();q.control(submit)
  await until(()=>!q.busy())
  assert.equal(job(q).state,'blocked')
  assert.match(job(q).reason,/ownership/)
  assert.equal(fixes,0)
})

test('native engine validation locks the project against writers in separately registered subfolders',async t=>{
  const {create,storage,dir}=fixture(t)
  const nested=path.join(dir,'Game')
  fs.mkdirSync(nested)
  const tools=require('./integrations.cjs')
  let release,running=false,overlapped=false
  t.mock.method(os,'freemem',()=>8*1024**3)
  t.mock.method(tools,'runJob',async()=>{
    running=true
    await new Promise(resolve=>{release=resolve})
    running=false
    return {summary:'Checked editor',files:[]}
  })
  const parent=create()
  const child=orchestrator({dir:nested,id:'nested'},storage,{tickMs:5,slots:1,run:async task=>{
    if(task.kind==='develop'&&running)overlapped=true
    return simple(task)
  }})
  parent.start()
  parent.control({action:'submit',kind:'unity',native:true,input:'Game'})
  try{
    await until(()=>running)
    child.start()
    child.control(submit)
    await until(()=>job(child).tasks.length>1)
    assert.equal(job(child).tasks[1].state,'queued')
    release()
    await until(()=>!child.busy())
    assert.equal(job(child).state,'completed')
    assert.equal(overlapped,false)
  }finally{release?.();child.stop()}
})
