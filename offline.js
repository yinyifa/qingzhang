export const OFFLINE_VERSION='qingzhang-shell-v37-net-contribution-pie';
export const OFFLINE_TOTAL=22;
const JS_TYPE=/(?:javascript|ecmascript)/i;
function failure(code,message,detail=''){return Object.assign(new Error(message),{code,detail,offlineFailure:true});}
const isOfflineFailure=error=>error?.offlineFailure===true&&typeof error.code==='string';
export function offlineError(error){
 const code=isOfflineFailure(error)?error.code:({SecurityError:'registration',NotAllowedError:'registration',AbortError:'network',QuotaExceededError:'cache_write',TypeError:'network'}[error?.name]||'registration'),detail=error?.detail||(!isOfflineFailure(error)?`${error?.name||'错误'}：${error?.message||''}`:'');
 const messages={"unsupported":"这里暂时不能设置断网使用。请用 Safari 或 Chrome 的普通窗口，或从主屏幕图标打开。","insecure":"这个网址无法安全保存应用文件。请用原来的轻账链接打开。","offline":"请先连接网络，再点“准备断网使用”。","login":"网站暂时没有确认你的访问权限。请联网重新登录，再试一次。","redirect":"网站跳转到了其他页面，可能需要登录。请联网重新登录，再试一次。","mime":"下载到的不是轻账应用文件。请联网重新打开原链接；如果仍然失败，请把问题详情截图给我。","scope":"暂时无法设置断网使用。请把下方问题详情截图给我，账目不用删除。","registration":"浏览器暂时无法准备断网使用。请关闭轻账后重新打开，再试一次。","register_timeout":"等待时间太长。请检查网络，关闭轻账后重新打开，再试一次。","install_timeout":"应用文件还没下载完。请保持联网，再试一次。","install_failed":"应用文件没能保存完整。请联网再试一次；仍失败时把问题详情截图给我。","control_timeout":"应用文件已准备好。请先保存正在填写的内容，关闭轻账后重新打开。","reply_timeout":"暂时无法确认能否断网使用。请关闭轻账后重新打开，再试一次。","version":"新版本已在准备中。请先保存正在填写的内容，关闭轻账后重新打开。不要清除网站数据。","cache":"断网使用所需的文件还不完整。请联网点“准备断网使用”。","cache_write":"设备暂时存不下应用文件。请检查剩余空间后重试，不要删除轻账账目或网站数据。","network":"应用文件没能下载下来。请检查网络后再试一次。","asset":"应用文件检查没有通过。请再试一次；仍失败时把问题详情截图给我。","navigation":"请从原来的主屏幕图标重新打开轻账，再检查能否断网使用。"};
 return {code,message:messages[code]||error?.message||messages.registration,detail};
}
function bounded(promise,ms,code){let timer;return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{timer=setTimeout(()=>reject(failure(code,code)),ms);})]).finally(()=>clearTimeout(timer));}
export async function inspectWorkerEndpoint(fetcher,url,timeout=10000){
 const controller=new AbortController();let timer;
 try{
  const response=await Promise.race([fetcher(url,{credentials:'same-origin',cache:'no-store',redirect:'manual',signal:controller.signal}),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(failure('register_timeout','register_timeout','sw.js'));},timeout);})]);
  if(response.type==='opaqueredirect'||response.redirected)throw failure('redirect','redirect','sw.js');
  if([401,403].includes(response.status))throw failure('login','login',`sw.js · HTTP ${response.status}`);
  if(!response.ok)throw failure('asset','asset',`sw.js · HTTP ${response.status}`);
  if(!JS_TYPE.test(response.headers.get('content-type')||''))throw failure('mime','mime',`sw.js · ${response.headers.get('content-type')||'未提供类型'}`);
  const text=await bounded(response.text(),timeout,'register_timeout');
  if(!text.includes('QINGZHANG_OFFLINE_WORKER'))throw failure('mime','mime','sw.js · 不是预期的离线脚本');
  const allowed=response.headers.get('service-worker-allowed');
  if(allowed){const maximum=new URL(allowed,url),scope=new URL('./',url);if(maximum.origin!==scope.origin||!scope.pathname.startsWith(maximum.pathname))throw failure('scope','scope',`sw.js · Service-Worker-Allowed: ${allowed}`);}
 }catch(error){if(isOfflineFailure(error))throw error;throw failure('network','network','sw.js · '+(error?.name||'下载失败'));}finally{clearTimeout(timer);}
}
export function askOfflineWorker(worker,MessageChannelClass,{repair=false,timeout=4000}={}){
 return new Promise((resolve,reject)=>{const channel=new MessageChannelClass();let finished=false;
  const finish=(error,value)=>{if(finished)return;finished=true;clearTimeout(timer);channel.port1.onmessage=channel.port1.onmessageerror=null;channel.port1.close?.();channel.port2.close?.();if(error)reject(error);else resolve(value);};
  const timer=setTimeout(()=>finish(failure('reply_timeout','reply_timeout')),timeout);
  channel.port1.onmessage=event=>{const data=event.data;if(!['OFFLINE_STATUS','OFFLINE_READY'].includes(data?.type))return;if(data.error)return finish(failure(data.error.code||'asset','asset',data.error.detail||''));finish(null,data);};
  channel.port1.onmessageerror=()=>finish(failure('reply_timeout','reply_timeout'));
  try{worker.postMessage({type:repair?'REPAIR_OFFLINE':'CHECK_OFFLINE',version:OFFLINE_VERSION},[channel.port2]);}catch(error){finish(failure('reply_timeout','reply_timeout',error?.name||''));}
 });
}
export function verifiedOfflineStatus(reply){return reply?.type==='OFFLINE_STATUS'&&reply.version===OFFLINE_VERSION&&reply.ready===true&&reply.cached===OFFLINE_TOTAL&&reply.total===OFFLINE_TOTAL&&Array.isArray(reply.missing)&&reply.missing.length===0;}
export function createOfflineManager({serviceWorker=globalThis.navigator?.serviceWorker,secure=globalThis.isSecureContext,online=()=>globalThis.navigator?.onLine!==false,fetcher=globalThis.fetch,MessageChannelClass=globalThis.MessageChannel,eventTarget=globalThis.window,pageURL=globalThis.location?.href,onState=()=>{},timeouts={}}={}){
 const limit={registration:10000,activation:25000,control:6000,reply:4000,repair:20000,...timeouts},root=new URL('./',pageURL),workerURL=new URL('sw.js',root).href;
 let state={stage:'idle',ready:false,message:'还没检查能否断网使用',detail:'',issue:null,checkedAt:null},flight=null,lastInstallError=null,disposed=false,rerun=false;
 const cleanups=[];
 const emit=(stage,message,detail='',ready=false,issue=null)=>{state={stage,ready,message,detail,issue,checkedAt:['ready','error','offline'].includes(stage)?new Date().toISOString():state.checkedAt};if(!disposed)onState({...state});};
 const add=(target,type,handler)=>{target?.addEventListener?.(type,handler);cleanups.push(()=>target?.removeEventListener?.(type,handler));};
 const listenMessage=event=>{const d=event.data;if(d?.version!==OFFLINE_VERSION)return;if(event.source?.scriptURL&&event.source.scriptURL!==workerURL)return;if(d.type==='OFFLINE_INSTALL_ERROR'){lastInstallError=failure(d.error?.code||'install_failed','install_failed',d.error?.detail||'');}if(flight&&['registering','installing','repairing','caching'].includes(state.stage)&&d.type==='OFFLINE_PROGRESS')emit('caching',`正在下载应用文件 ${d.cached}/${d.total}`,d.file||'');};
 add(serviceWorker,'message',listenMessage);
 function waitActivated(worker){if(!worker)throw failure('install_failed','install_failed','没有可用离线组件');if(worker.state==='activated')return Promise.resolve();return new Promise((resolve,reject)=>{let timer;const finish=error=>{clearTimeout(timer);worker.removeEventListener?.('statechange',changed);error?reject(error):resolve();};const changed=()=>{if(worker.state==='activated')finish();else if(worker.state==='redundant')finish(lastInstallError||failure('install_failed','install_failed','组件已被浏览器丢弃'));};worker.addEventListener('statechange',changed);timer=setTimeout(()=>finish(lastInstallError||failure('install_timeout','install_timeout',`组件状态：${worker.state}`)),limit.activation);changed();});}
 function waitControlled(reg){if(serviceWorker.controller&&serviceWorker.controller===reg.active)return Promise.resolve(serviceWorker.controller);return new Promise((resolve,reject)=>{let timer;const finish=(error,value)=>{clearTimeout(timer);serviceWorker.removeEventListener?.('controllerchange',changed);error?reject(error):resolve(value)};const changed=()=>{if(serviceWorker.controller&&serviceWorker.controller===reg.active)finish(null,serviceWorker.controller);};serviceWorker.addEventListener('controllerchange',changed);timer=setTimeout(()=>finish(failure('control_timeout','control_timeout')),limit.control);changed();});}
 const query=worker=>askOfflineWorker(worker,MessageChannelClass,{timeout:limit.reply});
 function assertCurrent(reply){if(reply?.version!==OFFLINE_VERSION)throw failure('version','version',`页面 ${OFFLINE_VERSION}；组件 ${reply?.version||'旧版 / 未返回版本'}`);}
 function assertLaunch(){const current=new URL(pageURL);if(current.search||![root.pathname,new URL('index.html',root).pathname].includes(current.pathname))throw failure('navigation','navigation');}
 async function run(){let verifiedBefore=false,updateWarning=null;lastInstallError=null;
  try{
   if(!serviceWorker||!MessageChannelClass)throw failure('unsupported','unsupported');if(!secure)throw failure('insecure','insecure');
   emit('checking','正在检查能否断网使用');
   if(serviceWorker.controller){try{verifiedBefore=verifiedOfflineStatus(await query(serviceWorker.controller));}catch{}}
   if(!online()){if(verifiedBefore){assertLaunch();emit('ready','断网也能继续记账','应用文件已完整保存在这台设备上；获取新汇率仍需要联网',true);return;}throw failure('offline','offline');}
   emit('registering','正在检查应用更新','sw.js');await inspectWorkerEndpoint(fetcher,workerURL,limit.registration);
   let reg;try{reg=await bounded(serviceWorker.register(workerURL,{scope:root.href,updateViaCache:'none'}),limit.registration,'register_timeout');}catch(error){if(isOfflineFailure(error))throw error;throw failure('registration','registration',`${error?.name||'注册失败'}：${error?.message||''}`);}
   // Attach before awaiting activation. ready can wait forever after a rejected install.
   if(!reg.installing&&!reg.waiting&&reg.active&&reg.update){try{await bounded(reg.update(),limit.registration,'register_timeout');}catch(error){if(!verifiedBefore)throw isOfflineFailure(error)?error:failure('network','network','离线组件更新失败');updateWarning=offlineError(isOfflineFailure(error)?error:failure('network','network','离线组件更新失败'));}}
   const worker=reg.installing||reg.waiting||reg.active;
   emit('installing','正在保存应用文件',worker?.state||'等待组件');await waitActivated(worker);
   emit('controlling','正在完成准备');const controller=await waitControlled(reg);
   let reply=await query(controller);assertCurrent(reply);
   if(!verifiedOfflineStatus(reply)){emit('repairing','正在补全应用文件',Array.isArray(reply.missing)?reply.missing.join('、'):'');reply=await askOfflineWorker(controller,MessageChannelClass,{repair:true,timeout:limit.repair});assertCurrent(reply);}
   if(!verifiedOfflineStatus(reply))throw failure('cache','cache',Array.isArray(reply.missing)?reply.missing.join('、'):'缓存校验未通过');
   assertLaunch();const onlineIssue=lastInstallError?offlineError(lastInstallError):updateWarning;if(onlineIssue)emit('ready',['login','redirect'].includes(onlineIssue.code)?'断网仍能继续记账。检查新版本时，网站要求重新登录。':'断网仍能继续记账，但这次没能检查新版本。稍后联网再试。',`已有完整离线缓存；在线更新失败：${onlineIssue.detail}`,true,onlineIssue.code);else emit('ready','断网也能继续记账','应用文件已完整保存在这台设备上；可开飞行模式，关闭轻账后重开验证',true);
  }catch(error){const info=offlineError(lastInstallError||error);if(verifiedBefore&&serviceWorker.controller){try{if(verifiedOfflineStatus(await query(serviceWorker.controller))){assertLaunch();emit('ready',['login','redirect'].includes(info.code)?'断网仍能继续记账。检查新版本时，网站要求重新登录。':'断网仍能继续记账，但这次没能检查新版本。稍后联网再试。',`已有完整离线缓存；在线检查未完成：${info.message}${info.detail?' · '+info.detail:''}`,true,info.code);return;}}catch{}}
   emit(info.code==='offline'?'offline':'error',info.message,`阶段：${info.code}${info.detail?' · '+info.detail:''}`,false,info.code);
  }
 }
 function check(){if(disposed)return Promise.resolve(state);if(flight)return flight;flight=run().finally(()=>{flight=null;if(rerun&&!disposed){rerun=false;void check();}});return flight.then(()=>state);}
 add(eventTarget,'online',()=>{if(disposed)return;if(flight)rerun=true;else void check();});
 add(eventTarget,'offline',()=>{if(disposed)return;if(flight)rerun=true;else void check();});
 add(serviceWorker,'controllerchange',()=>{if(flight)rerun=true;else void check();});
 return {check,getState:()=>({...state}),dispose(){disposed=true;for(const cleanup of cleanups)cleanup();}};
}

// This query makes a normal network navigation; both existing and new workers
// deliberately leave query-bearing pages to the host's ordinary access checks.
export function offlineAccessURL(pageURL){const url=new URL('./',pageURL);url.searchParams.set('qingzhang_access','1');return url.href;}
export function canonicalAccessReturn(pageURL){const url=new URL(pageURL);if(url.pathname.endsWith('/')||url.pathname.endsWith('/index.html')){const parts=url.search.slice(1).split('&');if(parts.includes('qingzhang_access=1'))url.search=parts.filter(part=>part!=='qingzhang_access=1').join('&');}return url.href;}
