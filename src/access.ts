import type {RequestHandler} from 'express'
import type {Store} from './database.ts'
import type {User} from './models.ts'
import {id} from './models.ts'
import {identify,Problem} from './auth.ts'

declare module 'express-serve-static-core' {
  interface Request { account?:User }
}
export function cookieValue(value:string|undefined,name:string){
  return value?.split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||''
}
export function requireAuth(store:Store,cookie:string,key:string):RequestHandler{
  return async(req,res,next)=>{
    const account=await identify(store,cookieValue(req.headers.cookie,cookie),key)
    if(!account)throw new Problem(401,'Sign in required')
    req.account=account
    next()
  }
}
export const forbidden=()=>new Problem(403,'Access denied')
export function requireRole(...roles:User['role'][]):RequestHandler{
  return (req,res,next)=>{
    if(!req.account||!roles.includes(req.account.role))throw forbidden()
    next()
  }
}
export const doctorOwner:RequestHandler=(req,res,next)=>{
  if(req.account?.role!=='ADMIN' && id.parse(req.params.id)!==req.account?._id)throw forbidden()
  next()
}
export function clinicAccess(store:Store):RequestHandler{
  return async(req,res,next)=>{
    const clinicId=id.parse(req.params.id)
    if(req.account?.role!=='ADMIN' && !await store.operators.findOne({clinicId,userId:req.account!._id}))
      throw forbidden()
    next()
  }
}

