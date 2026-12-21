const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {inflateSync}=require('node:zlib')
const {setTimeout:delay}=require('node:timers/promises')
const {tools,runJob,validateJob,findEditor}=require('./integrations.cjs')
const {orchestrator}=require('./orchestrator.cjs')
const {project}=require('./project.cjs')

function temporary(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hq-tools-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}))
  return root
}
test('local discovery reports capabilities without exposing directories or running tools',()=>{
  const capabilities=tools()
  assert.deepEqual(capabilities.map(t=>t.id),['art','sound','blender','unity','ue5'])
  assert.ok(capabilities.every(t=>typeof t.native==='boolean'&&typeof t.available==='boolean'))
  assert.doesNotMatch(JSON.stringify(capabilities),/[/\\]/)
  assert.equal(findEditor('blender',{HQ_BLENDER:'./editor'}),undefined)
  assert.equal(findEditor('unity',{HQ_UNITY:process.execPath}),process.execPath)
})

test('all local sprite and sound presets produce distinct, usable game assets',async t=>{
  const root=temporary(t),sprites=new Set(),waves=new Set()
  for(const preset of ['gem','coin','heart']){
    const {files}=await runJob(root,{kind:'art',name:'pickup',preset})
    const png=fs.readFileSync(path.join(root,files[0]))
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a')
    assert.equal(png.readUInt32BE(16),128)
    assert.equal(png.readUInt32BE(20),128)
    const pixels=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
    assert.equal(pixels.length,128*513)
    assert.equal(pixels[4],0)
    assert.equal(pixels[64*513+64*4+4],255)
    sprites.add(png.toString('base64'))
  }
  for(const preset of ['jump','pickup','hit']){
    const {files}=await runJob(root,{kind:'sound',preset})
    const wav=fs.readFileSync(path.join(root,files[0]))
    assert.equal(wav.toString('ascii',0,4),'RIFF')
    assert.equal(wav.toString('ascii',8,12),'WAVE')
    assert.equal(wav.readUInt32LE(40),wav.length-44)
    assert.equal(wav.readUInt32LE(24),44100)
    assert.equal(wav.readUInt16LE(34),16)
    assert.equal(wav.readInt16LE(44),0)
    assert.equal(wav.readInt16LE(wav.length-2),0)
    assert.ok(wav.subarray(44).some(n=>n))
    waves.add(wav.toString('base64'))
  }
  assert.equal(sprites.size,3)
  assert.equal(waves.size,3)
  assert.equal(fs.readdirSync(path.join(root,'HQAssets')).length,6)
})

test('the custom designers export the same colors and samples as their previews',async t=>{
  const root=temporary(t),design=require('./asset-design.js')
  for(const shape of ['gem','coin','heart','star','moon','shield']){
    const options={shape,color:'#27bb82',size:256}
    const job=await runJob(root,{kind:'art',preset:'custom',design:options})
    const png=fs.readFileSync(path.join(root,job.files[0]))
    assert.equal(png.readUInt32BE(16),256)
    const pixels=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
    const preview=design.pixels('custom',options)
    const other=design.pixels('custom',{...options,color:'#c34954'})
    assert.notDeepEqual(preview,other)
    for(let y=0;y<32;y++)for(let x=0;x<32;x++)
      assert.equal(pixels.readUInt32BE(y*8*1025+x*8*4+1),preview[y][x])
  }
  const waves=new Set()
  for(const waveform of ['sine','square','triangle','saw','noise']){
    const options={waveform,startHz:600,endHz:120,durationMs:180,attackMs:8,releaseMs:60}
    const job=await runJob(root,{kind:'sound',preset:'custom',design:options})
    const wav=fs.readFileSync(path.join(root,job.files[0]))
    assert.equal(wav.length,44+2*7938)
    const preview=design.samples('custom',options)
    preview.forEach((sample,i)=>assert.equal(wav.readInt16LE(44+i*2),sample))
    waves.add(wav.toString('base64'))
  }
  assert.equal(waves.size,5)
  for(const kind of ['art','blender','sound']){
    assert.throws(()=>validateJob({kind,preset:'custom',design:{size:1e9,durationMs:1e9}}))
  }
})

