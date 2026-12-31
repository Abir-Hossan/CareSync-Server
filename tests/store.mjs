// Only the collection operations exercised by the HTTP suite. Never loaded at runtime.
const clone=structuredClone
function matches(row,q){
  return Object.entries(q).every(([k,v])=>v && typeof v==='object' && '$gt' in v?row[k]>v.$gt:row[k]===v)
}
function collection(){
  const rows=[]
  const find=q=>rows.find(r=>matches(r,q))
  function insert(row){
    if(rows.some(v=>v._id===row._id || (row.bootstrapAdmin && v.bootstrapAdmin) || (row.normalizedEmail&&v.normalizedEmail===row.normalizedEmail)))
      throw Object.assign(Error('duplicate'),{code:11000})
    rows.push(clone(row))
  }
  function update(q,ops,options={}){
    const row=find(q)
    if(!row){
      if(options.upsert)insert(ops.$setOnInsert)
      return null
    }
    const prev=clone(row)
    Object.assign(row,ops.$set)
    for(const k of Object.keys(ops.$unset||{}))delete row[k]
    for(const [k,v] of Object.entries(ops.$inc||{}))row[k]+=v
    return options.returnDocument==='after'?clone(row):prev
  }
  return {rows,countDocuments:()=>rows.length,insertOne:insert,findOne:q=>clone(find(q)??null),findOneAndUpdate:update,updateOne:update,
    deleteOne(q){const i=rows.findIndex(r=>matches(r,q));if(i>=0)rows.splice(i,1)},
    find(q){return {sort(){return this},limit(n){return {toArray:()=>clone(rows.filter(r=>matches(r,q)).slice(0,n))}}}}
  }
}
export const memory=()=>Object.fromEntries(['users','doctors','operators','clinics','sessions'].map(k=>[k,collection()]))
