const http=require('node:http'),path=require('node:path')
const {check,revision}=require('./.codex/sync.cjs')

// The listener owns the port for its lifetime. Load new server code and
// assets together, then switch requests only after a successful local probe.
function load(roots,build){
  for(const file of Object.keys(require.cache)){
    if(path.dirname(file)===__dirname&&file!==__filename)delete require.cache[file]
  }
  return require('./server.cjs').createApp(roots,undefined,undefined,undefined,build)
}

async function probe(app){
  const test=http.createServer(app.handle)
  try{
    await new Promise((resolve,reject)=>test.once('error',reject).listen(0,'127.0.0.1',resolve))
    const res=await fetch('http://127.0.0.1:'+test.address().port+'/monitor',{signal:AbortSignal.timeout(15000)})
    if(!res.ok||!(await res.json()).settings)throw Error('Invalid dashboard response')
  }finally{test.close()}
}

async function serve(roots,{fetchBuild=check,loadApp=load,interval=60000}={}){
  const dir=roots[0]
  let running=await revision(dir).catch(()=>({}))
  let status={state:'checking',message:'Checking GitHub for updates.'}
  const build=()=>({...running,...status})
  let active=loadApp(roots,build),timer,checking=false,closed=false
  const server=http.createServer(function(req,res){return active.handle.call(this,req,res)})

  async function refresh(){
    if(checking||closed)return
    if(active.busy?.()){
      status={...status,state:'paused',message:'Git checks resume when the job queue is idle.'}
      return
    }
    checking=true
    active.setUpdating?.(true)
    let candidate
    try{
      const {state,message,remote,head}=await fetchBuild(dir,true)
      if(closed)return
      status={state,message,remote,checked:Date.now()}
      if(state!=='latest'||!head||head===running.head)return
      status.state='updating'
      status.message='Checking the new build before switching.'
      const next=await revision(dir)
      if(next.head!==remote)throw Error('Checkout changed')
      candidate=loadApp(roots,build)
      await probe(candidate)
      if(closed||(await revision(dir)).head!==next.head||active.busy?.())throw Error('Checkout changed')
      const old=active
      // Keep the previous index alive until the new queue has actually started.
      old.deactivate?.()
      try{candidate.start?.()}
      catch(error){
        candidate.stop()
        candidate=null
        old.start?.()
        throw error
      }
      active=candidate
      candidate=null
      old.stop()
      running=next
      status={state:'latest',message:'Updated automatically.',remote,checked:Date.now()}
    }catch{
      status={...status,state:'outdated',message:'Update could not be verified. Keeping the running build and retrying automatically.'}
    }finally{
      candidate?.stop()
      active.setUpdating?.(false)
      checking=false
    }
  }
  server.once('listening',()=>{
    active.start?.()
    refresh()
    timer=setInterval(refresh,interval)
    timer.unref()
  })
  server.once('close',()=>{closed=true;clearInterval(timer);active.stop()})
  return server
}
async function launch(roots,port,findPort){
  const server=await serve(roots)
  const ids=roots.map(dir=>require('./sessions.cjs').hash(dir).slice(0,16))
  for(let attempt=0;;attempt++,port++){
    const url='http://127.0.0.1:'+port+'/'
    try{
      await new Promise((resolve,reject)=>{
        function failed(error){server.off('listening',ready);reject(error)}
        function ready(){server.off('error',failed);resolve()}
        server.once('error',failed).once('listening',ready).listen(port,'127.0.0.1')
      })
      if(process.env.STUDIO_HQ_SUPERVISED==='1'&&process.send){
        // The parent owns this server. Losing IPC also covers a supervisor crash.
        process.once('disconnect',()=>{
          server.close()
          server.closeAllConnections()
        })
        if(process.connected)process.send('ready')
        else server.close()
      }
      return 'http://127.0.0.1:'+server.address().port+'/'
    }catch(error){
      if(!findPort||error.code!=='EADDRINUSE'||attempt>=10||port>=65535)throw error
      try{
        const response=await fetch(url+'monitor',{redirect:'error',signal:AbortSignal.timeout(1500)})
        const live=await response.json()
        if(live.build&&live.projects.map(p=>p.id).join()===ids.join()){
          server.close()
          return url
        }
      }catch{}
    }
  }
}
module.exports={serve,launch}
