'use strict';

function choose(n,k){
 let value=1;
 for(let i=1;i<=k;i++)value=value*(n-i+1)/i;
 return value;
}

function combinations(size,count,visit){
 const indices=new Int8Array(count);
 function extend(start,depth,mask){
  if(depth===count){visit(mask,indices);return;}
  for(let i=start;i<=size-count+depth;i++){
   indices[depth]=i;
   extend(i+1,depth+1,mask|(1<<i));
  }
 }
 extend(0,0,0);
}

// A covered scenario consists of a subset of the grid and at most two other numbers.
function visitCovered(mask,size,minimum,firstSize,lastSize,visit){
 const outside=[];
 for(let i=0;i<size;i++){
  const bit=1<<i;
  if(!(mask&bit))outside.push(bit);
 }
 for(let inside=mask;inside;inside=(inside-1)&mask){
  let count=0;
  for(let bits=inside;bits;bits&=bits-1)count++;
  if(count<minimum||count>lastSize)continue;
  if(count>=firstSize)visit(inside);
  if(count+1>=firstSize&&count+1<=lastSize){
   for(const bit of outside)visit(inside|bit);
  }
  if(count+2>=firstSize&&count+2<=lastSize){
   for(let i=0;i<outside.length-1;i++){
    const pairStart=inside|outside[i];
    for(let j=i+1;j<outside.length;j++)visit(pairStart|outside[j]);
   }
  }
 }
}

function coveringDesign({numbers,minimum,budget,maximum,bases,ordinary,drawSize=5,filters,sampleSize,seed}){
 const size=numbers.length;
 const required=bases.reduce((mask,n)=>mask|(1<<numbers.indexOf(n)),0);
 const accepted=[];
 combinations(size,5,(mask,indices)=>{
  if((mask&required)!==required)return;
  let sum=0,run=1,even=0;
  for(let i=0;i<5;i++){
   const number=numbers[indices[i]];
   sum+=number;
   even+=Number(number%2===0);
   run=i&&number===numbers[indices[i-1]]+1?run+1:1;
   if(run>filters.run)return;
  }
  if(sum>=filters.min&&sum<=filters.max&&(!filters.mixed||(even>0&&even<5)))accepted.push(mask);
 });
 if(!accepted.length)throw Error('Aucune grille ne respecte les bases et les filtres.');
 let state=seed;
 const candidates=accepted.length<=sampleSize?accepted:Array.from({length:sampleSize},(_,i)=>{
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  return accepted[Math.floor((i+state/2**32)*accepted.length/sampleSize)];
 });
 const total=choose(size,drawSize);
 const scenarioCount=choose(size,5)+Array.from({length:5-minimum},(_,i)=>choose(size,minimum+i)).reduce((a,b)=>a+b,0);
 const scenarioIndex=new Map();
 const weights=new Uint16Array(scenarioCount);
 let offset=0,conditionalStart=0;
 for(let count=5;count>=minimum;count--){
  if(count===drawSize)conditionalStart=offset;
  const weight=choose(maximum-size,5-count);
  combinations(size,count,mask=>{
   scenarioIndex.set(mask,offset);
   weights[offset++]=weight;
  });
 }
 const conditionalEnd=conditionalStart+total;
 const objectiveLimit=ordinary?scenarioCount:total;
 const objectiveStart=ordinary?0:conditionalStart;
 const objectiveWeights=ordinary?weights:new Uint16Array(total).fill(1);
 const membershipCounts=new Uint32Array(objectiveLimit+1);
 const gains=new Uint32Array(candidates.length);
 const hits=candidates.map((mask,candidate)=>{
  const matches=[];
  visitCovered(mask,size,minimum,ordinary?minimum:drawSize,ordinary?5:drawSize,draw=>{
   const i=scenarioIndex.get(draw)-objectiveStart;
   matches.push(i);
   membershipCounts[i+1]++;
   gains[candidate]+=objectiveWeights[i];
  });
  return Uint32Array.from(matches);
 });
 // Inverted incidence index: each newly covered scenario updates its candidates once.
 for(let i=1;i<membershipCounts.length;i++)membershipCounts[i]+=membershipCounts[i-1];
 const memberIndex=new Uint16Array(membershipCounts[objectiveLimit]);
 const cursor=membershipCounts.slice(0,objectiveLimit);
 for(let candidate=0;candidate<hits.length;candidate++){
  for(const hit of hits[candidate])memberIndex[cursor[hit]++]=candidate;
 }
 const available=objectiveWeights.slice();
 const selected=[];
 let objectiveCovered=0;
 const single=gains[0];
 while(selected.length<budget){
  let best=-1,additional=0;
  for(let i=0;i<gains.length;i++){
   if(gains[i]>additional){best=i;additional=gains[i];}
  }
  if(best<0)break;
  selected.push(candidates[best]);
  objectiveCovered+=additional;
  for(const hit of hits[best]){
   const weight=available[hit];
   if(!weight)continue;
   available[hit]=0;
   for(let j=membershipCounts[hit];j<membershipCounts[hit+1];j++)gains[memberIndex[j]]-=weight;
  }
 }
 let covered=0,ordinaryCovered=objectiveCovered;
 if(ordinary){
  for(let i=conditionalStart;i<conditionalEnd;i++)covered+=Number(available[i]===0);
 }else{
  covered=objectiveCovered;
  ordinaryCovered=0;
  const seen=new Uint8Array(scenarioCount);
  for(const mask of selected){
   visitCovered(mask,size,minimum,minimum,5,draw=>{
    const i=scenarioIndex.get(draw);
    if(seen[i])return;
    seen[i]=1;
    ordinaryCovered+=weights[i];
   });
  }
 }
 // The coverage of one block is symmetric across every admissible five-number grid.
 const objectiveTotal=ordinary?weights.reduce((sum,w)=>sum+w,0):total;
 const objectiveBound=Math.min(objectiveTotal,single*Math.min(budget,accepted.length));
 return {
  grids:selected.map(mask=>numbers.filter((_,i)=>mask&(1<<i))),
  covered,total,ordinaryCovered,objectiveCovered,objectiveBound,
  optimalCoverage:objectiveCovered===objectiveBound,eligible:accepted.length,considered:candidates.length
 };
}

self.onmessage=({data})=>{
 try{self.postMessage({result:coveringDesign(data)});}
 catch(error){self.postMessage({error:error.message});}
};
