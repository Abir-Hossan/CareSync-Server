import {randomBytes} from 'node:crypto'
const localSigningKey=randomBytes(32).toString('base64url')
import {providerConfig} from './assistant.ts'
export function config(env: NodeJS.ProcessEnv) {
  function required(key: string) {
    const value = env[key]?.trim()
    if (!value) throw Error('Missing ' + key)
    return value
  }
  function number(key: string, max: number) {
    const n = Number(required(key))
    if (!Number.isInteger(n) || n < 1 || n > max) throw Error('Invalid ' + key)
    return n
  }
  const mode = required('NODE_ENV')
  if (!['development','test','production'].includes(mode)) throw Error('Invalid NODE_ENV')
  const level = required('LOG_LEVEL')
  if (!['info','error'].includes(level)) throw Error('Invalid LOG_LEVEL')
  const origins = new Set(required('ALLOWED_ORIGINS').split(',').map(s => s.trim()))
  for (const origin of origins) {
    const url = URL.parse(origin)
    if (!url || url.origin !== origin || !['https:', 'http:'].includes(url.protocol)
        || origin.includes('*') || (mode === 'production' && url.protocol !== 'https:'))
      throw Error('Invalid ALLOWED_ORIGINS')
  }
  if (!origins.has(required('CLIENT_URL'))) throw Error('CLIENT_URL must be allowed')

  const uri=required('MONGODB_URI')
  if(!/^mongodb(\+srv)?:\/\/[^/\s]+/.test(uri)) throw Error('Invalid MONGODB_URI')
  const database=required('MONGODB_DB_NAME')
  if(!/^[a-zA-Z0-9_-]{1,60}$/.test(database)) throw Error('Invalid MONGODB_DB_NAME')
  const production=mode==='production'
  if(mode!=='test' && /^caresync_test(?:_|$)/i.test(database))throw Error('Reserved database name')
  if(production){
    const query=new URLSearchParams(uri.split('?')[1])
    const insecure=[...query].some(([key,value])=>
      (/^(ssl|tls)$/i.test(key)&&value.toLowerCase()!=='true')||
      (/^(tlsInsecure|tlsAllowInvalidCertificates|tlsAllowInvalidHostnames)$/i.test(key)&&value.toLowerCase()!=='false'))
    if(insecure)throw Error('Insecure MongoDB TLS settings')
  }
  const webhook=env.RESET_WEBHOOK_URL?.trim()
  const key=env.RESET_WEBHOOK_KEY
  if(production||webhook){
    const url=URL.parse(webhook||'')
    if(!url||url.username||url.password||url.search||url.hash||
      (url.protocol!=='https:' && (production||url.origin!=='http://127.0.0.1:4020'))||
      !key||key.length<32) throw Error('Invalid reset delivery configuration')
  }
  const jwtKey=env.JWT_SECRET?.trim()||(production?'':localSigningKey)
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(jwtKey)||jwtKey===key)throw Error('Invalid JWT_SECRET')
  const origin=env.PUBLIC_API_ORIGIN?.trim()||''
  const googleId=env.GOOGLE_CLIENT_ID?.trim()||'',googleSecret=env.GOOGLE_CLIENT_SECRET?.trim()||''
  const merchant=env.SSL_STORE_ID?.trim()||'',merchantKey=env.SSL_STORE_PASSWORD?.trim()||''
  if(!!merchant!==!!merchantKey||!!googleId!==!!googleSecret)throw Error('Incomplete provider settings')
  if(merchant||googleId){
    const url=new URL(origin)
    if(url.origin!==origin||(url.protocol!=='https:'&&(production||merchant||!['localhost','127.0.0.1'].includes(url.hostname))))throw Error('Invalid API origin')
  }
  return {holdMs:600000,origin,googleId,googleSecret,merchant,merchantKey,imgbb:env.IMGBB_KEY?.trim()||'',jwtKey,assistant:providerConfig(env),origins,level,port:number('PORT',65535),limit:number('BODY_LIMIT_BYTES',10485760),
    production,uri,database,webhook,key,client:required('CLIENT_URL'),
    sessionMs:number('SESSION_TTL_SECONDS',86400)*1000,resetMs:number('PASSWORD_RESET_TTL',3600)*1000}
}
export type Settings = ReturnType<typeof config>





