const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process')
const {sprite,sound}=require('./game-assets.cjs')
const {validate}=require('./asset-design.js')
const models=['gem','coin','heart'],effects=['jump','pickup','hit']
const programs={
  blender:['HQ_BLENDER','blender'],
  unity:['HQ_UNITY','Unity'],
  ue5:['HQ_UE5','UnrealEditor-Cmd']
}
const names={art:'PNG sprite',sound:'WAV sound effect',blender:'Blender GLB',unity:'Unity',ue5:'Unreal Engine 5'}

function executable(file){
  if(!file||!path.isAbsolute(file)||(process.platform==='win32'&&!/\.exe$/i.test(file)))return
  try{
    fs.accessSync(file,fs.constants.X_OK)
    if(fs.statSync(file).isFile())return file
  }catch{}
}
function findEditor(kind,env=process.env){
  const [key,base]=programs[kind]
  if(env[key])return executable(env[key])
  const windows=process.platform==='win32',file=base+(windows?'.exe':'')
  const candidates=[]
  function versions(dir,prefix,...suffix){
    try{
      for(const version of fs.readdirSync(dir).filter(v=>prefix.test(v))
        .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))){
        candidates.push(path.join(dir,version,...suffix,file))
      }
    }catch{}
  }
  if(windows){
    const root=env.ProgramFiles||'C:\\Program Files'
    if(kind==='blender'){
      versions(path.join(root,'Blender Foundation'),/^Blender \d/)
      if(env.LOCALAPPDATA)versions(path.join(env.LOCALAPPDATA,'StudioHQ','tools'),/^blender-\d/)
    }
    if(kind==='unity')versions(path.join(root,'Unity','Hub','Editor'),/^\d/,'Editor')
    if(kind==='ue5')versions(path.join(root,'Epic Games'),/^UE_5\./,'Engine','Binaries','Win64')
  }else if(process.platform==='darwin'){
    if(kind==='blender')candidates.push('/Applications/Blender.app/Contents/MacOS/Blender')
    if(kind==='unity')versions('/Applications/Unity/Hub/Editor',/^\d/,'Unity.app','Contents','MacOS')
    if(kind==='ue5')versions('/Users/Shared/Epic Games',/^UE_5\./,'Engine','Binaries','Mac')
  }else if(kind==='unity')versions(path.join(os.homedir(),'Unity','Hub','Editor'),/^\d/,'Editor')
  for(const dir of (env.PATH||'').split(path.delimiter))if(path.isAbsolute(dir))candidates.push(path.join(dir,file))
  return candidates.find(executable)
}
let catalog,expires=0
function tools(){
  if(catalog&&Date.now()<expires)return catalog
  catalog=Object.entries(names).map(([id,name])=>{
    const native=!!programs[id]&&!!findEditor(id)
    const detail=id==='art'?'Offline · transparent PNG, 32–512 px':id==='sound'?'Offline · 44.1 kHz PCM':
      id==='blender'?(native?'Headless model export':'Set HQ_BLENDER to blender.exe'):
      'Asset pack + project check · '+(native?'editor detected':'offline only, set '+programs[id][0])
    return {id,name,available:id!=='blender'||native,native,detail}
  })
  expires=Date.now()+30000
  return catalog
}

function validateJob(job){
  if(!job||typeof job.kind!=='string'||!Object.hasOwn(names,job.kind))throw Error('Unknown integration.')
  const {kind,name,preset,input,native}=job,out={kind}
  if(name!=null&&name!==''){
    if(typeof name!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(name))throw Error('Use 1–64 letters, digits, underscores or hyphens for the asset name.')
    out.name=name
  }
  if(native!=null&&typeof native!=='boolean')throw Error('Native mode must be a boolean.')
  if(kind==='unity'||kind==='ue5'){
    if(preset)throw Error('Engine jobs do not take a preset.')
    if(native)out.native=true
    if(input!=null&&input!==''&&input!=='.'){
      if(typeof input!=='string'||input.length>240||input.split(/[\\/]/).some(part=>
        !/^[\p{L}\p{N}_. -]+$/u.test(part)||/[. ]$/.test(part)||/^\.(git|codex|studio-hq|env(\..*)?)$/i.test(part)||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)))
        throw Error('Choose a relative path within this project.')
      out.input=input.replaceAll('\\','/')
    }
  }else{
    if(input||native)throw Error('Only engine jobs accept a project path or native mode.')
    const choices=kind==='sound'?effects:models
    out.preset=preset||choices[0]
    if(out.preset==='custom')out.design=validate(kind,job.design)
    else if(!choices.includes(out.preset))throw Error('Unknown asset preset.')
  }
  return out
}

