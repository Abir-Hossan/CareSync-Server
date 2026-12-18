import {config} from './config.ts'
import {connect} from './database.ts'
import {register} from './auth.ts'

async function bootstrap(){
  if(process.env.CARESYNC_BOOTSTRAP!=='first-admin')throw Error('Bootstrap disabled')
  if(process.stdin.isTTY) throw Error('Use protected stdin')
  let data=''
  for await(const chunk of process.stdin){ data+=chunk;if(data.length>4096)throw Error('Invalid input') }
  const db=await connect(config(process.env))
  try{
    const admin=await register(db.store,JSON.parse(data),true)
    console.log('Administrator provisioned',admin.id)
  }finally{await db.close()}
}
bootstrap().catch(()=>{console.error('Provisioning failed');process.exitCode=1})
