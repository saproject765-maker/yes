'use strict'
const rooms=[]
let tick=0,paused=matchMedia('(prefers-reduced-motion: reduce)').matches
let office=0,chosen='',expanded=false,showPlans=true,zoom=0,section='Overview',detailId=''
let autoSelect=true
const byStatus=(a,b)=>Number(b.state==='Working')-Number(a.state==='Working')||b.time-a.time
const forOffice=n=>current.filter(a=>officeOf(a)===n).sort(byStatus)
function makeRoom(i){
  const w=i===0?256:128
  const bg=node('canvas'),busy=node('canvas'),canvas=node('canvas')
  bg.width=busy.width=w;bg.height=busy.height=84;canvas.width=w*3;canvas.height=252
  target(bg);backdrop(i,w);decorate(i===11?2:i,w)
  target(busy);backdrop(i,w);ctx.drawImage(bg,0,0,w,42,0,0,w,42)
  rect(4,40,w-8,3,ink)
  const label=node('span',null,'roomlabel'),count=node('span',null,'load')
  const hit=button('',()=>choose(i),'roomHit')
  const seats=box('seatLayer')
  const room=box('room'+(i===0?' wide':''),canvas,hit,label,count,seats)
  rooms[i]={i,room,canvas,bg,busy,label,count,seats,hit,page:0,people:[],layout:[]}
}
function paintRoom(r){
  const {canvas,people,i}=r
  target(canvas)
  const bg=people.length>1?r.busy:r.bg
  ctx.drawImage(bg,(bg.width-canvas.width/3)/2,0,canvas.width/3,84,0,0,canvas.width,canvas.height)
  if(!people.length){drawDesk(i,null,canvas.width/2,144,3);return}
  r.layout.forEach(([x,y,s],j)=>drawDesk(i,people[j],x,y,s))
}
function fillRoom(r){
  const {i,room}=r
  const all=forOffice(i)
  const open=showPlans?snapshot.seating.open[i]:0
  const total=all.length+open
  const limit=r.wide?4:5
  const pages=Math.ceil(total/limit)
  r.page=Math.min(r.page,Math.max(0,pages-1))
  const start=r.page*limit
  r.people=Array.from({length:Math.min(limit,total-start)},(_,j)=>all[start+j]||{
    name:settings.names[i]+' · Open seat '+(start+j+1),state:'Open',variant:start+j+2
  })
  const n=r.people.length,working=all.filter(a=>a.state==='Working').length
  const attention=all.some(a=>alertState(a)||pendingFor(a))
  const live=connected&&working>0
  room.classList.toggle('vacant',!n)
  room.classList.toggle('active',live)
  room.classList.toggle('selected',office===i)
  room.classList.toggle('needs',attention)
  r.hit.setAttribute('aria-pressed',i===office)
  r.label.textContent=settings.names[i]
  r.count.hidden=!total
  const activity=all.length===1?display(all[0])+' · '+status(all[0]):all.length?working+' / '+all.length+' working':''
  r.count.textContent=[activity,open?open+' open':''].filter(Boolean).join(' · ')
  r.hit.setAttribute('aria-label',settings.names[i]+', '+all.length+' recent sessions, '+open+' open seats')
  r.hit.title=settings.names[i]+' · '+(all.length?all.map(display).join(', '):open?open+' open seats':'Empty office')
  const signature=JSON.stringify([r.wide,r.page,total,r.people.map(a=>[a.id,a.state,a.turn?.task,a.name,a.id&&pendingFor(a)]),connected,settings.version])
  if(signature===r.signature)return
  r.signature=signature
  r.layout=r.people.map((a,j)=>{
    if(n===1)return [r.canvas.width/2,144,3]
    if(r.wide)return [r.canvas.width*(j+1)/(n+1),138,3]
    const [x,y]=deskLayout[n][j]
    return [x*3,y*3,[0,0,2.88,2.5,2.1,2][n]]
  })
  r.seats.replaceChildren()
  r.people.forEach((a,j)=>{
    const [x,y,s]=r.layout[j]
    const desk=button('',()=>a.id?choose(i,a.id):choose(i),'desk')
    const text=a.id?display(a)+' · '+status(a):a.name
    desk.setAttribute('aria-label',text)
    desk.style.left=100*x/r.canvas.width+'%'
    desk.style.top=100*(y+4*s)/252+'%'
    desk.style.width=100*45*s/r.canvas.width+'%'
    desk.style.height=100*35*s/252+'%'
    if(a.id&&(alertState(a)||pendingFor(a)))desk.append(node('b','!','flag'))
    const bubble=node('span',a.id?a.turn?.task||text:a.name,'bubble')
    if(x<r.canvas.width*.36)bubble.classList.add('start')
    if(x>r.canvas.width*.64)bubble.classList.add('end')
    desk.append(bubble)
    r.seats.append(desk)
  })
  if(pages>1){
    const next=button((r.page+1)+' / '+pages+' ›',()=>{
      r.page=(r.page+1)%pages
      choose(i,forOffice(i)[r.page*limit]?.id||'')
    },'roomPage')
    next.title='Next desks'
    r.seats.append(next)
  }
  paintRoom(r)
}
function sizeFloor(){
  const width=$('map').clientWidth
  const cap=width<340?1:width<610?2:width<800?3:4
  const cols=Math.max(1,Math.min(cap,cap+zoom))
  $('map').style.setProperty('--cols',cols)
  $('map').classList.toggle('single',cols===1)
  $('smaller').disabled=cols===cap
  $('larger').disabled=cols===1
}
new ResizeObserver(sizeFloor).observe($('map'))
$('larger').onclick=()=>{zoom--;sizeFloor()}
$('smaller').onclick=()=>{zoom++;sizeFloor()}
function floorControls(){
  control($('motion'),paused?'play':'pause',paused?'Resume animation':'Pause animation')
  control($('expand'),expanded?'shrink':'expand',expanded?'Show inspector':'Expand floor')
  $('inspector').hidden=expanded
  $('office').classList.toggle('expanded',expanded)
  $('planToggle').setAttribute('aria-pressed',showPlans)
}
$('motion').onclick=()=>{paused=!paused;floorControls()}
$('expand').onclick=()=>{expanded=!expanded;floorControls()}
$('planToggle').onclick=()=>{
  showPlans=!showPlans
  for(const r of rooms)r.page=0
  floorControls();drawFloor()
}
function choose(n,id=''){
  autoSelect=false;office=n;chosen=id;section='Overview';expanded=false
  if(id)rooms[n].page=Math.max(0,Math.floor(forOffice(n).findIndex(a=>a.id===id)/(rooms[n].wide?4:5)))
  floorControls();drawFloor()
  if(matchMedia('(max-width:1000px)').matches)$('inspector').scrollIntoView({block:'start'})
}
function drawFloor(){
  const metrics=[
    ['agents','Sessions',current.length,()=>filterAgents()],
    ['pulse','Working',current.filter(a=>a.state==='Working').length,()=>filterAgents('Working')],
    ['clock','Waiting',current.filter(a=>a.state==='Waiting').length,()=>filterAgents('Waiting')],
    ['success','Completed',current.filter(a=>a.state==='Completed').length,()=>filterAgents('Completed')],
    ['error','Needs attention',current.filter(alertState).length,()=>filterAgents('Needs attention')],
    ['inbox','Pending requests',requests.filter(r=>statusOf(r)==='Pending').length,()=>showInbox(null,true)]
  ]
  for(const [symbol,title,value,fn] of metrics){
    let b=$('metric'+symbol)
    if(!b){
      b=button('',fn,'metric '+symbol)
      b.id='metric'+symbol
      b.append(box('metricIcon',icon(symbol)),box('metricText',node('strong'),node('span',title)))
      $('stats').append(b)
    }
    b.querySelector('strong').textContent=connected&&(symbol!=='inbox'||!health.requestError)?value:'—'
  }
  const {total,open,available,occupied,capacity,auto,detected}=snapshot.seating
  $('planCount').textContent=total
  $('planList').hidden=!showPlans
  if(showPlans){
    const source=auto?(settings.seatLimit?'Custom limit':detected.source)+' · '+capacity+' seats':'Manual seating'
    const label=source+' · '+occupied+' seated · '+available+' open'
    if($('planList').dataset.label!==label){
      $('planList').dataset.label=label
      $('planList').replaceChildren(node('p',label),button('Edit seating',openSettings,'link'))
    }
  }
  const order=settings.order.filter(n=>n!==11||forOffice(11).length||showPlans&&open[11])
  if(!order.includes(office))office=0
  if(autoSelect){
    const active=current.find(a=>officeOf(a)!==-1&&a.state==='Working')||current.find(a=>officeOf(a)!==-1)
    const lead=byId(active?.parent)
    const selected=lead&&!lead.archived&&officeOf(lead)!==-1?lead:active
    office=selected?officeOf(selected):0
    chosen=selected?.id||''
  }
  if($('map').dataset.order!==order.join()){
    $('map').dataset.order=order.join()
    rooms[0].wide=order.length===11
    rooms[0].room.classList.toggle('wide',rooms[0].wide)
    rooms[0].canvas.width=rooms[0].wide?768:384
    rooms[0].signature=''
    $('map').replaceChildren(...order.map(n=>rooms[n].room))
  }
  for(const i of order)fillRoom(rooms[i])
  const off=current.filter(a=>officeOf(a)===-1).length
  $('coverage').textContent=order.length+' offices  ·  Last 24 hours'+(off?'  ·  '+off+' off floor':'')
  sizeFloor()
  const list=forOffice(office),a=list.find(x=>x.id===chosen)||list[0]
  panel($('inspector'),a,false,list,order)
  const events=data.flatMap(a=>a.events.map(e=>({...e,agent:a.id}))).sort((a,b)=>b.time-a.time).slice(0,5)
  const sig=JSON.stringify(events)
  if($('recent').dataset.sig!==sig){$('recent').dataset.sig=sig;feed($('recent'),events,false)}
}
function inspect(id){
  detailId=id;section='Overview';detail()
  if(!$('details').open)$('details').showModal()
}
function detail(){panel($('detailPanel'),byId(detailId),true)}
function exitDetails(){if($('details').open)$('details').close()}
const tabs=['Overview','Activity','Files','Requests','History']
function delegation(children,lead,full){
  const group=box('summary delegation',node('small','Delegated work · '+children.length))
  for(const child of full?children:children.slice(0,3)){
    const link=button('',()=>inspect(child.id),'row')
    const task=child.turn?.task||(settings.hideText?'Task hidden':roleLabel(child))
    link.append(box('who',node('strong',display(child)),node('span',task)),badge(child))
    group.append(link)
  }
  if(!full&&children.length>3)group.append(button('View all workers',()=>inspect(lead.id),'link'))
  return group
}
function panel(host,a,full,list=[],order=[]){
  const n=full&&a?officeOf(a):office
  const sig=JSON.stringify([n,a?.id,section,settings.version,list.map(x=>x.id).sort(),order,!!a,snapshot.seating.open[n]])
  if(host.dataset.sig!==sig){
    host.dataset.sig=sig
    const tools=box('actions')
    const title=node('h2',settings.names[n]||'Off floor')
    if(full)tools.append(smallButton('close','Close details',exitDetails))
    else{
      const step=delta=>choose(order[(order.indexOf(n)+delta+order.length)%order.length])
      tools.append(smallButton('left','Previous office',()=>step(-1)),smallButton('right','Next office',()=>step(1)))
      if(a)tools.append(smallButton('expand','Expand agent details',()=>inspect(a.id)))
    }
    const emblem=node('canvas',null,'emblem')
    emblem.width=emblem.height=11;target(emblem);symbol(Math.max(n,0),1,2)
    const top=box('panelHead',box('row',node('small',full?'SESSION DETAILS':'OFFICE '+String(n+1).padStart(2,'0')),tools),box('roomName',emblem,title))
    host.replaceChildren(top)
    if(!a){
      const count=snapshot.seating.open[n]
      const title=count?count+' open seat'+(count===1?'':'s'):'No recent sessions'
      const help=snapshot.seating.auto?'Matching sessions appear here automatically. You can also move a session from Agents.':'Assign a session from Agents or reserve desks in settings.'
      host.append(box('emptyRoom',icon('agents'),node('h2',full?'Session unavailable':title),node('p',help),button('View agents',()=>{exitDetails();filterAgents()}),button('Edit seating',openSettings,'link')))
      return
    }
    if(list.length>1){
      const picker=node('select')
      picker.setAttribute('aria-label','Select a desk')
      for(const person of list)picker.add(new Option(display(person),person.id))
      picker.value=a.id
      picker.onchange=()=>choose(n,picker.value)
      top.append(picker)
    }
    const topCard=box('agentHead',avatar(a),box('who',node('strong',display(a)),node('span',roleLabel(a))),badge(a))
    const strip=box('strip')
    for(const label of tabs){
      const b=button(label,()=>{
        section=label
        full?detail():drawFloor()
        host.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
      })
      b.setAttribute('aria-pressed',section===label)
      strip.append(b)
    }
    host.append(topCard,strip,box('panelBody'))
    if(full){
      const footer=box('panelFoot',officeSelect(a))
      if(a.managed)footer.append(button('View jobs',()=>{exitDetails();location.hash='jobs'},'primary','layers'))
      else if(snapshot.queue&&!a.worker)footer.append(button('Queue follow-up',()=>compose(a),'primary','update'))
      host.append(footer)
    }
  }
  if(!a)return
  const body=host.querySelector('.panelBody')
  host.querySelector('.state').replaceWith(badge(a))
  const related=requests.filter(r=>linked(a,r))
  const parent=byId(a.parent)
  const children=section==='Overview'?(full?data:current).filter(b=>b.parent===a.id).sort(byStatus):[]
  const team=children.map(b=>[b.id,status(b),b.turn?.task])
  const version=JSON.stringify([a.time,a.state,a.usage,a.tests,a.operation,related,git.files?.length,connected,parent?.id,team])
  if(body.dataset.version===version)return
  body.dataset.version=version
  const turn=a.turn
  const open=turn&&!turn.end
  const restore=body.contains(document.activeElement)?document.activeElement.textContent:null
  body.replaceChildren()
  if(section==='Overview'){
    const task=box('taskBox',node('small',open?'CURRENT TASK':'LAST TASK'),node('p',turn?.task||(settings.hideText?'Task hidden by privacy setting':'Task not reported')))
    body.append(task)
    if(a.parent)body.append(parent?button('Managed by '+display(parent),()=>inspect(parent.id),'link','tree'):node('p','Parent unavailable'))
    if(children.length)body.append(delegation(children,a,full))
    if(a.reason)body.append(node('p',a.reason,'danger'))
    const elapsed=turn?node('time',duration((turn.end||Date.now())-turn.start)):'—'
    if(open&&!a.archived&&a.state!=='Quiet'&&connected)elapsed.dataset.start=turn.start
    else if(open)elapsed.textContent=duration(a.time-turn.start)+' observed'
    const lastEvent=node('time',clock(a.time));lastEvent.title=when(a.time)
    body.append(box('facts',pair(open?'Elapsed':'Duration',elapsed),pair('Last event',lastEvent)))
    const log=a.events.find(e=>e.kind!=='result')
    const next=box('operation',icon('tool'),box('who',node('small',a.operation?'OPERATION':'LATEST EVENT'),node('strong',a.operation||log?.action||'No operation')))
    body.append(next)
    if(turn?.update)body.append(box('summary',node('small',turn.result?'RESULT':'LATEST UPDATE'),node('p',turn.update)))
    if(full){
      body.append(box('facts',pair('Start',when(turn?.start)),pair('Tools this turn',turn?.tools||0),pair('Session tokens',format(a.usage?.total)),pair('Turn errors',turn?.errors||0),pair('Model',a.model||'Unknown'),pair('Session ID',a.id.slice(0,10))))
      if(a.tests)body.append(pair('Last tests · '+when(a.tests.time),a.tests.passed+' passed · '+a.tests.failed+' failed'))
    }else body.append(button('View agent details',()=>inspect(a.id),'more','right'))
  }
  if(section==='Activity'){
    const list=box('compact')
    feed(list,full?a.events:a.events.slice(0,5))
    body.append(list,button('All activity',()=>{exitDetails();showActivity(a.id)},'link'))
  }
  if(section==='Files'){
    body.append(node('small','REPORTED SESSION EDITS'),...fileList(a.files),node('p','Shell edits may only appear in the project’s Git changes.','hint'),button('Workspace changes',()=>{exitDetails();location.hash='files'},'link'))
  }
  if(section==='Requests'){
    for(const r of related)body.append(box('row',node('span',r.item),node('small',statusOf(r))))
    if(!related.length)body.append(empty('No requests for this agent.'))
    body.append(button('View requests',()=>{exitDetails();showInbox(a)},'link'),button('Add request',()=>{exitDetails();openRequest({agent:display(a)})},'primary'))
  }
  if(section==='History'){
    body.append(box('facts',pair('Turns',a.turnCount),pair('Completed',a.completed),pair('Events',a.eventCount),pair('Errors',a.errors)),button('Browse turn history',()=>{exitDetails();showActivity(a.id,'turns')},'link'))
  }
  if(restore)[...body.querySelectorAll('button')].find(b=>b.textContent===restore)?.focus({preventScroll:true})
}
for(let i=0;i<12;i++)makeRoom(i)
floorControls()
setInterval(()=>{
  if(paused||document.hidden||!connected||localView!=='office')return
  tick++
  for(const room of rooms)if(room.people.some(a=>a.state==='Working'))paintRoom(room)
},235)
boot()
