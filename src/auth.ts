import {argon2,createHmac,createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {z} from 'zod'
import type {Settings} from './config.ts'
import type {Store} from './database.ts'
import {credentials,email,password,registration,safe,secret,session,user} from './models.ts'

const derive=promisify(argon2)
const token=()=>randomBytes(32).toString('base64url')
export const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
export class Problem extends Error {
  status:number
  constructor(status:number,message:string){super(message);this.status=status}
}
export type Delivery=(email:string,link:string)=>Promise<void>
export function delivery(settings:Settings):Delivery{
  return async (email,link)=>{
    if(!settings.webhook) throw Error('No provider')
    const response=await fetch(settings.webhook,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+settings.key},
      body:JSON.stringify({email,link})
    })
    if(!response.ok) throw Error('Delivery failed')
  }
}
async function hash(message:string,salt=randomBytes(16).toString('hex')){
  const key=await derive('argon2id',{message,nonce:Buffer.from(salt,'hex'),memory:19456,
    passes:2,parallelism:1,tagLength:32})
  return 'argon2id-v1:'+salt+':'+key.toString('hex')
}
export async function register(store:Store,input:unknown,bootstrap=false,googleSubject?:string){
  const data=bootstrap
    ? {...registration.pick({email:true,fullName:true,password:true}).parse(input),role:'ADMIN' as const}
    : registration.parse(input)
  if(bootstrap && await store.users.findOne({role:'ADMIN'}))
    throw new Problem(409,'Administrator already exists')
  const {role}=data
  const evidence='credential' in data&&data.credential&&data.licenseNumber?
    {licenseNumber:data.licenseNumber,document:data.credential,submittedAt:new Date()}:undefined
  if(role==='DOCTOR'?!evidence:('credential' in data||'licenseNumber' in data))throw new Problem(400,'Check professional credentials')
  const now=new Date()
  const account=user.parse({...(googleSubject?{googleSubject}:{}),evidence,_id:randomUUID(),fullName:data.fullName,normalizedEmail:data.email,
    ...(bootstrap?{bootstrapAdmin:true}:{dateOfBirth:'dateOfBirth' in data?data.dateOfBirth:undefined}),role,accountStatus:role==='PATIENT'||bootstrap?'active':'pending',
    passwordHash:await hash(data.password),version:0,emailVerified:!!googleSubject,createdAt:now,updatedAt:now})
  try{await store.users.insertOne(account)}
  catch(e){
    if(e instanceof Error && 'code' in e && e.code===11000)
      throw new Problem(409,'Account cannot be registered')
    throw e
  }
  return safe(account)
}
const header=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')
const mac=(value:string,key:string)=>createHmac('sha256',key).update(value).digest('base64url')
const claims=z.strictObject({iss:z.literal('caresync'),aud:z.literal('caresync-api'),sub:z.uuid(),
  jti:secret,iat:z.int(),exp:z.int()})
export function issueSession(subject:string,key:string,ttl:number,now=Date.now()){
  const body=Buffer.from(JSON.stringify({iss:'caresync',aud:'caresync-api',sub:subject,jti:token(),
    iat:Math.floor(now/1000),exp:Math.floor((now+ttl)/1000)})).toString('base64url')
  const value=header+'.'+body
  return value+'.'+mac(value,key)
}
export function sessionSubject(raw:string,key:string,now=Date.now()){
  if(raw.length>1024)return null
  const parts=raw.split('.')
  if(parts.length!==3||parts[0]!==header||!secret.safeParse(parts[2]).success)return null
  if(!timingSafeEqual(Buffer.from(parts[2]),Buffer.from(mac(header+'.'+parts[1],key))))return null
  try{
    const data=claims.parse(JSON.parse(Buffer.from(parts[1],'base64url').toString()))
    if(data.iat*1000>now||data.exp*1000<=now||data.exp-data.iat>86400)return null
    return data.sub
  }catch{return null}
}
export async function login(store:Store,input:unknown,ttl:number,key?:string){
  const data=credentials.parse(input)
  const account=await store.users.findOne({normalizedEmail:data.email})
  const attempt=await hash(data.password,account?.passwordHash.split(':')[1])
  const failure=new Problem(401,'Invalid credentials or unavailable account')
  if(!account||account.accountStatus!=='active'||account.passwordHash.length!==attempt.length||
    !timingSafeEqual(Buffer.from(account.passwordHash),Buffer.from(attempt)))throw failure
  const raw=key?issueSession(account._id,key,ttl):token(),now=new Date()
  const current=await store.users.findOneAndUpdate({_id:account._id,version:account.version,accountStatus:'active'},
    {$set:{lastLoginAt:now,updatedAt:now}},{returnDocument:'after'})
  if(!current)throw failure
  await store.sessions.insertOne(session.parse({_id:digest(raw),userId:account._id,version:current.version,
    expiresAt:new Date(Date.now()+ttl),createdAt:now}))
  return {raw,profile:safe(current)}
}
export async function identify(store:Store,raw:string,key?:string){
  const subject=key?sessionSubject(raw,key):null
  if(key?!subject:!secret.safeParse(raw).success)return null
  const s=await store.sessions.findOne({_id:digest(raw),expiresAt:{$gt:new Date()}})
  return s&&(!key||s.userId===subject)?store.users.findOne({_id:s.userId,accountStatus:'active',version:s.version}):null
}
export async function requestReset(store:Store,input:unknown,settings:Settings,send:Delivery){
  const data=z.strictObject({email}).parse(input)
  const raw=token()
  const account=await store.users.findOneAndUpdate({normalizedEmail:data.email,accountStatus:'active'},
    {$set:{resetHash:digest(raw),resetExpires:new Date(Date.now()+settings.resetMs)}})
  if(account)void send(data.email,settings.client+'/reset#token='+raw)
    .catch(()=>console.error('Reset delivery unavailable'))
}
export async function reset(store:Store,input:unknown){
  const data=z.strictObject({token:secret,password}).parse(input)
  const passwordHash=await hash(data.password)
  // Consume the reset grant and invalidate every previous session in one document write.
  const previous=await store.users.findOneAndUpdate({
    resetHash:digest(data.token),resetExpires:{$gt:new Date()},accountStatus:'active'
  },{$set:{passwordHash,updatedAt:new Date()},$inc:{version:1},$unset:{resetHash:'',resetExpires:''}})
  if(!previous)throw new Problem(400,'Invalid or expired reset link')
}



