// Local acceptance smoke: real helper, compiled server and built client.
// Uses a unique synthetic database and never reads a user's .env.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomUUID,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {realpath} from 'node:fs/promises'
import {resolve} from 'node:path'
import {parseEnv} from 'node:util'
import {createServer} from 'node:net'
import {MongoClient} from 'mongodb'
import {chromium} from '../../CareSync-Client/node_modules/playwright/index.mjs'

const root=resolve('.'),clientDir=resolve('../CareSync-Client')
// Alternate mode must be launched by tests/isolated-run.mjs.
const isolated=process.env.CARESYNC_SMOKE_ISOLATED==='1'
const [apiPort,webPort]=isolated?[4400,3355]:[4000,3000]
const base='http://127.0.0.1:'+webPort,api='http://127.0.0.1:'+apiPort+'/api'
const uri=isolated?process.env.TEST_MONGODB_URI:'mongodb://127.0.0.1:27018/?replicaSet=caresyncLocal'
if(isolated&&!/^mongodb:\/\/127\.0\.0\.1:\d+\/caresync_test$/.test(uri||''))throw Error('Use isolated-run with the disposable loopback replica set')
const database='caresync_smoke_'+randomUUID().replace(/-/g,'')
const children=[]
let mongo,owned=false,disposable=false,browser
async function free(port){
  const probe=createServer().listen(port,'127.0.0.1')
  await once(probe,'listening');await new Promise(r=>probe.close(r))
}
function start(args,cwd,env){
  const child=spawn(process.execPath,args,{cwd,env,windowsHide:true,stdio:['ignore','pipe','pipe']})
  children.push(child)
  child.stdout.resume();child.stderr.resume()
  return child
}
async function ready(child,check,ms=40000){
  const deadline=Date.now()+ms
  while(Date.now()<deadline&&child.exitCode===null){
    try{if(await check())return}catch{}
    await new Promise(r=>setTimeout(r,250))
  }
  throw Error('Local process did not become ready')
}
async function stop(child){
  if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited}
}
try{
  for(const port of isolated?[apiPort,webPort]:[27018,apiPort,webPort])await free(port)
  const helper=isolated?null:start(['scripts/local-mongo.mjs'],root,process.env)
  mongo=new MongoClient(uri,{serverSelectionTimeoutMS:1000})
  if(isolated){
    await mongo.connect()
    const hello=await mongo.db('admin').command({hello:1})
    assert.equal(hello.setName,'csRegression')
    assert.equal(hello.isWritablePrimary,true)
  }else await ready(helper,async()=>{
    await mongo.connect()
    const admin=mongo.db('admin')
    const options=await admin.command({getCmdLineOpts:1})
    assert.equal(options.parsed.storage.dbPath,await realpath(resolve('.local-mongo')))
    const hello=await admin.command({hello:1})
    return hello.setName==='caresyncLocal'&&hello.isWritablePrimary
  })
  owned=true
  assert.equal(await mongo.db(database).listCollections().hasNext(),false)
  disposable=true
  console.log(isolated?'PASS: isolated MongoDB writable replica set':'PASS: documented local MongoDB helper, writable replica set')
  const env={...process.env,...parseEnv(readFileSync('.env.example','utf8')),
    MONGODB_URI:uri,MONGODB_DB_NAME:database,JWT_SECRET:randomBytes(32).toString('base64url'),PORT:String(apiPort),CLIENT_URL:base,ALLOWED_ORIGINS:base}
  const backend=start(['dist/server.js'],root,env)
  await ready(backend,async()=> (await fetch(api+'/health')).ok)
  const frontend=start(['node_modules/next/dist/bin/next','start','-H','127.0.0.1'],clientDir,
    {...process.env,PORT:String(webPort),NEXT_PUBLIC_API_URL:api})
  await ready(frontend,async()=> (await fetch(base)).ok)
  console.log('PASS: compiled Express and production Next on '+(isolated?'isolated alternate':'documented local')+' ports')
  browser=await chromium.launch()
  const page=await browser.newPage();page.setDefaultTimeout(15000)
  const email=randomUUID()+'@example.test',password=randomUUID()+'Aa'
  async function fill(id,value){await page.locator('#'+id).fill(value)}
  async function submit(){await page.locator('button[type=submit]').click()}
  await Promise.all([page.waitForResponse(r=>r.url()===api+'/capabilities'&&r.ok()),page.goto(base+'/login')])
  assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),true)
  await page.getByText('Password recovery delivery is currently unavailable.').waitFor()
  await Promise.all([page.waitForResponse(r=>r.url()===api+'/capabilities'&&r.ok()),page.goto(base+'/forgot')])
  assert.equal(await page.getByRole('button',{name:'Request reset link'}).isDisabled(),true)
  await Promise.all([page.waitForResponse(r=>r.url()===api+'/capabilities'&&r.ok()),page.goto(base+'/assistant')])
  assert.equal(await page.getByRole('button',{name:'Ask for a department'}).isDisabled(),true)
  console.log('PASS: unavailable external provider controls explicitly disabled')
  await page.goto(base+'/register')
  await fill('fullName','Local Synthetic Patient');await fill('dob','1990-01-01')
  await fill('email',email);await fill('password',password);await fill('confirm',password)
  await submit();await page.getByText(/Account created/).waitFor()
  await page.goto(base+'/login');await fill('email',email);await fill('password',password)
  await submit();await page.waitForURL(base+'/account');await page.getByText(email).waitFor()
  await page.reload();await page.getByText(email).waitFor()
  await page.goto(base+'/dashboard/patient');await page.getByRole('heading',{name:'My care',exact:true}).waitFor()
  await page.locator('#appointments').getByText('No upcoming appointments.').waitFor()
  assert.equal(await page.locator('#appointments').getByRole('button',{name:'Next'}).count(),0)
  await page.locator('#appointments').getByRole('link',{name:'Find a specialist'}).waitFor()
  await page.goto(base+'/dashboard/admin');await page.getByText(/unavailable to your account/).waitFor()
  await page.goto(base+'/account');await page.getByText(email).waitFor();await submit();await page.waitForURL(base+'/login')
  await page.goto(base+'/account');await page.waitForURL(base+'/login')
  assert.equal(await mongo.db(database).collection('users').countDocuments({normalizedEmail:email}),1)
  assert.equal((await fetch(api+'/specialists')).status,200)
  console.log('PASS: real browser registration, login, persisted session, patient role, denied admin, logout, directory API')
}finally{
  await browser?.close()
  for(const child of children.slice(isolated?0:1).reverse())await stop(child)
  if(owned){
    // Only the unique empty-at-start test database is removed, never the development database.
    if(disposable)await mongo.db(database).dropDatabase()
    if(!isolated)try{await mongo.db('admin').command({shutdown:1})}catch{}
  }
  await mongo?.close()
  if(!isolated)await stop(children[0])
}
