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
  const mainLimit=2**32-(2**32%max),extraLimit=2**32-(2**32%extraMax);
  function index(bound,limit){
   let value;
   do{
    if(cursor===random.length){crypto.getRandomValues(random);cursor=0;}
    value=random[cursor++];
   }while(value>=limit);
   return value%bound;
  }
  const distribution=new Map();
  let atLeastThree=0,paid=0,jackpots=0,returned=0,recovered=0,profitable=0;
  for(let trial=0;trial<trials;trial++){
   if(trial%4096===0){
    if(yieldBatch&&!(await yieldBatch()))return null;
   }
   let low=0,high=0,bonus=0;
   for(let n=0;n<5;){
    const bit=index(max,mainLimit);
    const flag=1<<(bit%32);
    if(bit<32){
     if(low&flag)continue;
     low|=flag;
    }else{
     if(high&flag)continue;
     high|=flag;
    }
    n++;
   }
   for(let n=0;n<extraCount;){
    const flag=1<<index(extraMax,extraLimit);
    if(bonus&flag)continue;
    bonus|=flag;
    n++;
   }
   let three=false,winning=false,jackpot=false,gain=0;
   for(let g=0;g<masks.low.length;g++){
    const hits=popcount32(masks.low[g]&low)+popcount32(masks.high[g]&high);
    const extras=popcount32(masks.bonus[g]&bonus);
    three||=hits>=3;
    winning||=isPaidRank(loto,hits,extras);
    jackpot||=hits===5&&extras===extraCount;
    gain+=rankPayout[hits*3+extras];
   }
   atLeastThree+=Number(three);
   paid+=Number(winning);
   jackpots+=Number(jackpot);
   if(withPayouts){
    returned+=gain;
    recovered+=Number(gain>=stake);
    profitable+=Number(gain>stake);
    distribution.set(gain,(distribution.get(gain)??0)+1);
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
