import {TYPES,sum,convertDisplayAmount,isCashEntry,isPostage,entryBase,BUSINESS_CATEGORIES,entryBusinessCategory,toBase} from './core.js';
const DAY=86400000;
const time=d=>Date.parse(d+'T00:00:00Z');
const date=t=>new Date(t).toISOString().slice(0,10);
const monthFloor=t=>time(date(t).slice(0,7)+'-01');
const nextMonth=t=>{const d=new Date(monthFloor(t));d.setUTCMonth(d.getUTCMonth()+1);return +d;};
const weekFloor=t=>t-((new Date(t).getUTCDay()+6)%7)*DAY;
const yearFloor=t=>time(date(t).slice(0,4)+'-01-01');
const nextYear=t=>{const d=new Date(t);d.setUTCFullYear(d.getUTCFullYear()+1);return +d;};
export function insightWindows(month,today){
 if(!month)return {start:'',end:'',previousStart:'',previousEnd:'',current:null,previous:null};
 const start=month+'-01',t=time(start),last=nextMonth(t)-DAY,currentMonth=today.slice(0,7),end=month===currentMonth?today:date(last);
 const pt=monthFloor(t-DAY),priorEnd=month===currentMonth?Math.min(t-DAY,pt+(Number(today.slice(8))-1)*DAY):t-DAY;
 const previous=month>currentMonth||t<=time('0001-01-01')?null:{start:date(pt),end:date(priorEnd)};
 return {start,end,current:{start,end},previous,previousStart:previous?.start||'',previousEnd:previous?.end||''};
}
const totals=()=>({incoming:0,outgoing:0,net:0});
function add(out,entry,n){
 const key=TYPES[entry.type].flow==='in'?'incoming':'outgoing';
 out[key]=sum([out[key],n]);
}
function finish(out){out.net=sum([out.incoming,-out.outgoing]);return out;}
export function cashBreakdown(entries,base){
 const total=totals(),goods=totals(),postage=totals();
 for(const e of entries)if(isCashEntry(e)){
  add(total,e,entryBase(e,base));
  add(goods,e,entryBase(e,base,'goods'));
  add(postage,e,entryBase(e,base,'postage'));
 }
 return {...finish(total),goods:finish(goods),postage:finish(postage)};
}
export function categoryBreakdown(entries,base){
 const groups=new Map(Object.keys(BUSINESS_CATEGORIES).map(category=>[category,{category,...totals()}]));
 for(const e of entries)if(isCashEntry(e))add(groups.get(entryBusinessCategory(e)),e,entryBase(e,base));
 return [...groups.values()].map(finish);
}
// Compute pie sizes from absolute cash contributions before display conversion.
// The sign is preserved in each row; bars retain a shared income/expense axis.
export const cashProfitRate=({incoming,net})=>incoming>0?net/incoming:null;
export function pieSegment(share,offset){
 const angle=n=>n/100*2*Math.PI-Math.PI/2;
 const point=n=>[50+44*Math.cos(angle(n)),50+44*Math.sin(angle(n))].map(v=>+v.toFixed(8)).join(' ');
 return share>0&&share<100?`M 50 50 L ${point(offset)} A 44 44 0 ${share>50?1:0} 1 ${point(offset+share)} Z`:'';
}
export function categoryChartData(rows){
 const total=sum(rows.map(row=>Math.abs(row.net))),max=Math.max(0,...rows.flatMap(row=>[row.incoming,row.outgoing]));let offset=0;
 return {total,max,rows:rows.map(row=>{const end=offset+(total?100*Math.abs(row.net)/total:0),out={...row,share:end-offset,offset,inWidth:max?100*row.incoming/max:0,outWidth:max?100*row.outgoing/max:0};offset=end;return out;})};
}
export function periodSeries(entries,base,currency,rate,{start='',end='',metric='net'}={}){
 const es=entries.filter(e=>isCashEntry(e)&&(!start||e.date>=start)&&(!end||e.date<=end));
 if(!es.length)return {status:'empty',points:[],unit:null};
 if(rate===null&&currency!==base)return {status:'missing-rate',points:[],unit:null};
 let lo=start?time(start):Infinity,hi=end?time(end):-Infinity;
 for(const e of es){const t=time(e.date);if(!start&&t<lo)lo=t;if(!end&&t>hi)hi=t;}
 const days=(hi-lo)/DAY+1;
 const unit=days<=45?'day':days<=180?'week':days<=366*40?'month':'year';
 const floor=unit==='day'?t=>t:unit==='week'?weekFloor:unit==='month'?monthFloor:yearFloor;
 const next=unit==='day'?t=>t+DAY:unit==='week'?t=>t+7*DAY:unit==='month'?nextMonth:nextYear;
 const buckets=new Map();
 for(const e of es){const k=floor(time(e.date));if(!buckets.has(k))buckets.set(k,totals());add(buckets.get(k),e,entryBase(e,base));}
 // For extreme imported histories, use populated years rather than allocating thousands of blank buckets.
 const sparse=days>366*200;
 const keys=sparse?[...buckets.keys()].sort((a,b)=>a-b):[];
 if(!sparse)for(let key=floor(lo);key<=hi;key=next(key))keys.push(key);
 const points=keys.map(k=>{
  const a=Math.max(k,lo),b=Math.min(next(k)-DAY,hi),v=finish(buckets.get(k)||totals());
  const out=Object.fromEntries(Object.entries(v).map(([name,n])=>[name,currency===base?n:convertDisplayAmount(n,base,currency,rate)]));
  return {date:date(a),end:date(b),time:a+DAY/2,...out,value:out[metric]};
 });
 return {status:'ready',unit,points};
}
export function matchedProfitReport(entries,base,state){
 const revenue=e=>e&&!isPostage(e)&&TYPES[e.type].flow==='in';
 const cost=e=>e?.type==='purchase';
 const relevant=e=>revenue(e)||cost(e)||e?.type==='refund';
 const nodes=new Map(entries.filter(relevant).map(e=>[e.id,e]));
 const edges=new Map([...nodes.keys()].map(id=>[id,new Set()]));
 const incomplete=new Set(),seen=new Set();
 for(const [id,e] of nodes)for(const linked of e.linkedEntryIds||[]){
  if(!nodes.has(linked)){incomplete.add(id);continue;}
  edges.get(id).add(linked);edges.get(linked).add(id);
 }
 // Old orders can serve as explicit links only when the whole order is
 // in scope, fulfilled, fully paid at its stated goods price, and has recorded
 // purchase costs. Never treat an order's estimated costs as actual spending.
 if(state?.orders?.length){
  const index=new Map();for(const e of state.entries)if(e.orderId){if(!index.has(e.orderId))index.set(e.orderId,[]);index.get(e.orderId).push(e);}
  for(const order of state.orders){
   const members=index.get(order.id)||[],goods=members.filter(e=>!isPostage(e)),purchases=goods.filter(cost),incomes=goods.filter(revenue);
   const complete=order.status==='已完成'&&purchases.length&&incomes.length&&goods.every(e=>nodes.has(e.id)&&(cost(e)||revenue(e)&&isCashEntry(e)))&&sum(incomes.map(e=>entryBase(e,base,'goods')))===toBase(order.sale,base);
   if(!complete){for(const e of goods)if(nodes.has(e.id))incomplete.add(e.id);continue;}
   const first=goods[0].id;for(const e of goods.slice(1)){edges.get(first).add(e.id);edges.get(e.id).add(first);}
  }
 }
 const eligible=entries.filter(e=>revenue(e)&&isCashEntry(e)&&entryBase(e,base,'goods')>0);
 const totalRevenue=sum(eligible.map(e=>entryBase(e,base,'goods')));
 let matchedRevenue=0,matchedCost=0,matchedCount=0;
 for(const id of nodes.keys()){
  if(seen.has(id))continue;
  const group=[],queue=[id];seen.add(id);
  for(let i=0;i<queue.length;i++){const key=queue[i];group.push(nodes.get(key));for(const n of edges.get(key))if(!seen.has(n)){seen.add(n);queue.push(n);}}
  if(group.some(e=>incomplete.has(e.id)||e.type==='refund'||revenue(e)&&!isCashEntry(e)))continue;
  const incomes=group.filter(e=>revenue(e)&&entryBase(e,base,'goods')>0),costs=group.filter(cost);
  if(!incomes.length||!costs.length)continue;
  matchedCount+=incomes.length;
  matchedRevenue=sum([matchedRevenue,...incomes.map(e=>entryBase(e,base,'goods'))]);
  matchedCost=sum([matchedCost,...costs.map(e=>entryBase(e,base,'goods'))]);
 }
 const profit=sum([matchedRevenue,-matchedCost]);
 return {matchedRevenue,totalRevenue,cost:matchedCost,profit,margin:matchedRevenue?profit/matchedRevenue*100:null,matchedCount,eligibleCount:eligible.length};
}
