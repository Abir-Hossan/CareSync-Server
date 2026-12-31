import {createHash,createHmac,timingSafeEqual} from 'node:crypto'
import express,{type RequestHandler} from 'express'
import type {Settings} from './config.ts'
const headers=['cookie','origin','x-caresync','content-type','accept']
const methods=new Set(['GET','HEAD','POST','PATCH','OPTIONS'])
const ttl=30000
const maximum=20000
const cap=4000000
export function stagingProxy(settings:Settings):RequestHandler{
  const used=new Map<string,number>()
  const raw=express.raw({type:()=>true,limit:Math.min(settings.limit,cap),inflate:false})
  return (req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    const path=req.originalUrl
    if(['GET','HEAD'].includes(req.method)&&['/api/health','/api/ready'].includes(path))return next()
    if(!methods.has(req.method)){res.set('Allow',[...methods].join(', ')).status(405).end();return}
    const denied=()=>res.status(403).json({success:false,message:'Request denied'})
    const ts=req.get('x-caresync-proxy-time')??'',nonce=req.get('x-caresync-proxy-nonce')??'',signature=req.get('x-caresync-proxy-proof')??''
    const [pathname]=path.split('?')
    if(!/^\/api(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)+$/.test(pathname)||
       /[\x00-\x20\x7f#\\]/.test(path)||/%(?![0-9a-f]{2})/i.test(path)||
       !/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>ttl||!/^\w{32}$/.test(nonce)||! /^[0-9a-f]{64}$/.test(signature)||
       req.headers['content-encoding']||['x-caresync-proxy-time','x-caresync-proxy-nonce','x-caresync-proxy-proof',...headers].some(k=>req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()===k).length>1)){denied();return}
    raw(req,res,(error?:unknown)=>{
      if(error)return next(error)
      const body=Buffer.isBuffer(req.body)?req.body:Buffer.alloc(0)
      const current=Date.now()
      if(Math.abs(current-Number(ts))>ttl||(['GET','HEAD'].includes(req.method)&&body.length)){denied();return}
      const payload=JSON.stringify([req.method,path,ts,nonce,createHash('sha256').update(body).digest('hex'),...headers.map(k=>req.get(k)||'')])
      const wanted=createHmac('sha256',settings.proxySecret).update(payload).digest()
      if(!timingSafeEqual(wanted,Buffer.from(signature,'hex'))){denied();return}
      for(const [key,expires] of used)if(expires<current)used.delete(key)
      if(used.has(nonce)){denied();return}
      if(used.size>=maximum){res.status(503).json({success:false,message:'Service unavailable'});return}
      used.set(nonce,Number(ts)+ttl)
      // Staging callbacks are disabled; only JSON writes are admitted.
      if(pathname.startsWith('/api/payments/callback/')){denied();return}
      if(body.length){
        if(!req.is('application/json')){res.status(415).json({success:false,message:'JSON required'});return}
        if(['/api/auth/register','/api/auth/avatar'].includes(pathname)&&body.length>1250000){
          res.status(413).json({success:false,message:'Invalid request'});return
        }
        try{const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))
          if(!parsed||typeof parsed!=='object')throw Error();req.body=parsed
        }catch{res.status(400).json({success:false,message:'Invalid request'});return}
      }else req.body=undefined
      next()
    })
  }
}
