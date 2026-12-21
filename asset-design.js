'use strict'
// These pure functions produce both the live previews and the exported files.
const assetDesign=(()=>{
const shapes=['gem','coin','heart','shield','star','moon']
const sizes=[32,64,128,256,512]
const waveforms=['sine','square','triangle','saw','noise']
const rate=44100

function validate(kind,d){
  if(!d||typeof d!=='object'||Array.isArray(d))throw Error('Missing asset settings.')
  if(kind==='art'){
    if(!shapes.includes(d.shape)||!sizes.includes(d.size)||typeof d.color!=='string'||!/^#[\da-f]{6}$/i.test(d.color))
      throw Error('Choose a sprite shape, a supported size and a hex color.')
    return {shape:d.shape,size:d.size,color:d.color}
  }
  if(kind!=='sound'||!waveforms.includes(d.waveform))throw Error('Choose an audio waveform.')
  const integer=(value,low,high)=>{
    if(!Number.isInteger(value)||value<low||value>high)throw Error('Check the pitch, duration and envelope ranges.')
    return value
  }
  const durationMs=integer(d.durationMs,50,3000)
  return {waveform:d.waveform,startHz:integer(d.startHz,20,5000),endHz:integer(d.endHz,20,5000),
    durationMs,attackMs:integer(d.attackMs,0,3000),releaseMs:integer(d.releaseMs,0,3000)}
}

function tint(color,hex){
  const base=Number.parseInt(hex.slice(1),16)
  const value=((color>>16)*.25+((color>>8)&255)*.55+(color&255)*.2)/140
  const channel=c=>Math.round(value<1?c*value:c+(255-c)*(value-1))
  return (channel(base>>16)<<16)+(channel((base>>8)&255)<<8)+channel(base&255)
}

function pixels(preset,design){
  if(design)preset=design.shape
  const grid=Array.from({length:32},()=>new Uint32Array(32))
  function fill(color,inside){
    if(design&&color!==ink&&color!==light)color=tint(color,design.color)
    for(let y=0;y<32;y++)for(let x=0;x<32;x++)
      if(inside(x-15.5,y-15.5))grid[y][x]=color*256+255
  }
  const ink=0x271438,light=0xfffbe6
  if(preset==='shield'||preset==='moon'||preset==='star'){
    const inside=(x,y)=>{
      if(preset==='shield')return Math.abs(x)<13&&y> -10-Math.abs(x)*.2&&y<13-(x*x)/15
      if(preset==='moon')return x*x+y*y<194&&(x-6)**2+(y+5)**2>137
      const angle=(Math.atan2(y,x)+Math.PI/2)*5
      const edge=Math.cos(Math.acos(Math.cos(angle))/5-1.13)
      return Math.hypot(x,y)*edge<6.2
    }
    fill(ink,inside)
    fill(0x624078,(x,y)=>inside(x*1.16,y*1.16))
    fill(0x23c88a,(x,y)=>inside(x*1.16,y*1.16)&&x+y<8)
    fill(0x7df7fa,(x,y)=>inside(x*1.16,y*1.16)&&x+y<-3)
    fill(light,(x,y)=>inside(x*1.22,y*1.22)&&x+y<-10)
  }else if(preset==='coin'){
    fill(ink,(x,y)=>x*x+y*y<206)
    fill(0xb34417,(x,y)=>x*x+y*y<170)
    fill(0xffbf23,(x,y)=>x*x+(y+1)**2<150)
    fill(0xffed83,(x,y)=>x*x+(y+1)**2<132&&x+y<0)
    fill(0xc96721,(x,y)=>x*x+(y+1)**2<94)
    fill(0xffab0a,(x,y)=>x*x+y*y<78)
    fill(0xffec68,(x,y)=>Math.abs(x)/5+Math.abs(y)/7<=1)
    fill(light,(x,y)=>x<0&&y<1&&Math.abs(x)/5+Math.abs(y)/7<=1)
  }else if(preset==='heart'){
    const heart=(x,y)=>y<-1?(Math.abs(x)-6)**2+(y+5)**2<53:Math.abs(x)+y<12
    fill(ink,(x,y)=>heart(x/1.09,y/1.12))
    fill(0xbd1e58,heart)
    fill(0xfc4269,(x,y)=>heart(x+1,y+2)&&heart(x,y))
    fill(0xff8597,(x,y)=>heart(x+1,y+2)&&x+y<-4&&y<-2)
    fill(light,(x,y)=>(x+7)**2+(y+8)**2<5)
  }else{
    const cut=(x,y)=>y>=-11&&Math.abs(x)<=15-Math.abs(Math.min(0,y+4))&&Math.abs(x)*1.2+y<14
    fill(ink,cut)
    fill(0x5034aa,(x,y)=>cut(x*1.12,y*1.14))
    fill(0x4086f1,(x,y)=>cut(x*1.12,y*1.14)&&x<0)
    fill(0x7df7fa,(x,y)=>cut(x*1.12,y*1.14)&&y<-3)
    fill(0x4086f1,(x,y)=>y>=-9&&y<-3&&Math.abs(x)<(y+10))
    fill(0x13ceeb,(x,y)=>y>=-3&&Math.abs(x)*2.4+y<12)
    fill(0x7df7fa,(x,y)=>y>=-3&&x<0&&Math.abs(x)*2.4+y<12)
    fill(light,(x,y)=>Math.abs(x+6)+Math.abs(y+5)<3)
  }

  return grid
}

function samples(preset,design){
  const seconds=design?design.durationMs/1000:({jump:.32,hit:.24,pickup:.46})[preset]
  const count=Math.round(rate*seconds),output=new Int16Array(count)
  let phase=0
  const tone=cycles=>Math.sin(2*Math.PI*cycles)
  let seed=27,noise=0
  for(let i=0;i<count;i++){
    const t=i/rate,u=i/(count-1)
    let edge=Math.min(1,t*350,(1-u)*24)
    let wave
    if(design){
      const {startHz,endHz,waveform,attackMs,releaseMs}=design
      const hz=startHz+(endHz-startHz)*u
      edge=Math.min(1,t*1000/Math.max(2,attackMs),(1-u)*seconds*1000/Math.max(2,releaseMs))
      if(waveform==='noise'){
        seed=Math.imul(seed,1664525)+1013904223|0
        noise+=(1-Math.exp(-2*Math.PI*hz/rate))*(seed/2147483648-noise)
        wave=1.8*noise
      }else if(waveform==='square')wave=phase<.5?1:-1
      else if(waveform==='triangle')wave=1-4*Math.abs(phase-.5)
      else if(waveform==='saw')wave=2*phase-1
      else wave=tone(phase)
      phase=(phase+hz/rate)%1
    }else if(preset==='jump'){
      const phase=235*t+830*t*t
      wave=(tone(phase)+.2*tone(phase*2))*Math.sqrt(1-u)
    }else if(preset==='hit'){
      seed=Math.imul(seed,1664525)+1013904223|0
      noise=.7*noise+.3*seed/2147483648
      wave=tone(38*t+4*(1-Math.exp(-38*t)))*Math.exp(-14*t)+noise*Math.exp(-29*t)
    }else{
      wave=0
      for(const [k,hz] of [784,988,1319].entries()){
        const dt=t-k*.072
        if(dt>0)wave+=(tone(hz*dt)+.16*tone(2*hz*dt))*Math.min(1,dt*600)*Math.exp(-12*dt)
      }
    }

    output[i]=Math.round(Math.tanh(wave)*edge*27900)
  }
  return output
}
return {validate,pixels,samples,rate}
})()
if(typeof module!=='undefined')module.exports=assetDesign
