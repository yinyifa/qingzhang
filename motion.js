// Short, cancellable transitions. Native dialogs keep their focus trap and their
// contents (including photo sources) until the closing transition has finished.
const motions=new WeakMap();
const compactViewports=new WeakMap();
const motionClasses=['dialog-entering','dialog-leaving','dialog-view-entering','dialog-view-leaving'];
const reduced=dialog=>dialog.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
export function isDialogClosing(dialog){return motions.get(dialog)?.closing===true;}
export function cancelDialogMotion(dialog){
  const current=motions.get(dialog);
  if(current){motions.delete(dialog);clearTimeout(current.timer);current.animation?.cancel();}
  dialog.classList.remove(...motionClasses);
}
function transition(dialog,closing,complete,{view=false}={}){
  cancelDialogMotion(dialog);
  // An in-dialog route change must never fade/transform the opaque outer
  // surface or its backdrop. Missing content animation support is a safe,
  // synchronous swap, not a fallback to the root-dialog exit animation.
  const target=view?dialog.querySelector(':scope > .dialog-shell'):dialog;
  if(reduced(dialog)||typeof target?.animate!=='function'){complete();return;}
  const motion={closing};motions.set(dialog,motion);
  const finish=()=>{
    if(motions.get(dialog)!==motion)return;
    motions.delete(dialog);clearTimeout(motion.timer);motion.animation?.cancel();
    dialog.classList.remove(...motionClasses);complete();
  };
  const compact=dialog.classList.contains('confirm-dialog');
  const offset=compact?'translateY(8px) scale(.98)':'translateY(20px) scale(.99)';
  const frames=view?[{opacity:1,transform:'translateX(8px)'},{opacity:1,transform:'translateX(0)'}]:[{opacity:0,transform:offset},{opacity:1,transform:'translateY(0) scale(1)'}];
  const duration=view?(closing?90:140):(closing?150:210);
  dialog.classList.add(view?(closing?'dialog-view-leaving':'dialog-view-entering'):(closing?'dialog-leaving':'dialog-entering'));
  try{
    motion.animation=target.animate(closing?frames.slice().reverse():frames,{duration,easing:closing?'cubic-bezier(.4,0,1,1)':'cubic-bezier(.2,.8,.2,1)',fill:'both'});
    motion.animation.finished.then(finish,finish);
    // A backgrounded page or browser animation failure must not strand a modal.
    motion.timer=setTimeout(finish,duration+100);
  }catch{finish();}
}
export function openDialog(dialog){
  const alreadyOpen=dialog.open;
  cancelDialogMotion(dialog);
  if(!dialog.open)dialog.showModal();
  fitCompactDialog(dialog);
  transition(dialog,false,()=>{},{view:alreadyOpen});
}
function fitCompactDialog(dialog){
  if(!dialog.classList.contains('confirm-dialog'))return;
  const existing=compactViewports.get(dialog);if(existing){existing.sync();return;}
  const win=dialog.ownerDocument.defaultView,viewport=win?.visualViewport;
  if(!viewport)return;
  const sync=()=>{
    const layoutHeight=Math.max(win.innerHeight||0,dialog.ownerDocument.documentElement.clientHeight||0,viewport.height||0);
    const box=dialogViewportBox(viewport,layoutHeight);if(!box)return;
    dialog.style.setProperty('--confirm-top',`${box.top+16}px`);
    dialog.style.setProperty('--confirm-bottom',`${Math.max(0,layoutHeight-box.top-box.height)+16}px`);
    dialog.style.setProperty('--confirm-max-height',`${Math.max(0,box.height-32)}px`);
  };
  const dispose=()=>{if(dialog.open)return;viewport.removeEventListener('resize',sync);viewport.removeEventListener('scroll',sync);win.removeEventListener('resize',sync);dialog.removeEventListener('close',dispose);compactViewports.delete(dialog);};
  compactViewports.set(dialog,{sync,dispose});viewport.addEventListener('resize',sync);viewport.addEventListener('scroll',sync);win.addEventListener('resize',sync);dialog.addEventListener('close',dispose);sync();
}
export function leaveDialogView(dialog,complete){
  if(isDialogClosing(dialog))return false;
  transition(dialog,true,complete,{view:true});return true;
}
export function closeDialog(dialog,complete=()=>{},{immediate=false}={}){
  if(isDialogClosing(dialog)&&!immediate)return false;
  if(!dialog.open||immediate){cancelDialogMotion(dialog);if(dialog.open)dialog.close();complete();return true;}
  transition(dialog,true,()=>{if(dialog.open)dialog.close();complete();});return true;
}

