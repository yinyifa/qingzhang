// This recovery entry is intentionally never served by the offline allowlist.
// The versioned dependency also bypasses every historical worker's URL cache.
import {createOfflineManager} from './offline.js?recovery=1.11.2';
export const RECOVERY_BUILD='1.11.2';
export function mountRecovery({doc=globalThis.document,win=globalThis.window,createManager=createOfflineManager}={}){
 const run=doc.querySelector('#run-update'),status=doc.querySelector('#update-status'),detail=doc.querySelector('#update-detail'),mode=doc.querySelector('#update-mode'),back=doc.querySelector('#return-app'),login=doc.querySelector('#login-update'),root=new URL('./',win.location.href).href;
 const standalone=win.navigator.standalone===true||win.matchMedia?.('(display-mode: standalone)').matches===true;
 mode.textContent=standalone?'当前是在主屏幕 App 中。请确认这是原来记账的那个图标。':'当前是浏览器窗口。这里只能更新这个窗口使用的轻账，不能保证原主屏幕 App 也已更新或登录。';
 back.href=root;login.href=new URL(`update.html?login=1&build=${RECOVERY_BUILD}`,root).href;
 let flight=null;
 const manager=createManager({serviceWorker:win.navigator.serviceWorker,secure:win.isSecureContext,online:()=>win.navigator.onLine!==false,fetcher:win.fetch?.bind(win),MessageChannelClass:win.MessageChannel,eventTarget:win,
  // Check the canonical app shell. This online-only update page is not itself
  // an offline launch route and does not read or alter IndexedDB.
  pageURL:root,onState:value=>{detail.textContent=value.detail||'';if(value.ready&&!value.issue){status.textContent=`v${RECOVERY_BUILD} 已准备好。点“返回轻账”，再核对原来的账目和照片。`;back.textContent='返回轻账并查看版本';}else if(value.ready){status.textContent=`这里已有 v${RECOVERY_BUILD}，但这次联网检查没有完成。${value.message}`;}else{status.textContent=value.message;}login.hidden=!['login','redirect'].includes(value.issue);}});
 const check=()=>{if(flight)return flight;run.disabled=true;run.textContent='正在检查…';flight=manager.check().finally(()=>{flight=null;run.disabled=false;run.textContent='再检查一次';});return flight;};
 run.addEventListener('click',check);win.addEventListener('pagehide',event=>{if(!event.persisted)manager.dispose();});return {check,manager};
}
if(typeof document!=='undefined'&&document.querySelector('#run-update'))mountRecovery();
