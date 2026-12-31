import {payments} from './payments.ts'
import {routes} from './routes.ts'
import type {Store} from './database.ts'
import {Problem,type Delivery} from './auth.ts'
import {ZodError} from 'zod'
import express, {type ErrorRequestHandler} from 'express'
import cors from 'cors'
import helmet from 'helmet'
import type {Settings} from './config.ts'

export function log(event: string, status: number, method?: string) {
  console.log(JSON.stringify({time: new Date(), event, status, method}))
}

const errors: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) return next(error)
  if(error instanceof Problem){
    res.status(error.status).json({success:false,message:error.message})
    return
  }
  if(error instanceof ZodError){
    res.status(400).json({success:false,message:'Invalid request'})
    return
  }
  const code = error instanceof Error && 'status' in error ? error.status : 500
  const status = typeof code === 'number' && code >= 400 && code < 500 ? code : 500
  res.status(status).json({success:false, message:status === 500 ? 'Internal error' : 'Invalid request'})
}

export function createApp(settings: Settings,store:Store,send?:Delivery) {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  app.use('/api/payments',payments(store,settings))
  app.use((req,res,next) => {
    res.on('finish', () => {
      if (settings.level === 'info' || res.statusCode >= 500)
        log('request', res.statusCode, req.method)
    })
    res.vary('Origin')
    if (req.headers.origin !== undefined && !settings.origins.has(req.headers.origin)) {
      res.status(403).json({success:false,message:'Origin denied'})
      return
    }
    next()
  })
  app.use(cors({origin: [...settings.origins], credentials:true, methods:['GET','HEAD','POST','PATCH'], allowedHeaders:['Content-Type','X-CareSync']}))
  app.use(['/api/auth/register','/api/auth/avatar'],express.json({limit:1250000}))
  app.use(express.json({limit:settings.limit}))
  app.get('/api/health', (req,res) => {
    res.set('Cache-Control','no-store').json({
      success:true, message:'CareSync API is running', timestamp:new Date().toISOString()
    })
  })
  app.use('/api',routes(store,settings,send))
  app.use((req,res) => { res.status(404).json({success:false,message:'Not found'}) })
  app.use(errors)
  return app
}


