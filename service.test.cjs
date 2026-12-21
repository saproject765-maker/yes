const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const {watch,status,stopService,addProject,shortcut}=require('./service.cjs')

function temporary(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Studio HQ service '))
  t.after(async()=>{
    await stopService(dir)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  return dir
}
test('project registration validates, preserves and deduplicates trusted directories',t=>{
  const base=temporary(t),one=path.join(base,'Game one'),two=path.join(base,'Game two')
  fs.mkdirSync(one)
  fs.mkdirSync(two)
  const file=path.join(base,'projects.json')
  assert.throws(()=>addProject('relative',base))
  assert.throws(()=>addProject(path.join(base,'missing'),base))
  fs.writeFileSync(file,JSON.stringify([one]))
  assert.equal(addProject(two,base),true)
  assert.equal(addProject(two+path.sep,base),false)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),[one,two])
  fs.writeFileSync(file,'broken JSON')
  assert.throws(()=>addProject(one,base))
  assert.equal(fs.readFileSync(file,'utf8'),'broken JSON')
})

test('supervisor enforces one owner, backs off on crash, bounds logs and disconnects cleanly',async t=>{
  const dir=temporary(t),log=path.join(dir,'service.log')
  fs.writeFileSync(log,'x'.repeat(66000))
  fs.writeFileSync(path.join(dir,'server.cjs'),`
    const fs=require('node:fs')
    if(process.env.HQ_PORT!=='43821'||process.env.STUDIO_HQ_SUPERVISED!=='1')process.exit(2)
    fs.appendFileSync('starts',Date.now()+'\\n')
    if(fs.readFileSync('starts','utf8').trim().split('\\n').length===1)process.exit(1)
    process.once('disconnect',()=>fs.writeFileSync('clean','closed'))
    process.send('ready')
  `)
  const options={pollMs:10,backoffMs:100}
  assert.equal(watch(dir,dir,options),true)
  assert.equal(watch(dir,dir,options),false)
  for(let i=0;i<150&&status(dir)?.state!=='Running';i++)await delay(20)
  assert.equal(status(dir)?.state,'Running')
  const starts=fs.readFileSync(path.join(dir,'starts'),'utf8').trim().split('\n').map(Number)
  assert.equal(starts.length,2)
  assert.ok(starts[1]-starts[0]>=100)
  assert.ok(fs.statSync(log).size<65536)
  assert.match(fs.readFileSync(log,'utf8'),/Retrying in 100 ms/)
  await stopService(dir)
  assert.equal(status(dir),undefined)
  assert.equal(fs.readFileSync(path.join(dir,'clean'),'utf8'),'closed')
  assert.equal(fs.existsSync(path.join(dir,'scheduler.lock')),false)
})

test('Windows login shortcut can be created and removed in an isolated folder',{skip:process.platform!=='win32'},t=>{
  const dir=temporary(t),file=path.join(dir,'Studio HQ.lnk')
  assert.match(shortcut('install',dir),/installed/)
  assert.ok(fs.statSync(file).size)
  assert.match(shortcut('status',dir),/installed/)
  assert.match(shortcut('uninstall',dir),/absent/)
  assert.equal(fs.existsSync(file),false)
})
