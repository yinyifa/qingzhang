import {inferBusinessCategory,TYPES,setEntryLinks,entryCashStatus,entryDone,toBase,isPostage,entryBase,sortEntries} from './core.js';
export const COLLECTION_STATUSES={unmarked:'还没设置',unpaid:'还没收款',partial:'只收了一部分',settled:'已收齐',review:'需要核对'};
// Markers belong to a stable record. Grouping is an index, never a debt amount.
export function collectionIndex(state){
 const index=new Map(state.entries.map(e=>[e.id,e])),result=new Map();
 for(const start of state.entries){if(result.has(start.id))continue;const stack=[start.id],seen=new Set(),entries=[];
  while(stack.length){const key=stack.pop();if(seen.has(key)||!index.has(key))continue;seen.add(key);const e=index.get(key);entries.push(e);stack.push(...(e.linkedEntryIds||[]));}
  const markers=entries.filter(e=>e.collectionStatus),statuses=new Set(markers.map(e=>e.collectionStatus));
  const status=statuses.size===0?'unmarked':markers.some(e=>e.collectionNeedsReview)||statuses.size>1?'review':[...statuses][0];
  const group={entries,markers,status,anchorId:entries.map(e=>e.id).sort()[0]};for(const e of entries)result.set(e.id,group);
 }
 return result;
}
export function setCollectionStatus(state,entryId,status){
 if(!['unmarked','unpaid','partial','settled'].includes(status))throw Error('请重新选择收款进度');
 const group=collectionIndex(state).get(entryId);if(!group)throw Error('这笔收支已不存在');
 for(const e of group.entries){delete e.collectionStatus;delete e.collectionNeedsReview;}
 if(status!=='unmarked')group.entries.find(e=>e.id===group.anchorId).collectionStatus=status;
}
// Preview only graph metadata. Never clone photos or mutate the saved ledger.
export function collectionProgressPlan(state,entryId,linkedIds,choice=''){
 if(choice!==''&&!['unmarked','unpaid','partial','settled'].includes(choice))throw Error('请重新选择收款进度');
 const draft={entries:state.entries.map(e=>({id:e.id,type:e.type,linkedEntryIds:[...(e.linkedEntryIds||[])],...(e.collectionStatus?{collectionStatus:e.collectionStatus}:{}),...(e.collectionNeedsReview?{collectionNeedsReview:true}:{})}))};
 if(!draft.entries.some(e=>e.id===entryId))draft.entries.push({id:entryId,linkedEntryIds:[]});
 setEntryLinks(draft,entryId,linkedIds);
 const group=collectionIndex(draft).get(entryId),ids=group.entries.map(e=>e.id).sort(),prior=collectionIndex(state);
 const previousGroups=[...new Set(ids.map(id=>prior.get(id)).filter(Boolean))];
 return {ids,count:ids.length,status:group.status,previousStatuses:[...new Set(previousGroups.map(g=>g.status))],requiresConfirmation:choice!==''&&group.status==='review',signature:JSON.stringify([ids,group.status,choice])};
}
export function isUnlinked(entry){return !(entry.linkedEntryIds?.length);}
function normalizeNotes(value){return String(value||'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}\s]/gu,'');}
export function similarNotes(left,right){
 const a=normalizeNotes(left),b=normalizeNotes(right);if(a===b)return true;if(!a||!b)return false;
 if(Math.min(a.length,b.length)>=3&&(a.includes(b)||b.includes(a)))return true;
 const grams=s=>new Set(Array.from({length:Math.max(0,s.length-1)},(_,i)=>s.slice(i,i+2))),x=grams(a),y=grams(b);
 if(!x.size||!y.size)return false;let overlap=0;for(const gram of x)if(y.has(gram))overlap++;
 return 2*overlap/(x.size+y.size)>=.8;
}
export function duplicateEntries(state,draft){return state.entries.filter(e=>e.id!==draft.id&&e.date===draft.date&&TYPES[e.type].flow===TYPES[draft.type].flow&&e.money.currency===draft.money.currency&&e.money.minor===draft.money.minor&&similarNotes(e.notes,draft.notes));}

// Freeze old workflow meaning before any graph edits. Old income was already
// recorded under group progress. The user approved mapping settled groups to
// received/completed and every other legacy group to pending/spent.
export function migrateCashStatuses(state){
 if(state.entries.every(e=>e.cashStatus!==undefined))return state.schema>=4?state:{...state,schema:4};
 const groups=collectionIndex(state);
 return {...state,schema:4,entries:state.entries.map(e=>e.cashStatus!==undefined?e:{...e,cashStatus:TYPES[e.type].flow==='in'?(groups.get(e.id)?.status==='settled'?'received':'pending'):(groups.get(e.id)?.status==='settled'?'completed':'spent')})};
}
// Preserve legacy receipt meaning before removing old postage graph edges.
function migrateIndependentPostage(state){
 const frozen=migrateCashStatuses(state);if(frozen.schema>=5)return frozen;
 const postageIds=new Set(frozen.entries.filter(isPostage).map(e=>e.id)),orders=new Map(frozen.orders.map(o=>[o.id,o]));
 return {...frozen,schema:5,entries:frozen.entries.map(e=>{
  const removed=(e.linkedEntryIds||[]).filter(id=>isPostage(e)||postageIds.has(id));
  const next={...e,linkedEntryIds:(e.linkedEntryIds||[]).filter(id=>!isPostage(e)&&!postageIds.has(id))};
  if(removed.length)next.legacyPostageLinkedEntryIds=[...new Set([...(e.legacyPostageLinkedEntryIds||[]),...removed])];
  if(isPostage(e)&&e.orderId){next.legacyOrderId=e.orderId;next.customerId=orders.get(e.orderId)?.customerId||e.customerId||null;next.orderId=null;}
  return next;
 })};
}
// Infer only genuinely uncategorized old records. A schema 6 category may have
// been chosen manually, including Other, so its original intent is preserved.
export function migrateLedger(state){
 const migrated=migrateIndependentPostage(state);
 if(migrated.schema>=7)return migrated;
 return {...migrated,schema:7,entries:migrated.entries.map(e=>{
  if(e.businessCategory!==undefined)return {...e,businessCategorySource:e.businessCategorySource??'legacy'};
  const inferred=state.schema<=5?inferBusinessCategory(e.notes):null;
  return {...e,businessCategory:inferred||'other',businessCategorySource:inferred?'keyword':'default'};
 })};
}
export function directOppositeEntries(state,entry){if(isPostage(entry))return [];const ids=new Set(entry.linkedEntryIds||[]);return state.entries.filter(e=>!isPostage(e)&&ids.has(e.id)&&TYPES[e.type].flow!==TYPES[entry.type].flow);}
export function setEntryCompletion(state,entryId,done=true){
 const entry=state.entries.find(e=>e.id===entryId);if(!entry)throw Error('这笔收支已不存在');
 const income=TYPES[entry.type].flow==='in',changed=[];
 const set=(e,status)=>{if(entryCashStatus(e)!==status){e.cashStatus=status;changed.push(e.id);}};
 set(entry,income?(done?'received':'pending'):(done?'completed':'spent'));
 return changed;
}
export function pendingEntries(entries,state){const index=new Map(state.entries.map(e=>[e.id,e])),linked=new Set(state.entries.filter(e=>(e.linkedEntryIds||[]).some(id=>index.has(id)&&TYPES[index.get(id).type].flow!==TYPES[e.type].flow)).map(e=>e.id));return entries.filter(e=>!entryDone(e)).slice().sort((a,b)=>Number(linked.has(b.id))-Number(linked.has(a.id))||b.date.localeCompare(a.date)||(b.createdAt||0)-(a.createdAt||0)||a.id.localeCompare(b.id));}
// One expense per visual block, with only its direct, unambiguous pending
// incomes. Shared incomes stay visible once in Other rather than joining blocks.
// Standalone postage is listed on its own page, never in these goods worklists.
export function overviewGroups(entries,state){
 const visible=sortEntries(entries.filter(e=>!isPostage(e)&&(TYPES[e.type].flow==='out'||!entryDone(e)))),index=new Map(visible.map(e=>[e.id,e])),byExpense=new Map(),assigned=new Set(),rows=[],other={expenses:[],incomes:[]};
 for(const income of visible.filter(e=>TYPES[e.type].flow==='in'&&!isPostage(e))){
  const expenses=(income.linkedEntryIds||[]).map(id=>index.get(id)).filter(e=>e&&!isPostage(e)&&TYPES[e.type].flow==='out');
  if(expenses.length===1){const id=expenses[0].id;if(!byExpense.has(id))byExpense.set(id,[]);byExpense.get(id).push(income);assigned.add(income.id);}
 }
 for(const expense of visible.filter(e=>TYPES[e.type].flow==='out')){const incomes=byExpense.get(expense.id)||[];rows.push({key:expense.id,expenses:[expense],incomes});if(!incomes.length)other.expenses.push(expense);}
 other.incomes=visible.filter(e=>TYPES[e.type].flow==='in'&&!assigned.has(e.id));
 return {rows,linked:rows.filter(g=>g.incomes.length),other,counts:{expenses:rows.length,incomes:visible.filter(e=>TYPES[e.type].flow==='in').length}};
}

// Each expense compares only its own amount and directly selected incomes.
// No traversal, allocation, live display rate, or cash-status mutation occurs.
export function settlementCoverageIndex(state){
 const entries=new Map(state.entries.map(entry=>[entry.id,entry])),result=new Map();
 for(const expense of state.entries){
  if(TYPES[expense.type].flow!=='out'||isPostage(expense))continue;
  const incomes=(expense.linkedEntryIds||[]).map(id=>entries.get(id)).filter(e=>e&&!isPostage(e)&&TYPES[e.type].flow==='in');if(!incomes.length)continue;
  let incoming=0n;for(const income of incomes)if(entryCashStatus(income)==='received')incoming+=BigInt(entryBase(income,state.settings.base,'goods'));
  const outgoing=BigInt(toBase(expense.money,state.settings.base)),percent=outgoing>0n?Number((incoming*10000n+outgoing/2n)/outgoing)/100:null;
  result.set(expense.id,{key:expense.id,ids:[expense.id,...incomes.map(e=>e.id)],incoming:Number(incoming),outgoing:Number(outgoing),incomeCount:incomes.length,expenseCount:1,percent,fill:percent===null?0:Math.min(100,percent),surplus:Number(incoming>outgoing?incoming-outgoing:0n)});
 }
 return result;
}
