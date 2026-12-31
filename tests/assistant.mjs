import test from 'node:test'
import assert from 'node:assert/strict'
import {providerConfig,suggest} from '../src/assistant.ts'
const p={endpoint:'https://example.invalid/chat',key:'synthetic',model:'stub'}
test('disabled requires no provider call',async()=>{
  let called=false
  assert.deepEqual(await suggest(undefined,'test',['A'],()=>{called=true}),{kind:'offline'})
  assert.equal(called,false)
})
test('reject insecure configuration',()=>{
  assert.throws(()=>providerConfig({ASSISTANT_ENDPOINT:'http://example.invalid',ASSISTANT_KEY:'stub',ASSISTANT_MODEL:'stub'}))
})
for(const [value,expected] of [['0',{kind:'directory',department:'A'}],['URGENT',{kind:'urgent'}],
  ['1',{kind:'unknown'}],['arbitrary output',{kind:'unknown'}],['-1',{kind:'unknown'}]]){
  test('provider output '+value,async()=>{
    const result=await suggest(p,'test',['A'],async()=>Response.json({choices:[{message:{content:value}}]}))
    assert.deepEqual(result,expected)
  })
}
test('provider failure',async()=>assert.deepEqual(await suggest(p,'test',['A'],async()=>{throw Error()}),{kind:'offline'}))