test('offline Unity and Unreal packs work with and without project descriptors',async t=>{
  const root=temporary(t)
  const blank=await runJob(root,{kind:'ue5'})
  assert.match(blank.summary,/no project descriptor/)
  fs.mkdirSync(path.join(root,'Game','ProjectSettings'),{recursive:true})
  fs.mkdirSync(path.join(root,'Game','Assets'))
  fs.writeFileSync(path.join(root,'Game','ProjectSettings','ProjectVersion.txt'),'m_EditorVersion: 6000.1.0f1\n')
  const unity=await runJob(root,{kind:'unity',input:'Game'})
  assert.match(unity.summary,/6000\.1\.0f1.*offline/)
  assert.equal(unity.files.length,6)
  assert.ok(unity.files.every(f=>f.includes('/Assets/StudioHQ/')&&fs.existsSync(path.join(root,f))))
  assert.deepEqual(fs.readdirSync(path.join(root,'Game','Assets')),[])
  const up=path.join(root,'Test Game.uproject')
  fs.writeFileSync(up,'{"FileVersion":3,"EngineAssociation":"5.6"}')
  const ue5=await runJob(root,{kind:'ue5'})
  assert.match(ue5.summary,/5\.6.*offline/)
  assert.equal(ue5.files.length,7)
  assert.match(fs.readFileSync(path.join(root,ue5.files.at(-1)),'utf8'),/replace_existing = False/)
  fs.writeFileSync(up,'{}')
  await assert.rejects(runJob(root,{kind:'ue5',input:'Test Game.uproject'}),/file version/)
  await assert.rejects(runJob(root,{kind:'unity',native:true}),/Unity project/)
})

test('jobs reject unsafe paths, invalid presets, shell inputs and linked folders',async t=>{
  const root=temporary(t),outside=temporary(t)
  for(const input of ['../outside','..\\escape','C:\\other','/absolute','\\\\host\\share','-x;cmd','NUL','foo:bar','.git/config']){
    assert.throws(()=>validateJob({kind:'unity',input}))
  }
  for(const job of [{kind:'exec'},{kind:'art',name:'..'},{kind:'sound',preset:'unknown'},
    {kind:'blender',input:'hidden.py'},{kind:'ue5',native:'true'}])assert.throws(()=>validateJob(job))
  fs.symlinkSync(outside,path.join(root,'linked'),'junction')
  fs.symlinkSync(outside,path.join(root,'HQAssets'),'junction')
  await assert.rejects(runJob(root,{kind:'ue5',input:'linked/game.uproject'}),/linked/)
  await assert.rejects(runJob(root,{kind:'art'}),/linked/)
  assert.deepEqual(fs.readdirSync(outside),[])
})

test('editor cancellation reports its PID and waits for exit without leaving an output',async t=>{
  const root=temporary(t),controller=new AbortController(),old=process.env.HQ_BLENDER
  process.env.HQ_BLENDER=process.execPath
  t.after(()=>{if(old===undefined)delete process.env.HQ_BLENDER;else process.env.HQ_BLENDER=old})
  let pid
  await assert.rejects(runJob(root,{kind:'blender'},{signal:controller.signal,
    onPid:id=>{pid=id;controller.abort()}}),/cancelled/)
  assert.ok(pid>0)
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
  assert.deepEqual(fs.readdirSync(path.join(root,'HQAssets')),[])
})

test('paused tool queue survives restart, runs without Codex and hides output paths on request',async t=>{
  const root=temporary(t),storage=temporary(t),pr=project(root,storage)
  function start(){
    const q=orchestrator(pr,storage,{slots:0,tickMs:10})
    q.start()
    t.after(()=>q.stop())
    return q
  }
  const before=start()
  before.control({action:'pause'})
  assert.throws(()=>before.control({action:'submit',kind:'art',preset:'custom',design:{shape:'star',size:1e9}}))
  before.control({action:'submit',kind:'art',preset:'custom',design:{shape:'star',size:64,color:'#ff9a70'}})
  before.stop()
  const after=start()
  assert.equal(after.snapshot().paused,true)
  assert.equal(after.snapshot().jobs[0].state,'queued')
  after.control({action:'resume'})
  for(let i=0;i<100&&after.busy();i++)await delay(15)
  const job=after.snapshot().jobs[0]
  assert.equal(job.state,'completed')
  assert.equal(job.tasks[0].attempts,1)
  const png=fs.readFileSync(path.join(root,job.tasks[0].files[0]))
  assert.equal(png.readUInt32BE(16),64)
  assert.deepEqual(after.snapshot(true).jobs[0].tasks[0].files,[])
  assert.equal(after.snapshot(true).jobs[0].tasks[0].evidence,'')
})