// Traverse one component at a time so a symlink or Windows junction cannot
// redirect a descriptor read or output directory outside the selected project.
function checked(root,relative,optional=false){
  let current=root
  for(const part of relative.split('/')){
    current=path.join(current,part)
    const stat=fs.lstatSync(current,{throwIfNoEntry:false})
    if(!stat&&optional)return
    if(!stat||stat.isSymbolicLink()||(!stat.isDirectory()&&!stat.isFile()))
      throw Error('Project entry is missing, linked or unsupported.')
  }
  return current
}
function readSmall(file,json=false){
  const stat=fs.statSync(file)
  if(!stat.isFile()||stat.size>1024*1024)throw Error('Expected a project descriptor under 1 MB.')
  const text=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')
  if(!json)return text
  try{return JSON.parse(text)}catch{throw Error('Invalid project JSON.')}
}
function inspectProject(root,job){
  const dir=job.input?checked(root,job.input):root
  if(job.kind==='unity'){
    const version=checked(dir,'ProjectSettings/ProjectVersion.txt',true)
    if(!version&&!job.input&&!job.native)return
    if(!version||!fs.statSync(checked(dir,'Assets')).isDirectory())throw Error('Expected a Unity project with Assets and ProjectSettings.')
    const editor=readSmall(version).match(/^m_EditorVersion:\s*([\w.-]{1,40})\s*$/m)?.[1]
    if(!editor)throw Error('Missing Unity editor version.')
    const manifest=checked(dir,'Packages/manifest.json',true)
    if(manifest&&!readSmall(manifest,true)?.dependencies)throw Error('Invalid Unity package manifest.')
    return {target:dir,editor}
  }
  let file=dir
  if(fs.statSync(dir).isDirectory()){
    const listing=fs.opendirSync(dir)
    let entry,found,count=0
    try{
      while((entry=listing.readSync())){
        if(++count>1024)throw Error('Specify the .uproject file for this large directory.')
        if(!/\.uproject$/i.test(entry.name)||!entry.isFile())continue
        if(found)throw Error('Multiple Unreal projects found. Specify one .uproject file.')
        found=entry.name
      }
    }finally{listing.closeSync()}
    if(!found&&!job.input&&!job.native)return
    if(!found)throw Error('Expected an Unreal .uproject file.')
    file=checked(dir,validateJob({kind:'ue5',input:found}).input)
  }
  if(!/\.uproject$/i.test(file))throw Error('Choose a .uproject file.')
  const descriptor=readSmall(file,true)
  if(!Number.isInteger(descriptor?.FileVersion)||descriptor.FileVersion<1)throw Error('Invalid Unreal project file version.')
  const editor=String(descriptor.EngineAssociation||'custom')
  if(/^\d+\./.test(editor)&&!editor.startsWith('5.'))throw Error('Expected an Unreal Engine 5 project.')
  return {target:file,editor:/^5\.[\d.]+$/.test(editor)?editor:'custom'}
}

function runEditor(exe,args,cwd,{signal,onPid},timeout){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const keep=/^(path|pathext|home|userprofile|homedrive|homepath|username|userdomain|appdata|localappdata|programdata|systemroot|windir|temp|tmp|tmpdir|comspec|programfiles(\(x86\))?|programw6432|processor_architecture|lang|lc_all|display|xdg_runtime_dir)$/i
    const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>keep.test(name)))
    const child=spawn(exe,args,{cwd,windowsHide:true,shell:false,stdio:'ignore',env})
    let failure,kill
    function stop(reason){
      if(kill)return
      failure=Error(reason)
      child.kill()
      kill=setTimeout(()=>child.kill('SIGKILL'),5000)
      kill.unref()
    }
    const timer=setTimeout(()=>stop('Editor time limit exceeded.'),timeout)
    const abort=()=>stop('Editor job cancelled.')
    signal?.addEventListener('abort',abort,{once:true})
    child.on('error',()=>{failure=Error('Could not start the configured editor.')})
    child.once('close',code=>{
      clearTimeout(timer);clearTimeout(kill)
      signal?.removeEventListener('abort',abort)
      if(failure||code!==0)reject(failure||Error('Editor failed. Check its installation, license and project logs.'))
      else resolve()
    })
    if(child.pid)try{onPid?.(child.pid)}catch{stop('Could not register the editor process.')}
  })
}

