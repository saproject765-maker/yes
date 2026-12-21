const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const {hash,excerpt}=require('./sessions.cjs')
const {store}=require('./requests.cjs')
const local=process.env.LOCALAPPDATA||os.homedir()
const bundled=path.join(local,'Programs','MinGit-2.56.1.2','cmd','git.exe')
const git=fs.existsSync(bundled)?bundled:'git'
const defaults=['Leadership','Game Design','Programming','NPC','Art','Story','Gameplay Systems','QA','Economy','Publishing','Advanced Specialists','Unassigned']
const order=[1,0,4,2,3,6,7,5,8,9,10,11]
const runOptions={timeout:7000,windowsHide:true,maxBuffer:4*1024*1024}
async function repository(dir){
  async function run(...args){
    return (await exec(git,['--no-optional-locks','-c','core.fsmonitor=false','-c','core.hooksPath=','--no-pager',...args],{...runOptions,cwd:dir})).stdout
  }
  try{
    const status=(await run('status','--porcelain=v1','-z','--branch','--untracked-files=all','--ignore-submodules=all','--','.')).split('\0')
    const branch=status.shift().replace(/^## /,'')
    const files=[]
    for(let i=0;i<status.length;i++){
      const line=status[i]
      if(!line)continue
      const code=line.slice(0,2)
      const action=code.includes('D')?'Deleted':code.includes('R')?'Renamed':/[?A]/.test(code)?'Added':code.includes('U')?'Conflict':'Modified'
      files.push({file:line.slice(3),action})
      if(/[RC]/.test(code))i++
    }
    let commits=[]
    try{
      const lines=await run('log','-12','--format=%h%x09%ct%x09%s','--','.')
      commits=lines.trim().split('\n').filter(Boolean).map(line=>{
        const [id,time,...subject]=line.split('\t')
        return {id,time:Number(time)*1000,subject:excerpt(subject.join(' '),100)}
      })
    }catch{}
    return {branch,files,commits,checked:Date.now()}
  }catch{return {error:'Git unavailable or this folder is not a repository.'}}
}
function project(dir,storage){
  const id=hash(dir).slice(0,16)
  const base=path.join(storage||path.join(os.homedir(),'.studio-hq'),id)
  const file=path.join(base,'settings.json')
  const register=store(!storage&&dir===__dirname?path.join(dir,'requests.json'):path.join(base,'requests.json'))
  const fallback={name:path.basename(dir),names:defaults,order,seats:{},plans:{},version:0,rate:null,model:'',hideText:false}
  function read(){
    try{return JSON.parse(fs.readFileSync(file,'utf8'))}
    catch(e){if(e.code==='ENOENT')return fallback;throw Error('Project settings could not be read.')}
  }
  function update(body,records){
    const current=read()
    if(current.version!==body.version)throw Error('Settings changed in another tab. Refresh and retry.')
    const next={...current,version:current.version+1}
    if(body.agent){
      if(!records.some(a=>a.id===body.agent)||![...order,-1,null].includes(body.office))throw Error('Unknown session or department.')
      next.seats={...current.seats}
      if(body.office===null)delete next.seats[body.agent]
      else next.seats[body.agent]=body.office
    }else{
      if(!Array.isArray(body.order)||body.order.length!==order.length||!order.every(n=>body.order.includes(n))||
        !Array.isArray(body.names)||body.names.length!==defaults.length||!body.names.every(n=>typeof n==='string'&&n.trim()&&n.length<=30)||
        typeof body.name!=='string'||!body.name.trim()||body.name.length>38)throw Error('Check project and room names.')
      next.name=body.name.trim()
      next.names=body.names.map(n=>n.trim())
      next.order=body.order
      if(body.autoSeat!==undefined){
        if(typeof body.autoSeat!=='boolean')throw Error('Invalid seating mode.')
        next.autoSeat=body.autoSeat
      }
      if(body.seatLimit!==undefined){
        if(body.seatLimit!==null&&(!Number.isSafeInteger(body.seatLimit)||body.seatLimit<1||body.seatLimit>10000))
          throw Error('Enter 1–10,000 seats or leave the total blank.')
        next.seatLimit=body.seatLimit
      }
      next.plans={}
      for(const n of order){
        const count=body.plans?.[n]||0
        if(!Number.isInteger(count)||count<0||count>30)throw Error('Use 0–30 reserved desks per office.')
        next.plans[n]=count
      }
      next.hideText=!!body.hideText
      next.model=String(body.model||'').trim().slice(0,64)
      if(body.rate!==null&&(!Array.isArray(body.rate)||body.rate.length!==3||!body.rate.every(v=>Number.isFinite(v)&&v>=0&&v<1e6)||!next.model))throw Error('Specify a model and three valid prices.')
      next.rate=body.rate
    }
    fs.mkdirSync(base,{recursive:true})
    const temp=file+'.'+randomUUID()
    fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600,flag:'wx'})
    fs.renameSync(temp,file)
    return next
  }
  let recent,reading
  async function gitStatus(){
    if(!recent||Date.now()-recent.time>12000){
      reading??=repository(dir).then(data=>{recent={time:Date.now(),data};reading=null})
      await reading
    }
    return recent.data
  }
  return {id,dir,read,update,gitStatus,register}
}
async function canQueue(){
  try{return (await exec('codex',['queue','--help'],runOptions)).stdout.includes('--thread')}
  catch{return false}
}
async function queue(dir,agent,message){
  if(!agent||agent.worker||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(agent.uuid)||
    typeof message!=='string'||!message.trim()||message.length>2000||message.includes('\0'))throw Error('Select a lead and enter a short message.')
  try{
    await exec('codex',['queue','--thread',agent.uuid,'--message='+message.trim()],{...runOptions,cwd:dir,timeout:12000})
    return {ok:true}
  }catch{throw Error('Could not confirm queueing. Check the session in Codex before retrying.')}
}
module.exports={project,repository,canQueue,queue}
