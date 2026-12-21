'use strict'
const drawJobs=(()=>{
  const states={running:'Working',completed:'Completed',blocked:'Error',failed:'Error',retrying:'Waiting',cancelled:'Stopped'}
  const stages={plan:'Plan',develop:'Development',qa:'QA',fix:'Fix',tool:'Tool'}
  const presets={art:['gem','coin','heart','custom'],blender:['gem','coin','heart'],sound:['jump','pickup','hit','custom']}
  const names={development:'Development',art:'Art · PNG',sound:'Sound · WAV',blender:'Blender · GLB',unity:'Unity · asset pack + project check',ue5:'UE5 · asset pack + project check'}
  const title=s=>s.charAt(0).toUpperCase()+s.slice(1).replaceAll('_',' ')
  const chip=state=>node('span',title(state),'state '+(states[state]||''))
  const active=job=>['running','retrying','queued'].includes(job.state)
  const jobName=job=>job.brief||names[job.kind]||'Job'
  let selected,sending=false,problem='',signature=''
  let audio,playing
  const readDesign=kind=>assetDesign.validate(kind,kind==='art'?
    {shape:$('spriteShape').value,size:Number($('spriteSize').value),color:$('spriteColor').value}:
    {waveform:$('waveShape').value,startHz:$('startHz').valueAsNumber,endHz:$('endHz').valueAsNumber,
      durationMs:$('durationMs').valueAsNumber,attackMs:$('attackMs').valueAsNumber,releaseMs:$('releaseMs').valueAsNumber})
  function spritePreview(){
    const grid=assetDesign.pixels('custom',readDesign('art'))
    const ctx=$('spritePreview').getContext('2d'),image=ctx.createImageData(32,32)
    const data=new DataView(image.data.buffer)
    grid.forEach((row,y)=>row.forEach((color,x)=>data.setUint32((y*32+x)*4,color)))
    ctx.putImageData(image,0,0)
  }
  function soundPreview(){
    const canvas=$('wavePreview'),ctx=canvas.getContext('2d')
    ctx.clearRect(0,0,canvas.width,canvas.height)
    let design
    try{design=readDesign('sound')}catch{$('previewSound').disabled=true;return}
    $('previewSound').disabled=false
    const pcm=assetDesign.samples('custom',design)
    ctx.fillStyle='#65e8bc'
    for(let x=0;x<canvas.width;x++){
      let peak=0
      const end=Math.floor((x+1)*pcm.length/canvas.width)
      for(let i=Math.floor(x*pcm.length/canvas.width);i<end;i++)peak=Math.max(peak,Math.abs(pcm[i]))
      const span=Math.max(1,peak*canvas.height/32768)
      ctx.fillRect(x,(canvas.height-span)/2,1,span)
    }
  }
  function stopSound(){
    playing?.stop()
    playing=null
    $('previewSound').textContent='Play preview'
  }
  $('previewSound').onclick=async()=>{
    if(playing)return stopSound()
    try{
      audio??=new AudioContext()
      await audio.resume()
      if(!$('jobDialog').open||$('soundDesign').disabled||playing)return
      const pcm=assetDesign.samples('custom',readDesign('sound'))
      const buffer=audio.createBuffer(1,pcm.length,assetDesign.rate)
      buffer.copyToChannel(Float32Array.from(pcm,value=>value/32768*.25),0)
      const source=audio.createBufferSource()
      source.buffer=buffer
      source.connect(audio.destination)
      source.onended=()=>{
        source.disconnect()
        if(playing===source){playing=null;$('previewSound').textContent='Play preview'}
      }
      playing=source
      source.start()
      $('previewSound').textContent='Stop preview'
    }catch{$('submitError').textContent='Audio preview unavailable. You can still export the WAV.'}
  }
  $('jobDialog').addEventListener('close',stopSound)
  $('artDesign').oninput=spritePreview
  $('soundDesign').oninput=()=>{stopSound();soundPreview()}
  function designer(){
    stopSound()
    const kind=$('jobKind').value,custom=$('jobPreset').value==='custom'
    for(const type of ['art','sound']){
      const group=$(type+'Design')
      group.hidden=group.disabled=!custom||kind!==type
    }
    if(custom&&kind==='art')spritePreview()
    if(custom&&kind==='sound')soundPreview()
  }
  $('jobPreset').onchange=designer

  function fields(){
    const kind=$('jobKind').value,development=kind==='development'
    const tool=snapshot.tools.find(t=>t.id===kind)
    const engine=kind==='unity'||kind==='ue5'
    $('briefField').hidden=!development
    $('jobBrief').disabled=!development
    $('jobBrief').required=development
    $('outputField').hidden=development
    $('jobOutput').disabled=development
    $('inputField').hidden=!engine
    $('jobInput').disabled=!engine
    $('jobInput').placeholder=kind==='unity'?'Relative Unity folder, or auto-detect':'Relative .uproject file, or auto-detect'
    $('nativeField').hidden=!engine
    $('jobNative').disabled=!engine||!tool?.native
    $('jobNative').checked=false
    $('presetField').hidden=!presets[kind]
    $('jobPreset').disabled=!presets[kind]
    $('jobPreset').replaceChildren(...(presets[kind]||[]).map(p=>new Option(title(p),p)))
    designer()
    $('jobHint').textContent=development
      ?'Codex plans the work, assigns specialists and checks the result. Workers can edit this project and use your Codex quota.'
      :tool?.detail||'This tool is unavailable.'
    $('submitError').textContent=''
  }
  function newJob(kind='development'){
    $('jobForm').reset()
    const {folder,dashboard}=snapshot.service
    $('jobProject').textContent='Project · '+settings.name+(folder!==settings.name?' ('+folder+')':'')+
      (dashboard?' · Dashboard source. For game work, select your game in the header first.':'')
    $('jobKind').replaceChildren(new Option('Development · Codex','development'))
    for(const tool of snapshot.tools){
      const option=new Option(names[tool.id]||tool.name,tool.id)
      option.disabled=!tool.available
      $('jobKind').add(option)
    }
    $('jobKind').value=kind
    fields()
    $('runJob').replaceChildren(icon(snapshot.orchestration.paused?'plus':'play'),snapshot.orchestration.paused?'Add to queue':'Run job')
    $('jobDialog').showModal()
    $(kind==='development'?'jobBrief':'jobKind').focus()
  }
  async function send(body){
    if(sending)return
    sending=true
    problem=''
    $('submitError').textContent=''
    $('runJob').disabled=true
    render()
    try{
      const previous=new Set(snapshot.orchestration.jobs.map(j=>j.id))
      const result=await post('/orchestration',body)
      snapshot.orchestration=result
      if(body.action==='submit'){
        selected=result.jobs.find(j=>!previous.has(j.id))?.id
        $('jobDialog').close()
      }
      toast(({submit:'Job added',pause:'Queue paused',resume:'Queue resumed',cancel:'Job cancelled',retry:'Retry queued'})[body.action])
    }catch(error){
      const message=error.name==='TimeoutError'?'No confirmation. Check the queue before retrying.':error.message
      if($('jobDialog').open)$('submitError').textContent=message
      else problem=message
    }finally{
      sending=false
      $('runJob').disabled=false
      render()
      poll()
    }
  }
  $('jobKind').onchange=fields
  $('newJob').onclick=()=>newJob()
  $('queueSwitch').onclick=()=>send({action:snapshot.orchestration.paused?'resume':'pause'})
  $('jobForm').onsubmit=e=>{
    e.preventDefault()
    const kind=$('jobKind').value,body={action:'submit',kind}
    if(kind==='development'){
      body.brief=$('jobBrief').value.trim()
      if(!body.brief){$('submitError').textContent='Enter a development brief.';return}
    }else{
      if($('jobOutput').value)body.name=$('jobOutput').value
      if(presets[kind])body.preset=$('jobPreset').value
      if(body.preset==='custom'){
        try{body.design=readDesign(kind)}catch(error){$('submitError').textContent=error.message;return}
      }
      if(['unity','ue5'].includes(kind)){
        if($('jobInput').value.trim())body.input=$('jobInput').value.trim()
        if(!$('jobNative').disabled&&$('jobNative').checked)body.native=true
      }
    }
    send(body)
  }
  $('confirmCancel').onclick=()=>{
    $('jobCancel').close()
    send({action:'cancel',id:$('jobCancel').dataset.id})
  }
  function taskRow(task,index,tasks){
    const role=task.role==='leadership'?'Lead · Management only':title(task.role).replace(/^Qa\b/,'QA')
    const agent=byId(task.sessionId)
    const who=agent?button(role,()=>inspect(agent.id),'link','agents'):node('strong',role)
    const line=box('step',box('row',who,chip(task.state)))
    if(task.title)line.append(node('p',task.title,'stepTitle'))
    const info=[stages[task.kind]||title(task.kind)]
    if(task.attempts)info.push('Attempt '+task.attempts)
    if(task.started)info.push('Started '+when(task.started))
    const dependencies=task.dependsOn.map(id=>tasks.findIndex(t=>t.id===id)+1).filter(Boolean)
    if(dependencies.length)info.push('Depends on '+dependencies.map(n=>'#'+n).join(', '))
    line.append(node('small',info.join(' · ')))
    if(task.reason)line.append(node('p',task.reason,'danger'))
    if(task.evidence)line.append(node('p',task.evidence,'evidence'))
    for(const file of task.files||[])line.append(box('jobFile',icon('file'),node('code',file)))
    return box('taskStep',node('span',String(index+1),'stepNumber '+(states[task.state]||'')),line)
  }
  function detail(job){
    const host=$('jobDetail')
    if(!job){
      const flow=box('jobFlow')
      for(const [name,symbol] of [['Plan','tree'],['Develop','agents'],['Check','success'],['Fix & recheck','refresh']]){
        flow.append(box('phase',icon(symbol),node('strong',name)))
      }
      host.replaceChildren(box('jobStart',node('h2','Start with a development brief'),
        node('p','Describe a goal and how to check it. The Lead assigns the work to specialists. QA sends failed checks back for fixes.'),flow))
      return
    }
    const actions=box('actions',chip(job.state))
    if(job.state==='blocked')actions.append(button('Retry',()=>send({action:'retry',id:job.id}),'','refresh'))
    if(active(job)||job.state==='blocked')actions.append(button('Cancel job',()=>{
      $('jobCancel').dataset.id=job.id
      $('jobCancel').showModal()
    },'deny'))
    const done=job.tasks.filter(t=>t.state==='completed').length
    const top=box('jobOverview',box('row',node('h2',names[job.kind]||'Job'),actions),
      node('small','Created '+when(job.created)+' · '+done+' of '+job.tasks.length+' tasks completed'))
    if(job.brief||settings.hideText)top.append(node('p',job.brief||'Brief hidden by privacy setting.','jobBrief'))
    if(job.reason)top.append(node('p',job.reason,'danger'))
    host.replaceChildren(top,...job.tasks.map(taskRow))
  }
  function render(){
    const queue=snapshot.orchestration
    if(!queue)return
    const jobs=queue.jobs,paused=queue.paused
    const live=jobs.filter(active).reverse()
    const job=jobs.find(j=>j.id===selected)||live[0]||jobs[0]
    const state=!connected?'Offline':queue.error?'Unavailable':paused?'Paused':live.length?'Active':'Idle'
    const key=JSON.stringify([queue,snapshot.tools,snapshot.service,settings.version,job?.id,state,problem,sending,
      job?.tasks.map(t=>!!byId(t.sessionId))])
    if(key===signature)return
    signature=key
    const service=snapshot.service
    $('jobService').textContent=[settings.name,!connected?'Offline':service.supervised?'Supervised · auto-restart on':'Manual server',
      'Node '+service.node,service.codex?'Codex CLI found':'Codex CLI missing',service.git?'Git found':'Git missing'].join('  ·  ')
    const focus=document.activeElement?.dataset.jobFocus
    const disabled=sending||!connected
    $('queueState').textContent=state
    $('queueState').className='state '+(state==='Active'?'Working':state==='Paused'?'Waiting':!connected||queue.error?'Error':'')
    $('queueSwitch').replaceChildren(icon(paused?'play':'pause'),paused?'Resume queue':'Pause queue')
    $('jobError').textContent=problem||queue.error||''
    $('jobError').hidden=!$('jobError').textContent
    $('jobCount').textContent=jobs.length+' total'
    $('jobCapacity').textContent=live.length+' active or queued · '+queue.slots+' worker slots'
    const list=live.concat(jobs.filter(j=>!active(j)).sort((a,b)=>b.updated-a.updated))
    $('jobList').replaceChildren(...list.map(item=>{
      const entry=button('',()=>{selected=item.id;render()},'jobEntry')
      entry.append(node('strong',jobName(item)),box('row',chip(item.state),node('small',when(item.created))))
      entry.setAttribute('aria-pressed',item===job)
      entry.dataset.jobFocus=item.id
      return entry
    }))
    if(!list.length)$('jobList').append(empty('No jobs in this project yet.'))
    detail(job)
    $('toolList').replaceChildren(...snapshot.tools.map(tool=>{
      const entry=box('jobTool',box('who',node('strong',tool.name),node('span',tool.detail)))
      if(tool.available){
        const use=button('Use',()=>newJob(tool.id),'','plus')
        use.setAttribute('aria-label','Use '+tool.name)
        entry.append(use)
      }
      else entry.append(node('small','Unavailable','Waiting'))
      return entry
    }))
    for(const b of document.querySelectorAll('#jobDetail button, #jobTools button, #queueSwitch, #newJob')){
      b.disabled=disabled
      if(!b.dataset.jobFocus)b.dataset.jobFocus=b.id||b.parentNode.textContent+b.textContent
    }
    if(focus)[...$('jobs').querySelectorAll('button')].find(b=>b.dataset.jobFocus===focus)?.focus({preventScroll:true})
  }
  return render
})()