function pack(kind,write){
  const prefix=kind==='unity'?'Assets/StudioHQ/':''
  for(const preset of models)write(prefix+preset+'.png',sprite(preset))
  for(const preset of effects)write(prefix+preset+'.wav',sound(preset))
  if(kind==='ue5')write('import_assets.py',[
    '# Run with Unreal Editor Python scripting enabled.',
    'import pathlib, unreal',
    'tasks = []',
    'for name in '+JSON.stringify([...models.map(m=>m+'.png'),...effects.map(s=>s+'.wav')])+':',
    '    task = unreal.AssetImportTask()',
    '    task.filename = str(pathlib.Path(__file__).with_name(name))',
    '    task.destination_path = "/Game/StudioHQ"',
    '    task.replace_existing = False',
    '    task.automated = True',
    '    task.save = True',
    '    tasks.append(task)',
    'unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)',''
  ].join('\n'))
}

async function runJob(dir,request,options={}){
  const job=validateJob(request),{kind,preset,native}=job
  options.signal?.throwIfAborted()
  const root=fs.realpathSync(dir)
  const engine=kind==='unity'||kind==='ue5'
  const project=engine&&inspectProject(root,job)
  const exe=(native||kind==='blender')&&findEditor(kind)
  if((native||kind==='blender')&&!exe)throw Error('Set '+programs[kind][0]+' to an installed editor executable.')
  if(exe){
    const relative=path.relative(root,fs.realpathSync(exe))
    if(!path.isAbsolute(relative)&&!relative.startsWith('..'+path.sep))
      throw Error('Editor executables must be outside the project.')
  }
  const base=path.join(root,'HQAssets')
  if(!checked(root,'HQAssets',true))fs.mkdirSync(base,{recursive:true})
  if(!fs.statSync(checked(root,'HQAssets')).isDirectory())throw Error('HQAssets must be a directory.')
  const out=fs.mkdtempSync(path.join(base,(job.name||preset||kind)+'-'))
  const files=[]
  const record=file=>files.push(path.relative(root,file).split(path.sep).join('/'))
  function write(relative,contents){
    const file=path.join(out,relative)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,contents,{flag:'wx'})
    record(file)
  }
  try{
    let summary
    if(engine){
      if(native){
        const args=kind==='unity'?['-batchmode','-nographics','-quit','-projectPath',project.target,'-logFile','-']:
          [project.target,'-run=DataValidation','-unattended','-nop4','-nosound','-nullrhi']
        await runEditor(exe,args,out,options,300000)
      }
      pack(kind,write)
      const check=project?'descriptor checked ('+project.editor+')':'no project descriptor found'
      summary=names[kind]+' starter pack, '+check+(native?(kind==='unity'?', batch open passed':', DataValidation passed'):', offline')
    }else if(kind==='blender'){
      const file=path.join(out,preset+'.glb')
      await runEditor(exe,['--background','--factory-startup','--disable-autoexec','--offline-mode','--threads','2',
        '--python-exit-code','1','--python',path.join(__dirname,'studio-prop.py'),'--',preset,file],out,options,90000)
      const size=fs.statSync(checked(out,preset+'.glb')).size
      if(size<32||size>8*1024*1024)throw Error('Unexpected Blender output size.')
      const glb=fs.readFileSync(file)
      if(glb.toString('ascii',0,4)!=='glTF'||glb.readUInt32LE(4)!==2||glb.readUInt32LE(8)!==size)
        throw Error('Invalid Blender GLB output.')
      record(file)
      summary='Exported '+preset+' with Blender'
    }else{
      const {design}=job
      const label=design?.shape||design?.waveform||preset
      if(kind==='art')write(label+'.png',sprite(preset,design))
      else write(label+'.wav',sound(preset,design))
      summary='Generated '+label+' '+names[kind]
      if(design)summary+=kind==='art'?' ('+design.size+' px, '+design.color+')':
        ' ('+design.durationMs+' ms, '+design.startHz+'–'+design.endHz+' Hz)'
    }
    return {summary,files}
  }catch(error){
    fs.rmSync(out,{recursive:true,force:true,maxRetries:2})
    throw error
  }
}
module.exports={tools,runJob,validateJob,findEditor}
