const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const execFile=require('node:util').promisify(require('node:child_process').execFile)
const {createApp}=require('./server.cjs')
const {orchestrator}=require('./orchestrator.cjs')

// Optional Chromium test. Browser profile, workspace, queue and logs are isolated.
// Zero Codex slots guarantee that no development task can contact a model.
async function checkForm(width){
  const el=id=>document.getElementById(id)
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  async function wait(check,message){
    for(let i=0;i<250;i++){
      if(check())return
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    throw Error(message)
  }
  function change(id,value){
    const input=el(id)
    input.value=value
    input.dispatchEvent(new Event('input',{bubbles:true}))
    input.dispatchEvent(new Event('change',{bubbles:true}))
  }
  function fits(id){
    const container=el(id)
    check(container.scrollWidth<=container.clientWidth+1,id+' overflows at '+innerWidth)
  }
  function reachable(id){
    const target=el(id)
    target.scrollIntoView({block:'center',behavior:'instant'})
    const rect=target.getBoundingClientRect()
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)
    check(!target.disabled&&rect.width>0&&rect.left>=0&&rect.right<=innerWidth&&target.contains(hit),
      id+' is unreachable at '+innerWidth)
  }
  function preview(id){
    const c=el(id)
    check(c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v!==0),id+' empty')
  }
  async function submit(){
    check(el('jobForm').checkValidity(),'Invalid visible fields')
    fits('jobDialog')
    reachable('runJob')
    el('runJob').click()
    await wait(()=>!el('jobDialog').open||el('submitError').textContent,'Job form did not submit')
    check(!el('jobDialog').open,el('jobKind').value+' '+el('submitError').textContent)
  }
  try{
    await wait(()=>el('toolList').querySelector('button'),'Jobs did not load')
    check(width===innerWidth,'Unexpected viewport '+innerWidth)
    fits('jobs')
    reachable('newJob')
    el('newJob').click()
    check(!el('jobForm').checkValidity(),'Missing brief allowed')
    change('jobKind','ue5')
    check(!el('inputField').hidden&&el('presetField').hidden,'Engine fields')
    change('jobKind','sound')
    change('jobPreset','custom')
    change('jobOutput','bad name')
    change('durationMs','')
    check(!el('jobForm').checkValidity(),'Missing duration allowed')
    change('jobKind','development')
    change('jobBrief','Fixture only')
    check(el('jobForm').checkValidity()&&el('soundDesign').disabled,'Hidden design blocked development')
    change('jobKind','art')
    change('jobPreset','custom')
    change('jobOutput','first_sprite')
    change('spriteShape','shield')
    change('spriteSize','256')
    change('spriteColor','#12bb55')
    for(const id of ['spriteColor','spriteSize','spriteShape'])reachable(id)
    preview('spritePreview')
    await submit()
    await wait(()=>el('jobDetail').textContent.includes('shield.png'),'Sprite result missing')
    el('newJob').click()
    change('jobKind','sound')
    change('jobPreset','custom')
    change('waveShape','triangle')
    change('durationMs','250')
    for(const id of ['waveShape','durationMs','startHz','endHz','attackMs','releaseMs','previewSound'])reachable(id)
    preview('wavePreview')
    check(!el('previewSound').disabled,'Sound preview disabled')
    await submit()
    await wait(()=>el('jobDetail').textContent.includes('triangle.wav'),'Sound result missing')
    check(el('jobList').querySelectorAll('.jobEntry').length===2,'Completed job list missing')
    check(el('jobDetail').textContent.includes('1 of 1 tasks completed'),'Completion status missing')
    for(const id of ['jobs','jobList','jobDetail'])fits(id)
    check(document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,'Page horizontal overflow')
    reachable('queueSwitch')
    parent.document.documentElement.dataset.result='passed'
  }catch(error){parent.document.documentElement.dataset.result=encodeURIComponent(error.message)}
}

for(const [width,height] of [[390,844],[1440,960]])
test('Jobs designer previews, switches kinds, validates visible controls and submits real assets at '+width+'px',
  {skip:!process.env.HQ_TEST_BROWSER},async t=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-ui-'))
    t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5}))
    const dir=path.join(root,'workspace'),logs=path.join(root,'logs'),storage=path.join(root,'state')
    fs.mkdirSync(dir);fs.mkdirSync(logs)
    const app=createApp([dir],logs,storage,()=>Promise.resolve({total:1}),undefined,{
      scheduler:(pr,storage)=>orchestrator(pr,storage,{slots:0})
    })
    const page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8')
      .replace('</body>','<script defer src="/check-form.js"></script></body>')
    const server=http.createServer(function(req,res){
      // Chromium may clamp a native window to its minimum desktop size.
      if(req.url==='/viewport'){
        res.setHeader('Content-Type','text/html')
        return res.end('<!doctype html><iframe src="/#jobs" width="'+width+'" height="'+height+'"></iframe>')
      }
      if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end(page)}
      if(req.url==='/check-form.js'){
        res.setHeader('Content-Type','text/javascript')
        return res.end('('+checkForm.toString()+')('+width+')')
      }
      return app.handle.call(this,req,res)
    })
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    app.start()
    t.after(()=>{app.stop();server.close()})
    const {stdout}=await execFile(process.env.HQ_TEST_BROWSER,[
      '--headless','--window-size=1650,1190','--disable-gpu','--disable-background-networking','--no-first-run','--mute-audio',
      '--user-data-dir='+path.join(root,'browser'),'--dump-dom','--virtual-time-budget=18000',
      'http://127.0.0.1:'+server.address().port+'/viewport'
    ],{windowsHide:true,timeout:35000,maxBuffer:4*1024*1024})
    assert.equal(decodeURIComponent(stdout.match(/data-result="([^"]+)"/)?.[1]||'Browser fixture did not finish'),'passed')
    const assets=path.join(dir,'HQAssets')
    const files=fs.readdirSync(assets,{recursive:true}).filter(file=>file.endsWith('.png')||file.endsWith('.wav'))
    assert.equal(files.length,2)
    const png=fs.readFileSync(path.join(assets,files.find(f=>f.endsWith('shield.png'))))
    assert.ok(files.some(file=>file.startsWith('first_sprite-')))
    const wav=fs.readFileSync(path.join(assets,files.find(f=>f.endsWith('triangle.wav'))))
    assert.equal(png.readUInt32BE(16),256)
    assert.equal(wav.length,44+2*11025)
  })
