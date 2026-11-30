// QINGZHANG_OFFLINE_WORKER
const VERSION='qingzhang-shell-v37-net-contribution-pie';
const BUILD='1.11.2';
const ROOT=new URL('./',self.location.href);
const FILES=['./','./index.html','./app.js','./entry-tools.js','./invoice.js','./invoice-ui.js','./customer-combo.js','./core.js','./storage.js','./fx.js','./photos.js','./offline.js','./motion.js','./workflow.js','./backup-status.js','./cash-chart.js','./cash-insights.js','./summary-money.js','./style.css','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const URLS=FILES.map(p=>new URL(p,ROOT).href);
let caching;
const errorInfo=(code,file,extra='')=>({code,detail:`${file}${extra?' · '+extra:''}`});
const fail=(code,file,extra='')=>Object.assign(new Error(code),{offlineError:errorInfo(code,file,extra)});
async function tell(message){try{const clients=await self.clients.matchAll({includeUncontrolled:true,type:'window'});for(const client of clients)client.postMessage({...message,version:VERSION});}catch{}}
async function validate(response,file){
 if(response.type==='opaqueredirect'||response.redirected)throw fail('redirect',file);
 if([401,403].includes(response.status))throw fail('login',file,'HTTP '+response.status);
 if(!response.ok)throw fail('asset',file,'HTTP '+response.status);
 if(response.url&&new URL(response.url).origin!==ROOT.origin)throw fail('redirect',file);
 const type=response.headers.get('content-type')||'';
 if(file==='./'||file==='./index.html'){
  if(!type.includes('text/html'))throw fail('mime',file,type);
  const html=await response.clone().text();
  if(!html.includes('name="qingzhang-app-shell" content="v1"'))throw fail('mime',file,'返回登录页或非应用页面');
  if(!html.includes(`name="qingzhang-build" content="${BUILD}"`))throw fail('version',file,'应用版本已改变，请退出重开');
 }else if(file.endsWith('.js')){if(!/(javascript|ecmascript)/i.test(type))throw fail('mime',file,type);}
 else if(file.endsWith('.css')){if(!type.includes('text/css'))throw fail('mime',file,type);}
 else if(file.endsWith('.webmanifest')){
  if(!/(application\/manifest\+json|application\/json)/i.test(type))throw fail('mime',file,type);
  let manifest;try{manifest=await response.clone().json();}catch{throw fail('asset',file,'清单不是有效 JSON');}
  if(manifest.start_url!=='./'||manifest.scope!=='./')throw fail('asset',file,'应用启动路径不正确');
 }else if(file.endsWith('.png')){
  if(!type.includes('image/png'))throw fail('mime',file,type);
  const bytes=new Uint8Array(await response.clone().arrayBuffer());
  if(![137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))throw fail('asset',file,'图片内容不正确');
 }
}
async function cacheShell(){if(caching)return caching;caching=(async()=>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);let current='./',cached=0;
 try{
  // Fetch canonical HTML once; cache index.html as an alias without relying on a host redirect.
  const responses=await Promise.all(FILES.filter(file=>file!=='./index.html').map(async file=>{
   try{const response=await fetch(new Request(new URL(file,ROOT).href,{credentials:'same-origin',cache:'reload',redirect:'manual',signal:controller.signal}));await validate(response,file);cached++;void tell({type:'OFFLINE_PROGRESS',cached,total:FILES.length-1,file});return {file,response};}
   catch(error){if(error.offlineError)throw error;throw fail('network',file,error?.name||'下载失败');}
  }));
  clearTimeout(timer);const cache=await caches.open(VERSION);
  for(const {file,response}of responses){current=file;await cache.put(new URL(file,ROOT).href,response.clone());if(file==='./')await cache.put(new URL('index.html',ROOT).href,response.clone());}
 }catch(error){controller.abort();const detail=error.offlineError||errorInfo('cache_write',current,error?.name||'缓存写入失败');await tell({type:'OFFLINE_INSTALL_ERROR',error:detail});throw Object.assign(error,{offlineError:detail});}finally{clearTimeout(timer);}
 })().finally(()=>{caching=null;});return caching;}
async function cacheStatus(){const cache=await caches.open(VERSION),missing=[];for(let i=0;i<FILES.length;i++){const response=await cache.match(URLS[i]);if(!response){missing.push(FILES[i]);continue;}try{await validate(response,FILES[i]);}catch{missing.push(FILES[i]);}}return {type:'OFFLINE_STATUS',version:VERSION,ready:missing.length===0,cached:FILES.length-missing.length,total:FILES.length,missing};}
self.addEventListener('install',event=>{event.waitUntil((async()=>{await cacheShell();await self.skipWaiting();})());});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{const status=await cacheStatus();if(!status.ready)throw fail('cache','应用文件不完整');const names=await caches.keys();await Promise.all(names.filter(n=>n.startsWith('qingzhang-shell-')&&n!==VERSION).map(n=>caches.delete(n)));await self.clients.claim();})());});
self.addEventListener('fetch',event=>{const req=event.request;if(req.method!=='GET')return;const url=new URL(req.url);if(url.origin!==ROOT.origin||url.search||!URLS.includes(url.href))return;event.respondWith((async()=>{const cache=await caches.open(VERSION);return await cache.match(url.href)||fetch(req);})());});
self.addEventListener('message',event=>{if(!['CHECK_OFFLINE','REPAIR_OFFLINE'].includes(event.data?.type))return;event.waitUntil((async()=>{try{if(event.data.type==='REPAIR_OFFLINE'){if(event.data.version!==VERSION)throw fail('version','离线组件版本不一致');await cacheShell();}event.ports[0]?.postMessage(await cacheStatus());}catch(error){event.ports[0]?.postMessage({type:'OFFLINE_STATUS',version:VERSION,ready:false,cached:0,total:FILES.length,missing:[],error:error.offlineError||errorInfo('cache','缓存检查',error?.name||'失败')});}})());});
