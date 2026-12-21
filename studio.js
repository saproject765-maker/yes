'use strict'
const $=id=>document.getElementById(id)
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const when=t=>t?new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Unknown'
const format=n=>n==null?'—':n.toLocaleString()
function duration(ms){
  const s=Math.max(0,Math.floor(ms/1000))
  return s>=86400?Math.floor(s/86400)+'d '+Math.floor(s/3600%24)+'h':s>=3600?Math.floor(s/3600)+'h '+Math.floor(s/60%60)+'m':s>=60?Math.floor(s/60)+'m '+s%60+'s':s+'s'
}
function node(tag,text,cls){
  const el=document.createElement(tag)
  if(text!=null)el.textContent=text
  if(cls)el.className=cls
  return el
}
function box(cls,...contents){
  const el=node('div',null,cls)
  el.append(...contents.filter(x=>x!=null))
  return el
}
const paths={
  floor:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  agents:'M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M9 3a3.5 3.5 0 1 0 .01 0M16 3.5a3.5 3.5 0 0 1 0 6.8M18 13a5 5 0 0 1 4 5v2',
  inbox:'M3 13l4-9h10l4 9v7H3zM3 13h5l2 3h4l2-3h5',pulse:'M2 12h5l3-8 4 16 3-8h5',
  chart:'M4 20V10h3v10z M11 20V4h3v16z M18 20v-7h3v7z',
  settings:'M12 9a3 3 0 1 0 .01 0M10 2h4l.7 2.8 2.1 1.3 2.8-.8 2 3.4-2.1 2v2.6l2.1 2-2 3.4-2.8-.8-2.1 1.3L14 22h-4l-.7-2.8-2.1-1.3-2.8.8-2-3.4 2.1-2v-2.6l-2.1-2 2-3.4 2.8.8 2.1-1.3z',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 20q2 3 4 0M12 3V2',
  expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',shrink:'M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8z',
  layers:'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
  close:'M6 6l12 12M6 18 18 6',tree:'M9 3h6v5H9zM4 16h5v5H4zM15 16h5v5h-5zM12 8v4M6 16v-4h12v4',
  branch:'M6 4v13M6 17a2.5 2.5 0 1 0 .01 0M18 3a3 3 0 1 0 .01 0M18 9c0 8-12 3-12 9',
  success:'M12 2a10 10 0 1 0 .01 0M8 12l3 3 5-6',error:'M12 2 1 21h22z M12 9v5m0 3v.1',
  clock:'M12 2a10 10 0 1 0 .01 0M12 6v6l4 2',refresh:'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
  tool:'M4 5l7 7-7 7M13 19h7',file:'M5 3h9l5 5v13H5z M14 3v6h5M9 13h6m-6 4h4',
  update:'M3 4h18v13H9l-6 4zM8 9h8m-8 4h5',right:'M9 5l7 7-7 7',left:'M15 5l-7 7 7 7',
  idle:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  focus:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M12 9a3 3 0 1 0 .01 0'
}
function icon(name){
  const el=document.createElementNS('http://www.w3.org/2000/svg','svg')
  el.setAttribute('viewBox','0 0 24 24')
  el.setAttribute('aria-hidden','true')
  const path=document.createElementNS(el.namespaceURI,'path')
  path.setAttribute('d',paths[name]||paths.pulse)
  el.append(path)
  return el
}
function button(text,fn,cls='',symbol){
  const el=node('button',text,cls)
  el.type='button'
  if(symbol)el.prepend(icon(symbol))
  el.onclick=fn
  return el
}
function control(el,name,title){
  el.title=title
  el.setAttribute('aria-label',title)
  el.replaceChildren(icon(name))
  return el
}
function smallButton(name,title,fn){return control(button('',fn,'icon'),name,title)}
document.querySelectorAll('[data-icon]').forEach(el=>el.prepend(icon(el.dataset.icon)))
document.querySelectorAll('[data-close]').forEach(el=>el.onclick=()=>el.closest('dialog').close())
const routeProject=new URLSearchParams(location.search).get('project')||''
let data=[],current=[],settings,health={},git={},snapshot,connected=false,lastSync=0,localView='office',tree=true
let toastTimer,pollTimer,inFlight=false,again=false,alertKeys,historyPage=0,historyBefore='',historyVersion=0
const byId=id=>data.find(a=>a.id===id)
const display=a=>a.name+(data.some(b=>b!==a&&b.name===a.name)?' · '+a.id.slice(0,5):'')
function roleLabel(a){
  if(!a.worker)return 'Management only'
  const role=a.role?.replace(/[_-]+/g,' ')
  return !role||role.toLowerCase()===a.turn?.task?.toLowerCase()?'Worker':role
}
const officeOf=a=>settings.seats[a.id]??a.office??(a.worker?11:0)
const status=a=>!connected?'Offline':a.archived?'Archived':a.state
const alertState=a=>['Error','Quiet','Stopped'].includes(a.state)
const linked=(a,r)=>r.agentId?r.agentId===a.id:r.agent===display(a)
const pendingFor=a=>requests.filter(r=>linked(a,r)&&statusOf(r)==='Pending').length
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5200)
}
async function api(url,body){
  const endpoint=new URL(url,location.href)
  if(routeProject)endpoint.searchParams.set('project',routeProject)
  const res=await fetch(endpoint,{signal:AbortSignal.timeout(body?16000:8000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
  const payload=await res.json()
  if(!res.ok)throw Error(payload.error||'Service unavailable')
  return payload
}
const post=api
function empty(text){return node('p',text,'empty')}
function badge(a){return node('span',status(a),'state '+status(a))}
function pair(title,value){
  const strong=node('strong');strong.append(value);return box('pair',node('small',title),strong)
}
function drawBuild(){
  const info=snapshot?.build||{}
  const state=connected?info.state||'unavailable':'offline'
  const revision=document.documentElement.dataset.build
  const changed=revision&&info.head&&revision!==info.head
  if(changed&&!document.querySelector('dialog[open] form')){
    location.reload()
    return
  }
  const label=info.number?'Build #'+info.number+(info.modified?'*':''):'Build'
  const button=$('build')
  button.dataset.state=state
  button.textContent=label+' ('+state+')'
  const note=!connected?'Cannot reach the dashboard.':changed?'Close your open form to load the new build.':info.message||'No build information available.'
  button.title=note+' View GitHub update details.'
  const line=(key,value)=>box('row',node('span',key),node('code',value))
  const details=$('buildDetails')
  details.replaceChildren(line('Running build',label),line('Running commit',info.head?.slice(0,10)||'Unknown'),
    line('GitHub · main',info.remote?.slice(0,10)||'Unavailable'),line('Last check',when(info.checked)),node('p',note))
  if(info.modified)details.append(node('p','* This build includes local changes. The status compares commits.','hint'))
}
$('build').onclick=()=>$('buildDialog').showModal()
function selectOptions(el,list){
  const signature=JSON.stringify(list)
  if(el.dataset.signature===signature||document.activeElement===el)return
  el.dataset.signature=signature
  const old=el.value
  el.replaceChildren(...list.map(([id,text])=>new Option(text,id)))
  if(list.some(([id])=>String(id)===old))el.value=old
}
function refreshFilters(){
  selectOptions($('eventAgent'),[['','All agents'],...data.map(a=>[a.id,display(a)])])
  selectOptions($('offices'),[['','All departments'],...settings.order.map(n=>[n,settings.names[n]]),[-1,'Off floor']])
}
for(const s of ['Working','Completed','Waiting','Quiet','Error','Stopped','Unknown','Needs attention'])$('states').add(new Option(s,s))
function filterAgents(state='',office=''){
  $('states').value=state;$('offices').value=String(office);$('period').value='recent';$('query').value=''
  location.hash='workers';drawRoster()
}
function showActivity(id='',kind=''){
  $('eventAgent').value=id;$('eventKind').value=kind;$('eventQuery').value=''
  location.hash='activity'
  if(localView==='activity')resetHistory()
}
function showInbox(agent,pendingOnly=false){
  $('requestSearch').value=agent?display(agent):''
  $('filter').value=''
  $('statusFilter').value=pendingOnly?'Pending':''
  page=0;showRequests();location.hash='requests'
}
function officeSelect(a){
  const el=node('select')
  el.setAttribute('aria-label','Office for '+display(a))
  const pinned=Object.hasOwn(settings.seats,a.id)
  el.add(new Option(pinned?'Use default placement':'Auto · '+settings.names[officeOf(a)],''))
  for(const n of settings.order)el.add(new Option(settings.names[n],n))
  el.add(new Option('Off floor',-1))
  el.value=pinned?String(officeOf(a)):''
  el.onchange=async()=>{
    el.disabled=true
    try{
      await post('/settings',{agent:a.id,office:el.value===''?null:Number(el.value),version:settings.version})
      toast('Placement saved for '+display(a));poll()
    }catch(e){toast(e.message);el.value=pinned?String(officeOf(a)):''}
    finally{el.disabled=false}
  }
  return el
}
function drawRoster(){
  const host=$('roster')
  if(host.contains(document.activeElement)&&document.activeElement.tagName==='SELECT')return
  const search=$('query').value.trim().toLowerCase(),state=$('states').value,room=$('offices').value
  const rows=data.filter(a=>{
    const period=$('period').value
    return (period==='all'||a.archived===(period==='old'))&&(!state||(state==='Needs attention'?alertState(a):a.state===state))&&
      (room===''||String(officeOf(a))===room)&&[display(a),a.role,a.turn?.task,settings.names[officeOf(a)]].join(' ').toLowerCase().includes(search)
  })
  $('workerCount').textContent=rows.length+' of '+data.length+' sessions · '+snapshot.seating.total+' seats'
  const key=JSON.stringify([rows.map(a=>[a.id,a.time,a.state,a.archived,a.office]),settings.version,tree,connected])
  if(host.dataset.key===key)return
  host.dataset.key=key
  const focus=document.activeElement?.dataset.agent
  const seen=new Set()
  host.replaceChildren()
  function append(a,level=0){
    if(seen.has(a.id))return
    seen.add(a.id)
    const link=button('',()=>inspect(a.id),'agentLink')
    link.dataset.agent=a.id
    const parent=byId(a.parent)
    const role=a.parent?(parent?'Reports to '+display(parent):'Parent unavailable'):roleLabel(a)
    link.append(avatar(a),box('who',node('strong',display(a)),node('span',role)))
    const line=box('rosterRow',link,box('task',node('span',a.turn?.task||(settings.hideText?'Task hidden':'Task unavailable')),node('small',when(a.time)+' · '+a.turnCount+(a.turnCount===1?' turn':' turns')+(a.archived?' · Last state '+a.state:''))),badge(a),officeSelect(a))
    line.style.setProperty('--depth',Math.min(level,6))
    host.append(line)
    if(tree)for(const child of rows.filter(b=>b.parent===a.id))append(child,level+1)
  }
  for(const a of rows)if(!tree||!rows.some(b=>b.id===a.parent))append(a)
  for(const a of rows)append(a)
  if(!rows.length)host.append(empty('No sessions match these filters.'))
  if(focus)host.querySelector('[data-agent="'+focus+'"]')?.focus({preventScroll:true})
}
for(const id of ['query','period','states','offices'])$(id).oninput=drawRoster
$('tree').onclick=()=>{tree=!tree;$('tree').setAttribute('aria-pressed',tree);drawRoster()}
function eventLine(e,short=false){
  const a=byId(e.agent)
  const label=e.start?e.task||'Untitled turn':e.action
  const extra=e.start?[e.state,duration((e.end||Date.now())-e.start),e.tokens?format(e.tokens)+' tokens':'',e.errors?e.errors+' errors':''].filter(Boolean).join(' · '):e.detail
  const sub=box('who',node('strong',label),extra?node('span',extra):null)
  const row=box('event '+(e.kind||'task'),icon(({task:'inbox',result:'success',start:'play',stop:'pause'})[e.kind]||e.kind),sub)
  if(a&&!short)row.append(button(display(a),()=>inspect(a.id),'link'))
  const tm=node('time',short||new Date(e.time).toDateString()===new Date().toDateString()?clock(e.time):when(e.time))
  tm.title=new Date(e.time).toLocaleString()+(e.ms!=null?' · '+e.ms+' ms':'')
  row.append(tm)
  if(e.start&&e.update)sub.append(node('p',e.update))
  return row
}
function feed(host,events,short=true){
  host.replaceChildren(...events.map(e=>eventLine(e,short)))
  if(!events.length)host.append(empty('No matching activity.'))
}
async function drawHistory(){
  const seq=++historyVersion,kind=$('eventKind').value
  const params=new URLSearchParams({kind,filter:kind==='turns'?'':kind,agent:$('eventAgent').value,q:$('eventQuery').value,offset:35*historyPage,before:historyBefore})
  try{
    const result=await api('/history?'+params)
    if(seq!==historyVersion)return
    if(!historyPage)historyBefore=result.before
    const signature=JSON.stringify(result.rows)
    if($('events').dataset.signature!==signature){
      $('events').dataset.signature=signature
      feed($('events'),result.rows,false)
    }
    $('newer').disabled=!historyPage
    $('older').disabled=35*(historyPage+1)>=result.total
    $('eventRange').textContent=result.total?(35*historyPage+1)+'–'+(35*historyPage+result.rows.length)+' of '+result.total:'0 records'
  }catch{if(seq===historyVersion)toast('Activity unavailable. Refresh to retry.')}
}
function resetHistory(){historyPage=0;historyBefore='';drawHistory()}
for(const id of ['eventAgent','eventKind','eventQuery'])$(id).oninput=resetHistory
$('newer').onclick=()=>{historyPage--;if(!historyPage)historyBefore='';drawHistory()}
$('older').onclick=()=>{historyPage++;drawHistory()}
$('refresh').onclick=resetHistory
function fileList(files){
  return files.length?files.map(f=>box('fileRow',icon('file'),node('span',f.file),node('small',f.action,f.action),f.time?node('time',when(f.time)):null)):[empty('No changes recorded.')]
}
function drawGit(){
  const summary=$('workspace')
  if(git.error||!git.files){
    for(const id of ['workspace','gitFiles','commits'])$(id).replaceChildren(empty(git.error||'Reading Git…'))
    return
  }
  const title=box('row sectionTitle',node('strong',git.branch),node('span',git.files.length+' changed'))
  summary.replaceChildren(title.cloneNode(true),...fileList(git.files.slice(0,4)))
  $('gitFiles').replaceChildren(title,...fileList(git.files))
  $('commits').replaceChildren(box('sectionTitle',node('h2','Recent commits')),...git.commits.map(c=>box('fileRow',node('code',c.id),node('span',c.subject),node('time',when(c.time)))))
  if(!git.commits.length)$('commits').append(empty('No commits found.'))
}
async function refreshGit(){
  try{git=await api('/git')}catch{git={error:'Workspace data unavailable.'}}
  drawGit()
}
function drawMetrics(){
  const days=snapshot.days,priced=data.filter(a=>a.usage&&settings.rate&&a.model===settings.model)
  const usage=data.filter(a=>a.usage)
  const sum=field=>usage.reduce((n,a)=>n+a.usage[field],0)
  const cost=priced.reduce((n,{usage:u})=>n+(Math.max(0,u.input-u.cached)*settings.rate[0]+u.cached*settings.rate[1]+u.output*settings.rate[2])/1e6,0)
  const counts=key=>days.reduce((s,d)=>s+d[key],0)
  const stat=node('article',null,'statGrid')
  stat.append(pair('Sessions',data.length),pair('Completed turns',counts('completed')+' / '+counts('turns')),pair('Tool calls',counts('tools')),pair('Errors',counts('errors')),pair('Avg. completed turn',counts('completed')?duration(counts('ms')/counts('completed')):'—'))
  const tokens=node('article')
  tokens.append(box('sectionTitle',node('h2','Token usage')),box('statGrid',...['total','input','cached','output'].map(k=>pair(k==='cached'?'Cached input':k,usage.length?format(sum(k)):'—')),pair('Est. cost',priced.length?'$'+cost.toFixed(3):'No rates')))
  tokens.append(node('p','Usage reported for '+usage.length+' of '+data.length+' sessions. Input includes cached tokens. '+(priced.length?'Estimate covers '+priced.length+' matching sessions.':'Set a model and rates to estimate costs.'),'note'))
  for(const a of data)tokens.append(box('fileRow',button(display(a),()=>inspect(a.id),'link'),node('span',a.model||'Unknown model'),node('strong',format(a.usage?.total))))
  const trend=node('article')
  trend.append(box('sectionTitle',node('h2','Turn history'),node('p','Local dates · all retained logs')))
  const max=Math.max(1,...days.map(d=>d.turns))
  for(const d of days){
    const bar=node('i')
    bar.style.width=100*d.turns/max+'%'
    trend.append(box('trend',node('time',d.date),box('track',bar),node('span',d.completed+' / '+d.turns+' completed'),node('span',d.errors+' errors')))
  }
  if(!days.length)trend.append(empty('No turns recorded.'))
  $('metrics').replaceChildren(stat,tokens,trend)
}

function seatingMode(){
  const auto=$('autoSeat').checked
  $('config').classList.toggle('automatic',auto)
  $('capacityFields').hidden=!auto
  $('seatLimit').disabled=!auto
  $('manualHint').hidden=auto
  for(const input of $('roomFields').querySelectorAll('.planField'))input.disabled=auto
}
$('autoSeat').onchange=seatingMode
function openSettings(){
  if(!settings)return
  $('projectTitle').value=settings.name
  $('config').dataset.version=settings.version
  $('privacy').checked=settings.hideText
  const {auto,detected}=snapshot.seating
  $('autoSeat').checked=auto
  $('seatLimit').placeholder=String(detected.total)
  $('seatLimit').value=settings.seatLimit??''
  $('seatSource').textContent=detected.source+' · '+detected.total+' '+(detected.total===1?'seat':'seats')
  $('settingsError').textContent=''
  $('roomFields').replaceChildren()
  for(const n of settings.order){
    const name=node('input'),count=node('input')
    name.required=true;name.maxLength=30;name.value=settings.names[n];name.id='name'+n
    count.type='number';count.min=0;count.max=30;count.id='count'+n;count.value=settings.plans[n]||0
    count.className='planField'
    name.setAttribute('aria-label','Room '+(n+1));count.setAttribute('aria-label','Planned desks for '+name.value)
    const up=button('↑',()=>row.previousElementSibling?.before(row),'icon')
    const down=button('↓',()=>row.nextElementSibling?.after(row),'icon')
    up.setAttribute('aria-label','Move '+name.value+' up')
    down.setAttribute('aria-label','Move '+name.value+' down')
    const row=box('configRow',name,count,box('joined',up,down))
    row.dataset.room=n
    $('roomFields').append(row)
  }
  seatingMode()
  $('models').replaceChildren(...[...new Set(data.map(a=>a.model).filter(Boolean))].map(m=>new Option(m,m)))
  $('model').value=settings.model||data.find(a=>a.model)?.model||''
  ;['inputRate','cacheRate','outputRate'].forEach((id,i)=>$(id).value=settings.rate?.[i]??'')
  $('options').showModal();$('options').scrollTop=0
}
$('settings').onclick=openSettings
$('rates').onclick=()=>{openSettings();$('pricing').scrollIntoView({block:'nearest'})}
$('config').onsubmit=async e=>{
  e.preventDefault()
  const order=[...$('roomFields').children].map(row=>Number(row.dataset.room))
  const rates=['inputRate','cacheRate','outputRate'].map(id=>$(id).value)
  if(rates.some(Boolean)&&!rates.every(Boolean)){$('settingsError').textContent='Enter all three prices or clear them all.';return}
  try{
    const body={name:$('projectTitle').value,order,version:Number($('config').dataset.version),hideText:$('privacy').checked,
      autoSeat:$('autoSeat').checked,seatLimit:$('seatLimit').disabled?settings.seatLimit??null:$('seatLimit').value===''?null:$('seatLimit').valueAsNumber,
      plans:settings.names.map((_,i)=>Number($('count'+i).value)),names:settings.names.map((_,i)=>$('name'+i).value),
      model:$('model').value,rate:rates.every(Boolean)?rates.map(Number):null}
    await post('/settings',body)
    $('options').close();toast('Studio settings saved');poll()
  }catch(err){$('settingsError').textContent=err.message}
}
function notifyChanges(){
  const entries=[]
  for(const a of current){
    if(alertState(a))entries.push([a.id+a.state,display(a)+' · '+a.state,a.reason||'Turn was stopped',()=>inspect(a.id)])
    for(const event of a.recentErrors||[]){
      entries.push([a.id+event.time,display(a)+' · '+event.action,when(event.time)+' · Logged error',()=>showActivity(a.id,'error')])
    }
  }
  for(const r of requests)if(statusOf(r)==='Pending')entries.push([r.id,r.item,r.agent+' · Project decision needed',()=>showInbox()])
  $('alerts').classList.toggle('hasAlert',!!entries.length)
  $('alerts').title=entries.length+' notifications'
  const newest=entries.find(([id])=>alertKeys&&!alertKeys.has(id))
  if(newest)toast(newest[1]+' · '+newest[2])
  const old=alertKeys
  alertKeys=new Set(entries.map(e=>e[0]))
  if(old&&old.size===alertKeys.size&&!newest)return
  $('alertsList').replaceChildren(...entries.map(([,title,info,fn])=>{
    const b=button('',()=>{$('notifications').close();fn()},'alertItem')
    b.append(box('who',node('strong',title),node('span',info)),icon('right'))
    return b
  }))
  if(!entries.length)$('alertsList').append(empty('No alerts or pending decisions.'))
}
$('alerts').onclick=()=>$('notifications').showModal()
function compose(a){
  $('recipient').textContent=display(a)+' · '+(a.turn?.task||'Selected thread')
  $('queueForm').dataset.id=a.id
  $('message').value='';$('queueError').textContent=''
  $('compose').showModal()
}
$('queueForm').onsubmit=async e=>{
  e.preventDefault()
  const submit=e.submitter
  submit.disabled=true
  try{
    await post('/queue',{id:$('queueForm').dataset.id,message:$('message').value})
    $('compose').close();toast('Follow-up queued in Codex')
  }catch(err){$('queueError').textContent=err.message}
  finally{submit.disabled=false}
}
function route(){
  const hash=location.hash.slice(1)
  localView=['jobs','workers','requests','activity','insights','files'].includes(hash)?hash:'office'
  for(const el of document.querySelectorAll('.view'))el.hidden=el.id!==localView
  for(const el of document.querySelectorAll('nav a')){
    if(el.hash==='#'+localView)el.setAttribute('aria-current','page')
    else el.removeAttribute('aria-current')
  }
  if($('details').open)$('details').close()
  if(settings)render()
  window.scrollTo(0,0)
}
function render(){
  if(localView==='office')drawFloor()
  if(localView==='jobs')drawJobs()
  if(localView==='workers')drawRoster()
  if(localView==='insights')drawMetrics()
  if(localView==='activity'&&!historyPage)drawHistory()
  if(localView==='files')drawGit()
  if($('details').open)detail()
}
function syncLabel(){
  $('time').textContent=clock(Date.now())
  if(!settings)return
  const stale=!connected||Date.now()-lastSync>15000
  const last=data[0]?.time
  const state=stale?'Offline':!health.ready?'Indexing':health.issues||health.requestError?'Partial':!last?'No logs':Date.now()-last>180000?'Quiet':'Live'
  $('live').textContent=state
  $('live').className=state
  $('live').title=lastSync?'Last successful sync '+clock(lastSync):'No connection'
  $('fresh').textContent=(stale?'Last sync ':'Synced ')+clock(lastSync)+(last?'  ·  Last event '+duration(Date.now()-last)+' ago':'')
  document.querySelectorAll('time[data-start]').forEach(el=>el.textContent=duration(Date.now()-Number(el.dataset.start)))
}
$('projects').onchange=()=>{location.search='?project='+$('projects').value}
async function poll(){
  if(inFlight){again=true;return}
  inFlight=true;clearTimeout(pollTimer)
  const version=revision
  try{
    const value=await api('/monitor')
    if(settings?.hideText!==value.settings.hideText){
      historyPage=0;historyBefore='';$('events').replaceChildren();delete $('events').dataset.signature
    }
    snapshot=value;health=value.health;settings=value.settings;data=value.agents
    connected=true;lastSync=Date.now()
    drawBuild()
    for(const a of data)a.variant=parseInt(a.id.slice(0,4),16)
    current=data.filter(a=>!a.archived)
    $('projectName').textContent=settings.name
    document.title=settings.name+' · Studio HQ'
    $('projects').hidden=value.projects.length<2
    if(value.projects.length>1){
      selectOptions($('projects'),value.projects.map(p=>[p.id,p.name]))
      if(document.activeElement!==$('projects'))$('projects').value=value.project
    }
    const problems=[]
    if(!health.ready)problems.push('Indexing local sessions…')
    if(health.issues)problems.push('Some session logs are unavailable or incomplete. Showing available records.')
    if(health.requestError)problems.push('Request storage could not be read. Check requests.json.')
    $('warning').textContent=problems.join(' ');$('warning').hidden=!problems.length
    $('add').disabled=!!health.requestError
    if(version===revision&&(!revision||JSON.stringify(requests)!==JSON.stringify(value.requests))){
      requests=value.requests;revision++;showRequests()
    }
    refreshFilters();notifyChanges();render()
  }catch(e){
    connected=false
    drawBuild()
    $('live').textContent='Offline'
    $('warning').hidden=false
    $('warning').textContent='Monitor unavailable. Showing the last snapshot while reconnecting.'
    if(settings)render()
    console.error(e)
  }finally{
    syncLabel();inFlight=false
    pollTimer=setTimeout(poll,again?0:3000);again=false
  }
}
window.addEventListener('hashchange',route)
document.addEventListener('visibilitychange',()=>{if(!document.hidden){poll();refreshGit()}})
function boot(){
  route();poll();refreshGit();syncLabel()
  setInterval(syncLabel,1000)
  setInterval(()=>{if(!document.hidden)refreshGit()},15000)
}
