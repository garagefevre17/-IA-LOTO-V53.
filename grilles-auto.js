(function(){
 'use strict';
 const games={
  loto:{label:'LOTO',days:[1,3,6],max:49,extraMax:10,extraCount:1},
  euromillions:{label:'EuroMillions',days:[2,5],max:50,extraMax:12,extraCount:2}
 };
 const journalKey='ia_loto_auto_grids_v1', enabledKey='ia_loto_auto_enabled_v1';
 const enabled=$('autoGridEnabled'), output=$('autoGridOutput'), status=$('autoGridStatus');
 const resultMaps={};
 let running=false;
 function nextTarget(config,now){
  const parts=parisParts(now);
  const today=parts.year+'-'+parts.month+'-'+parts.day;
  const day=new Date(today+'T12:00:00Z');
  if(Number(parts.hour)>=18)day.setUTCDate(day.getUTCDate()+1);
  while(!config.days.includes(day.getUTCDay()))day.setUTCDate(day.getUTCDate()+1);
  return day.toISOString().slice(0,10);
 }
 function generate(count,max,buffer){
  const pool=Array.from({length:max},(_,i)=>i+1);
  const numbers=[];
  while(numbers.length<count){
   const size=pool.length, limit=2**32-(2**32%size);
   do{crypto.getRandomValues(buffer);}while(buffer[0]>=limit);
   numbers.push(pool.splice(buffer[0]%size,1)[0]);
  }
  return numbers.sort((a,b)=>a-b);
 }
 function loadJournal(){
  const entries=JSON.parse(localStorage.getItem(journalKey)??'[]');
  if(!Array.isArray(entries))throw Error('Format du journal invalide.');
  return entries;
 }
 async function recordUpcoming(){
  const record=()=>{
   const entries=loadJournal(), now=new Date(), buffer=new Uint32Array(1);
   let changed=false;
   for(const [game,config] of Object.entries(games)){
    const target=nextTarget(config,now);
    if(entries.some(row=>row.game===game&&row.target===target))continue;
    entries.push({game,target,createdAt:now.toISOString(),method:'aléatoire uniforme',
     nums:generate(5,config.max,buffer),
     extras:generate(config.extraCount,config.extraMax,buffer)});
    changed=true;
   }
   if(changed)(window.LotoVault||localStorage).setItem(journalKey,JSON.stringify(entries));
  };
  if(navigator.locks?.request)await navigator.locks.request(journalKey,record);
  else record();
 }
 function render(){
  const entries=loadJournal();
  if(!entries.length){output.textContent='Aucune grille enregistrée.';return;}
  const list=document.createElement('ul');
  let evaluated=0;
  for(const row of entries.slice().reverse()){
   const config=games[row.game];
   const result=resultMaps[row.game]?.get(row.target);
   if(result)evaluated++;
   const label=row.game==='loto'?'Chance':'Étoiles';
   const item=document.createElement('li');
   item.textContent=config.label+' · '+row.target+' · '+row.nums.join(' – ')+' · '+label+' '+row.extras.join(' – ')+
    (result?' · '+intersections(row.nums,result.nums)+' bon(s) numéro(s), '+
     intersections(row.extras,result.extras)+' complément(s). Tirage : '+
     result.nums.join(' – ')+' · '+label+' '+result.extras.join(' – '):' · Résultat en attente');
   list.append(item);
  }
  const summary=document.createElement('p');
  summary.textContent=evaluated+' grille(s) évaluée(s) · '+(entries.length-evaluated)+' en attente.';
  output.replaceChildren(summary,list);
  globalThis.LotoGridExport?.attach(output,entries.slice().reverse().map(row=>({
   game:row.game,target:row.target,numbers:row.nums,extras:row.extras
  })));
 }

 async function fetchResults(game,config){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),4000);
  try{
   const response=await (window.fetchLotoArchive||((path,options)=>fetch('./'+path,options)))('automatisation/donnees/'+game+'.json',{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error('Archives indisponibles');
   const {draws}=await response.json();
   const valid=(values,count,max)=>Array.isArray(values)&&values.length===count&&
    new Set(values).size===count&&values.every(n=>Number.isInteger(n)&&n>=1&&n<=max);
   if(!Array.isArray(draws)||!draws.length)throw Error('Archives vides');
   const map=new Map();
   for(const row of draws){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||map.has(row.date)||
       !valid(row.nums,5,config.max)||!valid(row.extras,config.extraCount,config.extraMax)){
     throw Error('Archive invalide');
    }
    if(availableDate(row.date))map.set(row.date,row);
   }
   resultMaps[game]=map;
  }finally{clearTimeout(timer);}
 }

 async function refresh(){
  if(running)return;
  running=true;
  try{
   if(await window.LotoVault?.ready)return;
   if(enabled.checked)await recordUpcoming();
   render();
   if(!loadJournal().length){status.textContent='';return;}
   const results=await Promise.allSettled(Object.entries(games).map(([game,config])=>fetchResults(game,config)));
   render();
   status.textContent=results.some(result=>result.status==='rejected')?
    'Certaines archives sont indisponibles. Les grilles restent enregistrées.':
    'Comparaison effectuée avec les résultats disponibles dans les archives du site.';
  }catch(error){status.textContent='Suivi indisponible. '+error.message;}
  finally{running=false;}
 }
 try{enabled.checked=localStorage.getItem(enabledKey)==='1';}catch{}
 enabled.addEventListener('change',()=>{
  try{localStorage.setItem(enabledKey,enabled.checked?'1':'0');}
  catch{enabled.checked=false;status.textContent='Impossible d’enregistrer ce réglage.';return;}
  refresh();
 });
 $('autoGridRefresh').addEventListener('click',refresh);
 window.addEventListener('online',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 window.setInterval(()=>{if(!document.hidden&&enabled.checked)refresh();},300000);
 document.addEventListener('DOMContentLoaded',refresh);
})();
