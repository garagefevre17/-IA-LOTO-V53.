'use strict';
importScripts('./vendor/highs/highs.js');

let solver;
self.onmessage=async ({data})=>{
 try{
  const {selection,minimum,budget,mode}=data;
  const size=selection?.length;
  if(!Array.isArray(selection)||size<7||size>12||
     selection.some((n,i)=>!Number.isInteger(n)||n<1||n>50||(i>0&&selection[i-1]>=n))||
     ![3,4].includes(minimum)||
     !Number.isInteger(budget)||budget<1||budget>50||!['min','max'].includes(mode)){
   throw Error('Paramètres du solveur invalides.');
  }
  const countBits=bits=>{
   let count=0;
   while(bits){bits&=bits-1;count++;}
   return count;
  };
  const masks=[];
  for(let mask=0;mask<2**size;mask++)if(countBits(mask)===5)masks.push(mask);
  const variables=masks.map((_,i)=>'x_'+i);
  const covered=masks.map((_,i)=>'y_'+i);
  const minimize=mode==='min';
  const dates=selection.reduce((mask,n,i)=>n<=31?mask|(1<<i):mask,0);
  // One unit of coverage or grid count always outweighs the full date preference.
  const priority=5*(minimize?masks.length:budget)+1;
  const dateCounts=masks.map(mask=>countBits(mask&dates));
  const objective=minimize?
   variables.map((name,i)=>(priority+dateCounts[i])+' '+name).join(' + '):
   covered.map(name=>priority+' '+name).join(' + ')+
    variables.map((name,i)=>dateCounts[i]?' - '+dateCounts[i]+' '+name:'').join('');
  const lp=[minimize?'Minimize':'Maximize',
   ' obj: '+objective,'Subject To'];
  if(!minimize)lp.push(' budget: '+variables.join(' + ')+' <= '+budget);
  for(const [i,draw] of masks.entries()){
   const covering=variables.filter((_,j)=>countBits(draw&masks[j])>=minimum).join(' + ');
   lp.push(' c_'+i+': '+covering+(minimize?' >= 1':' - '+covered[i]+' >= 0'));
  }
  lp.push('Binary',variables.join(' '));
  if(!minimize)lp.push(covered.join(' '));
  lp.push('End');
  solver??=await Module({locateFile:file=>new URL('./vendor/highs/'+file,self.location.href).href});
  const result=solver.solve(lp.join('\n')+'\n',{time_limit:5,mip_rel_gap:0,mip_abs_gap:0,threads:1,output_flag:false});
  self.postMessage({status:result.Status,
   masks:masks.filter((_,i)=>result.Columns?.[variables[i]]?.Primal>0.5)});
 }catch(error){self.postMessage({status:'error',masks:[]});}
};
