const CACHE='ia-loto-ultra-optigrille-12';
const HISTORY_CACHE='ia-loto-v53-historiques';
const ARCHIVE_ROOT=new URL('./automatisation/donnees/',self.registration.scope);
const HISTORIES=new Map(Object.entries({
 'baremes':null,
 'loto':{max:49,extras:1,extraMax:10,days:[1,3,6]},
 'loto-second-tirage':{max:49,extras:0,days:[1,3,6]},
 'euromillions':{max:50,extras:2,extraMax:12,days:[2,5]}
}).map(([name,schema])=>[new URL(name+'.json',ARCHIVE_ROOT).href,{name,schema}]));
const ASSETS=['./','./index.html','./lot-simulation.js','./covering-worker.js','./manifest.webmanifest','./icons/ia-loto-192.png','./icons/ia-loto-512.png'];
const archiveRequests=new Map();
const parisDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});

function validDate(value,days){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value&&days.includes(date.getUTCDay());
}

function validNumbers(values,count,max){
 return Array.isArray(values)&&values.length===count&&new Set(values).size===count&&
  values.every(n=>Number.isInteger(n)&&n>=1&&n<=max);
}

async function archiveMetadata(response,schema){
 if(!response?.ok)return null;
 try{
  const data=await response.clone().json();
  const today=parisDate.format(new Date());
  if(!schema){
   const validPayout=(row,loto)=>{
    if(!row||!validDate(row.date,loto?[1,3,6]:[2,5])||row.date>today||
     typeof row.rates!=='string'||!/^https:\/\/(?:www\.)?sto\.api\.fdj\.fr\//.test(row.url))return false;
    const ranks=new Set();
    const lines=row.rates.trim().split(/\r?\n/);
    for(const line of lines){
     const match=/^([0-5])\s+([0-2])\s+\d{1,8}(?:[.,]\d{1,2})?$/.exec(line);
     if(!match)return false;
     const main=Number(match[1]),extra=Number(match[2]),maximum=loto?1:2;
     if(extra>maximum||(main===5&&extra===maximum)||!(main>=2||
      (loto?extra===1:main===1&&extra===2)))return false;
     ranks.add(main+':'+extra);
    }
    return ranks.size===(loto?9:12)&&ranks.size===lines.length;
   };
   if(!validPayout(data?.loto,true)||!validPayout(data?.euromillions,false))return null;
   if(data.euromillionsReports!==undefined&&(!Array.isArray(data.euromillionsReports)||
    !data.euromillionsReports.every(row=>validPayout(row,false))))return null;
   return {dates:[data.loto.date,data.euromillions.date]};
  }
  const collected=Date.parse(data?.retrieved_at);
  if(!Number.isFinite(collected)||!Array.isArray(data.draws)||!data.draws.length)return null;
  const dates=new Set();
  for(const row of data.draws){
   if(!row||!validDate(row.date,schema.days)||row.date>today||dates.has(row.date)||
    !validNumbers(row.nums,5,schema.max)||(schema.extras&&!validNumbers(row.extras,schema.extras,schema.extraMax)))return null;
   dates.add(row.date);
  }
  return {collected,dates};
 }catch{return null;}
}

function revalidateArchive(url,archive,cache,deadline=15000){
 if(archiveRequests.has(url))return archiveRequests.get(url);
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),deadline);
 const pending=(async()=>{
  try{
   const fresh=await fetch(url,{cache:'no-store',signal:controller.signal});
   if(!fresh.ok)return {reason:'offline'};
   const metadata=await archiveMetadata(fresh,archive.schema);
   if(!metadata)return {reason:'invalid'};
   if(!cache)return {response:fresh};
   const previous=await archiveMetadata(await cache.match(url),archive.schema);
   const older=previous&&(archive.schema?
    metadata.collected<previous.collected||[...previous.dates].some(date=>!metadata.dates.has(date)):
    metadata.dates.some((date,i)=>date<previous.dates[i]));
   if(older)return {reason:'older'};
   try{
    await cache.put(url,fresh.clone());
    return {response:fresh,saved:true};
   }catch{return {response:fresh};}
  }catch{return {reason:'offline'};}
  finally{clearTimeout(timer);archiveRequests.delete(url);}
 })();
 archiveRequests.set(url,pending);
 return pending;
}

function savedResponse(cached,reason){
 if(!cached)return new Response(null,{status:504});
 const headers=new Headers(cached.headers);
 headers.set('X-IA-Loto-Cache',reason);
 return new Response(cached.body,{status:cached.status,statusText:cached.statusText,headers});
}

async function serveArchive(event,archive){
 const {request}=event;
 const cache=await caches.open(HISTORY_CACHE).catch(()=>null);
 const saved=async()=>{
  const candidate=await cache?.match(request.url).catch(()=>null);
  return await archiveMetadata(candidate,archive.schema)?candidate:null;
 };
 if(request.cache==='only-if-cached')return (await saved())||new Response(null,{status:504});
 const pending=revalidateArchive(request.url,archive,cache);
 let timer;
 const result=await Promise.race([pending,new Promise(resolve=>{
  timer=setTimeout(()=>resolve(null),3500);
 })]);
 clearTimeout(timer);
 if(result?.response)return result.response.clone();
 const cached=await saved();
 if(result)return savedResponse(cached,result.reason);
 event.waitUntil(pending.then(async fresh=>{
  const client=await self.clients.get(event.clientId);
  client?.postMessage({type:'optigrille-archive-revalidated',name:archive.name,
   status:fresh.saved?'updated':fresh.reason||'unavailable'});
 }).catch(()=>{}));
 return savedResponse(cached,'pending');
}

self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(ASSETS);
  const histories=await caches.open(HISTORY_CACHE);
  await Promise.allSettled([...HISTORIES].map(async ([url,archive])=>{
   if(!await archiveMetadata(await histories.match(url),archive.schema))await revalidateArchive(url,archive,histories,4000);
  }));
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
 const archive=HISTORIES.get(request.url);
 if(archive){event.respondWith(serveArchive(event,archive));return;}
 event.respondWith((async()=>{
  let cache,cached;
  try{
   cache=await caches.open(CACHE);
   cached=await cache.match(request)||await cache.match(request,{ignoreSearch:true});
  }catch{}
  let timer;
  try{
   const online=fetch(request);
   const response=cached?await Promise.race([online,new Promise(resolve=>{
    timer=setTimeout(()=>resolve(null),3500);
   })]):await online;
   if(response?.ok){
    if(cache)event.waitUntil(cache.put(request,response.clone()).catch(()=>{}));
    return response;
   }
   if(response&&response.status<500)return response;
  }catch{
  }finally{clearTimeout(timer);}
  return cached||Response.error();
 })());
});
