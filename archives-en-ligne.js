'use strict';

// GitHub Pages can lag behind commits made by a scheduled workflow.
let lotoHeadRequest, lotoHeadChecked=0;
function lotoArchiveHead(){
 if(lotoHeadRequest&&Date.now()-lotoHeadChecked<60000)return lotoHeadRequest;
 lotoHeadChecked=Date.now();
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),1000);
 lotoHeadRequest=fetch('https://api.github.com/repos/garagefevre17/-IA-LOTO-V53./git/ref/heads/test-autonomie-v53-4',
  {cache:'no-store',signal:controller.signal}).then(async response=>{
   if(!response.ok)return null;
   const sha=(await response.json()).object?.sha;
   return /^[a-f0-9]{40}$/.test(sha)?sha:null;
 }).catch(()=>null).finally(()=>clearTimeout(timer));
 return lotoHeadRequest;
}

window.fetchLotoArchive = async function(path,options={}){
 if(navigator.onLine!==false){
  const ref=await lotoArchiveHead()??'test-autonomie-v53-4';
  const remote='https://raw.githubusercontent.com/garagefevre17/-IA-LOTO-V53./'+ref+'/';
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  const timer=setTimeout(cancel,1800);
  if(options.signal?.aborted)cancel();
  else options.signal?.addEventListener('abort',cancel,{once:true});
  try{
   const response=await fetch(remote+path,{...options,signal:controller.signal});
   if(response.ok){
    const body=await response.arrayBuffer();
    return new Response(body,{headers:response.headers});
   }
  }catch{
   // Try the published snapshot or its service-worker cache.
  }finally{
   clearTimeout(timer);
   options.signal?.removeEventListener('abort',cancel);
  }
 }
 return fetch('./'+path,options);
};
