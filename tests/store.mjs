// Minimal in-memory database adapter for deterministic HTTP tests. Never loaded at runtime.
const clone=structuredClone
function valueAt(row,path){
  return path.split('.').reduce((value,key)=>value==null?undefined:value[key],row)
}
function same(a,b){
  if(a instanceof Date&&b instanceof Date)return a.getTime()===b.getTime()
  return a===b
}
function matches(row,query){
  return Object.entries(query).every(([key,condition])=>{
    const actual=valueAt(row,key)
    if(condition&&typeof condition==='object'&&!Array.isArray(condition)&&!(condition instanceof Date)){
      if('$gt' in condition)return actual>condition.$gt
      if('$in' in condition)return condition.$in.some(v=>Array.isArray(actual)?actual.some(a=>same(a,v)):same(actual,v))
      if('$nin' in condition)return !condition.$nin.some(v=>Array.isArray(actual)?actual.some(a=>same(a,v)):same(actual,v))
      if('$ne' in condition)return !same(actual,condition.$ne)
      if('$exists' in condition)return (actual!==undefined)===condition.$exists
      if('$eq' in condition)return same(actual,condition.$eq)
    }
    return Array.isArray(actual)?actual.some(v=>same(v,condition)):same(actual,condition)
  })
}
function collection(){
  const rows=[]
  const find=q=>rows.find(r=>matches(r,q))
  function insert(row){
    if(rows.some(v=>v._id===row._id||(row.bootstrapAdmin&&v.bootstrapAdmin)||(row.normalizedEmail&&v.normalizedEmail===row.normalizedEmail)))
      throw Object.assign(Error('duplicate'),{code:11000})
    rows.push(clone(row))
    return {insertedId:row._id}
  }
  function apply(row,ops){
    for(const [key,v] of Object.entries(ops.$set??{})){
      const parts=key.split('.');let target=row
      for(const part of parts.slice(0,-1))target=target[part]??(target[part]={})
      target[parts.at(-1)]=clone(v)
    }
    for(const key of Object.keys(ops.$unset??{})){
      const parts=key.split('.');let target=row
      for(const part of parts.slice(0,-1))target=target?.[part]
      if(target)delete target[parts.at(-1)]
    }
    for(const [key,v] of Object.entries(ops.$inc??{})){
      const parts=key.split('.');let target=row
      for(const part of parts.slice(0,-1))target=target[part]??(target[part]={})
      const last=parts.at(-1);target[last]=(target[last]??0)+v
    }
  }
  function findOneAndUpdate(query,ops,options={}){
    const row=find(query)
    if(!row){
      if(options.upsert){insert(ops.$setOnInsert??ops.$set??{})}
      return null
    }
    const previous=clone(row)
    apply(row,ops)
    return options.returnDocument==='after'?clone(row):previous
  }
  function updateOne(query,ops,options={}){
    const row=find(query)
    if(!row){
      if(options.upsert){insert(ops.$setOnInsert??ops.$set??{});return {matchedCount:0,modifiedCount:0,upsertedCount:1}}
      return {matchedCount:0,modifiedCount:0,upsertedCount:0}
    }
    apply(row,ops)
    return {matchedCount:1,modifiedCount:1,upsertedCount:0}
  }
  function remove(query,one){
    let deleted=0
    for(let i=rows.length-1;i>=0;i--){
      if(matches(rows[i],query)){rows.splice(i,1);deleted++;if(one)break}
    }
    return {deletedCount:deleted}
  }
  return {
    rows,
    countDocuments:(q={})=>rows.filter(r=>matches(r,q)).length,
    insertOne:insert,
    findOne:q=>clone(find(q)??null),
    findOneAndUpdate,
    updateOne,
    deleteOne:q=>remove(q,true),
    deleteMany:q=>remove(q,false),
    find(q){
      return {
        sort(){return this},
        limit(n){return {toArray:()=>clone(rows.filter(r=>matches(r,q)).slice(0,n))}},
        toArray:()=>clone(rows.filter(r=>matches(r,q)))
      }
    }
  }
}
export const memory=()=>{
  const collections=Object.fromEntries(['users','doctors','operators','clinics','sessions','appointments','publications'].map(k=>[k,collection()]))
  const client={withSession:fn=>fn({withTransaction:fn=>fn()})}
  return {...collections,client}
}
