const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {permission,store} = require('./requests.cjs')

const event = {
  type:'custom_tool_call', name:'exec', call_id:'call_test',
  input:'await tools.exec_command({cmd:"private", sandbox_permissions:"require_escalated", justification:"May I start the server so I can check the dashboard?"})'
}
const logged = permission(event, 'Lead', 123456)
test('only permission questions are imported, without the command or a guessed price',()=>{
  assert.equal(logged.cost,'Unknown')
  assert.equal(logged.use,'Check the dashboard')
  assert.ok(!JSON.stringify(logged).includes('private'))
  assert.equal(permission({...event,input:'await tools.exec_command({cmd:"check"})'},'Lead',1),undefined)
  const args = {sandbox_permissions:'require_escalated',justification:'Allow this task?'}
  const normal = permission({name:'exec_command',type:'function_call',call_id:'abc',arguments:JSON.stringify(args)}, 'Build',1)
  assert.equal(normal.why,args.justification)
  assert.equal(normal.use,'')
})

test('save, reload, edit, validate and deduplicate without changing live records',t=>{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-test-'))
  const file = path.join(dir,'requests.json')
  fs.writeFileSync(file,'[]')
  t.after(()=>{fs.unlinkSync(file); fs.rmdirSync(dir)})
  const db = store(file)
  const items = [logged,logged]
  assert.equal(db.list(items).length,1)
  const sample = {agent:'Artist',item:'Icons',why:'No icons',use:'Draw the toolbar',cost:'Paid',price:'$12 per month'}
  const added = db.save(sample,items)
  assert.deepEqual(store(file).list([]),[added])
  assert.equal(added.price,sample.price)
  db.save({...added,cost:'Free'},items)
  assert.equal(db.list([])[0].price,undefined)
  db.save({...logged,cost:'Free'},items)
  assert.equal(db.list(items).length,2)
  assert.equal(db.list([]).length,2)
  assert.throws(()=>db.save({...sample,why:' '},items))
  assert.throws(()=>db.save({...sample,cost:'Invalid'},items))
  assert.throws(()=>db.save({...sample,id:'missing'},items))
  assert.equal(store(file).list(items).length,2)
})
