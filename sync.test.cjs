const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {sync,check}=require('./.codex/sync.cjs')
const {setTimeout:delay}=require('node:timers/promises')

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hq git test '))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const origin=path.join(dir,'origin'),local=path.join(dir,'checkout')
  const git=(cwd,...args)=>execFileSync('git',['-c','user.name=HQ Test','-c','user.email=test@example.invalid',
    '-c','commit.gpgSign=false','-c','core.hooksPath=',...args],{cwd,encoding:'utf8',stdio:'pipe'}).trim()
  const write=(cwd,name,text)=>fs.writeFileSync(path.join(cwd,name),text)
  function commit(cwd,name,text){
    write(cwd,name,text)
    git(cwd,'add','-f',name)
    git(cwd,'commit','-m','test')
  }
  git(dir,'init','-b','main',origin)
  write(origin,'.gitignore','ignored.txt\n')
  write(origin,'studio.js','')
  git(origin,'add','.gitignore','studio.js')
  commit(origin,'shared.txt','start')
  git(dir,'clone',origin,local)
  return {git,local,origin,write,commit}
}

test('each prompt fetches new commits, keeping unrelated local edits and local commits',async t=>{
  const {git,local,origin,write,commit}=fixture(t)
  const hook=require('./.codex/hooks.json').hooks.UserPromptSubmit[0].hooks[0]
  assert.ok(!hook.async)
  assert.match(await sync(local),/Up to date/)
  write(local,'shared.txt','mine')
  for(const text of ['first','second']){
    commit(origin,'new.txt',text)
    assert.match(await sync(local),/Fast-forwarded/)
    assert.equal(fs.readFileSync(path.join(local,'new.txt'),'utf8'),text)
    assert.equal(fs.readFileSync(path.join(local,'shared.txt'),'utf8'),'mine')
  }
  commit(local,'local.txt','local')
  assert.match(await sync(local),/already include/)
  const head=git(local,'rev-parse','HEAD')
  commit(origin,'remote.txt','remote')
  assert.match(await sync(local),/diverged/)
  assert.equal(git(local,'rev-parse','HEAD'),head)
  assert.equal(git(local,'stash','list'),'')
})

test('a conflicting edit, untracked file or ignored file is never overwritten',async t=>{
  for(const file of ['shared.txt','other.txt','ignored.txt']){
    const {git,local,origin,write,commit}=fixture(t)
    const head=git(local,'rev-parse','HEAD')
    git(local,'config','merge.autoStash','true')
    write(local,file,'keep')
    commit(origin,file,'incoming')
    assert.match(await sync(local),/Fast-forward failed/)
    assert.equal(fs.readFileSync(path.join(local,file),'utf8'),'keep')
    assert.equal(git(local,'rev-parse','HEAD'),head)
    assert.equal(git(local,'stash','list'),'')
  }
})

test('failed fetch, ongoing operations and detached checkouts do not apply an update',async t=>{
  const {git,local,origin,commit}=fixture(t)
  const head=git(local,'rev-parse','HEAD')
  commit(origin,'shared.txt','new')
  fs.mkdirSync(path.join(local,'.git','sequencer'))
  assert.match(await sync(local),/operation is in progress/)
  fs.rmdirSync(path.join(local,'.git','sequencer'))
  git(local,'remote','set-url','origin',path.join(local,'missing'))
  assert.match(await sync(local),/Could not fetch/)
  git(local,'switch','--detach')
  assert.match(await sync(local),/Unable to read/)
  assert.equal(git(local,'rev-parse','HEAD'),head)
})

test('dashboard refuses to auto-run builds from a different repository',async t=>{
  const {git,local,origin,commit}=fixture(t)
  const head=git(local,'rev-parse','HEAD')
  commit(origin,'shared.txt','incoming')
  assert.equal((await check(local,true)).state,'paused')
  assert.equal(git(local,'rev-parse','HEAD'),head)
})

