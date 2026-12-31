import {crc32,inflateSync,deflateSync} from 'node:zlib'
import {z} from 'zod'

// Accept only bounded, non-interlaced browser PNGs. Repack pixels without metadata.
function chunk(type:string,data:Buffer){
  const result=Buffer.alloc(12+data.length)
  result.writeUInt32BE(data.length)
  result.write(type,4)
  data.copy(result,8)
  result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4)
  return result
}
export function cleanPng(value:string){
  const b=Buffer.from(value,'base64')
  if(b.length>900000||b.toString('base64')!==value||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error()
  const parts:Buffer[]=[]
  let offset=8
  const header=b.subarray(16,29)
  const w=header.readUInt32BE(0),h=header.readUInt32BE(4)
  if(w<1||h<1||w>1600||h>1600||header[8]!==8||![2,6].includes(header[9])||header.readUIntBE(10,3)!==0)throw Error()
  let ended=false
  for(let count=0;offset<b.length;count++){
    const size=b.readUInt32BE(offset),end=offset+size+12
    if(count>500||end>b.length||crc32(b.subarray(offset+4,end-4))!==b.readUInt32BE(end-4))throw Error()
    const type=b.toString('latin1',offset+4,offset+8)
    if(count===0){if(type!=='IHDR'||size!==13)throw Error()}
    else if(type==='IDAT')parts.push(b.subarray(offset+8,end-4))
    else if(type==='IEND'){if(size||end!==b.length)throw Error();ended=true}
    else if(!/^[a-z][a-zA-Z]{3}$/.test(type))throw Error()
    offset=end
  }
  if(!ended||!parts.length)throw Error()
  const stride=1+w*(header[9]===6?4:3)
  const raw=inflateSync(Buffer.concat(parts),{maxOutputLength:stride*h})
  if(raw.length!==stride*h)throw Error()
  for(let i=0;i<raw.length;i+=stride)if(raw[i]>4)throw Error()
  return Buffer.concat([b.subarray(0,33),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64')
}
export const png=z.string().max(1200000).transform((value,ctx)=>{
  try{return cleanPng(value)}catch{ctx.addIssue({code:'custom',message:'Invalid PNG'});return z.NEVER}
})
