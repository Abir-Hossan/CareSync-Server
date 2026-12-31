import test from 'node:test'
import assert from 'node:assert/strict'
import {permitted,queueWindow} from '../src/stages.ts'
for(const current of [undefined,'in-progress','completed','absent']){
  for(const next of ['in-progress','completed','absent']){
    test((current??'pending')+' to '+next,()=>{
      const allowed=['pending:in-progress','pending:absent','in-progress:completed']
      assert.equal(permitted(current,next),allowed.includes((current??'pending')+':'+next))
    })
  }
}
test('started visits remain available beyond attendance window',()=>{
  const now=new Date('2026-12-30T00:00Z')
  const [waiting,started]=queueWindow(now).$or
  assert.equal(+waiting.startAt.$gte,+now-86400000)
  assert.equal(+waiting.startAt.$lte,+now)
  assert.deepEqual(started,{stage:'in-progress'})
})
