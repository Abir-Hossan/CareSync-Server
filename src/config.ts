import {randomBytes} from 'node:crypto'
const localSigningKey=randomBytes(32).toString('base64url')
import {providerConfig} from './assistant.ts'
import {assertStagingTarget,stagingDatabase} from './staging.ts'
import {trustedProxyIps} from './proxy.ts'
import {isIP} from 'node:net'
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
  const production=mode==='production'
  const deployment=production?required('DEPLOYMENT_ENV'):mode
  if(production?!['staging','production'].includes(deployment):!!env.DEPLOYMENT_ENV&&env.DEPLOYMENT_ENV!==mode)
    throw Error('Invalid DEPLOYMENT_ENV')
  const staging=deployment==='staging'
  const recoveryMode=production?required('PASSWORD_RECOVERY_MODE'):'local'
  if(production&&recoveryMode!==(staging?'disabled':'enabled'))throw Error('Invalid PASSWORD_RECOVERY_MODE')
  const recoveryDisabled=staging
  const proxyIps=trustedProxyIps(env.RENDER_TRUSTED_PROXY_IPS,production)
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
  const stagingClient=env.CARESYNC_STAGING_ORIGIN?.trim()||''
  const proxySecret=env.CARESYNC_PROXY_SECRET||''
  if(staging){
    if(!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(stagingClient)||
      !/^[A-Za-z0-9_-]{43,128}$/.test(proxySecret)||new Set(proxySecret).size<16||proxyIps.length||
      origins.size!==1||!origins.has(stagingClient)||required('CLIENT_URL')!==stagingClient)
      throw Error('Unapproved staging client origin')
    assertStagingTarget(uri,database)
  }else if(database.toLowerCase()===stagingDatabase||(stagingClient&&origins.has(stagingClient)))throw Error('Reserved staging target')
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
  if(recoveryDisabled&&(webhook||key))throw Error('Staging recovery must not have delivery configuration')
  if(!recoveryDisabled&&(production||webhook||key)){
    const url=URL.parse(webhook||'')
    if(!url||url.username||url.password||/[?#]/.test(webhook||'')||
      (url.protocol!=='https:' && (production||url.origin!=='http://127.0.0.1:4020'))||
      !key||key.length<32) throw Error('Invalid reset delivery configuration')
    // Reject obvious non-deliverable examples. Actual provider ownership/delivery is an operational gate.
    if(production&&(!url.hostname.includes('.')||isIP(url.hostname)||
      /(?:^|\.)(?:localhost|local|example|invalid|test|example\.com|example\.net|example\.org)$/.test(url.hostname)||
      /^(?:dummy|placeholder|changeme|replace|example|test|your[-_])/i.test(key)||new Set(key).size<8))
      throw Error('Invalid reset delivery configuration')
  }
  const jwtKey=env.JWT_SECRET?.trim()||(production?'':localSigningKey)
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(jwtKey)||jwtKey===key)throw Error('Invalid JWT_SECRET')
  const origin=env.PUBLIC_API_ORIGIN?.trim()||(staging?stagingClient:'')
  if(staging&&origin!==stagingClient)throw Error('Unapproved staging API origin')
  const googleId=env.GOOGLE_CLIENT_ID?.trim()||'',googleSecret=env.GOOGLE_CLIENT_SECRET?.trim()||''
  const merchant=env.SSL_STORE_ID?.trim()||'',merchantKey=env.SSL_STORE_PASSWORD?.trim()||''
  const sslMode=env.SSL_GATEWAY_MODE?.trim()||''
  if(!!merchant!==!!merchantKey)throw Error('Incomplete SSLCommerz credentials')
  if(merchant){
    if(staging&&sslMode!=='sandbox')throw Error('Staging payments require SSLCommerz sandbox mode')
    if(production&&!staging&&sslMode!=='live')throw Error('Production payments require explicit live gateway mode')
    if(!production&&!staging&&!['sandbox','live'].includes(sslMode))throw Error('Invalid SSL gateway mode')
  }else if(sslMode)throw Error('SSL gateway mode requires merchant credentials')
  const sslBase=sslMode==='live'?'https://securepay.sslcommerz.com':'https://sandbox.sslcommerz.com'
  const stageGoogle=env.CARESYNC_STAGING_GOOGLE_ENABLED
  const stagePayments=env.CARESYNC_STAGING_PAYMENTS_ENABLED
  const stageAssistant=env.CARESYNC_STAGING_ASSISTANT_ENABLED
  const stageFlags=[stageGoogle,stagePayments,stageAssistant]
  if(stageFlags.some(v=>v!==undefined&&v!=='true'&&v!=='false'))throw Error('Invalid staging provider flag')
  if(!staging&&stageFlags.some(v=>v!==undefined))throw Error('Staging provider flags are staging-only')
  if(staging){
    if(!!(googleId||googleSecret)!==(stageGoogle==='true')||
      !!(merchant||merchantKey)!==(stagePayments==='true')||
      !!(env.ASSISTANT_ENDPOINT||env.ASSISTANT_KEY||env.ASSISTANT_MODEL)!==(stageAssistant==='true')||
      env.IMGBB_KEY)throw Error('Staging provider flags and credentials must match')
  }
  if(staging&&proxySecret===jwtKey)throw Error('Distinct proxy secret required')
  if(!!merchant!==!!merchantKey||!!googleId!==!!googleSecret)throw Error('Incomplete provider settings')
  if(merchant||googleId){
    const url=new URL(origin)
    if(url.origin!==origin||(url.protocol!=='https:'&&(production||merchant||!['localhost','127.0.0.1'].includes(url.hostname))))throw Error('Invalid API origin')
  }
  return {holdMs:600000,origin,googleId,googleSecret,merchant,merchantKey,imgbb:env.IMGBB_KEY?.trim()||'',jwtKey,assistant:providerConfig(env),origins,level,port:number('PORT',65535),limit:number('BODY_LIMIT_BYTES',10485760),
    production,staging,recoveryDisabled,proxyIps,proxySecret,uri,database,webhook,key,sslBase,client:required('CLIENT_URL'),
    sessionMs:number('SESSION_TTL_SECONDS',86400)*1000,resetMs:number('PASSWORD_RESET_TTL',3600)*1000}
}
export type Settings = ReturnType<typeof config>





