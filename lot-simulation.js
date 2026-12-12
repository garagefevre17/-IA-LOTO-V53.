'use strict';

const LotoSimulation=(()=>{
 function popcount32(value){
  value-= (value>>>1)&0x55555555;
  value=(value&0x33333333)+((value>>>2)&0x33333333);
  return Math.imul((value+(value>>>4))&0x0f0f0f0f,0x01010101)>>>24;
 }

 function isPaidRank(loto,hits,extras){
  return hits>=2||(loto?extras===1:hits===1&&extras===2);
 }

 async function run({loto,masks,stake,trials,rankPayout,withPayouts},yieldBatch){
  const max=loto?49:50,extraMax=loto?10:12,extraCount=loto?1:2;
  const random=new Uint32Array(16384);
  let cursor=random.length;
  const mainSpace=max*(max-1)*(max-2)*(max-3)*(max-4);
  const extraSpace=loto?extraMax:extraMax*(extraMax-1);
  const mainLimit=2**32-(2**32%mainSpace),extraLimit=2**32-(2**32%extraSpace);
  const {low:gridLow,high:gridHigh,bonus:gridBonus}=masks;
  const gridCount=gridLow.length;
  const extraHits=new Uint8Array(1<<extraMax);
  for(let i=1;i<extraHits.length;i++)extraHits[i]=extraHits[i>>>1]+(i&1);
  const rankFlags=new Uint8Array(18);
  for(let hits=0;hits<=5;hits++){
   for(let extras=0;extras<=extraCount;extras++){
    rankFlags[hits*3+extras]=Number(hits>=3)|(Number(isPaidRank(loto,hits,extras))<<1)|
     (Number(hits===5&&extras===extraCount)<<2);
   }
  }
  function index(bound,limit){
   let value;
   do{
    if(cursor===random.length){crypto.getRandomValues(random);cursor=0;}
    value=random[cursor++];
   }while(value>=limit);
   return value%bound;
  }
  const distribution=new Map();
  // Small, common returns use direct indexing. Keep rare large payouts in the map.
  const denseGains=withPayouts&&rankPayout.every(value=>Number.isSafeInteger(value)&&value>=0)
   ? new Uint32Array(8192):null;
  let atLeastThree=0,paid=0,jackpots=0,returned=0,recovered=0,profitable=0;
  for(let trial=0;trial<trials;trial++){
   if(trial%4096===0){
    if(yieldBatch&&!(await yieldBatch()))return null;
   }
   // Floyd's algorithm needs five independent bounded choices. A uniform mixed-radix
   // integer supplies those choices with one random word after unbiased rejection.
   let digits=index(mainSpace,mainLimit);
   let low=0,high=0;
   for(let bound=max-4;bound<=max;bound++){
    const bit=digits%bound;
    digits=(digits-bit)/bound;
    if(bit<32&&!(low&(1<<bit)))low|=1<<bit;
    else if(bit>=32&&!(high&(1<<(bit-32))))high|=1<<(bit-32);
    else high|=1<<(bound-33);
   }
   const extra=index(extraSpace,extraLimit);
   let bonus;
   if(loto)bonus=1<<extra;
   else{
    const first=extra%(extraMax-1);
    const second=(extra-first)/(extraMax-1);
    bonus=(1<<first)|(1<<(first===second?extraMax-1:second));
   }
   let flags=0,gain=0;
   for(let g=0;g<gridCount;g++){
    const hits=popcount32(gridLow[g]&low)+popcount32(gridHigh[g]&high);
    const rank=hits*3+extraHits[gridBonus[g]&bonus];
    flags|=rankFlags[rank];
    if(withPayouts)gain+=rankPayout[rank];
   }
   atLeastThree+=flags&1;
   paid+=(flags>>>1)&1;
   jackpots+=flags>>>2;
   if(withPayouts){
    returned+=gain;
    recovered+=Number(gain>=stake);
    profitable+=Number(gain>stake);
    if(denseGains&&gain<denseGains.length)denseGains[gain]++;
    else distribution.set(gain,(distribution.get(gain)??0)+1);
   }
  }
  if(denseGains){
   for(let gain=0;gain<denseGains.length;gain++){
    if(denseGains[gain])distribution.set(gain,denseGains[gain]);
   }
  }
  return {distribution,atLeastThree,paid,jackpots,returned,recovered,profitable};
 }
 return {run};
})();

if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
 self.addEventListener('message',async event=>{
  try{self.postMessage({result:await LotoSimulation.run(event.data)});}
  catch(error){self.postMessage({error:error.message});}
 });
}
