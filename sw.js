const CACHE='ia-loto-ultra-optigrille-7';
const HISTORY_CACHE='ia-loto-v53-historiques';
const HISTORIES=[
 './automatisation/donnees/baremes.json',
 './automatisation/donnees/loto.json',
 './automatisation/donnees/loto-second-tirage.json',
 './automatisation/donnees/euromillions.json'
].map(path=>new URL(path,self.registration.scope).href);
const ASSETS=['./','./index.html','./lot-simulation.js','./covering-worker.js','./manifest.webmanifest','./icons/ia-loto-192.png','./icons/ia-loto-512.png'];
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(ASSETS);
  const histories=await caches.open(HISTORY_CACHE);
  await Promise.allSettled(HISTORIES.map(url=>histories.add(new Request(url,{cache:'reload'}))));
  await self.skipWaiting();
 })());
});

self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>(key.startsWith('ia-loto-v53-unique-')||key.startsWith('ia-loto-apex-')||key.startsWith('ia-loto-titanium-')||key.startsWith('ia-loto-ultra-'))&&key!==CACHE)
   .map(key=>caches.delete(key)));
  await self.clients.claim();
 })());
});

self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==location.origin)return;
 const isHistory=HISTORIES.includes(request.url);
 event.respondWith((async()=>{
  const cacheName=isHistory?HISTORY_CACHE:CACHE;
  let cache, cached;
  try{
   cache=await caches.open(cacheName);
   cached=await cache.match(request)||await cache.match(request,{ignoreSearch:true});
  }catch{}
  // The page can paint the saved results before making its separate network request.
  if(isHistory&&request.cache==='only-if-cached')return cached||new Response(null,{status:504});
  let timer;
  try{
   const online=fetch(request);
   // A cached copy keeps an already installed app usable on a stalled connection.
   const response=cached?await Promise.race([online,new Promise(resolve=>{
    timer=setTimeout(()=>resolve(null),3500);
   })]):await online;
   if(response?.ok){
    if(cache){
     const copy=response.clone();
     event.waitUntil(cache.put(request,copy).catch(()=>{}));
    }
    return response;
   }
   if(response&&!isHistory&&response.status<500)return response;
  }catch{
  }finally{clearTimeout(timer);}
  if(cached){
   if(!isHistory)return cached;
   const headers=new Headers(cached.headers);
   headers.set('X-IA-Loto-Cache','offline');
   return new Response(cached.body,{status:cached.status,statusText:cached.statusText,headers});
  }
  return Response.error();
 })());
});
