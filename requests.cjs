const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')

// Read only the public permission question. Never evaluate a session's tool input.
function permission(p, agent, time) {
  if (!p.call_id || !Number.isFinite(time)) return
  let question
  if (p.type === 'function_call' && p.name === 'exec_command') {
    let args
    try { args = JSON.parse(p.arguments) } catch { return }
    if (args?.sandbox_permissions === 'require_escalated') question = args.justification
  } else if (p.type === 'custom_tool_call' && p.name === 'exec') {
    const input = p.input || ''
    if (!/^\s*(?:\/\/ @exec:[^\n]*\n\s*)?(?:(?:text|notify)\s*\(\s*|(?:const|let|var)\s+\w+\s*=\s*)?\(*\s*await\s+tools\.exec_command\s*\(\s*\{/.test(input) ||
        !/["']?sandbox_permissions["']?\s*:\s*["']require_escalated["']/.test(input)) return
    const match = input.match(/["']?justification["']?\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/)
    if (!match) return
    try {
      question = match[1][0] === '"' ? JSON.parse(match[1]) : match[1].slice(1,-1).replace(/\\'/g,"'")
    } catch { return }
  }
  if (typeof question !== 'string' || !question.trim()) return
  const [what, use] = question.trim().replace(/^May I /i,'').replace(/\?$/, '').split(/,? so (?:I|we) can /i, 2)
  const name = use && what && what.length<=120 ? what[0].toUpperCase()+what.slice(1) : 'Command permission'
  return {
    id:p.call_id, time:new Date(time).toISOString(), agent, item:name,
    why:use ? 'This command needs access outside the sandbox.' : question.slice(0,500),
    use:use ? (use[0].toUpperCase()+use.slice(1)).slice(0,500) : '',
    cost:'Unknown'
  }
}

function store(file = path.join(__dirname,'requests.json')) {
  function list(permissions) {
    let saved = []
    try {
      saved = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/, ''))
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    const rows = new Map(saved.map(row => [row.id, row]))
    for (const row of permissions) {
      if (!rows.has(row.id)) rows.set(row.id, {...row, temporary:true})
    }
    return [...rows.values()].sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))
  }

  function write(rows){
    const temp=file+'.'+randomUUID()+'.tmp'
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(temp,JSON.stringify(rows.filter(r=>!r.temporary),null,2)+'\n',{flag:'wx',mode:0o600})
    fs.renameSync(temp,file)
  }
  function save(body, permissions){
    const rows=list(permissions)
    const previous=body?.id?rows.find(r=>r.id===body.id):null
    if(body?.id&&!previous)throw Error('Request expired. Refresh before editing.')
    if(previous && (previous.version||0)!==(body.version||0))throw Error('Request changed. Reopen it before editing.')
    if(!['Unknown','Free','Paid'].includes(body?.cost))throw Error('Select a cost.')
    const row={id:previous?.id||randomUUID(),time:previous?.time||new Date().toISOString(),
      version:(previous?.version||0)+1,history:previous?.history||[],logged:!!(previous?.temporary||previous?.logged||previous?.id.startsWith('call_'))}
    for(const [field,length] of Object.entries({agent:80,item:120,why:500,use:500})){
      const value=typeof body[field]==='string'&&body[field].trim()
      if(!value||value.length>length)throw Error('Fill in all request details.')
      row[field]=value
    }
    if(body.cost==='Paid'&&typeof body.price==='string')row.price=body.price.trim().slice(0,80)
    row.cost=body.cost
    if(previous?.agentId||body.agentId)row.agentId=previous?.agentId||body.agentId
    if(previous&&previous.logged)row.original=previous.original
    if(previous?.temporary)row.original={item:previous.item,why:previous.why,use:previous.use}
    write([row,...rows.filter(r=>r.id!==row.id)])
    return row
  }
  function decide(body){
    const rows=list([]),row=rows.find(r=>r.id===body.id)
    if(!row||row.logged||row.id.startsWith('call_'))throw Error('Only manual requests can be reviewed.')
    if(!['Approved','Denied'].includes(body.status))throw Error('Choose a decision.')
    if((row.version||0)!==body.version)throw Error('Request changed. Review the new details.')
    row.version=body.version+1
    row.history??=[]
    row.history.push({at:Date.now(),status:body.status,version:row.version,details:{agent:row.agent,item:row.item,why:row.why,use:row.use,cost:row.cost,price:row.price}})
    write(rows)
    return row
  }
  return {list,save,decide}
}
module.exports={permission,store}
