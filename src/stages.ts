export type Stage='in-progress'|'completed'|'absent'
export function permitted(current:Stage|undefined,next:Stage){
  return current===undefined?(next==='in-progress'||next==='absent'):current==='in-progress'&&next==='completed'
}
export function queueWindow(now:Date){
  return {$or:[
    {stage:{$exists:false},startAt:{$gte:new Date(+now-86400000),$lte:now}},
    {stage:'in-progress' as const}
  ]}
}
