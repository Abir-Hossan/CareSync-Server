import {test} from 'node:test'
import assert from 'node:assert/strict'
import {zone} from '../src/models.ts'
import {appointment,intent,pageQuery} from '../src/appointments.ts'
import {duration,validTime,slotInput} from '../src/availability.ts'
import {randomUUID} from 'node:crypto'
test('future UTC half hours only, no duration override',()=>{
  const n=Math.ceil(Date.now()/duration)*duration+duration
  assert.equal(duration,1800000)
  for(const v of [n+1,0,n+181*86400000])assert.equal(validTime(new Date(v)),false)
  assert.ok(validTime(new Date(n)))
  const input={clinicId:randomUUID(),at:new Date(n).toISOString()}
  assert.ok(slotInput.safeParse(input).success)
  assert.ok(!slotInput.safeParse({...input,endAt:input.at}).success)
})
test('strict ownership and state inputs',()=>{
  const request={profileId:randomUUID(),slotId:randomUUID(),requestId:randomUUID(),terms:'a'.repeat(64)}
  for(const extra of [{patientId:randomUUID()},{feeCents:1},{requestId:'bad'}])
    assert.ok(!intent.safeParse({...request,...extra}).success)
  for(const q of [{page:'0'},{date:'2026-02-30'},{doctorId:randomUUID()}])assert.ok(!pageQuery.safeParse(q).success)
  assert.ok(!appointment.shape.durationMinutes.safeParse(60).success)
  assert.ok(!appointment.shape.state.safeParse('paid').success)
})
test('IANA validation and clinic day boundary',()=>{
  assert.ok(!zone.safeParse('Fake/Zone').success)
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone.parse('America/New_York'),day:'2-digit'})
  assert.equal(fmt.format(new Date('2030-01-01T02:00:00Z')),'31')
})
