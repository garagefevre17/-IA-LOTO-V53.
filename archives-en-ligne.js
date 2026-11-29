'use strict';

// GitHub Pages can lag behind commits made by a scheduled workflow.
window.fetchLotoArchive = async function(path,options={}){
 const remote='https://raw.githubusercontent.com/garagefevre17/-IA-LOTO-V53./test-autonomie-v53-4/';
 if(navigator.onLine!==false){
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
