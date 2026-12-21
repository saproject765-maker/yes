const {createHash}=require('node:crypto')
const fs=require('fs'),path=require('path'),http=require('http')
const {permission,store}=require('./requests.cjs')
const requests=store()
const root=path.join(require('os').homedir(),'.codex','sessions')
const cache=new Map()
function read(file){
 const s=fs.statSync(file)
 let a=cache.get(file)
 if(!a||a.pos>s.size)a={pos:0,events:[],permissions:[],state:'Quiet'}
 if(a.skip||a.pos===s.size)return a
 const fd=fs.openSync(file,'r')
 try{
 while(a.pos<s.size){
 const b=Buffer.alloc(Math.min(1048576,s.size-a.pos)),n=fs.readSync(fd,b,0,b.length,a.pos)
 if(!n)break
 a.pos+=n
 const data=a.rest?Buffer.concat([a.rest,b.subarray(0,n)]):b.subarray(0,n)
 let start=0,end
 while((end=data.indexOf(10,start))>=0){
 let j
 try{j=JSON.parse(data.toString('utf8',start,end))}catch{}
 start=end+1
 if(!j)continue
 const p=j.payload||{},t=p.type
 if(j.type==='session_meta'){
 if(p.thread_source==='guardian_review'||p.source?.subagent?.other==='guardian'||path.resolve(p.cwd||'/').toLowerCase()!==__dirname.toLowerCase()){a.skip=true;break}
 if(!p.id)continue
 a.id=createHash('sha256').update(p.id).digest('hex')
 const sub=p.source?.subagent?.thread_spawn
 a.worker=!!(sub||p.source?.subagent||p.agent_role||p.agent_nickname)
 a.name=p.agent_nickname||sub?.agent_nickname||p.agent_role||(a.worker?'Worker':'Lead')
 }
 if(!a.id)continue
 a.time=Date.parse(j.timestamp)
 let action
 if(j.type==='event_msg'){
 if(t==='task_started'){a.state='Working';action='Turn started'}
 if(t==='task_complete'){a.state='Done';action='Turn completed'}
 if(t==='turn_aborted'){a.state='Stopped';action='Turn stopped'}
 if(t==='agent_message')action='Progress update'
 }
 if(j.type==='response_item'&&['function_call','custom_tool_call'].includes(t)){
   action='Tool - '+String(p.name).slice(0,48)
   const request=permission(p,a.name,a.time)
   if(request)a.permissions.push(request)
 }
 if(action){a.events.unshift({time:a.time,action});a.events.length=Math.min(10,a.events.length)}
 }
 if(a.skip)break
 a.rest=Buffer.from(data.subarray(start))
 }
 }finally{fs.closeSync(fd)}
 cache.set(file,a)
 return a
}
function snapshot(){
 const agents=[],permissions=[]
 if(!fs.existsSync(root))return {agents,permissions}
 for(const f of fs.readdirSync(root,{recursive:true})){
 if(!f.endsWith('.jsonl'))continue
 const file=path.join(root,f)
 if(Date.now()-fs.statSync(file).mtimeMs>86400000)continue
 const {id,name,state,time,worker,events,permissions:items}=read(file)
 for(const item of items)if(Date.now()-Date.parse(item.time)<86400000)permissions.push(item)
 if(id)agents.push({id,name,state:state==='Working'&&Date.now()-time>180000?'Quiet':state,time,worker,events})
 }
 return {agents:agents.sort((a,b)=>b.time-a.time),permissions}
}
const host='127.0.0.1:43821'
function createServer(getSnapshot=snapshot,register=requests){
return http.createServer(async (req,res)=>{
 const post=req.method==='POST'&&req.url==='/requests'
 if(req.headers.host!==host||(!post && (req.method!=='GET'||!['/','/data','/monitor'].includes(req.url)))){res.writeHead(404);return res.end()}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'")
 try{
 res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'application/json')
 if(req.url==='/')return res.end(fs.readFileSync(path.join(__dirname,'index.html')))
 if(post){
   if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'){
     res.writeHead(403);return res.end()
   }
   let raw=''
   req.setEncoding('utf8')
   for await(const chunk of req){
     raw+=chunk
     if(raw.length>10000){res.writeHead(413);return res.end()}
   }
   try{
     const row=register.save(JSON.parse(raw),getSnapshot().permissions)
     return res.end(JSON.stringify(row))
   }catch(e){
     res.writeHead(400)
     return res.end(JSON.stringify({error:e.code||e instanceof SyntaxError?'Could not save the request. Check requests.json.':e.message}))
   }
 }
 const {agents,permissions}=getSnapshot()
 res.end(JSON.stringify(req.url==='/data'?agents:{agents,requests:register.list(permissions)}))
 }catch(e){console.error(e.message);res.writeHead(503);res.end()}
})
}
if(require.main===module)createServer().listen(43821,'127.0.0.1')
module.exports={createServer,snapshot}


