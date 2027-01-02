import {randomBytes,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {digest,issueSession,register,Problem} from './auth.ts'
import type {Settings} from './config.ts'
import type {Store} from './database.ts'
import {email,name} from './models.ts'

export async function googleIdentity(code:string,s:Settings,send=fetch){
  const options={redirect:'error' as const,signal:AbortSignal.timeout(10000)}
  const token=await send('https://oauth2.googleapis.com/token',{...options,method:'POST',body:new URLSearchParams({
    code,client_id:s.googleId,client_secret:s.googleSecret,redirect_uri:s.origin+'/api/auth/google/callback',grant_type:'authorization_code'})})
  if(!token.ok)throw Error()
  const access=z.string().min(1).parse((await token.json()).access_token)
  const info=await send('https://openidconnect.googleapis.com/v1/userinfo',{...options,headers:{Authorization:'Bearer '+access}})
  if(!info.ok)throw Error()
  return z.object({sub:z.string().min(1).max(255),email,email_verified:z.literal(true),name}).parse(await info.json())
}
export async function googleLogin(store:Store,s:Settings,code:string,send=fetch){
  const info=await googleIdentity(code,s,send)
  let account=await store.users.findOne({googleSubject:info.sub})
  if(!account){
    if(await store.users.findOne({normalizedEmail:info.email}))throw Error('Existing account')
    const created=await register(store,{email:info.email,fullName:info.name,password:randomBytes(32).toString('hex')+'Aa'},false,info.sub)
    account=await store.users.findOne({_id:created.id})
  }
  if(!account||account.normalizedEmail!==info.email||account.accountStatus!=='active')throw Error()
  const raw=issueSession(account._id,s.jwtKey,s.sessionMs)
  await store.sessions.insertOne({_id:digest(raw),userId:account._id,version:account.version,createdAt:new Date(),expiresAt:new Date(Date.now()+s.sessionMs)})
  return raw
}
export async function googleLink(store:Store,s:Settings,code:string,userId:string,send=fetch){
  const info=await googleIdentity(code,s,send)
  const account=await store.users.findOne({_id:userId,accountStatus:'active'})
  if(!account||account.normalizedEmail!==info.email)throw new Problem(403,'Google account email must match your signed-in account')
  const linked=await store.users.findOne({googleSubject:info.sub})
  if(linked&&linked._id!==account._id)throw new Problem(409,'Google account is already linked elsewhere')
  if(account.googleSubject&&account.googleSubject!==info.sub)throw new Problem(409,'A different Google account is already linked')
  const updated=await store.users.findOneAndUpdate({_id:account._id,version:account.version,accountStatus:'active'},
    {$set:{googleSubject:info.sub,emailVerified:true,updatedAt:new Date()}},{returnDocument:'after'})
  if(!updated)throw new Problem(409,'Account changed during Google linking. Try again.')
  return {id:updated._id,email:updated.normalizedEmail,linked:true}
}

export async function hostAvatar(avatar:string,key:string,send=fetch){
  if(!key)return null
  try{
    const response=await send('https://api.imgbb.com/1/upload',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),body:new URLSearchParams({image:avatar,key})})
    if(!response.ok)throw Error()
    const {data,success}=await response.json()
    const url=new URL(data.url)
    if(!success||url.origin!=='https://i.ibb.co'||url.username||url.password)throw Error()
    return url.href
  }catch{throw new Problem(502,'Photo service unavailable')}
}
export const nonce=()=>randomUUID()
