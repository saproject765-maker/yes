// The prompt hook waits for this check. The dashboard uses the same async
// operations without blocking HTTP requests. Never forward prompt or Git text.
const fs=require('node:fs'),path=require('node:path')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const bundled=path.resolve(path.dirname(process.execPath),'../../native/git/cmd/git.exe')
const binary=process.platform==='win32'&&fs.existsSync(bundled)?bundled:'git'
const repository=/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)saproject765-maker\/yes(?:\.git)?\/?$/i
async function git(cwd,...args){
  const {stdout}=await exec(binary,['-c','core.hooksPath=','-c','core.fsmonitor=false',...args],{
    cwd,windowsHide:true,timeout:args[0]==='fetch'?15000:5000,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_SSH_COMMAND:'ssh -o BatchMode=yes'}
  })
  return stdout.trim()
}
async function revision(cwd){
  const head=await git(cwd,'rev-parse','HEAD')
  const number=Number(await git(cwd,'rev-list','--count',head))
  const modified=!!await git(cwd,'status','--porcelain','--untracked-files=normal','--','.')
  return {head,number,modified}
}

async function check(cwd,dashboard=false){
  let head,remote
  const result=(state,message)=>({state,message,head,remote})
  let failure='Unable to read the current Git branch or its upstream.'
  try{
    const branch=await git(cwd,'symbolic-ref','--quiet','--short','HEAD')
    const upstream=await git(cwd,'rev-parse','--symbolic-full-name','@{upstream}')
    if(upstream!=='refs/remotes/origin/'+branch)return result('paused','Skipped sync. No matching origin branch.')
    if(dashboard&&(branch!=='main'||await git(cwd,'rev-parse','--show-prefix')||!repository.test(await git(cwd,'remote','get-url','origin'))))
      return result('paused','Automatic builds require saproject765-maker/yes on main.')
    head=await git(cwd,'rev-parse','HEAD')
    failure='Could not fetch from origin. The checkout may be stale.'
    await git(cwd,'fetch','--no-tags','--no-recurse-submodules','--no-write-fetch-head','origin',
        'refs/heads/'+branch+':'+upstream)
    remote=await git(cwd,'rev-parse','--verify',upstream+'^{commit}')
    if(remote===head)return result('latest','Up to date at '+head.slice(0,10)+'.')

    failure='Could not safely update the checkout. Inspect git status before editing.'
    const dir=await git(cwd,'rev-parse','--absolute-git-dir')
    if(['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_START','index.lock']
      .some(name=>fs.existsSync(path.join(dir,name))))return result('outdated','Fetched updates. A Git operation is in progress.')
    if(await git(cwd,'symbolic-ref','--short','HEAD')!==branch||await git(cwd,'rev-parse','HEAD')!==head)
      return result('outdated','The checkout changed during fetch. Check its status before editing.')
    const counts=await git(cwd,'rev-list','--left-right','--count',head+'...'+remote)
    const [ahead,behind]=counts.split(/\s+/).map(Number)
    if(!behind)return result('ahead','Local commits already include the latest upstream commit.')
    if(ahead)return result('outdated','Branches have diverged. Fetched updates without merging. Review before editing.')
    failure='Fast-forward failed. Check local edits and Git status before proceeding.'
    const previous=head
    await git(cwd,'merge','--ff-only','--no-autostash','--no-overwrite-ignore',remote)
    head=remote
    return result('latest','Fast-forwarded '+previous.slice(0,10)+' to '+head.slice(0,10)+'. Read the updated files before working.')
  }catch{return result(remote?'outdated':head?'offline':'paused',failure)}
}
async function sync(cwd){
  if(process.env.STUDIO_HQ_WORKER==='1')return 'Studio HQ assignment. Using the scheduler checkout without a separate sync.'
  return (await check(cwd)).message
}

if(require.main===module){
  if(!process.stdin.isTTY)process.stdin.resume()
  sync(path.resolve(__dirname,'..')).then(message=>console.log('Agent Dashboard Git sync: '+message))
}
module.exports={check,revision,sync}
