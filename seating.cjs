const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const exec=require('node:util').promisify(require('node:child_process').execFile)

// Codex reports the effective total, including its primary agent. No message
// is submitted. Keep only the count, never log or serve the prompt preview.
async function detectCapacity(dir){
  try{
    const {stdout}=await exec('codex',['debug','prompt-input'],{
      cwd:dir,windowsHide:true,timeout:8000,maxBuffer:4*1024*1024
    })
    for(const item of JSON.parse(stdout)){
      if(item.role!=='developer')continue
      for(const part of item.content||[]){
        const match=part.text?.match(/\bThere (?:are|is) (\d+) available concurrency slots?\b/)
        if(match&&Number.isSafeInteger(+match[1])&&+match[1]>0)return {total:+match[1],source:'Local Codex'}
      }
    }
  }catch{}
  return configuredCapacity([process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),path.join(dir,'.codex')])
}

// Fallback for PCs without a compatible CLI. Only read the relevant scalar
// settings. A worker limit excludes the lead, unlike the CLI's slot count.
function configuredCapacity(dirs){
  let enabled=true,workers
  for(const dir of dirs){
    let text
    try{text=fs.readFileSync(path.join(dir,'config.toml'),'utf8')}catch{continue}
    let section=''
    for(const line of text.split(/\r?\n/)){
      const header=line.match(/^\s*\[([^\]]+)\]/)
      if(header){section=header[1].trim();continue}
      const entry=line.match(/^\s*([\w.]+)\s*=\s*(true|false|\d[\d_]*)\s*(?:#.*)?$/)
      if(!entry)continue
      const key=section?section+'.'+entry[1]:entry[1]
      if(key==='agents.enabled')enabled=entry[2]!=='false'
      if(['agents.max_concurrent_threads_per_session','agents.max_threads'].includes(key)){
        const value=Number(entry[2].replaceAll('_',''))
        if(Number.isSafeInteger(value)&&value>=0)workers=value
      }
    }
  }
  if(!enabled)return {total:1,source:'Workers disabled'}
  return workers==null?{total:1,source:'Limit unavailable'}:{total:workers+1,source:'Codex settings'}
}

// Department IDs stay stable when rooms are reordered in Studio settings.
const departments=[2,7,1,6,4,3,5,8,9,10]
const roles=[
  [0,/\b(leadership|director|producer|manager|coordinator)\b/],
  [7,/\b(qa|test|tests|testing|tester|reviewer|review|quality assurance)\b/],
  [3,/\b(npcs?|non player|behavior|behaviour)\b/],
  [5,/\b(story|writer|writing|narrative|dialogue|lore)\b/],
  [8,/\b(economy|economist|pricing|monetization|commerce)\b/],
  [9,/\b(publishing|publisher|release|marketing|deployment)\b/],
  [4,/\b(art|artist|animation|animator|sprite|illustrator|graphics|ui|ux)\b/],
  [6,/\b(gameplay|combat|mechanics|physics)\b/],
  [1,/\b(design|designer|levels?|game design)\b/],
  [10,/\b(specialist|researcher|explorer|audio|security|localization)\b/],
  [2,/\b(programming|programmer|engineer|developer|coder|frontend|backend|code)\b/]
]
function matchOffice(agent,names){
  if(!agent.worker)return 0
  for(const label of [agent.role,agent.name]){
    const text=(label||'').toLowerCase().replace(/[_/-]/g,' ')
    const exact=names.findIndex(name=>name.toLowerCase()===text)
    if(exact>=0&&exact!==11)return exact
    const match=roles.find(([,pattern])=>pattern.test(text))
    if(match)return match[0]
  }
}

// Occupied desks replace open seats. Preserve real sessions even when the
// 24-hour history includes more sessions than one chat can run at once.
function arrange(agents,settings,detected){
  const auto=settings.autoSeat??!Object.values(settings.plans).some(Boolean)
  const capacity=settings.seatLimit??detected.total
  const used=Array(12).fill(0),pending=[]
  const leastUsed=()=>departments.reduce((best,n)=>used[n]<used[best]?n:best)
  for(const a of agents){
    a.office=settings.seats[a.id]??(auto?matchOffice(a,settings.names):a.worker?11:0)
    if(a.archived){a.office??=11;continue}
    if(a.office==null)pending.push(a)
    else if(a.office>=0)used[a.office]++
  }
  for(const a of pending.sort((a,b)=>a.id.localeCompare(b.id))){
    a.office=leastUsed()
    used[a.office]++
  }
  const occupied=used.reduce((n,x)=>n+x,0)
  const open=Array(12).fill(0)
  if(auto){
    let remaining=Math.max(0,capacity-occupied)
    if(!used[0]&&remaining){open[0]=1;remaining--}
    // Fill the least populated departments in rounds, even for large limits.
    while(remaining){
      const next=leastUsed()
      const step=Math.max(1,Math.floor(remaining/departments.length))
      open[next]+=step;used[next]+=step;remaining-=step
    }
  }else{
    for(const n of settings.order)open[n]=settings.plans[n]||0
  }
  const available=open.reduce((n,x)=>n+x,0)
  return {auto,detected,capacity,occupied,open,available,total:occupied+available}
}
module.exports={detectCapacity,configuredCapacity,arrange}
