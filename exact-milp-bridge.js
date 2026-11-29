'use strict';

function solveReducedInWorker(selection,minimum,budget,mode){
 return new Promise(resolve=>{
  let worker;
  try{worker=new Worker('./milp-worker.js?v=53.4.33');}
  catch{resolve(null);return;}
  const finish=result=>{
   clearTimeout(timer);
   worker.terminate();
   resolve(result);
  };
  const timer=setTimeout(()=>finish(null),10000);
  worker.onmessage=event=>finish(event.data);
  worker.onerror=()=>finish(null);
  worker.onmessageerror=()=>finish(null);
  try{worker.postMessage({selection,minimum,budget,mode});}
  catch{finish(null);}
 });
}
