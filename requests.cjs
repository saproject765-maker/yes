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

  function save(body, permissions) {
    const rows = list(permissions)
    const previous = body?.id ? rows.find(r => r.id === body.id) : null
    if (body?.id && !previous) throw new Error('Request expired. Refresh before editing.')
    if (!['Unknown','Free','Paid'].includes(body?.cost)) throw new Error('Select a cost.')
    const row = {id:previous?.id || randomUUID(), time:previous?.time || new Date().toISOString()}
    for (const [key, length] of Object.entries({agent:80,item:120,why:500,use:500})) {
      const value = typeof body[key] === 'string' && body[key].trim()
      if (!value || value.length > length) throw new Error('Fill in all request details.')
      row[key] = value
    }
    row.cost = body.cost
    if (row.cost === 'Paid' && typeof body.price === 'string') row.price = body.price.trim().slice(0,80)
    const saved = [row,...rows.filter(r => !r.temporary && r.id !== row.id)]
    const temp = file+'.'+randomUUID()+'.tmp'
    fs.writeFileSync(temp, JSON.stringify(saved,null,2)+'\n', {flag:'wx'})
    fs.renameSync(temp,file)
    return row
  }
  return {list, save}
}

module.exports = {permission, store}