test('Studio HQ workers skip the prompt Git sync',async t=>{
  const {local,origin,commit,git}=fixture(t)
  const head=git(local,'rev-parse','HEAD')
  commit(origin,'shared.txt','incoming')
  const hook=path.join(local,'.codex','sync.cjs')
  fs.mkdirSync(path.dirname(hook))
  fs.copyFileSync(path.join(__dirname,'.codex','sync.cjs'),hook)
  const message=execFileSync(process.execPath,[hook],{cwd:local,env:{...process.env,STUDIO_HQ_WORKER:'1'},encoding:'utf8'})
  assert.match(message,/Studio HQ assignment/)
  assert.equal(git(local,'rev-parse','HEAD'),head)
  assert.equal(git(local,'rev-parse','origin/main'),head)
})

test('automatic updates keep the port and last good build through a bad release',async t=>{
  const {local,origin,commit}=fixture(t)
  fs.mkdirSync(path.join(local,'.codex'))
  for(const file of ['updates.cjs','.codex/sync.cjs','server.cjs','project.cjs','requests.cjs','sessions.cjs','seating.cjs'])
    fs.copyFileSync(path.join(__dirname,file),path.join(local,file))
  for(const file of ['forms.css','studio.css','floor.js','art.js','request-view.js','jobs.css','jobs.js','asset-design.js'])
    fs.writeFileSync(path.join(local,file),'')
  fs.writeFileSync(path.join(local,'worker.cjs'),'exports.findCodex=()=>false')
  // A shared spy survives module cache invalidation across hot reloads.
  fs.writeFileSync(path.join(local,'integrations.cjs'),'exports.tools=()=>[]')
  fs.writeFileSync(path.join(local,'orchestrator.cjs'),`
    const state=require('./.codex/spy.cjs')
    exports.orchestrator=()=>{
      let live=false
      return {
        start(){
          live=true;state.starts++;state.active++;state.max=Math.max(state.max,state.active)
          if(state.reject){state.reject=false;throw Error('Activation failed')}
        },
        stop(){if(live)state.active--;live=false},
        busy(){return state.busy},
        snapshot(){return {jobs:[]}}
      }
    }
  `)
  const spy=path.join(local,'.codex','spy.cjs')
  fs.writeFileSync(spy,'module.exports={busy:true,starts:0,active:0,max:0}')
  const state=require(spy)
  fs.writeFileSync(path.join(local,'index.html'),'<html data-build="">Old page</html>')
  // Isolate the fixture from real session logs and the CLI.
  const entry=path.join(local,'server.cjs')
  fs.appendFileSync(entry,"\nmodule.exports.createApp=(roots,a,b,c,build)=>createApp(roots,__dirname,__dirname,()=>({total:45}),build)\n")
  const {serve}=require(path.join(local,'updates.cjs'))
  const server=await serve([local],{fetchBuild:dir=>check(dir),interval:250})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const url='http://127.0.0.1:'+server.address().port
  async function until(state,number){
    for(let i=0;i<150;i++){
      const {build}=await (await fetch(url+'/monitor')).json()
      if(build.state===state&&build.number===number)return build
      await delay(80)
    }
    assert.fail('Expected build '+number+' to be '+state)
  }
  await until('paused',1)
  assert.equal(state.active,1)
  state.busy=false
  await until('latest',1)
  commit(origin,'shared.txt','second')
  const next=await until('latest',2)
  assert.ok((await (await fetch(url)).text()).includes(next.head))
  commit(origin,'studio.js','broken(')
  await until('outdated',2)
  assert.equal(await (await fetch(url+'/studio.js')).text(),'')
  commit(origin,'studio.js','const fixed=true')
  await until('latest',4)
  assert.equal(await (await fetch(url+'/studio.js')).text(),'const fixed=true')
  assert.equal(state.starts,3)
  assert.equal(state.max,1)
  assert.equal(state.active,1)
  state.reject=true
  commit(origin,'shared.txt','third')
  await until('outdated',4)
  assert.equal(state.active,1)
  assert.equal(state.starts,5)
  await until('latest',5)
  assert.equal(state.max,1)
})
