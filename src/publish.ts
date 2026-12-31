import {config} from './config.ts'
import {connect} from './database.ts'
import {inspectPublication,publishReviewed} from './publication.ts'
import {Problem} from './auth.ts'

async function run(){
  if(process.env.CARESYNC_PUBLICATION!=='trusted-steward')throw Error('Publication disabled')
  const action=process.argv[2]
  if(!['inspect','publish'].includes(action)||process.stdin.isTTY)throw Error('Use protected JSON stdin and inspect or publish')
  let raw=''
  for await(const chunk of process.stdin){raw+=chunk;if(raw.length>16000)throw Error('Invalid input')}
  const input:unknown=JSON.parse(raw)
  const db=await connect(config(process.env))
  try{
    const result=action==='inspect'?await inspectPublication(db.store,input):await publishReviewed(db.store,input)
    console.log(JSON.stringify(result))
  }finally{await db.close()}
}
run().catch(error=>{console.error(error instanceof Problem?error.message:'Publication command failed; check settings and input.');process.exitCode=1})
