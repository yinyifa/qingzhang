import {openDialog,closeDialog} from './motion.js';
import {MAX_PHOTO} from './core.js';

// Keep original bytes in IndexedDB, but display in-document data URLs. This avoids
// depending on Safari's persisted-Blob URL loader or opening a PWA external tab.
export function imageType(bytes){
  const starts=values=>values.every((v,i)=>bytes[i]===v);
  if(starts([255,216,255]))return 'image/jpeg';
  if(starts([137,80,78,71,13,10,26,10]))return 'image/png';
  const ascii=(start,end)=>String.fromCharCode(...bytes.subarray(start,end));
  if(['GIF87a','GIF89a'].includes(ascii(0,6)))return 'image/gif';
  if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP')return 'image/webp';
  if(ascii(4,8)==='ftyp')throw Error('这张照片的格式暂时打不开。请先把照片转换成 JPG 或 PNG 再选；只改文件名不能转换格式');
  throw Error('这张图片打不开。请重新选择原照片，支持 JPG、PNG、WebP 和 GIF');
}

export async function readPhoto(blob,{timeout=15000}={}){
  if(!blob||blob.size===0||blob.size>MAX_PHOTO)throw Error('照片不能是空文件，每张最多 8 MB');
  let buffer,timer;
  try{buffer=await Promise.race([blob.arrayBuffer(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeout);})]);}catch{throw Error('暂时打不开这台设备上的照片，请重试。不要清除网站数据，可以先尝试下载完整备份');}finally{clearTimeout(timer);}
  if(buffer.byteLength!==blob.size)throw Error('这张照片没有读完整，请重试。先不要删除这笔账或清除网站数据');
  const bytes=new Uint8Array(buffer),type=imageType(bytes);
  let encoded='';
  for(let i=0;i<bytes.length;i+=32768)encoded+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return {type,buffer,url:`data:${type};base64,${btoa(encoded)}`};
}

export function decodePhoto(url,{ImageClass=globalThis.Image,timeout=15000}={}){
  return new Promise((resolve,reject)=>{
    const img=new ImageClass();let timer;
    const finish=error=>{clearTimeout(timer);img.onload=img.onerror=null;if(error)reject(error);else resolve({width:img.naturalWidth,height:img.naturalHeight});};
    img.onload=()=>finish(img.naturalWidth&&img.naturalHeight?null:Error('这张照片里没有能显示的图片，请重新选择'));
    img.onerror=()=>finish(Error('这张照片打不开，请换成原来的 JPG 或 PNG 照片再试'));
    timer=setTimeout(()=>finish(Error('打开照片等得太久了，这笔账还没保存。请重试，或换一张文件更小的照片')),timeout);
    img.src=url;
  });
}

export async function preparePhoto(file,options){
  const content=await readPhoto(file);
  await decodePhoto(content.url,options);
  return {type:content.type,blob:new Blob([content.buffer],{type:content.type})};
}

export function renderReceiptPhotos(container,photos,{removable=false}={}){
  let disposed=false,viewer=null;
  const timers=new Set(),cleanups=[];
  const doc=container.ownerDocument;
  container.replaceChildren();container.classList.add('photo-grid');
  const active=()=>!disposed&&container.isConnected;
  const closeViewer=(immediate=true,after=()=>{})=>{if(!viewer)return;const old=viewer;closeDialog(old,()=>{if(viewer===old)viewer=null;old.remove();after();},{immediate});};
  const view=(photo,url,trigger)=>{
    closeViewer();viewer=doc.createElement('dialog');viewer.className='photo-viewer';
    viewer.setAttribute('aria-label','收据或转账照片');
    const shell=doc.createElement('div');shell.className='dialog-shell';
    const header=doc.createElement('header');header.className='dialog-header';
    const title=doc.createElement('h2');title.textContent=photo.name;
    const close=doc.createElement('button');close.type='button';close.className='btn ghost';close.textContent='返回';
    const finish=()=>closeViewer(false,()=>{if(active()&&trigger.isConnected)trigger.focus({preventScroll:true});});
    close.onclick=finish;header.append(title,close);
    const body=doc.createElement('div');body.className='dialog-body';
    const img=doc.createElement('img');img.src=url;img.alt=photo.name;img.className='receipt-full';body.append(img);
    shell.append(header,body);viewer.append(shell);doc.body.append(viewer);
    viewer.addEventListener('cancel',ev=>{ev.preventDefault();finish();});openDialog(viewer);
  };
  for(const photo of photos){
    const item=doc.createElement('div');item.className='photo-item';
    const button=doc.createElement('button');button.type='button';button.className='photo-preview';button.disabled=true;button.setAttribute('aria-label',`放大照片 ${photo.name}`);
    let img=doc.createElement('img');img.alt=photo.name;img.hidden=true;button.append(img);
    const status=doc.createElement('p');status.className='photo-status';status.setAttribute('role','status');
    const retry=doc.createElement('button');retry.type='button';retry.className='text-btn';retry.textContent='再试一次';retry.hidden=true;
    const filename=doc.createElement('span');filename.className='photo-name';filename.textContent=photo.name;
    item.append(button,filename,status,retry);
    if(removable){const label=doc.createElement('label'),check=doc.createElement('input');check.type='checkbox';check.name='remove-photo';check.value=photo.id;label.append(check,doc.createTextNode('保存时删除这张照片'));item.append(label);}
    container.append(item);
    let attempt=0,timer;
    const stopTimer=()=>{clearTimeout(timer);timers.delete(timer);};
    const load=async()=>{
      const current=++attempt;stopTimer();button.disabled=true;img.onload=img.onerror=null;img.removeAttribute('src');
      img=doc.createElement('img');img.alt=photo.name;img.hidden=true;button.replaceChildren(img);
      const currentImage=img;
      retry.hidden=true;status.textContent='正在打开照片…';
      const valid=()=>active()&&attempt===current;
      const fail=message=>{if(!valid())return;stopTimer();img.hidden=true;button.disabled=true;status.textContent=message+' 原来的账目和照片没有删除。';retry.hidden=false;};
      try{
        const {url}=await readPhoto(photo.blob);if(!valid())return;
        currentImage.onload=()=>{if(!valid())return;stopTimer();currentImage.hidden=false;button.disabled=false;status.textContent='';button.onclick=()=>view(photo,url,button);};
        currentImage.onerror=()=>fail('照片暂时打不开，请重试或检查原照片。');
        timer=setTimeout(()=>fail('打开照片等得太久了，请再试一次。'),15000);timers.add(timer);currentImage.src=url;
      }catch(error){fail(error.message);}
    };
    cleanups.push(()=>{attempt++;stopTimer();img.onload=img.onerror=null;img.removeAttribute('src');button.onclick=null;retry.onclick=null;});
    retry.onclick=()=>void load();void load();
  }
  return ()=>{disposed=true;closeViewer();for(const cleanup of cleanups)cleanup();for(const timer of timers)clearTimeout(timer);};
}
