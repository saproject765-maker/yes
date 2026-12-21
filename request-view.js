let requests=[], page=0, editing='', revision=0
const form=$('requestForm'),fields=form.elements,pageSize=5
const stamp=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
function scopeOf(row){return row.version||0}
function historyOf(row){return (row.history||[]).map(e=>({...e,scope:e.version}))}
function statusOf(row){
  if(row.logged||row.temporary||row.id.startsWith('call_'))return 'Logged'
  const last=row.history?.at(-1)
  return last&&last.version===scopeOf(row)?last.status:'Pending'
}
function matchesRequest(row){
  return [row.agent,row.item,row.why,row.use].join(' ').toLowerCase().includes($('requestSearch').value.toLowerCase())
}
function sortedRows(){
  return [...requests].sort((a,b)=>Number(statusOf(b)==='Pending')-Number(statusOf(a)==='Pending')||Date.parse(b.time)-Date.parse(a.time))
}
function decisionButton(text,style,row,next){
  const button=document.createElement('button')
  button.className=style
  button.textContent=text
  button.setAttribute('aria-label',text+' · '+row.item)
  button.onclick=()=>reviewDecision(row,next)
  return button
}
function reviewDecision(row,next){
  const reviewedScope=scopeOf(row)
  const entries=historyOf(row)
  const modal=$('review'),confirm=$('confirmDecision')
  const approving=next==='Approved'
  $('reviewTitle').textContent=approving?'Approve this request?':(entries.at(-1)?.status==='Approved'?'Revoke approval and deny?':'Deny this request?')
  $('decisionDetails').replaceChildren()
  for(const [label,value] of [['Agent',row.agent],['Request',row.item],['Why needed',row.why],['Cost',[row.cost,row.price].filter(Boolean).join(' · ')],['Intended use',row.use]]){
    const dt=document.createElement('dt'),dd=document.createElement('dd')
    dt.textContent=label
    dd.textContent=value
    $('decisionDetails').append(dt,dd)
  }
  $('history').replaceChildren(...entries.map(e=>{
    const li=document.createElement('li')
    li.textContent=e.status+' · '+new Date(e.at).toLocaleString()+(e.scope===scopeOf(row)?'':' · Previous details')
    return li
  }))
  $('reviewError').hidden=true
  confirm.textContent=approving?'Confirm approval':'Confirm denial'
  confirm.className=approving?'primary':'deny'
  confirm.disabled=false
  confirm.onclick=async()=>{
    confirm.disabled=$('cancelDecision').disabled=true
    try{
      const updated=await post('/decision',{id:row.id,status:next,version:reviewedScope})
      revision++
      requests=requests.map(r=>r.id===row.id?updated:r)
      const entry=updated.history.at(-1)
      poll()
      modal.close()
      $('decisionNotice').textContent=next+' · '+row.item+' · '+clock(entry.at)
      $('decisionNotice').hidden=false
      $('statusFilter').value=''
      page=Math.floor(sortedRows().filter(matchesRequest).filter(r=>!$('filter').value||r.cost===$('filter').value).findIndex(r=>r.id===row.id)/pageSize)
      showRequests()
    }catch(e){
      $('reviewError').textContent=e.message
      $('reviewError').hidden=false
      confirm.disabled=false
    }finally{$('cancelDecision').disabled=false}
  }
  modal.showModal()
}
$('cancelDecision').onclick=()=>$('review').close()
$('review').oncancel=e=>{if($('cancelDecision').disabled)e.preventDefault()}
$('requestSearch').oninput=()=>{page=0;showRequests()}
function showRequests(){
  const filtered=sortedRows().filter(matchesRequest).filter(r=>(!$('filter').value||r.cost===$('filter').value)&&(!$('statusFilter').value||statusOf(r)===$('statusFilter').value))
  const n=filtered.length
  page=Math.max(0,Math.min(page,Math.ceil(n/pageSize)-1))
  const start=page*pageSize,end=Math.min(n,start+pageSize)
  const pending=requests.filter(r=>statusOf(r)==='Pending').length
  $('waiting').hidden=!pending; $('waiting').textContent=pending
  $('total').textContent=$('requestSearch').value||$('filter').value||$('statusFilter').value?n+' of '+requests.length:pending+' pending'
  $('empty').hidden=n>0
  $('empty').textContent=requests.length?'No requests match these filters.':'No requests recorded yet.'
  $('pages').hidden=n<=pageSize
  $('prev').disabled=!page
  $('next').disabled=end===n
  $('range').textContent=(start+1)+'–'+end+' of '+n
  $('rows').replaceChildren()
  for(const r of filtered.slice(start,end)){
    const tr=$('rows').insertRow()
    function cell(text,label){
      const td=tr.insertCell()
      td.textContent=text
      if(label)td.dataset.label=label
      return td
    }
    function note(td,text){
      const line=document.createElement('small')
      line.textContent=text
      td.append(line)
    }
    note(cell(r.agent),stamp.format(new Date(r.time)))
    const item=cell(r.item)
    const status=statusOf(r)
    if(status==='Pending'){
      tr.className='pending'
      note(item,'Pending')
    }
    if(r.temporary)note(item,'From session log')
    cell(r.why,'Why it’s needed')
    const cost=cell('','Cost'),badge=document.createElement('span')
    badge.className='badge '+r.cost
    badge.textContent=r.cost
    cost.append(badge)
    if(r.price)note(cost,r.price)
    cell(r.use||'Unspecified','Intended use')
    const decision=cell('')
    if(status==='Pending'){
      const actions=document.createElement('div')
      actions.className='decision-actions'
      actions.append(decisionButton('Approve','primary',r,'Approved'),decisionButton('Deny','deny',r,'Denied'))
      decision.append(actions)
    }else if(status==='Logged'||status==='Unavailable'){
      decision.className='audit'
      decision.textContent=status==='Logged'?'Logged':'Storage unavailable'
    }else{
      const badge=decisionButton(status,'decision-badge '+status,r,status==='Approved'?'Denied':'Approved')
      badge.title='View history or change decision'
      badge.append(' ▾')
      decision.append(badge)
      note(decision,stamp.format(new Date(historyOf(r).at(-1).at)))
      cell('')
      continue
    }
    if(status==='Logged'){cell('');continue}
    const edit=document.createElement('button')
    edit.className='edit'
    edit.title='Edit '+r.item
    edit.setAttribute('aria-label',edit.title)
    edit.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m15 5 4 4M4 16 17 3a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1z"/></svg>'
    edit.onclick=()=>openRequest(r)
    cell('').append(edit)
  }
}
$('filter').onchange=$('statusFilter').onchange=()=>{page=0;$('decisionNotice').hidden=true;showRequests()}
$('prev').onclick=()=>{page--;showRequests()}
$('next').onclick=()=>{page++;showRequests()}
fields.cost.onchange=()=>{$('priceField').hidden=fields.cost.value!=='Paid'}
function openRequest(row={}){
  editing=row.id||'';form.dataset.version=String(row.version||0)
  form.reset()
  $('agentNames').replaceChildren(...[...new Set([...data.map(display),...requests.map(r=>r.agent)])].map(name=>new Option(name,name)))
  for(const key of ['agent','cost','price','item','why','use']){
    if(row[key])fields.namedItem(key).value=row[key]
  }
  fields.cost.onchange()
  $('editorTitle').textContent=editing?'Edit request':'Add request'
  $('error').hidden=true
  $('editor').showModal()
}
$('add').onclick=()=>openRequest()
$('cancel').onclick=()=>$('editor').close()
form.onsubmit=async e=>{
  e.preventDefault()
  $('save').disabled=true
  $('cancel').disabled=true
  try{
    const values=Object.fromEntries(new FormData(form))
    const agentId=data.find(a=>display(a)===values.agent)?.id
    const row=await post('/requests',{...values,id:editing,version:Number(form.dataset.version),agentId})
    $('requestSearch').value=''
    revision++
    requests=[row,...requests.filter(r=>r.id!==row.id)].sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))
    $('filter').value=''
    $('statusFilter').value=''
    $('decisionNotice').hidden=true
    page=Math.floor(sortedRows().indexOf(row)/pageSize)
    showRequests()
    $('editor').close();poll()
  }catch(err){
    $('error').textContent=err.name==='Error'?err.message:'Could not confirm the save. Check the dashboard connection and try again.'
    $('error').hidden=false
  }finally{
    $('save').disabled=false
    $('cancel').disabled=false
  }
}
$('editor').oncancel=e=>{if($('save').disabled)e.preventDefault()}
