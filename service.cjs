// Per-user Windows startup entry and supervisor for this checkout only.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {fork,execFileSync}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {hash}=require('./sessions.cjs')
const {lease}=require('./orchestrator.cjs')
const home=path.join(os.homedir(),'.studio-hq')
const base=path.join(home,hash(__dirname).slice(0,16),'service')
const stateFile=dir=>path.join(dir,'status.json')
const stopFile=dir=>path.join(dir,'stop')
const maxLog=64*1024

function save(file,contents){
  const temp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(temp,contents,{flag:'wx',mode:0o600})
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}
function log(dir,message){
  const file=path.join(dir,'service.log')
  const line=new Date().toISOString()+' '+message+'\n'
  if((fs.statSync(file,{throwIfNoEntry:false})?.size||0)+Buffer.byteLength(line)>maxLog)
    fs.writeFileSync(file,'')
  fs.appendFileSync(file,line)
}
function status(dir=base){
  try{
    const state=JSON.parse(fs.readFileSync(stateFile(dir),'utf8'))
    if(!Number.isSafeInteger(state.pid)||state.pid<1)return
    process.kill(state.pid,0)
    return state
  }catch{}
}
function addProject(folder,storage=home){
  if(!folder||!path.isAbsolute(folder)||!fs.statSync(folder,{throwIfNoEntry:false})?.isDirectory())
    throw Error('Specify the absolute path of an existing trusted project folder.')
  const dir=fs.realpathSync(folder),file=path.join(storage,'projects.json')
  const release=lease(path.join(storage,'project-list'))
  if(!release)throw Error('The project list is being edited. Retry shortly.')
  try{
    const list=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')):[]
    if(!Array.isArray(list)||!list.every(s=>typeof s==='string'&&path.isAbsolute(s)))
      throw Error('Invalid projects.json. Existing file left intact.')
    const same=s=>path.relative(s,dir)===''
    if(same(__dirname)||list.some(s=>same(s)||fs.existsSync(s)&&same(fs.realpathSync(s))))return false
    save(file,JSON.stringify([...list,dir],null,2)+'\n')
    return true
  }finally{release()}
}

function watch(dir=base,root=__dirname,{pollMs=500,backoffMs=2000}={}){
  const release=lease(dir)
  if(!release)return false
  const token=randomUUID()
  let child,started,timer,ending=false,failures=0
  function report(state){
    save(stateFile(dir),JSON.stringify({pid:process.pid,server:child?.pid,state,token}))
    log(dir,state)
  }
  function finish(){
    clearInterval(poll)
    process.off('SIGINT',stop)
    process.off('SIGTERM',stop)
    fs.rmSync(stateFile(dir),{force:true})
    fs.rmSync(stopFile(dir),{force:true})
    release()
  }
  function stop(){
    if(ending)return
    ending=true
    clearTimeout(timer)
    report('Stopping')
    if(!child)finish()
    else if(child.connected)child.disconnect()
  }
  function start(){
    started=Date.now()
    child=fork(path.join(root,'server.cjs'),[],{
      cwd:root,windowsHide:true,stdio:['ignore','ignore','ignore','ipc'],
      env:{...process.env,HQ_PORT:'43821',STUDIO_HQ_SUPERVISED:'1'}
    })
    report('Starting')
    child.on('message',message=>{if(message==='ready'&&!ending)report('Running')})
    function exited(){
      child=null
      if(ending){finish();return}
      if(Date.now()-started>=60000)failures=0
      const ms=Math.min(60000,backoffMs*2**Math.min(failures++,10))
      report('Server exited. Retrying in '+ms+' ms')
      timer=setTimeout(start,ms)
    }
    child.once('error',()=>{
      log(dir,'Server launch failed')
      if(!child.pid)exited()
    })
    child.once('exit',exited)
  }
  const poll=setInterval(()=>{
    try{if(fs.readFileSync(stopFile(dir),'utf8')===token)stop()}
    catch(e){if(e.code!=='ENOENT')throw e}
  },pollMs)
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  start()
  return true
}
async function stopService(dir=base){
  const current=status(dir)
  if(!current)return
  // Only the current supervisor accepts its nonce. Never kill a PID from disk.
  save(stopFile(dir),current.token)
  for(let n=0;n<180;n++){
    await delay(200)
    if(status(dir)?.token!==current.token)return
  }
  throw Error('Studio HQ is still stopping. Check status before starting again.')
}

