const test=require('node:test')
const assert=require('node:assert/strict')
const {arrange,configuredCapacity}=require('./seating.cjs')
const {project}=require('./project.cjs')
const {session,summarize}=require('./sessions.cjs')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const defaults=project(process.cwd(),os.tmpdir()).read()

function temporary(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hq-seating-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}
test('each PC reads its own worker limit and adds the lead once',t=>{
  const local=temporary(t),repo=temporary(t)
  const set=(root,text)=>fs.writeFileSync(path.join(root,'config.toml'),text)
  assert.equal(configuredCapacity([local]).total,1)
  set(local,'[agents]\nmax_concurrent_threads_per_session = 30 # workers\n[other]\nmax_threads=17')
  assert.equal(configuredCapacity([local]).total,31)
  set(repo,'agents.max_threads = 44')
  assert.equal(configuredCapacity([local,repo]).total,45)
  set(repo,'[agents]\nenabled = false')
  assert.equal(configuredCapacity([local,repo]).total,1)
})
test('31 seats and 45 seats both reserve one lead and balance ten departments',()=>{
  for(const total of [1,2,9,11,31,45,300]){
    const empty=arrange([],defaults,{total})
    assert.equal(empty.open[0],1)
    assert.equal(empty.open[11],0)
    const workers=empty.open.slice(1,11)
    assert.equal(workers.reduce((n,x)=>n+x),total-1)
    assert.ok(Math.max(...workers)-Math.min(...workers)<=1)
    const agents=[{id:'lead',worker:false},...Array.from({length:total-1},(_,i)=>({id:String(i),worker:true}))]
    const full=arrange(agents,defaults,{total})
    assert.equal(full.total,total)
    assert.equal(full.available,0)
    assert.deepEqual(empty.open,empty.open.map((_,i)=>agents.filter(a=>a.office===i).length))
  }
})
test('roles, named tasks, manual overrides and archived sessions consume the right desks',()=>{
  const worker=(id,role)=>({id,worker:true,role})
  const sub=session({id:'child',source:{subagent:{thread_spawn:{agent_path:'/root/npc_behavior',agent_role:'default'}}}},'.')
  sub.time=Date.now()
  const agents=[{id:'lead'},worker('1','qa_tester'),worker('2','gameplay_programmer'),worker('3','artist'),
    worker('4','story_writer'),worker('5','designer'),{...worker('6','tester'),archived:true},summarize(sub)]
  const layout=arrange(agents,{...defaults,seats:{'4':8,'5':-1}},{total:31})
  assert.deepEqual(agents.map(a=>a.office),[0,7,6,4,8,-1,7,3])
  assert.equal(layout.occupied,6)
  assert.equal(layout.available,25)
  assert.equal(layout.open[7],2)
  assert.equal(layout.total,31)
})
test('saved limits, reverting to automatic placement, and legacy reservations',t=>{
  const dir=temporary(t),pr=project(dir,dir)
  const records=[{id:'a',worker:true,role:'tester'}]
  const legacy=pr.update({...pr.read(),plans:{3:2}},records)
  assert.equal(arrange(records,legacy,{total:31}).auto,false)
  assert.throws(()=>pr.update({...legacy,seatLimit:0},records),/seats/)
  const custom=pr.update({...legacy,autoSeat:true,seatLimit:45},records)
  assert.equal(arrange(records,project(dir,dir).read(),{total:31}).total,45)
  const pinned=pr.update({version:custom.version,agent:'a',office:4},records)
  arrange(records,pinned,{total:31})
  assert.equal(records[0].office,4)
  const reset=pr.update({version:pinned.version,agent:'a',office:null},records)
  const local=pr.update({...reset,seatLimit:null},records)
  assert.equal(arrange(records,local,{total:31}).total,31)
  assert.equal(records[0].office,7)
  assert.equal(local.plans[3],2)
})
