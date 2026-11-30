import {CURRENCIES,MAX_MINOR,decimalToInt,decimal,CASH_STATUSES,entryCashStatus,postageMinor} from './core.js';

const minor=n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_MINOR;
const basis=n=>Number.isInteger(n)&&n>=0&&n<=10000;
const roundPercent=(n,bps)=>Number((BigInt(n)*BigInt(bps)+5000n)/10000n);
function fromMinor(currency,priceMinor,discountBps,taxBps,feeMinor){
 const discountMinor=roundPercent(priceMinor,discountBps),subtotalMinor=priceMinor-discountMinor;
 const taxMinor=roundPercent(subtotalMinor,taxBps),totalMinor=subtotalMinor+taxMinor+feeMinor;
 if(!minor(totalMinor))throw Error('计算后的总金额过大');
 return {version:1,currency,priceMinor,discountBps,taxBps,feeMinor,discountMinor,subtotalMinor,taxMinor,totalMinor};
}
export function calculateInvoice({currency,price,discount,tax,fee}){
 if(!Object.hasOwn(CURRENCIES,currency))throw Error('不支持的币种');
 const digits=CURRENCIES[currency].digits;
 const pct=(value,label)=>{try{return decimalToInt(value,2,10000);}catch{throw Error(label+'请输入 0 到 100 之间的百分比，最多两位小数');}};
 return fromMinor(currency,decimalToInt(price,digits),pct(discount,'折扣'),pct(tax,'税率'),decimalToInt(fee,digits));
}
export function validateInvoice(value,money){
 const bad=()=>{throw Error('收入计算明细与记账金额不一致或格式不正确');};
 if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(CURRENCIES,value.currency)||!minor(value.priceMinor)||!basis(value.discountBps)||!basis(value.taxBps)||!minor(value.feeMinor))bad();
 const expected=fromMinor(value.currency,value.priceMinor,value.discountBps,value.taxBps,value.feeMinor);
 if(Object.keys(expected).some(k=>value[k]!==expected[k])||(money&&(value.currency!==money.currency||value.totalMinor!==money.minor)))bad();
 return value;
}
export function validateInvoicePresets(values){
 if(values===undefined)return;
 const bad=()=>{throw Error('收入计算集合不完整、重名或超过 100 组');};
 if(!Array.isArray(values)||values.length>100)bad();
 const ids=new Set(),names=new Set();
 for(const x of values){
  if(!x||typeof x.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(x.id)||typeof x.name!=='string'||x.name!==x.name.trim()||!x.name||x.name.length>60||/[\r\n]/.test(x.name)||!Object.hasOwn(CURRENCIES,x.currency)||!basis(x.discountBps)||!basis(x.taxBps)||!minor(x.feeMinor)||ids.has(x.id)||names.has(x.name))bad();
  ids.add(x.id);names.add(x.name);
 }
}
export function invoiceText(entry,customerName=''){
 const {currency,minor:total}=entry.money;
 const m=minor=>currency+' '+decimal({currency,minor});
 const s=entry.invoice;
 return ['Invoice · 收入明细','日期：'+entry.date,customerName&&'客户：'+customerName,
 '收款状态：'+CASH_STATUSES[entryCashStatus(entry)],
 ...(s?[
 '商品价格：'+m(s.priceMinor),
 'Discount（折扣 '+s.discountBps/100+'%）：−'+m(s.discountMinor),
 '折后金额：'+m(s.subtotalMinor),
 'Tax（折后金额 × '+s.taxBps/100+'%）：+'+m(s.taxMinor),
 '代购费：+'+m(s.feeMinor),
 '计算：'+m(s.priceMinor)+' − '+m(s.discountMinor)+' + '+m(s.taxMinor)+' + '+m(s.feeMinor)+' = '+m(total),
 ]:['商品价格、Discount、Tax、代购费：未记录明细']),
 '最终金额：'+m(total),
 entry.postageIncluded&&'已含预估邮费 '+m(postageMinor(entry))+'，不另加。',
 ].filter(Boolean).join('\n');
}
