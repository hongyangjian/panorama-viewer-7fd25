'use strict';
const get = id => document.getElementById(id);
const rail=get('rail'), grid=get('grid'), sheet=get('sheet'), busy=get('busy'), fault=get('fault');
let viewer, rooms=[], wanted, active, sequence=0, firstLoad=true, initializing=false;
const sceneCache=new Map();
const keyText=new URLSearchParams(location.search).get('view');
let key;
function blobURL(data){return URL.createObjectURL(new Blob([data],{type:'image/jpeg'}));}
const mediaRoot='https://cdn.jsdelivr.net/gh/hongyangjian/panorama-viewer-7fd25@c7c80f0cf967f399f1d2c881837edfdcd20f4864/';
async function fetchEncrypted(file) {
 const controllers=[new AbortController(),new AbortController()];
 let fallbackTimer;
 const read=async(url,signal)=>{
  const result=await fetch(url,{signal,referrerPolicy:'no-referrer'});
  if(!result.ok)throw Error('资源未就绪');
  return new Uint8Array(await result.arrayBuffer());
 };
 try{
  // Prefer the CDN. A direct-origin request also runs when the CDN is slow or unavailable.
  return await new Promise((resolve,reject)=>{
   let failed=0,started=false;
   const onFailure=()=>{if(++failed===2)reject(Error('图片未能载入'));};
   const fallback=()=>{
    if(started)return;started=true;
    read(file,controllers[1].signal).then(resolve,onFailure);
   };
   fallbackTimer=setTimeout(fallback,2500);
   read(mediaRoot+file,controllers[0].signal).then(resolve,()=>{onFailure();fallback();});
  });
 }finally{clearTimeout(fallbackTimer);for(const c of controllers)c.abort();}
}
async function fetchParts(file){
 const bytes=await fetchEncrypted(file);
 const clear=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12)},key,bytes.subarray(12)));
 const view=new DataView(clear.buffer),parts=[];
 for(let p=0;p<clear.length;){
  if(p+4>clear.length) throw Error('数据不完整');
  const length=view.getUint32(p);p+=4;
  if(p+length>clear.length) throw Error('数据不完整');
  parts.push(clear.subarray(p,p+length));p+=length;
 }
 return parts;
}
function loadSceneData(room){
 if(!sceneCache.has(room.id)){
  const promise=fetchParts(room.id+'.bin').then(faces=>{
   if(faces.length!==6)throw Error('图片未能载入');
   return {type:'cubemap', cubeMap:faces.map(blobURL), preview:room.preview || room.thumb, yaw:room.yaw, pitch:0,hfov:window.innerWidth<600?74:94};
  }).catch(error=>{sceneCache.delete(room.id);throw error;});
  sceneCache.set(room.id,promise);
 }
 return sceneCache.get(room.id);
}
function showError(message){
 busy.hidden=true; fault.querySelector('p').textContent=message;fault.hidden=false;
}
function paint(id){
 const i=rooms.findIndex(r=>r.id===id);if(i<0)return;
 get('room').textContent=rooms[i].name;get('count').textContent=String(i+1).padStart(2,'0')+' / '+rooms.length;
 document.querySelectorAll('.card').forEach(b=>b.setAttribute('aria-current',String(b.dataset.room===id)));
 const b=rail.children[i];rail.scrollLeft=Math.max(0,b.offsetLeft-rail.offsetLeft-rail.clientWidth/2+b.clientWidth/2);
}
function closeSheet(){sheet.hidden=true;get('menu').setAttribute('aria-expanded','false');}
function card(room){
 const b=document.createElement('button');b.className='card';b.dataset.room=room.id;
 const img=new Image();img.src=room.thumb;img.alt='';
 const name=document.createElement('span');name.textContent=room.name;b.append(img,name);
 b.onclick=()=>{closeSheet();select(room.id);};return b;
}
function onReady(){
 initializing=false;active=viewer.getScene();
 if(wanted!==active){select(wanted);return;}
 busy.hidden=true;fault.hidden=true;paint(active);
 if(firstLoad){firstLoad=false;get('tip').hidden=false;setTimeout(()=>{get('tip').hidden=true;},4800);}
}
async function select(id){
 const seq=++sequence;wanted=id;const room=rooms.find(r=>r.id===id);if(!room)return;
 if(viewer && viewer.isLoaded() && active===id){busy.hidden=true;fault.hidden=true;paint(id);return;}
 fault.hidden=true;get('tip').hidden=true;busy.textContent='正在载入'+room.name+'…';busy.hidden=false;
 try{
  const config=await loadSceneData(room);
  if(seq!==sequence)return;
  if(!viewer){
   initializing=true;
   viewer=pannellum.viewer('panorama',{default:{firstScene:id,autoLoad:true,showControls:false,compass:false,minHfov:35,maxHfov:115,sceneFadeDuration:0,strings:{loadingLabel:'正在载入…',fileAccessError:'图片未能加载。',genericWebGLError:'设备暂时无法显示全景。'}},scenes:{[id]:config}});
   viewer.on('load',onReady);viewer.on('error',()=>{initializing=false;showError('全景未能显示，请重新加载');});
  }else{
   viewer.addScene(id,config);
   if(initializing || !viewer.isLoaded())return;
   initializing=true;viewer.loadScene(id);
  }
 }catch{if(seq===sequence)showError('这个点位未能加载，请重试');}
}
get('menu').onclick=()=>{if(!rooms.length)return;sheet.hidden=false;get('menu').setAttribute('aria-expanded','true');get('close').focus();};
get('close').onclick=()=>{closeSheet();get('menu').focus();};
sheet.onclick=e=>{if(e.target===sheet)closeSheet();};document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheet();});
get('retry').onclick=()=>{if(!viewer || !viewer.isLoaded())location.reload();else select(wanted);};
get('panorama').addEventListener('pointerdown',()=>{get('tip').hidden=true;},{passive:true});
async function start(){
 if(!keyText || !/^[A-Za-z0-9_-]{22}$/.test(keyText)){showError('请使用微信里分享的完整链接');get('retry').hidden=true;return;}
 try{
  const raw=Uint8Array.from(atob(keyText.replace(/-/g,'+').replace(/_/g,'/')+'=='),s=>s.charCodeAt(0));
  key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const parts=await fetchParts('catalog.bin');const meta=JSON.parse(new TextDecoder().decode(parts[0]));
  rooms=meta.rooms;get('projectName').textContent=meta.name;document.title=meta.name+' · 全屋360°实景';
  rooms.forEach((r,i)=>{r.thumb=blobURL(parts[i+1]);rail.append(card(r));grid.append(card(r));});
  rooms[0].preview=blobURL(parts[rooms.length+1]);get('panorama').style.backgroundImage='url("'+rooms[0].preview+'")';
  paint(rooms[0].id);await select(rooms[0].id);
 }catch{showError('全景未能打开，请检查网络和分享链接');}
}
start();
