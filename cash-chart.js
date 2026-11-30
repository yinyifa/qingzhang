import {TYPES,toBase,sum,convertDisplayAmount,isCashEntry,isPostage,entryCashStatus,entryBase} from './core.js';
const DAY=86400000;
// Entries have already passed the overview's month/customer filters. Grouping
// links and order estimates never enter this calculation. Convert cumulative
// balances, not each displayed entry, so the endpoint matches the hero total.
export function cashSeries(entries,base,currency,rate){
 entries=entries.filter(isCashEntry);
 if(!entries.length)return {status:'empty',points:[]};
 if(rate===null)return {status:'missing-rate',points:[]};
 const daily=new Map();
 for(const entry of entries){const value=toBase(entry.money,base)*(TYPES[entry.type].flow==='in'?1:-1);daily.set(entry.date,sum([daily.get(entry.date)||0,value]));}
 let balance=0;
 const points=[...daily.keys()].sort().map(date=>{balance=sum([balance,daily.get(date)]);return {date,time:Date.parse(date+'T12:00:00Z'),value:convertDisplayAmount(balance,base,currency,rate)};});
 return {status:'ready',points};
}
// The caller applies the same original-date/customer filters to both sides.
// Only direct goods links qualify. A shared income is counted once, regardless
// of how many completed expenses select it; pending/reverted income still counts.
export function estimatedProfitReport(entries,base){
 const expenses=entries.filter(e=>!isPostage(e)&&TYPES[e.type].flow==='out'&&entryCashStatus(e)==='completed');
 const linked=new Set(expenses.flatMap(e=>e.linkedEntryIds||[]));
 const incomes=entries.filter(e=>!isPostage(e)&&TYPES[e.type].flow==='in'&&linked.has(e.id));
 const incoming=sum(incomes.map(e=>entryBase(e,base,'goods'))),outgoing=sum(expenses.map(e=>entryBase(e,base,'goods')));
 return {entries:[...expenses,...incomes],incoming,outgoing,net:sum([incoming,-outgoing])};
}
export function estimatedProfitSeries(entries,base,currency,rate){
 const eligible=estimatedProfitReport(entries,base).entries;
 if(!eligible.length)return {status:'empty',points:[]};
 if(rate===null)return {status:'missing-rate',points:[]};
 const daily=new Map();
 for(const entry of eligible){const value=entryBase(entry,base,'goods')*(TYPES[entry.type].flow==='in'?1:-1);daily.set(entry.date,sum([daily.get(entry.date)||0,value]));}
 let balance=0;
 return {status:'ready',points:[...daily.keys()].sort().map(date=>{balance=sum([balance,daily.get(date)]);return {date,time:Date.parse(date+'T12:00:00Z'),value:convertDisplayAmount(balance,base,currency,rate)};})};
}
// Pick from the full series, even when the SVG path has been downsampled.
export function nearestChartPoint(points,time){
 if(!points.length)return -1;
 let low=0,high=points.length-1;
 while(low<high){const mid=Math.floor((low+high)/2);if(points[mid].time<time)low=mid+1;else high=mid;}
 if(low>0&&time-points[low-1].time<=points[low].time-time)return low-1;
 return low;
}
export function chartCoordinates(points,index,g=chartGeometry(points)){
 if(!g)return null;
 const first=points[0].time,last=points.at(-1).time,p=points[Math.max(0,Math.min(points.length-1,index))],padding=Math.max((g.high-g.low)*.12,1);
 return {x:last===first?160:8+(p.time-first)/(last-first)*304,y:8+(g.high+padding-p.value)/(g.high-g.low+padding*2)*100};
}
// A single accessible slider owns dragging and keyboard inspection. Vertical
// touch gestures stay available for page scrolling; no global listeners, scroll
// blocking, vibration, or system permissions are used.
export function mountChartCursor(root,points,{formatValue,formatExactValue=formatValue,selectedDate,onSelect,geometry=chartGeometry(points)}={}){
 const plot=root?.querySelector('.net-chart-plot');if(!plot||!points.length)return null;
 const line=root.querySelector('.net-cursor-line'),dot=root.querySelector('.net-cursor-dot'),date=root.querySelector('.net-cursor-date'),value=root.querySelector('.net-cursor-value');
 let index=selectedDate?nearestChartPoint(points,Date.parse(selectedDate+'T12:00:00Z')):points.length-1,gesture=null;
 const select=next=>{index=Math.max(0,Math.min(points.length-1,next));const p=points[index],c=chartCoordinates(points,index,geometry),label=p.date.replaceAll('-','/')+(p.end&&p.end!==p.date?' 至 '+p.end.replaceAll('-','/'):'');line.setAttribute('x1',c.x);line.setAttribute('x2',c.x);dot.setAttribute('d',`M${c.x},${c.y}h0`);date.textContent=label;value.textContent=formatValue(p.value);value.title=`完整金额：${formatExactValue(p.value)}`;plot.setAttribute('aria-valuenow',String(index));plot.setAttribute('aria-valuetext',`${label}，${formatValue(p.value)}，完整金额 ${formatExactValue(p.value)}`);onSelect?.(p.date,p);};
 const at=clientX=>{const box=plot.getBoundingClientRect();if(!box.width)return;const fraction=Math.max(0,Math.min(1,((clientX-box.left)/box.width*320-8)/304));select(nearestChartPoint(points,points[0].time+fraction*(points.at(-1).time-points[0].time)));};
 plot.setAttribute('aria-valuemin','0');plot.setAttribute('aria-valuemax',String(points.length-1));
 plot.addEventListener('click',event=>event.stopPropagation());
 plot.addEventListener('pointerdown',event=>{if(event.isPrimary===false||event.button>0)return;gesture={id:event.pointerId,x:event.clientX,y:event.clientY,touch:event.pointerType==='touch',direction:null};if(!gesture.touch){plot.focus({preventScroll:true});at(event.clientX);plot.setPointerCapture?.(event.pointerId);}});
 plot.addEventListener('pointermove',event=>{if(!gesture||event.pointerId!==gesture.id)return;const dx=Math.abs(event.clientX-gesture.x),dy=Math.abs(event.clientY-gesture.y);if(gesture.touch&&!gesture.direction){if(Math.max(dx,dy)<6)return;gesture.direction=dx>dy?'x':'y';if(gesture.direction==='x')plot.setPointerCapture?.(event.pointerId);}if(!gesture.touch||gesture.direction==='x')at(event.clientX);});
 plot.addEventListener('pointerup',event=>{if(!gesture||event.pointerId!==gesture.id)return;if(!gesture.touch||gesture.direction!=='y')at(event.clientX);if(plot.hasPointerCapture?.(event.pointerId))plot.releasePointerCapture(event.pointerId);gesture=null;});
 plot.addEventListener('pointercancel',()=>{gesture=null;});plot.addEventListener('lostpointercapture',()=>{gesture=null;});
 plot.addEventListener('keydown',event=>{const next={ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,Home:0,End:points.length-1,PageDown:index-10,PageUp:index+10}[event.key];if(next===undefined)return;event.preventDefault();event.stopPropagation();select(next);});
 select(index);return {select,get index(){return index;}};
}
// Bound SVG work on large ledgers while retaining the first/last point and the
// minimum/maximum inside each date bucket. All calculations still use all rows.
export function chartSamples(points,buckets=80){
 if(points.length<=buckets*4)return points;
 const first=points[0].time,span=points.at(-1).time-first||1,groups=new Map();
 points.forEach((point,index)=>{const key=Math.min(buckets-1,Math.floor((point.time-first)/span*buckets));let group=groups.get(key);if(!group){group={first:index,last:index,min:index,max:index};groups.set(key,group);}group.last=index;if(point.value<points[group.min].value)group.min=index;if(point.value>points[group.max].value)group.max=index;});
 const indices=new Set();for(const g of groups.values())for(const i of Object.values(g))indices.add(i);
 return [...indices].sort((a,b)=>a-b).map(i=>points[i]);
}
// Regress actual cumulative observations on elapsed calendar days, not array
// position. Draw only the observed interval; a one-day series cannot be fit.
export function cumulativeFit(points){
 if(points.length<2)return null;
 const first=points[0].time,last=points.at(-1).time;
 if(!(last>first))return null;
 const x=p=>(p.time-first)/DAY,origin=points[0].value,y=p=>p.value-origin;
 let sx=0,sy=0;
 for(const p of points){sx+=x(p);sy+=y(p);}
 const meanX=sx/points.length,meanY=sy/points.length;let variance=0,covariance=0;
 for(const p of points){const dx=x(p)-meanX;variance+=dx*dx;covariance+=dx*(y(p)-meanY);}
 if(!(variance>0))return null;
 const slope=covariance/variance,start=origin+(meanY-slope*meanX),end=origin+(meanY+slope*((last-first)/DAY-meanX));
 return Number.isFinite(start)&&Number.isFinite(end)?{start,end}:null;
}
export function chartGeometry(points,{step=true,fit=null}={}){
 if(!points.length)return null;
 let actualLow=Infinity,actualHigh=-Infinity;for(const p of points){actualLow=Math.min(actualLow,p.value);actualHigh=Math.max(actualHigh,p.value);}const low=Math.min(0,actualLow,fit?.start??0,fit?.end??0),high=Math.max(0,actualHigh,fit?.start??0,fit?.end??0);
 const padding=Math.max((high-low)*.12,1),min=low-padding,max=high+padding,first=points[0].time,last=points.at(-1).time;
 const x=time=>last===first?160:8+(time-first)/(last-first)*304;
 const y=value=>8+(max-value)/(max-min)*100;
 const rounded=n=>Number(n.toFixed(2));
 const sampled=chartSamples(points),coordinates=sampled.map(p=>({x:rounded(x(p.time)),y:rounded(y(p.value))}));
 let path=`M${coordinates[0].x},${coordinates[0].y}`;
 for(let i=1;i<sampled.length;i++){
  // With the full daily series, keep days without cash flow flat. On long
  // sampled histories, join bucket extrema directly rather than invent a flat.
  if(step&&sampled.length===points.length&&sampled[i].time-sampled[i-1].time>DAY)path+=`H${rounded(x(sampled[i].time-DAY))}`;
  path+=`L${coordinates[i].x},${coordinates[i].y}`;
 }
 return {path,fitPath:fit?`M${rounded(x(first))},${rounded(y(fit.start))}L${rounded(x(last))},${rounded(y(fit.end))}`:'',zero:rounded(y(0)),end:coordinates.at(-1),low,high,actualLow,actualHigh,sampled:sampled.length<points.length};
}
