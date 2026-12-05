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

function intersectionAtLeast(mask,minimum){
 for(let i=1;i<minimum;i++)mask&=mask-1;
 return mask!==0;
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
 const scenarios=new Uint32Array(scenarioCount);
 const weights=new Uint16Array(scenarioCount);
 let offset=0,conditionalStart=0;
 for(let count=5;count>=minimum;count--){
  if(count===drawSize)conditionalStart=offset;
  const weight=choose(maximum-size,5-count);
  combinations(size,count,mask=>{
   scenarios[offset]=mask;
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
  for(let i=0;i<objectiveLimit;i++){
   if(!intersectionAtLeast(mask&scenarios[objectiveStart+i],minimum))continue;
   matches.push(i);
   membershipCounts[i+1]++;
   gains[candidate]+=objectiveWeights[i];
  }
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
 let covered=0,ordinaryCovered=0;
 for(let i=0;i<scenarioCount;i++){
  if(selected.some(mask=>intersectionAtLeast(mask&scenarios[i],minimum))){
   ordinaryCovered+=weights[i];
   if(i>=conditionalStart&&i<conditionalEnd)covered++;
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
