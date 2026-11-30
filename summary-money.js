import {CURRENCIES} from './core.js';

const symbols=new Map();
function currencyPrefix(currency){
 let symbol=symbols.get(currency);
 if(!symbol){const parts=new Intl.NumberFormat('zh-CN',{style:'currency',currency}).formatToParts(0);symbol=parts.slice(0,parts.findIndex(p=>p.type==='integer')).map(p=>p.value).join('');symbols.set(currency,symbol);}
 return symbol;
}
// Full-value labels also stay exact at the safe-integer limit; dividing a large
// minor-unit Number by 100 can otherwise discard a cent before localization.
export function formatSummaryExact(minor,currency){
 if(!Number.isSafeInteger(minor)||!Object.hasOwn(CURRENCIES,currency))throw Error('汇总金额或币种不正确');
 const value=BigInt(Math.abs(minor)),digits=CURRENCIES[currency].digits,scale=10n**BigInt(digits);
 const whole=(value/scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g,','),fraction=digits?'.'+(value%scale).toString().padStart(digits,'0'):'';
 return `${minor<0?'-':''}${currencyPrefix(currency)}${whole}${fraction}`;
}
// Presentation only. Round integer minor units before selecting the unit, so
// 9,999.50 becomes 1万 / 10K without binary-float ties or scientific notation.
// The returned string must never be parsed back into any ledger calculation.
export function formatSummary(minor,currency){
 if(!Number.isSafeInteger(minor)||!Object.hasOwn(CURRENCIES,currency))throw Error('汇总金额或币种不正确');
 const digits=CURRENCIES[currency].digits,negative=minor<0;
 let rounded=BigInt(Math.abs(minor));
 const excess=Math.max(0,rounded.toString().length-4);
 if(excess){const step=10n**BigInt(excess);rounded=(rounded+step/2n)/step*step;}
 const compact=rounded>=10000n*10n**BigInt(digits),unit=compact&&currency==='CNY'?'万':compact&&currency==='USD'?'K':'';
 const places=digits+(unit==='万'?4:unit==='K'?3:0),scale=10n**BigInt(places),whole=rounded/scale;
 const fraction=places?(rounded%scale).toString().padStart(places,'0').replace(/0+$/,''):'';
 return `${negative&&rounded>0n?'-':''}${currencyPrefix(currency)}${whole}${fraction?'.'+fraction:''}${unit}`;
}
