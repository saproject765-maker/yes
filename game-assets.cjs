const {pixels,samples,rate}=require('./asset-design.js')
const {crc32,deflateSync}=require('node:zlib')

function chunk(type,bytes){
  const data=Buffer.concat([Buffer.from(type),bytes])
  const out=Buffer.alloc(data.length+8)
  out.writeUInt32BE(bytes.length)
  data.copy(out,4)
  out.writeUInt32BE(crc32(data),out.length-4)
  return out
}

// Keep the integer pixel grid crisp at every supported output size.
function sprite(preset,design){
  const grid=pixels(preset,design),size=design?.size||128,scale=size/32
  const header=Buffer.alloc(13),stride=size*4+1,raw=Buffer.alloc(stride*size)
  header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=6
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)
    raw.writeUInt32BE(grid[Math.floor(y/scale)][Math.floor(x/scale)],y*stride+1+x*4)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}

function sound(preset,design){
  const pcm=samples(preset,design),count=pcm.length
  const wav=Buffer.alloc(44+count*2)
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28)
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
  wav.write('data',36);wav.writeUInt32LE(count*2,40)
  for(let i=0;i<count;i++)wav.writeInt16LE(pcm[i],44+i*2)
  return wav
}

module.exports={sprite,sound}
