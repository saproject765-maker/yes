const fs=require('node:fs'),path=require('node:path')
const {createHash}=require('node:crypto')
const {permission}=require('./requests.cjs')
const hash=value=>createHash('sha256').update(value).digest('hex')
const key=dir=>process.platform==='win32'?path.resolve(dir).toLowerCase():path.resolve(dir)

// Only visible task summaries and structured results leave this process.
// Never return raw commands, tool output, environment or private reasoning.
function excerpt(value,limit=200){
  const s=String(value||'').replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g,'[code]')
    .replace(/(?:https?:\/\/|file:\/\/)\S+/gi,'[link]')
    .replace(/(?:[a-z]:\\users\\|\/(?:Users|home)\/)[^\s\\\/]+/gi,'~')
    .replace(/(?:password|secret|token|api[_ -]?key|authorization|bearer)\s*[:= ]\s*\S+|(?:gh[pousr]_|github_pat_|sk-)[\w-]+|[a-zA-Z0-9_=-]{36,}/gi,'[redacted]')
    .replace(/\s+/g,' ').trim()
  return s.length>limit?s.slice(0,limit-1)+'…':s
}
function commandName(i){
  const raw=(Array.isArray(i.command)?i.command.at(-1):i.command)||''
  if(/(?:^|[;\n&|])\s*node --test\b/i.test(raw))return 'Run node --test'
  if(/\|\s*(?:Set|Add)-Content\b[^\r\n]*$/i.test(raw))return 'Write project file'
  const match=String(raw).trim().match(/^(git (?:status|log|diff|branch|fetch|pull|clone|add|commit|push)|node --test|npm (?:test|install|run build)|cargo (?:test|build|check)|pytest|Get-ChildItem|Get-Content|Select-String|Set-Content|node|python|rg|ls|cat|codex --help)\b/i)
  return match?'Run '+match[1]:'Run local command'
}
function testCounts(i){
  if(!/^(?:Run node --test|Run npm test|Run pytest|Run cargo test)$/i.test(commandName(i)))return
  const out=String(i.aggregated_output||'')
  const pass=out.match(/(?:^|\n).{0,5}pass\s+(\d+)/i)||out.match(/(\d+) passed/)
  const fail=out.match(/(?:^|\n).{0,5}fail\s+(\d+)/i)||out.match(/(\d+) failed/)
  if(pass||fail)return {passed:Number(pass?.[1]||0),failed:Number(fail?.[1]||0)}
}
function taskLabel(path){
  const name=String(path||'').split('/').at(-1)
  if(!/^[a-z0-9_-]+$/i.test(name))return ''
  return excerpt(name,64).replace(/[_-]+/g,' ').replace(/^./,c=>c.toUpperCase()).replace(/\b(qa|ui|ux|npc)\b/gi,s=>s.toUpperCase())
}
function session(p,dir){
  const sub=p.source?.subagent?.thread_spawn
  const worker=!!(p.source?.subagent||p.agent_role||p.agent_nickname||p.thread_source==='subagent')
  const taskName=String(p.agent_path||sub?.agent_path||'').split('/').at(-1)
  const historyStart=worker&&Number.isSafeInteger(p.subagent_history_start_ordinal)?p.subagent_history_start_ordinal:0
  const role=p.agent_role||sub?.agent_role
  const roleFromTask=worker&&!!taskName&&(!role||role==='default'||role==='worker')
  return {id:hash(p.id),uuid:p.id,dir,worker,name:excerpt(p.agent_nickname||sub?.agent_nickname||p.agent_role||(worker?'Worker':'Lead'),48),
    role:excerpt(roleFromTask?taskName:role,48),roleFromTask,parent:sub?.parent_thread_id?hash(sub.parent_thread_id):null,
    assignment:worker?taskLabel(taskName):'',historyStart,ordinal:0,
    time:0,events:[],turns:[],permissions:[],calls:new Map(),files:new Map(),errors:0,recentErrors:[]}
}
const toolLabels={exec:'Local tool',exec_command:'Run local command',js:'Browser interaction',apply_patch:'Edit files',wait:'Wait for result',wait_agent:'Wait for agents',spawn_agent:'Delegate work',followup_task:'Assign follow-up',list_agents:'Check worker status',interrupt_agent:'Stop worker',send_message:'Send update',request_user_input_async:'Ask for input',request_user_input:'Ask for input',sleep:'Scheduled wait'}
function usage(u){
  if(Number.isFinite(u?.total_tokens))return {total:u.total_tokens,input:u.input_tokens||0,output:u.output_tokens||0,cached:u.cached_input_tokens||0}
}
function consume(a,row){
  // Forked sessions replay the parent's records with fresh timestamps.
  // The metadata is row zero. Ignore everything before this worker's history.
  if(++a.ordinal<a.historyStart)return
  const p=row.payload||{},time=Date.parse(row.timestamp)
  if(!Number.isFinite(time))return
  const t=p.type
  function log(kind,action,detail='',extra={}){
    a.time=time
    a.events.push({time,action,kind,detail,...extra})
  }
  function start(id){
    if(a.turn?.state==='Working'){
      a.turn.state='Interrupted'
      a.turn.end=a.time
    }
    a.calls.clear()
    a.turn={id,start:time,task:a.assignment,state:'Working',errors:0,update:'',tools:0}
    a.turns.push(a.turn)
    a.operation=''
    a.problem=''
    log('start','Turn started')
  }
  function finish(state,action){
    if(a.turn){a.turn.end=time;a.turn.state=state}
    a.calls.clear()
    a.operation=''
    a.problem=state==='Error'?action:''
    log(state==='Completed'?'success':state==='Error'?'error':'stop',action)
  }
  function failure(reason){
    a.errors++
    if(a.turn)a.turn.errors++
    a.problem=reason
    a.recentErrors.push({action:reason,time})
    if(a.recentErrors.length>30)a.recentErrors.shift()
    log('error',reason)
  }
  function message(text,user,final=false){
    // The queue may have pruned this run, or the log can arrive before the
    // scheduler records its thread ID. Never publish a worker's control prompt.
    if(user&&String(text).startsWith('Studio HQ assignment. You are a scheduled worker.')){
      a.managed=true
      a.worker=!String(text).includes('\nYou are the management-only Lead.')
      a.name=a.worker?'Worker':'Lead'
      text='Studio HQ assignment'
    }
    if(a.managed&&!user)return
    const s=excerpt(text,240)
    if(!s||s.startsWith('::browser-complete')||s.startsWith('<'))return
    if(!a.turn)start(p.turn_id)
    const field=user?'task':'update'
    if(!user&&final)a.turn.result=true
    if(a.turn[field]===s)return
    a.turn[field]=s
    log(user?'task':'update',user?'Task received':final?'Result':'Progress update',s)
  }
  if(row.type==='token_usage_record'){
    a.usage=usage(p.thread_token_usage)||a.usage
    a.model=excerpt(p.model,64)
    if(a.turn)a.turn.tokens=usage(p.turn_token_usage)?.total
    return
  }
  if(row.type==='turn_context'){a.model=excerpt(p.model,64);return}
  if(row.type==='response_item'){
    if(t==='function_call'||t==='custom_tool_call'){
      const name=String(p.name||'').split('.').pop()
      let label=Object.hasOwn(toolLabels,name)?toolLabels[name]:excerpt(name.replaceAll('_',' '),60)
      if(name==='js'){
        try{label=excerpt(JSON.parse(p.arguments).title,100)||label}catch{}
      }
      const request=permission(p,a.name,time)
      if(request){
        request.agentId=a.id
        for(const k of ['item','why','use'])request[k]=excerpt(request[k],500)
        a.permissions.push(request)
      }
      const wait=['wait','wait_agent','sleep','request_user_input'].includes(name)
      a.calls.set(p.call_id,{label,time,wait})
      a.operation=label
      if(a.turn)a.turn.tools++
      log('tool',label)
    }else if(t==='function_call_output'||t==='custom_tool_call_output'){
      const call=a.calls.get(p.call_id)
      if(!call)return
      a.calls.delete(p.call_id)
      a.time=time
      const result=typeof p.output==='string'?p.output:p.output?.[0]?.text
      if(!call.handled){
        if(/^(?:Script failed|Error:|Tool failed|failed to|execution error)/i.test(result||''))failure(call.label+' failed')
        else {a.problem='';log('result',call.label+' returned','',{ms:time-call.time})}
      }
      a.operation=Array.from(a.calls.values()).at(-1)?.label||''
    }
    return
  }
  if(row.type!=='event_msg')return
  if(t==='task_started'){start(p.turn_id);return}
  if(t==='task_complete'){finish('Completed','Turn completed');return}
  if(t==='turn_aborted'){finish('Stopped','Turn stopped');return}
  if(t==='error'||t==='task_failed'){
    a.errors++
    if(a.turn)a.turn.errors++
    finish('Error','Turn failed')
    return
  }
  if(t==='token_count'){
    // Legacy snapshots can omit compaction usage already reported for this thread.
    const u=usage(p.info?.total_token_usage)
    if(u&&(!a.usage||u.total>a.usage.total))a.usage=u
    return
  }
  if(t==='user_message'){message(p.message,true);return}
  if(t==='agent_message'){message(p.message,false,p.phase==='final_answer');return}
  if(!['item_completed','item_started','exec_command_end','patch_apply_end'].includes(t))return
  const i=p.item||p
  if(t==='item_started'){
    if(i.type==='CommandExecution')a.operation=commandName(i)
    else if(i.type==='FileChange')a.operation='Editing files'
    else if(i.type==='McpToolCall')a.operation='Using '+excerpt(i.tool,50)
    else return
    a.time=time
    return
  }
  if(i.type==='UserMessage'||i.type==='AgentMessage'){
    message(i.content?.filter(x=>x.type?.toLowerCase()==='text').map(x=>x.text).join(' '),i.type==='UserMessage',i.phase==='final_answer')
    return
  }
  if(i.type==='SubAgentActivity'){
    if(i.kind==='started')log('task','Worker started',taskLabel(i.agent_path))
    if(i.kind==='completed')log('update','Worker turn ended',taskLabel(i.agent_path))
    return
  }
  const failed=/failed|declined|denied|error/i.test(i.status)||i.success===false||Number(i.exit_code)>0
  const ms=Number.isFinite(p.completed_at_ms)&&Number.isFinite(p.started_at_ms)?p.completed_at_ms-p.started_at_ms:undefined
  const call=Array.from(a.calls.values()).at(-1)
  if(i.type==='CommandExecution'||t==='exec_command_end'){
    const title=commandName(i),tests=testCounts(i)
    if(call)call.handled=true
    if(tests)a.tests={...tests,time}
    const detail=tests?tests.passed+' passed · '+tests.failed+' failed':Number.isInteger(i.exit_code)?'Exit '+i.exit_code:''
    if(failed)failure(title+' failed'+(detail?' · '+detail:''))
    else {
      a.problem=''
      log('success',title,detail,{ms})
      const cmd=Array.isArray(i.command)?i.command.at(-1):i.command
      const written=String(cmd||'').match(/\|\s*(?:Set|Add)-Content\s+(?:-LiteralPath\s+)?['"]?([\w.-]+\.[a-z0-9]+)['"]?(?:\s+-Encoding\s+utf8)?\s*$/i)
      if(written&&i.cwd&&key(i.cwd)===key(a.dir)){
        const file=written[1]
        a.files.set(file,{file,action:'Written',time})
        log('file','Wrote file',file)
      }
    }
  }else if(i.type==='McpToolCall'||i.type==='CollabAgentToolCall'){
    if(call)call.handled=true
    const title=i.tool==='js'&&call?call.label:excerpt(i.tool||'Agent operation',58).replaceAll('_',' ')
    if(failed)failure(title+' failed')
    else {a.problem='';log('success',title,'',{ms})}
  }else if(i.type==='FileChange'||t==='patch_apply_end'){
    if(call)call.handled=true
    if(failed){failure('File edit failed');return}
    const changes=Array.isArray(i.changes)?i.changes:Object.entries(i.changes||{}).map(([file,data])=>({path:file,kind:data?.type}))
    for(const change of changes){
      if(typeof change.path!=='string')continue
      const file=path.relative(a.dir,path.resolve(a.dir,change.path))
      if(!file||file.startsWith('..')||path.isAbsolute(file))continue
      const kind=String(change.kind?.type||change.kind||'')
      const action=/add|create/i.test(kind)?'Added':/delete|remove/i.test(kind)?'Deleted':'Modified'
      a.files.set(file,{file,action,time})
      log('file',action,file)
    }
    a.problem=''
  }
}
function summarize(a,now=Date.now()){
  const turn=a.turn
  let state=turn?.state||'Unknown'
  const call=Array.from(a.calls.values()).at(-1)
  let reason=''
  if(state==='Working'){
    if(now-a.time>180000){
      state='Quiet'
      reason='No activity for 3+ minutes. Work may still be running.'
    }else if(call?.wait){state='Waiting';reason='Waiting for a response'}
    else if(a.problem&&!call){state='Error';reason=a.problem}
  }
  return {id:a.id,name:a.name,worker:a.worker,parent:a.parent,role:a.role,time:a.time,state,reason,
    operation:a.operation||'',turn,model:a.model,usage:a.usage,tests:a.tests,errors:a.errors,
    events:a.events.slice(-12).reverse(),eventCount:a.events.length,files:[...a.files.values()].sort((x,y)=>y.time-x.time),
    recentErrors:a.recentErrors.filter(e=>now-e.time<3600000).slice(-8).reverse(),
    turnCount:a.turns.length,completed:a.turns.filter(t=>t.state==='Completed').length,
    archived:now-a.time>86400000}
}

// Tail changed files, reconcile occasionally for lost filesystem notifications.
function createIndex(root,dirs){
  const cache=new Map(),dirty=new Set(),issues=new Set(),allowed=new Map(dirs.map(d=>[key(d),d]))
  let watcher,timer,draining=false,scanning=false,ready=false,closed=false,initial=true
  async function update(file){
    let fd
    try{
      const stat=await fs.promises.lstat(file)
      if(!stat.isFile())return
      let r=cache.get(file)
      if(!r||r.ino!==stat.ino||stat.size<r.pos||(r.pos===stat.size&&stat.mtimeMs!==r.modified)){
        r={pos:0,rest:Buffer.alloc(0),ino:stat.ino}
        cache.set(file,r)
      }
      if(r.skip||stat.size===r.pos){issues.delete(file);return}
      r.modified=stat.mtimeMs
      fd=await fs.promises.open(file,'r')
      while(r.pos<stat.size&&!r.skip){
        const block=Buffer.allocUnsafe(Math.min(r.agent?262144:8192,stat.size-r.pos))
        const {bytesRead}=await fd.read(block,0,block.length,r.pos)
        if(!bytesRead)break
        r.pos+=bytesRead
        const data=Buffer.concat([r.rest,block.subarray(0,bytesRead)])
        let offset=0,end
        while((end=data.indexOf(10,offset))>=0){
          const from=offset
          offset=end+1
          if(r.discard){r.discard=false;continue}
          try{
            const row=JSON.parse(data.toString('utf8',from,end))
            if(!r.agent){
              const p=row.payload
              if(row.type!=='session_meta'||!p?.id||!p.cwd||!allowed.has(key(p.cwd))||
                p.thread_source==='guardian_review'||p.source?.subagent?.other==='guardian'){r.skip=true;break}
              r.agent=session(p,allowed.get(key(p.cwd)))
            }else consume(r.agent,row)
          }catch{r.damaged=true}
        }
        r.rest=r.skip?Buffer.alloc(0):Buffer.from(data.subarray(offset))
        if(r.rest.length>16*1024*1024){r.rest=Buffer.alloc(0);r.discard=true;r.damaged=true}
      }
      issues.delete(file)
    }catch(err){
      if(err.code==='ENOENT'){cache.delete(file);issues.delete(file)}
      else issues.add(file)
    }finally{await fd?.close().catch(()=>{})}
  }
  async function drain(){
    if(draining||closed)return
    draining=true
    try{
      while(dirty.size&&!closed){
        const file=dirty.values().next().value
        dirty.delete(file)
        await update(file)
      }
      if(!initial)ready=true
    }finally{draining=false}
  }
  function enqueue(relative){
    if(!relative?.endsWith('.jsonl'))return
    const file=path.resolve(root,relative)
    if(file.startsWith(root+path.sep))dirty.add(file)
  }
  async function scan(){
    if(scanning||closed)return
    scanning=true
    try{
      const files=await fs.promises.readdir(root,{recursive:true})
      const found=new Set()
      for(const f of files.reverse())if(f.endsWith('.jsonl')){enqueue(f);found.add(path.resolve(root,f))}
      for(const file of cache.keys())if(!found.has(file))cache.delete(file)
      issues.delete(root)
      if(!watcher&&!closed){
        watcher=fs.watch(root,{recursive:true},(_,name)=>{
          if(name)enqueue(name)
          else scan()
          drain()
        })
        watcher.on('error',()=>{watcher?.close();watcher=null;issues.add(root)})
      }
    }catch{issues.add(root)}
    finally{scanning=false;initial=false;await drain()}
  }
  function start(){
    timer=setInterval(()=>{if(!watcher)scan();else{for(const [file,r] of cache)if(r.agent&&!r.skip&&!r.agent.turn?.end)dirty.add(file);drain()}},5000)
    const reconciliation=setInterval(scan,120000)
    timer.unref();reconciliation.unref()
    scan()
    return ()=>{closed=true;clearInterval(timer);clearInterval(reconciliation);watcher?.close()}
  }
  function snapshot(dir){
    const map=new Map()
    let damaged=0
    for(const r of cache.values()){
      const a=r.agent
      if(!a||a.dir!==dir||r.skip||!a.time)continue
      if(r.damaged)damaged++
      if(!map.has(a.id)||map.get(a.id).time<a.time)map.set(a.id,a)
    }
    const records=[...map.values()].sort((x,y)=>y.time-x.time)
    return {records,health:{ready,watching:!!watcher,issues:issues.size+damaged}}
  }
  return {start,scan,snapshot}
}
module.exports={createIndex,consume,session,summarize,hash,excerpt}