// VisualViewport coordinates are relative to the layout viewport. Use the
// same rectangle for origin and size; never subtract a keyboard height twice.
export function dialogViewportBox(viewport,layoutHeight=0){
  if(!viewport||Math.abs(Number(viewport.scale)-1)>=.02)return null;
  const height=Math.round(Number(viewport.height));
  if(!Number.isFinite(height)||height<=0)return null;
  const extent=Math.max(height,Number(layoutHeight)||height),offset=Number(viewport.offsetTop)||0;
  return {height,top:Math.round(Math.min(Math.max(0,offset),Math.max(0,extent-height)))};
}
export function revealDialogControl(dialog){
  const field=dialog.ownerDocument.activeElement,body=dialog.querySelector('.dialog-body');
  if(!dialog.open||isDialogClosing(dialog)||!body?.contains(field)||!field.matches('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea,select'))return false;
  const bodyRect=body.getBoundingClientRect(),header=dialog.querySelector('.dialog-header')?.getBoundingClientRect(),footer=dialog.querySelector('.dialog-actions')?.getBoundingClientRect();
  const top=Math.max(bodyRect.top,header?.bottom||bodyRect.top)+10,bottom=Math.min(bodyRect.bottom,footer?.top||bodyRect.bottom)-10;
  if(bottom<=top)return false;
  let target=field.getBoundingClientRect();
  const group=field.closest('.money-inputs')?.getBoundingClientRect();
  if(group&&group.height<=bottom-top)target=group;
  if(target.height<=0)return false;
  const delta=target.height>bottom-top?target.top-top:target.top<top?target.top-top:target.bottom>bottom?target.bottom-bottom:0;
  if(Math.abs(delta)<1)return false;
  const next=Math.min(Math.max(0,body.scrollTop+delta),Math.max(0,body.scrollHeight-body.clientHeight));
  if(next===body.scrollTop)return false;
  body.scrollTop=next;return true;
}