function powershell(script,env={}){
  const file=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  return execFileSync(file,['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; "+script],
    {cwd:__dirname,windowsHide:true,env:{...process.env,HQ_ROOT:__dirname,HQ_NODE:process.execPath,...env},encoding:'utf8'}).trim()
}
function shortcut(action,folder){
  return powershell([
    "$dir=if ($env:HQ_STARTUP_DIR) {$env:HQ_STARTUP_DIR} else {[Environment]::GetFolderPath('Startup')}",
    "$file=Join-Path $dir 'Studio HQ.lnk'",
    "$link=(New-Object -ComObject WScript.Shell).CreateShortcut($file)",
    "$exe=Join-Path $PSHOME 'powershell.exe'",
    "$exists=Test-Path -LiteralPath $file",
    "if ($exists -and ($link.TargetPath -ne $exe -or $link.WorkingDirectory -ne $env:HQ_ROOT -or $link.Arguments -ne $env:HQ_ARGS)) { throw 'A different Studio HQ shortcut exists. Leaving it unchanged.' }",
    "if ($env:HQ_MODE -eq 'install') { $link.TargetPath=$exe; $link.WorkingDirectory=$env:HQ_ROOT; $link.Arguments=$env:HQ_ARGS; $link.Description='Start the local Studio HQ dashboard and recover after a crash'; $link.Save() }",
    "if ($env:HQ_MODE -eq 'uninstall' -and $exists) { Remove-Item -LiteralPath $file }",
    "if (Test-Path -LiteralPath $file) { 'Login shortcut installed' } else { 'Login shortcut absent' }"
  ].join('; '),{HQ_STARTUP_DIR:folder||'',HQ_MODE:action,
    HQ_ARGS:"-NoProfile -NonInteractive -WindowStyle Hidden -Command \"& '.\\StudioHQ.cmd' watch\""})
}
async function main(action){
  if(action==='watch'){watch();return}
  if(action==='add-project'){
    console.log(addProject(process.env.HQ_PROJECT)?'Project added. Restart when idle.':'Project already configured.')
    return
  }
  if(action==='install'||action==='uninstall')console.log(shortcut(action))
  if(['stop','restart','uninstall'].includes(action))await stopService()
  if(['start','restart'].includes(action)&&!status()){
    powershell("Start-Process -FilePath $env:HQ_NODE -ArgumentList 'service.cjs','watch' -WorkingDirectory $env:HQ_ROOT -WindowStyle Hidden")
    for(let n=0;n<50;n++){
      await delay(200)
      if(status()?.state==='Running')break
    }
    if(status()?.state!=='Running')throw Error('Startup not confirmed. Check port 43821 and StudioHQ.cmd status.')
  }
  if(action==='status'){
    console.log(shortcut(action))
    console.log('Node '+process.versions.node)
    for(const tool of ['codex','git']){
      try{console.log(execFileSync(tool,['--version'],{windowsHide:true,timeout:5000,encoding:'utf8'}).trim())}
      catch{console.log(tool+' unavailable')}
    }
    console.log('Log '+path.join(base,'service.log'))
  }else if(!['install','uninstall','start','stop','restart'].includes(action)){
    throw Error('Use StudioHQ.cmd install, start, status, stop, restart, uninstall or add-project "D:\\Games\\Demo".')
  }
  const current=status()
  console.log('Supervisor '+(current?current.state:'stopped')+(current?.server?' · server PID '+current.server:''))
}
module.exports={watch,status,stopService,addProject,shortcut}
if(require.main===module)main(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1})
