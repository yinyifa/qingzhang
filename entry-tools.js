import {report,entryBusinessCategory,id} from './core.js';
export function validCalendarDate(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [year,month,day]=value.split('-').map(Number);
 const leap=year%4===0&&(year%100!==0||year%400===0);
 return year>=1&&year<=9999&&month>=1&&month<=12&&day>=1&&day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
}
export const validDateRange=(start,end)=>validCalendarDate(start)&&validCalendarDate(end)&&start<=end;
export function overviewReport(state,{month='',start='',end='',category='',customerId=''}={}){
 const entries=state.entries.filter(e=>(!start||e.date>=start)&&(!end||e.date<=end)&&(!category||entryBusinessCategory(e)===category));
 return report({...state,entries},month,customerId);
}
// Photos have exclusive ownership in the backup schema: never share an ID.
// This is called only on the transient next state after Save, not on opening.
export function copyReceiptPhotos(next,source){return (source.photoIds||[]).map(photoId=>{
 const photo=next.photos.find(p=>p.id===photoId);if(!photo)throw Error('原账目照片缺失，暂时无法复制');
 const copy={...photo,id:id()};next.photos.push(copy);return copy.id;
});}
