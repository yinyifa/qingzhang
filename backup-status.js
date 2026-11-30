// Bookkeeping stays on this device, separately from the portable ledger and rev.
// SHA-256 fingerprints include photo bytes; metadata alone cannot detect a
// restored photo replaced by different bytes of the same size and filename.
const snapshots=new WeakMap(),photoDigests=new WeakMap();
const stable=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(stable).join(',')+']':'{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
const hash=async bytes=>{if(!globalThis.crypto?.subtle)throw Error('浏览器暂不支持备份变化核对');return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');};
const digest=value=>hash(new TextEncoder().encode(stable(value)));
export function backupSnapshot(state){
 if(snapshots.has(state))return snapshots.get(state);
 const pending=(async()=>{const records={};
  const tasks=[];for(const kind of ['customers','orders','entries'])for(const record of state[kind])tasks.push(async()=>{records[kind+':'+record.id]=await digest(kind==='entries'?{...record,linkedEntryIds:[...(record.linkedEntryIds||[])].sort()}:record);});
  for(const p of state.photos)tasks.push(async()=>{if(!photoDigests.has(p.blob)){const pending=hash(await p.blob.arrayBuffer());photoDigests.set(p.blob,pending);pending.catch(()=>photoDigests.delete(p.blob));}records['photos:'+p.id]=await digest({name:p.name,type:p.type,bytes:await photoDigests.get(p.blob)});});
  for(let i=0;i<tasks.length;i+=32)await Promise.all(tasks.slice(i,i+32).map(run=>run()));
  return {version:1,records,settings:await digest(state.settings)};
 })();snapshots.set(state,pending);pending.catch(()=>snapshots.delete(state));return pending;
}
export function backupChanges(current,confirmed){
 const previous=confirmed?.snapshot?.version===1?confirmed.snapshot:null,old=previous?.records||{},now=current.records;
 const counts={entries:{added:0,edited:0,deleted:0},orders:{added:0,edited:0,deleted:0},customers:{added:0,edited:0,deleted:0},photos:{added:0,edited:0,deleted:0}};
 for(const [key,value]of Object.entries(now)){const group=counts[key.split(':')[0]];if(!group)continue;if(!Object.hasOwn(old,key))group.added++;else if(old[key]!==value)group.edited++;}
 for(const key of Object.keys(old))if(!Object.hasOwn(now,key)){const group=counts[key.split(':')[0]];if(group)group.deleted++;}
 const changed=Object.values(counts).reduce((total,c)=>total+c.added+c.edited+c.deleted,0),settings=!!previous&&previous.settings!==current.settings;
 return {counts,settings,changed,hasConfirmed:!!previous,current:!!previous&&!changed&&!settings};
}