// Do not intercept normal scrolling, typing, selection or photo-viewer gestures.
// Browsers and accessibility settings may still override page scale restrictions.
export function setupTouchInteractions(doc){
  const win=doc.defaultView,photoTarget=target=>!!target?.closest?.('.photo-viewer');
  const gesture=event=>{if(!photoTarget(event.target)&&event.cancelable)event.preventDefault();};
  const multiTouch=event=>{if(event.touches?.length>1)gesture(event);};
  doc.addEventListener('gesturestart',gesture,{passive:false});
  doc.addEventListener('gesturechange',gesture,{passive:false});
  doc.addEventListener('touchstart',multiTouch,{passive:false});
  doc.addEventListener('touchmove',multiTouch,{passive:false});
  const timers=new Map();
  const shine=event=>{
    const button=event.target?.closest?.('.btn,.nav-button,.segmented button,.close');
    if(!button||button.disabled||win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    if(button.classList.contains('glass-active'))return;
    button.classList.add('glass-active');
    timers.set(button,setTimeout(()=>{button.classList.remove('glass-active');timers.delete(button);},440));
  };
  const key=event=>{if(event.key==='Enter'||event.key===' ')shine(event);};
  doc.addEventListener('pointerdown',shine,{passive:true});doc.addEventListener('keydown',key);
  // No repeated submission, navigation or Escape while a native modal is exiting.
  const guard=event=>{
    const dialog=event.target?.closest?.('dialog');
    if(dialog&&isDialogClosing(dialog)){event.preventDefault();event.stopImmediatePropagation();}
  };
  for(const type of ['click','submit','keydown','cancel'])doc.addEventListener(type,guard,true);
  return ()=>{
    doc.removeEventListener('gesturestart',gesture);doc.removeEventListener('gesturechange',gesture);
    doc.removeEventListener('touchstart',multiTouch);doc.removeEventListener('touchmove',multiTouch);
    doc.removeEventListener('pointerdown',shine);doc.removeEventListener('keydown',key);
    for(const type of ['click','submit','keydown','cancel'])doc.removeEventListener(type,guard,true);
    for(const [button,timer]of timers){clearTimeout(timer);button.classList.remove('glass-active');}timers.clear();
  };
}

// The caller commits first. Motion only decorates the old cards until their
// next render. Cancel on navigation, backgrounding, resize, or another render.
export function animateCollection({source,targets=[],fills=[],label=''}){
 const doc=source?.ownerDocument,win=doc?.defaultView;
 if(!source?.isConnected||reduced(source)||typeof source.animate!=='function')return null;
 const animations=[],particles=[],duration=760;let settled=false,timer,resolve;
 const finished=new Promise(done=>{resolve=done});
 const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);for(const animation of animations)animation.cancel();for(const particle of particles)particle.remove();source.classList.remove('is-collecting');source.removeAttribute('aria-busy');doc.removeEventListener('visibilitychange',hidden);win.removeEventListener('pagehide',finish);win.removeEventListener('resize',finish);win.removeEventListener('scroll',finish);win.visualViewport?.removeEventListener('resize',finish);resolve();};
 const hidden=()=>{if(doc.hidden)finish();};
 const play=(element,frames,options={})=>{const animation=element.animate(frames,{duration,easing:'cubic-bezier(.2,.8,.2,1)',fill:'both',...options});animations.push(animation);animation.finished.catch(()=>{});return animation;};
 try{
  source.classList.add('is-collecting');source.setAttribute('aria-busy','true');
  const from=source.querySelector('.work-amount')?.getBoundingClientRect()||source.getBoundingClientRect();
  const visibleTargets=targets.filter(target=>target.isConnected).map(target=>({target,rect:target.getBoundingClientRect()})).filter(({rect})=>rect.width>0&&rect.height>0&&rect.bottom>0&&rect.top<(win.innerHeight||Infinity));
  // A shared income is one visual flow with small branching plus tokens. No
  // copied currency amounts are shown at every destination.
  for(const {target,rect}of visibleTargets){const token=doc.createElement('span');token.className='collection-particle';token.textContent=visibleTargets.length===1?label:'＋';token.setAttribute('aria-hidden','true');token.style.left=`${from.left}px`;token.style.top=`${from.top}px`;doc.body.append(token);particles.push(token);const dx=rect.left+rect.width/2-from.left,dy=rect.top+Math.min(48,rect.height/2)-from.top;play(token,[{opacity:0,transform:'translate(0,0) scale(.85)',offset:0},{opacity:1,transform:'translate(0,0) scale(1)',offset:.14},{opacity:.95,transform:`translate(${dx*.8}px,${dy*.8-12}px) scale(.8)`,offset:.68},{opacity:0,transform:`translate(${dx}px,${dy}px) scale(.3)`}]);play(target,[{boxShadow:'inset 0 0 0 0 var(--positive)'},{boxShadow:'inset 0 0 0 2px var(--positive)',offset:.65},{boxShadow:'inset 0 0 0 0 var(--positive)'}]);}
  for(const {element,from:before,to:after}of fills)if(element?.isConnected)play(element,[{transform:`scaleX(${before/100})`},{transform:`scaleX(${after/100})`}],{duration:620,delay:100});
  const last=play(source,[{opacity:1,transform:'translateX(0)',offset:0},{opacity:1,transform:'translateX(0)',offset:.5},{opacity:0,transform:'translateX(-14px) scale(.97)'}]);
  last.finished.then(finish,finish);timer=setTimeout(finish,duration+160);
  doc.addEventListener('visibilitychange',hidden);win.addEventListener('pagehide',finish);win.addEventListener('resize',finish);win.addEventListener('scroll',finish,{passive:true});win.visualViewport?.addEventListener('resize',finish);
 }catch{finish();}
 return {finished,cancel:finish};
}
