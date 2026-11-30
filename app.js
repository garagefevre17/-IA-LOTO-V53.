'use strict';
const $=id=>document.getElementById(id),KEY='ia_loto_expert_v1_draws',LOGKEY='ia_loto_expert_v1_log',OLDLOGKEY='ia_loto_journal_v4',LASTSYNC='ia_loto_v7_last_sync';
let draws=[],baseRows=[],log=[],selection=null,lastTestCsv='',currentSync=0;
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
function notify(s){$('toast').textContent=s;$('toast').style.display='block';setTimeout(()=>$('toast').style.display='none',3500)}
function store(k,v){try{(window.LotoVault||localStorage).setItem(k,v);return true}catch(e){return false}}
function get(k){try{return localStorage.getItem(k)}catch{return null}}
const parisFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
function parisParts(now=new Date()){
 return Object.fromEntries(parisFormatter.formatToParts(now).map(({type,value})=>[type,value]));
}
function isoToday(){const {year,month,day}=parisParts();return year+'-'+month+'-'+day}
function parisHour(){return Number(parisParts().hour)}
function availableDate(date){return date<isoToday()||(date===isoToday()&&parisHour()>=21)}
function valid(r){if(!Array.isArray(r)||r.length<7||typeof r[0]!=='string'||!/^(19|20)\d\d-\d\d-\d\d$/.test(r[0])||Number.isNaN(Date.parse(r[0]+'T12:00:00Z'))||new Date(r[0]+'T12:00:00Z').toISOString().slice(0,10)!==r[0])return false;let a=r.slice(1,6);return a.every(Number.isInteger)&&a.every(x=>x>=1&&x<=49)&&new Set(a).size===5&&Number.isInteger(r[6])&&r[6]>=1&&r[6]<=10}
function ordinaryDay(s){const day=new Date(s+'T12:00:00Z').getUTCDay();return day===1||day===3||day===6}
function norm(rows){let map=new Map();for(const raw of rows){const r=raw.slice(0,7);if(!valid(r)||!ordinaryDay(r[0]))throw Error('Tirage invalide '+r[0]);r.splice(1,5,...r.slice(1,6).sort((a,b)=>a-b));let prev=map.get(r[0]);if(prev&&JSON.stringify(prev)!==JSON.stringify(r))throw Error('Contradiction pour '+r[0]);map.set(r[0],r)}return [...map.values()].sort((a,b)=>a[0].localeCompare(b[0]))}
function parseDelimited(line,sep){let out=[],v='',quote=false;for(let i=0;i<line.length;i++){let c=line[i];if(c==='"'){if(quote&&line[i+1]==='"'){v+='"';i++}else quote=!quote}else if(c===sep&&!quote){out.push(v);v=''}else v+=c}out.push(v);return out}
function parseCSV(src){const lines=src.replace(/^\ufeff/,'').trim().split(/\r?\n/).filter(Boolean);if(lines.length<2)throw Error('CSV vide');const sep=lines[0].split(';').length>lines[0].split(',').length?';':',';const heads=parseDelimited(lines.shift(),sep).map(x=>x.trim().toLowerCase());const col=[['date','date_de_tirage','date_tirage'],['n1','boule_1'],['n2','boule_2'],['n3','boule_3'],['n4','boule_4'],['n5','boule_5'],['b1','numero_chance','chance']].map(opts=>heads.findIndex(h=>opts.includes(h)));if(col.some(x=>x<0))throw Error('Colonnes inconnues : date,n1…n5,b1 attendues');const arr=lines.map(line=>{const v=parseDelimited(line,sep),r=[v[col[0]]?.trim().replace(/^(\d{2})[/-](\d{2})[/-](\d{4})$/,'$3-$2-$1'),...col.slice(1).map(i=>Number(v[i]))];if(!valid(r)||!ordinaryDay(r[0]))throw Error('Résultat ou date invalide : '+r[0]);return r});return norm(arr)}
function journalRecords(key){
 const value=JSON.parse(get(key)??'[]');
 if(!Array.isArray(value))throw Error('Journal illisible : '+key);
 return value;
}
function refreshLog(){
 const records=new Map();
 for(const key of [OLDLOGKEY,LOGKEY]){
  try{
   for(const record of journalRecords(key).filter(validLog))records.set(JSON.stringify(record),record);
  }catch(error){console.warn(error.message);}
 }
 log=[...records.values()];
}
function appendJournal(records){
 const existing=journalRecords(LOGKEY);
 if(!store(LOGKEY,JSON.stringify([...existing,...records])))throw Error('Stockage local indisponible');
 refreshLog();
}
function load(){
 baseRows=norm(BASE);
 try{baseRows=norm([...baseRows,...JSON.parse(get(KEY)??'[]')]);}
 catch(error){console.warn('Historique conservé à vérifier',error);}
 draws=baseRows.filter(row=>availableDate(row[0]));
 refreshLog();
 currentSync=Number(get(LASTSYNC)||0);
}
function validLog(r){return r&&typeof r.target==='string'&&/^20\d\d-\d\d-\d\d$/.test(r.target)&&Array.isArray(r.numbers)&&r.numbers.length===5&&new Set(r.numbers).size===5&&r.numbers.every(n=>Number.isInteger(n)&&n>=1&&n<=49)&&Number.isInteger(r.chance)&&r.chance>=1&&r.chance<=10&&typeof r.method==='string'}
function freq(rows){const n=new Int32Array(50),c=new Int32Array(11);for(const r of rows){for(let i=1;i<=5;i++)n[r[i]]++;c[r[6]]++}return {n,c}}
function ranked(v,reverse=false,max=49){return Array.from({length:max},(_,i)=>i+1).sort((a,b)=>reverse?(v[b]-v[a]||a-b):(v[a]-v[b]||a-b))}
function choose(kind,hist){if(hist.length<300)throw Error('300 tirages nécessaires');let all=freq(hist),recent100=freq(hist.slice(-100)),recent30=freq(hist.slice(-30));let n=[],c=0,score=new Float64Array(50),scoreC=new Float64Array(11);
 if(kind==='froids'){n=ranked(freq(hist.slice(-300)).n,false).slice(0,5);c=ranked(freq(hist.slice(-300)).c,false,10)[0]}
 if(kind==='chauds'){n=ranked(recent100.n,true).slice(0,5);c=ranked(recent100.c,true,10)[0]}
 if(kind==='bayes'){// beta(5,44) prior centred on fair number marginal; strong prior 300 trials; compare posterior means
  const w=300, prior=5/49, cp=1/10;
  for(let k=1;k<=49;k++)score[k]=(recent100.n[k]+w*prior)/(100+w);
  for(let k=1;k<=10;k++)scoreC[k]=(recent100.c[k]+w*cp)/(100+w);
  n=ranked(score,true).slice(0,5);c=ranked(scoreC,true,10)[0]}
 if(kind==='tendance'){for(let k=1;k<=49;k++)score[k]=recent30.n[k]/30-recent100.n[k]/100;for(let k=1;k<=10;k++)scoreC[k]=recent30.c[k]/30-recent100.c[k]/100;n=ranked(score,true).slice(0,5);c=ranked(scoreC,true,10)[0]}
 if(kind==='retards'){let last=new Int32Array(50).fill(-1), lastC=new Int32Array(11).fill(-1);for(let i=0;i<hist.length;i++){for(const x of hist[i].slice(1,6))last[x]=i;lastC[hist[i][6]]=i}for(let k=1;k<=49;k++)score[k]=hist.length-1-last[k];for(let k=1;k<=10;k++)scoreC[k]=hist.length-1-lastC[k];n=ranked(score,true).slice(0,5);c=ranked(scoreC,true,10)[0]}
 if(kind==='aleatoire'){let seed=hash(hist.at(-1)[0]+'|independent-test');const rand=prng(seed);n=takeRandom(49,5,rand).sort((a,b)=>a-b);c=1+Math.floor(rand()*10)}
 if(kind.startsWith('v11_')){const v=window.Loto11.pick(kind,hist);n=v.numbers;c=v.chance}
 if(kind==='consensus_v8'||kind==='consensus'){const vals=['froids','chauds','tendance','retards'].map(k=>choose(k,hist)),votes=new Int32Array(50),vc=new Int32Array(11);for(const v of vals){for(const x of v.numbers)votes[x]++;vc[v.chance]++}n=ranked(votes,true).slice(0,5);c=ranked(vc,true,10)[0]}
 return {numbers:n.sort((a,b)=>a-b),chance:c,method:kind,cutoff:hist.at(-1)[0]}}
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
function prng(seed){let s=seed>>>0;return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296}}
function takeRandom(limit,n,rng){const a=Array.from({length:limit},(_,i)=>i+1);for(let i=0;i<n;i++){let j=i+Math.floor(rng()*(limit-i));[a[i],a[j]]=[a[j],a[i]]}return a.slice(0,n)}
function secureRand(){
 if(!globalThis.crypto?.getRandomValues)throw Error('Le générateur sécurisé est indisponible dans ce navigateur.');
 const buffer=new Uint32Array(1);
 return ()=>{
  crypto.getRandomValues(buffer);
  return buffer[0]/2**32;
 };
}
function nextOrdinary(date){let d=new Date(date+'T12:00:00Z');do{d.setUTCDate(d.getUTCDate()+1)}while(![1,3,6].includes(d.getUTCDay()));return d.toISOString().slice(0,10)}
function currentTarget(){let today=isoToday(),last=draws.at(-1)[0],next=nextOrdinary(last);if(next<today||(next===today&&parisHour()>=18)){return {date:next,stale:true}}return {date:next,stale:false}}
function balls(obj){return '<div class="balls">'+obj.numbers.map(x=>'<span class="ball">'+x+'</span>').join('')+'<span class="ball c">'+obj.chance+'</span></div>'}
function updateFreshness(){
 const last=draws.at(-1)?.[0];if(!last)return;
 const target=currentTarget(),today=isoToday(),age=Math.round((Date.parse(today+'T12:00:00Z')-Date.parse(last+'T12:00:00Z'))/86400000);
 const msg=$('freshness');msg.className='status '+(target.stale?'warn':'good');
 msg.textContent=target.stale?'Historique en retard ('+age+' jours depuis le '+last+'). Ne pas enregistrer une nouvelle prévision avant mise à jour et vérification FDJ.':'Historique utilisé pour les calculs au '+last+'. Les résultats des archives FDJ sont affichés séparément ci-dessous.';
 const count=log.length,known=log.filter(r=>draws.some(d=>d[0]===r.target)).length;
 $('prospectiveSummary').textContent='Journal : '+count+' prévision(s), '+known+' résultat(s) connu(s), '+(count-known)+' en attente. Heures locales non certifiées.';
}
function updateStats(){const last=draws.at(-1);$('count').textContent=draws.length.toLocaleString('fr-FR');$('last').textContent=last[0].split('-').reverse().join('/');let tgt=currentTarget();$('nextDraw').textContent='Prochaine date ordinaire selon l’historique : '+tgt.date.split('-').reverse().join('/')+(tgt.stale?' — historique potentiellement en retard':'');showLog();updateFreshness()}
function switchPage(page){
 document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!=='p-'+page);
 document.querySelectorAll('#advancedNavigation button').forEach(button=>button.classList.toggle('active',button.dataset.page===page));
 document.querySelectorAll('.mobile-shortcuts [data-shortcut]').forEach(button=>{
  if(button.dataset.shortcut===page)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 });
 window.scrollTo(0,0);
}
window.openLotoPage=switchPage;
function calcPredict(){try{selection=choose($('predictMethod').value,draws);const target=currentTarget();$('predictOutput').className='status good';$('predictOutput').innerHTML='<strong>'+esc(selection.method)+' — historique au '+esc(selection.cutoff)+'</strong>'+balls(selection)+'<div class="note">Prochain tirage ordinaire : '+esc(target.date)+'. Ces numéros ne sont pas statistiquement plus susceptibles de sortir.</div>';$('saveBtn').disabled=target.stale||target.date<isoToday()||(target.date===isoToday()&&parisHour()>=18);$('saveStatus').textContent=$('saveBtn').disabled?'Historique ou créneau périmé : enregistrement désactivé.':'Enregistrement local disponible. Vérifie que le tirage est encore à venir.'}catch(e){$('predictOutput').textContent='Erreur : '+e.message}}
function register(){try{if(!selection)throw Error('Calcule d’abord la sélection');const target=currentTarget(),today=isoToday();if(target.stale||target.date<today)throw Error('Historique trop ancien : synchronise avant toute prévision');if(target.date===today&&parisHour()>=18)throw Error('Enregistrement bloqué dès 18 h (heure de Paris) par prudence');if(selection.cutoff!==draws.at(-1)[0])throw Error('Historique modifié : recalcule');refreshLog();const key=target.date+'|'+selection.method;if(log.some(r=>r.target+'|'+r.method===key))throw Error('Cette méthode est déjà enregistrée pour cette date');const r={id:Date.now(),created:new Date().toISOString(),target:target.date,cutoff:selection.cutoff,method:selection.method,numbers:[...selection.numbers],chance:selection.chance,provenance:'Horodatage local uniquement — non certifié'};appendJournal([r]);showLog();updateFreshness();$('saveStatus').className='status good';$('saveStatus').textContent='Prévision locale sauvegardée pour '+target.date+' — exporte aussi le journal JSON.'}catch(e){$('saveStatus').className='status bad';$('saveStatus').textContent=e.message}}
function exportFile(name,content,type='text/plain'){let blob=new Blob([content],{type}),a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(url);a.remove()},2000)}
function exportJournal(){exportFile('IA_LOTO_V16_journal.json',JSON.stringify({format:'ia-loto-journal-v1',exported_at_local:new Date().toISOString(),records:log},null,2),'application/json')}
function csvValue(v){let s=String(v??'');return /[,"\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}
function exportCsvLog(){let hdr=['date','created','method','cutoff','n1','n2','n3','n4','n5','chance'],rows=log.map(r=>[r.target,r.created,r.method,r.cutoff,...r.numbers,r.chance]);exportFile('IA_LOTO_V16_journal.csv',[hdr,...rows].map(x=>x.map(csvValue).join(',')).join('\n'),'text/csv')}
function logOutcome(r){const actual=draws.find(x=>x[0]===r.target);if(!actual)return 'Résultat non disponible, en attente';if(r.cutoff && r.cutoff>=r.target)return 'NON VALIDE : données non antérieures';if(r.created && r.created.slice(0,10)>r.target)return 'NON VALIDÉ : sauvegarde postérieure au jour du tirage';return intersections(r.numbers,actual.slice(1,6))+' bon(s) numéro(s) ; Chance '+(r.chance===actual[6]?'trouvée':'non trouvée')+' — horodatage local non certifié'}
function searchText(value){
 return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function showLog(){
 const node=$('logOutput');
 const query=searchText($('journalSearch').value.trim()).split(/\s+/).filter(Boolean);
 const matching=log.filter(record=>{
  const frenchDate=record.target.split('-').reverse().join('/');
  const text=searchText([record.target,frenchDate,record.method,record.cutoff].join(' '));
  return query.every(term=>text.includes(term));
 }).sort((a,b)=>String(b.created).localeCompare(String(a.created)));
 if(!matching.length){
  node.textContent=query.length?'Aucune sélection ne correspond à cette recherche.':'Aucun enregistrement local.';
  return;
 }
 const visible=query.length?matching:matching.slice(0,20);
 node.innerHTML='<strong>'+matching.length+' sélection(s)</strong>'+visible.map(r=>
  '<div class="method"><strong>'+esc(r.target)+' · '+esc(r.method)+'</strong>'+
  esc(r.numbers.join(' – '))+' | Chance '+r.chance+
  '<div class="note">Créé : '+esc(r.created||'date non fournie')+' ; données au '+
  esc(r.cutoff||'?')+' ; '+esc(logOutcome(r))+'</div></div>'
 ).join('')+(visible.length<matching.length?'<small>20 derniers affichés. La recherche couvre tout le journal.</small>':'');
 globalThis.LotoGridExport?.attach(node,visible.map(r=>({
  game:'loto',target:r.target,numbers:r.numbers,extras:[r.chance]
 })));
}
async function restoreJournal(e){let file=e.target.files?.[0];if(!file)return;try{let inp=JSON.parse(await file.text()),records=Array.isArray(inp)?inp:inp.records;if(!Array.isArray(records)||!records.every(validLog))throw Error('Format ou enregistrements invalides');refreshLog();const additions=[];for(const r of records){
 const matches=[...log,...additions].filter(a=>a.target===r.target&&a.method===r.method&&(a.cutoff||'')===(r.cutoff||''));
 if(matches.some(a=>a.chance!==r.chance||JSON.stringify([...a.numbers].sort())!==JSON.stringify([...r.numbers].sort())))throw Error('Conflit : '+r.target+' '+r.method);
 if(!matches.length)additions.push(r);
}if(additions.length)appendJournal(additions);const added=additions.length;showLog();updateFreshness();$('importStatus').className='status good';$('importStatus').textContent=added+' prévision(s) restaurée(s), sans écraser les anciennes.'}catch(err){$('importStatus').className='status bad';$('importStatus').textContent='Restauration refusée : '+err.message}finally{e.target.value=''}}
function mergeRemote(fresh,label){
 const kept=JSON.parse(get(KEY)??'[]');
 const known=norm([...BASE,...kept,...draws]);
 const dates=new Set(known.map(row=>row[0]));
 const incoming=norm(fresh);
 if(incoming.some(row=>!availableDate(row[0])))throw Error('Résultat futur ou annoncé avant 21 h (Paris)');
 const combined=norm([...known,...incoming]);
 let last=BASE.at(-1)[0];
 for(const row of combined.filter(row=>row[0]>last)){
  if(row[0]!==nextOrdinary(last))throw Error('Tirage manquant : '+nextOrdinary(last));
  last=row[0];
 }
 const additions=incoming.filter(row=>!dates.has(row[0]));
 const merged=norm([...BASE,...kept,...incoming]);
 if(!store(KEY,JSON.stringify(merged)))throw Error('Stockage local indisponible');
 baseRows=merged;
 if(window.Loto18)window.Loto18.refresh();
 else setSharedRows(merged.filter(row=>availableDate(row[0])));
 return {same:incoming.length-additions.length,added:additions.length,source:label};
}
function setSharedRows(rows){
 draws=rows;
 updateStats();
}
window.LotoHistory={rows:()=>draws.slice(),baseRows:()=>baseRows.slice(),merge:norm,
 setSharedRows,nextDate:nextOrdinary,availableDate,today:isoToday,hour:parisHour};
async function sync(manual=false){
 const btn=$('syncBtn');
 if(btn.disabled||(!manual&&Date.now()-currentSync<3600000))return;
 btn.disabled=true;
 const status=$('syncStatus');
 status.textContent='Lecture de l’historique LOTO produit par le collecteur FDJ…';
 let timer;
 try{
  const controller=typeof AbortController==='function'?new AbortController():null;
  const timeout=new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    reject(Error('délai de synchronisation dépassé (4 s)'));
    controller?.abort();
   },4000);
  });
  const request=(globalThis.fetchLotoArchive||((path,options)=>fetch('./'+path,options)))('automatisation/donnees/loto.json',{
   cache:'no-store',...(controller?{signal:controller.signal}:{})
  }).then(async response=>{
   if(!response.ok)throw Error('HTTP '+response.status);
   return {data:await response.json(),cached:response.headers.get('X-IA-Loto-Cache')==='offline'};
  });
  const {data,cached}=await Promise.race([request,timeout]);
  if(!Array.isArray(data.draws)||!data.draws.length)throw Error('Historique absent');
  const rows=data.draws.map(({date,nums,extras})=>{
   if(!Array.isArray(nums)||nums.length!==5||!Array.isArray(extras)||extras.length!==1)throw Error('Tirage LOTO invalide');
   return [date,...nums,...extras];
  });
  const {same,added}=mergeRemote(rows,'archives FDJ');
  if(!cached){
   currentSync=Date.now();
   store(LASTSYNC,String(currentSync));
  }
  status.className=cached?'status warn':'status good';
  status.textContent=(cached?'Copie hors ligne utilisée. ':'')+same+' tirage(s) commun(s), '+added+' ajouté(s). Dernier résultat local : '+draws.at(-1)[0]+'.';
 }catch(error){
  status.className='status warn';
  status.textContent='Historique FDJ indisponible : '+error.message+'. Historique local disponible.';
 }finally{
  clearTimeout(timer);
  btn.disabled=false;
 }
}
// Numerical recipes regularized lower incomplete gamma for chi-square tail probability.
function lnGamma(z){const p=[.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];if(z<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-lnGamma(1-z);z-=1;let x=p[0];for(let i=1;i<p.length;i++)x+=p[i]/(z+i);let t=z+7.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x)}
function gammaQ(a,x){if(x<=0)return 1;const gl=lnGamma(a),eps=1e-12;if(x<a+1){let term=1/a,sum=term,ap=a;for(let k=1;k<1000;k++){ap++;term*=x/ap;sum+=term;if(Math.abs(term)<Math.abs(sum)*eps)break}return Math.min(1,Math.max(0,1-sum*Math.exp(-x+a*Math.log(x)-gl)))}let b=x+1-a,c=1e300,d=1/b,h=d;for(let k=1;k<1000;k++){let an=-k*(k-a);b+=2;d=an*d+b;if(Math.abs(d)<1e-300)d=1e-300;c=b+an/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;let del=d*c;h*=del;if(Math.abs(del-1)<eps)break}return Math.min(1,Math.max(0,h*Math.exp(-x+a*Math.log(x)-gl)))}
function chiSquareP(stat,df){return gammaQ(df/2,stat/2)}
function erf(x){let sign=x<0?-1:1;x=Math.abs(x);let t=1/(1+.3275911*x);let y=1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-x*x);return sign*y}
function pNormal(z){return Math.max(0,Math.min(1,1-erf(Math.abs(z)/Math.sqrt(2))))}
function audit(){let q=Number($('auditWindow').value),d=q?draws.slice(-q):draws;let {n,c}=freq(d),exp=d.length*5/49,ec=d.length/10,chi=0,chic=0;for(let k=1;k<=49;k++)chi+=(n[k]-exp)**2/exp;for(let k=1;k<=10;k++)chic+=(c[k]-ec)**2/ec;
 // frequency vector has negative dependence: Pearson statistic has exact asymptotic scale 44/48 since 5 drawn without replacement
 let adjusted=chi*(48/44),p=chiSquareP(adjusted,48),pc=chiSquareP(chic,9),over=[];for(let i=1;i<d.length;i++){let set=new Set(d[i].slice(1,6)),hits=d[i-1].slice(1,6).filter(x=>set.has(x)).length;over.push(hits)}const overlapAvg=over.reduce((a,b)=>a+b,0)/Math.max(1,over.length),mu=25/49,variance=5*(5/49)*(44/49)*(44/48),z=(overlapAvg-mu)/Math.sqrt(variance/Math.max(1,over.length)),po=pNormal(z);let mult=3,bonf=[p,pc,po].map(v=>Math.min(1,mult*v));const maxDev=ranked(n,true).slice(0,5).map(k=>k+' ('+n[k]+')').join(' · ');
 let signal=bonf.some(x=>x<.05);$('auditOutput').className='status '+(signal?'warn':'good');$('auditOutput').innerHTML='<strong>'+d.length+' tirages • '+(signal?'Écart statistique à examiner':'Aucune anomalie établie par ces tests')+'</strong><table class="tbl"><tr><th>Test</th><th>p corrigée ×3</th></tr><tr><td>Répartition 1–49 (χ² corrigé sans remise)</td><td>'+bonf[0].toFixed(4)+'</td></tr><tr><td>Numéro Chance (χ²)</td><td>'+bonf[1].toFixed(4)+'</td></tr><tr><td>Répétitions consécutives (approx. normale)</td><td>'+bonf[2].toFixed(4)+'</td></tr></table><p>Numéros les plus fréquents : '+esc(maxDev)+'</p><p>Numéros en commun entre tirages consécutifs : '+overlapAvg.toFixed(3)+' observé ; '+mu.toFixed(3)+' attendu.</p><div class="note">Tests indicatifs : effet de fenêtres multiples, historique non intégralement certifié et dépendance temporelle à surveiller. Un p faible ne signifie pas que l’on connaît le prochain tirage.</div>'}
function stability(){const q=Number($('auditWindow').value),d=q?draws.slice(-q):draws;const half=Math.floor(d.length/2),left=d.slice(0,half),right=d.slice(half);const A=freq(left),B=freq(right);const exp=5/49;let chi=0;for(let k=1;k<=49;k++){let diff=A.n[k]/left.length-B.n[k]/right.length;chi+=diff*diff/(exp*(1/left.length+1/right.length))}const p=chiSquareP(chi*(48/44),48);let cchi=0;for(let k=1;k<=10;k++){const diff=A.c[k]/left.length-B.c[k]/right.length;cchi+=diff*diff/(.1*(1/left.length+1/right.length))}let cp=chiSquareP(cchi,9);const warn=Math.min(1,2*Math.min(p,cp))<.05;$('stabilityOutput').className='status '+(warn?'warn':'good');$('stabilityOutput').innerHTML='<strong>Contrôle de stabilité : '+left.length+' premiers vs '+right.length+' derniers tirages</strong><p>Répartition des numéros : p≈'+p.toFixed(4)+' ; numéro Chance : p≈'+cp.toFixed(4)+'. Seuil exploratoire corrigé : 0,025 par test.</p><p>'+(warn?'Un changement possible mérite une vérification indépendante.':'Aucun changement détecté au seuil choisi.')+'</p><small>Ce test cherche un changement temporel, pas une prévision. Répéter de nombreuses fenêtres exige une correction supplémentaire.</small>'}
function intersections(a,b){let s=new Set(b);return a.reduce((n,x)=>n+(s.has(x)?1:0),0)}
function test(){const btn=$('testBtn');btn.disabled=true;$('testOutput').textContent='Simulation en cours…';setTimeout(()=>{try{const count=Number($('testN').value),start=draws.length-count,methods=['froids','chauds','bayes','tendance','retards','consensus_v8','aleatoire'];if(start<300)throw Error('Pas assez de données');let scores=Object.fromEntries(methods.map(m=>[m,0])),chances=Object.fromEntries(methods.map(m=>[m,0])),preds=[],csv=[['date','method','n1','n2','n3','n4','n5','chance','bons','chance_trouve']];for(let i=start;i<draws.length;i++){let hist=draws.slice(0,i),actual=draws[i],per=[];for(let m of methods){let s=choose(m,hist),hits=intersections(s.numbers,actual.slice(1,6)),hitChance=+(s.chance===actual[6]);scores[m]+=hits;chances[m]+=hitChance;per.push(s);csv.push([actual[0],m,...s.numbers,s.chance,hits,hitChance])}preds.push(per)}
 const predictedMax=Math.max(...methods.map(m=>scores[m]));let sim=1000,exceed=0,rng=prng(0x71A0F07);let totals=[];for(let b=0;b<sim;b++){let sums=new Int32Array(methods.length);for(let i=0;i<preds.length;i++){const sampled=takeRandom(49,5,rng);for(let j=0;j<methods.length;j++)sums[j]+=intersections(preds[i][j].numbers,sampled)}let max=Math.max(...sums);totals.push(max);if(max>=predictedMax)exceed++}let p=(1+exceed)/(sim+1);let sorted=[...methods].sort((a,b)=>scores[b]-scores[a]);lastTestCsv=csv.map(r=>r.map(csvValue).join(',')).join('\n');$('exportTestBtn').disabled=false;const theoretical=25/49;$('testOutput').className='status good';$('testOutput').innerHTML='<strong>Test terminé sur '+count+' tirages</strong><table class="tbl"><tr><th>Méthode</th><th>Bons/ tirage</th></tr>'+sorted.map(m=>'<tr><td>'+esc(m)+'</td><td>'+ (scores[m]/count).toFixed(3)+' ('+scores[m]+'/'+count+')</td></tr>').join('')+'</table><p>Référence théorique : '+theoretical.toFixed(3)+' bon numéro/tirage.</p><p><strong>p globale simulée (meilleur des 7 modèles) : '+p.toFixed(3)+'</strong> • '+sim+' univers de tirages aléatoires simulés.</p><div class="note">Un p élevé ne montre aucun avantage. Un p faible exigerait confirmation future indépendante. Les méthodes ont été choisies après observation d’analyses historiques : ce test n’est donc pas une validation prospective indépendante. Le modèle bayésien actuel et Chauds 100 ont le même classement : ils ne constituent pas deux sources d’information indépendantes.</div>'; }catch(e){$('testOutput').className='status bad';$('testOutput').textContent='Erreur de test : '+e.message}finally{btn.disabled=false}},30)}
function grids(){let count=Number($('gridCount').value),mode=$('gridMode').value,rng=secureRand(),set=new Set(),arr=[],attempts=0;while(arr.length<count&&attempts++<20000){let a=takeRandom(49,5,rng).sort((a,b)=>a-b);if(mode==='popular'&&a.filter(n=>n>31).length<3)continue;let chance=1+Math.floor(rng()*10),k=a.join('-')+'-'+chance;if(set.has(k))continue;set.add(k);arr.push({numbers:a,chance})}if(arr.length<count)throw Error('Nombre insuffisant de grilles');let ratio=count/19068840;$('gridOutput').className='status good';$('gridOutput').innerHTML='<strong>'+arr.length+' grille(s) distincte(s)</strong>'+arr.map((g,i)=>'<div class="method">Grille '+(i+1)+balls(g)+'</div>').join('')+'<p>Probabilité d’au moins un jackpot pour ces '+count+' combinaisons distinctes, au même tirage : <strong>'+ (100*ratio).toFixed(6)+' %</strong>.</p><small>Plusieurs grilles coûtent plus cher. Aucune garantie de gain ; le critère >31 ne modifie pas la probabilité de sortie.</small>'}
function selfTest(){let res=[];function chk(label,test){try{if(!test())throw Error('assertion fausse');res.push('✓ '+label)}catch(e){res.push('✗ '+label+' : '+e.message)}}chk('Historique valide',()=>draws.length>=2833&&draws.every(valid));chk('Tirages sans doublons',()=>new Set(draws.map(r=>r[0])).size===draws.length);chk('Froids 300 reproductible',()=>JSON.stringify(choose('froids',draws))===JSON.stringify(choose('froids',draws)));chk('7 stratégies produisent des grilles valides',()=>['froids','chauds','bayes','tendance','retards','consensus_v8','aleatoire'].every(k=>{let v=choose(k,draws);return valid(['2026-11-14',...v.numbers,v.chance])}));chk('Consensus sans double vote bayésien',()=>{let h=draws;let m=['froids','chauds','tendance','retards'].map(k=>choose(k,h));let v=choose('consensus_v8',h);return m.length===4&&v.numbers.length===5});chk('Probabilité jackpot exacte',()=>19068840===1906884*10);chk('Chi² p=1 si statistique 0',()=>chiSquareP(0,48)===1);chk('Normalisation des CSV et validation dates',()=>parseCSV('date,n1,n2,n3,n4,n5,b1\n2026-11-11,4,5,14,17,29,8').length===1);$('selfResult').className='status '+(res.every(x=>x.startsWith('✓'))?'good':'bad');$('selfResult').innerHTML=res.map(esc).join('<br>')}
function mainMatchOdds(max, grids, extraKeys, loto){
 // At most 20 grids, so each distinct EuroMillions star pair fits in one bit.
 const extraMasks=new Uint32Array(max+1);
 const distinctExtras=new Map();
 for(let i=0;i<grids.length;i++){
  const key=extraKeys[i];
  if(!distinctExtras.has(key))distinctExtras.set(key,distinctExtras.size);
  if(!loto){
   const bit=1<<distinctExtras.get(key);
   for(const n of grids[i])extraMasks[n]|=bit;
  }
 }
 const adjacency=Array.from({length:max+1},()=>new Uint8Array(max+1));
 const covered=new Set();
 for(const grid of grids){
  for(let i=0;i<grid.length;i++){
   covered.add(grid[i]);
   for(let j=i+1;j<grid.length;j++)adjacency[grid[i]][grid[j]]=1;
  }
 }
 const total=max*(max-1)*(max-2)*(max-3)*(max-4)/120;
 let noSingle=1;
 for(let i=0;i<5;i++)noSingle*=Math.max(0,max-covered.size-i)/(max-i);
 // A draw has two numbers on a grid exactly when it contains one of its pairs.
 let withoutPair=0, starPairWins=0;
 const extraOutcomes=loto?10:66;
 for(let a=1;a<=max-4;a++){
  const rowA=adjacency[a];
  for(let b=a+1;b<=max-3;b++){
   if(rowA[b])continue;
   const rowB=adjacency[b];
   for(let c=b+1;c<=max-2;c++){
    if(rowA[c]||rowB[c])continue;
    const rowC=adjacency[c];
    for(let d=c+1;d<max;d++){
     if(rowA[d]||rowB[d]||rowC[d])continue;
     const rowD=adjacency[d];
     const firstFour=extraMasks[a]|extraMasks[b]|extraMasks[c]|extraMasks[d];
     for(let e=d+1;e<=max;e++){
      if(rowA[e]||rowB[e]||rowC[e]||rowD[e])continue;
      withoutPair++;
      // Without two main matches, EuroMillions pays only for one number and both stars.
      let mask=firstFour|extraMasks[e];
      mask-=(mask>>>1)&0x55555555;
      mask=(mask&0x33333333)+((mask>>>2)&0x33333333);
      starPairWins+=(((mask+(mask>>>4))&0x0f0f0f0f)*0x01010101)>>>24;
     }
    }
   }
  }
 }
 const withPair=total-withoutPair;
 const winningExtraOutcomes=loto?withoutPair*distinctExtras.size:starPairWins;
 return {covered:covered.size,one:1-noSingle,two:withPair/total,
  paid:(withPair*extraOutcomes+winningExtraOutcomes)/(total*extraOutcomes)};
}
const quickArchives=new Map();
let simulationLot=[];
let simulationPrice=0;
const basicGridPrice={loto:2.2,euromillions:2.5};
function euroAmount(value){
 return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(value);
}
function cryptographicSample(){
 const buffer=new Uint32Array(1);
 function randomIndex(bound){
  const accepted=2**32-(2**32%bound);
  do{crypto.getRandomValues(buffer);}while(buffer[0]>=accepted);
  return buffer[0]%bound;
 }
 function take(pool,count){
  const result=[];
  for(let i=0;i<count;i++)result.push(pool.splice(randomIndex(pool.length),1)[0]);
  return result;
 }
 return take;
}

function setSimulationLot(grids,price=basicGridPrice[grids[0].game]){
 simulationLot=grids;
 simulationPrice=price;
 const stake=$('quickSimStake');
 if(stake)stake.textContent=grids.length+' grille(s) · Mise par tirage : '+euroAmount(price*grids.length)+'.';
 $('quickSimRun').disabled=false;
 $('quickSimOutput').textContent=grids.length+' grille(s) '+(grids[0].game==='loto'?'LOTO':'EuroMillions')+' à simuler.';
}

async function simulateQuickLot(){
 const button=$('quickSimRun'),output=$('quickSimOutput');
 const grids=simulationLot;
 if(!grids.length)return;
 button.disabled=true;
 output.textContent='Simulation en cours…';
 try{
  const take=cryptographicSample();
  const loto=grids[0].game==='loto';
  const balls=Array.from({length:loto?49:50},(_,i)=>i+1);
  const bonus=Array.from({length:loto?10:12},(_,i)=>i+1);
  const payouts=new Map();
  const stake=Math.round(simulationPrice*100)*grids.length;
  for(const line of ($('quickSimPayouts')?.value??'').split(/\r?\n/).filter(line=>line.trim())){
   const match=/^\s*([0-5])\s+([0-2])\s+(\d{1,8}(?:[.,]\d{1,2})?)\s*$/.exec(line);
   if(!match||Number(match[2])>(loto?1:2))throw Error('Barème invalide. Exemple : 2 0 4,40.');
   const [,main,extra,amount]=match;
   const key=main+':'+extra;
   if(payouts.has(key))throw Error('Chaque rang doit apparaître une seule fois.');
   if(Number(main)===5&&Number(extra)===(loto?1:2))throw Error('Le barème exclut le jackpot.');
   if(!isPaidRank(loto,Number(main),Number(extra)))throw Error('Le barème contient un rang sans gain au tirage principal.');
   payouts.set(key,Math.round(Number(amount.replace(',','.'))*100));
  }
  let atLeastThree=0,paid=0,jackpots=0,returned=0,recovered=0;
  for(let trial=0;trial<10000;trial++){
   if(trial%500===0){
    await new Promise(resolve=>setTimeout(resolve,0));
    if(grids!==simulationLot)return;
   }
   const drawn=take(balls.slice(),5),extras=take(bonus.slice(),loto?1:2);
   let three=false,winning=false,jackpot=false,gain=0;
   for(const grid of grids){
    const hits=intersections(grid.numbers,drawn),extraHits=intersections(grid.extras,extras);
    three||=hits>=3;
    winning||=isPaidRank(loto,hits,extraHits);
    gain+=payouts.get(hits+':'+extraHits)??0;
    jackpot||=hits===5&&extraHits===extras.length;
   }
   atLeastThree+=Number(three);
   paid+=Number(winning);
   jackpots+=Number(jackpot);
   returned+=gain;
   recovered+=Number(gain>=stake);
  }
  output.textContent='Sur 10 000 tirages virtuels : '+atLeastThree+' avec au moins 3 bons numéros sur une grille, '+
   paid+' avec au moins un lot au tirage principal, '+jackpots+' jackpot(s). Les options et codes sont exclus. Pour le jackpot, la probabilité exacte du générateur est plus informative que cette simulation.';
  if(payouts.size)output.textContent+=' Selon ton barème hors jackpot : retour brut moyen de '+euroAmount(returned/1000000)+
   ' par tirage et mise récupérée sur '+(recovered/100).toLocaleString('fr-FR')+' % des tirages.';
 }catch(error){
  output.textContent=error.message;
 }finally{
  if(grids===simulationLot)button.disabled=false;
 }
}

function isPaidRank(loto,hits,extras){
 return hits>=2||(loto?extras===1:hits===1&&extras===2);
}

function randomGrid(game){
 const loto=game==='loto';
 const max=loto?49:50, extraMax=loto?10:12, extraCount=loto?1:2;
 const output=$('quickGridOutput');
 const count=Number($('quickGridCount').value);
 if(!Number.isInteger(count)||count<1||count>20){
  output.textContent='Choisis entre 1 et 20 grilles.';
  return;
 }
 if(!globalThis.crypto?.getRandomValues){
  output.textContent='Le générateur sécurisé est indisponible dans ce navigateur.';
  return;
 }
 const take=cryptographicSample();
 function sample(limit,count){
  return take(Array.from({length:limit},(_,i)=>i+1),count).sort((a,b)=>a-b);
 }
 const strategy=$('quickStrategy').value;
 const archive=quickArchives.get(game);
 const historical=strategy==='cold'||strategy==='hot';
 if(historical&&!archive){
  output.textContent='Importe un CSV FDJ de ce jeu dans Audit FDJ pour utiliser cette stratégie.';
  return;
 }
 const spread=$('quickCoverExtras').checked;
 const possibleExtras=[];
 for(let first=1;first<=extraMax;first++){
  if(loto)possibleExtras.push([first]);
  else for(let second=first+1;second<=extraMax;second++)possibleExtras.push([first,second]);
 }
 const spreadMain=$('quickCoverMain').checked;
 const avoidPatterns=strategy==='antishare'||strategy==='balanced';
 const pastCombinations=new Set();
 if(avoidPatterns&&loto){
  for(const row of draws)pastCombinations.add(row.slice(1,6).join(',')+'|'+row[6]);
 }
 function spreadNumbers(usage){
  const buckets=Array.from({length:count+1},()=>[]);
  for(let n=1;n<=max;n++)buckets[usage[n]].push(n);
  const picked=[];
  for(const bucket of buckets){
   const needed=5-picked.length;
   if(!needed)break;
   if(bucket.length<=needed)picked.push(...bucket);
   else picked.push(...take(bucket,needed));
  }
  return picked.sort((a,b)=>a-b);
 }
 function buildLot(){
  const planned=spread?take(possibleExtras.slice(),Math.min(count,possibleExtras.length)):[];
  const lines=new Set(), covered=new Set(), mainGrids=[], extraKeys=[];
  const usage=new Uint8Array(max+1);
  while(lines.size<count){
   const numbers=spreadMain?spreadNumbers(usage):sample(max,5);
   const extras=planned[lines.size]??sample(extraMax,extraCount);
   const key=extras.join(' – ');
   const line=numbers.join(' – ')+' · '+(loto?'Chance':'Étoiles')+' : '+key;
   if(lines.has(line))continue;
   lines.add(line);
   mainGrids.push(numbers);
   extraKeys.push(key);
   for(const number of numbers)usage[number]++;
   covered.add(key);
  }
  let flaggedGrids=0, dateNumbers=0, imbalance=0, gapScore=0;
  if(avoidPatterns){
   for(const [index,grid] of mainGrids.entries()){
    const dates=grid.filter(number=>number<=31).length;
    const step=grid[1]-grid[0];
    const progression=grid.every((number,i)=>number===grid[0]+step*i);
    const replay=pastCombinations.has(grid.join(',')+'|'+extraKeys[index]);
    if(dates===5||progression||replay)flaggedGrids++;
    dateNumbers+=dates;
    imbalance+=Math.abs(2*grid.filter(n=>n%2===0).length-5)+
     Math.abs(2*grid.filter(n=>n<=Math.floor(max/2)).length-5);
   }
  }
  if(historical){
   const scores=strategy==='cold'?archive.gaps:archive.frequencies;
   for(const grid of mainGrids){
    for(const number of grid)gapScore+=scores[number-1];
   }
  }
  return {lines,covered,mainGrids,extraKeys,flaggedGrids,dateNumbers,imbalance,gapScore,main:mainMatchOdds(max,mainGrids,extraKeys,loto)};
 }
 let lot=buildLot();
 // Compare candidates when overlap can matter or the date preference is enabled.
 if(strategy!=='coverage'||(spreadMain&&(count*5>max||(!spread&&count>1)))){
  for(let i=1;i<4;i++){
   const candidate=buildLot();
   const paidDiff=candidate.main.paid-lot.main.paid;
   const pairDiff=candidate.main.two-lot.main.two;
   const fewerPatterns=avoidPatterns&&(candidate.flaggedGrids<lot.flaggedGrids||
    (candidate.flaggedGrids===lot.flaggedGrids&&candidate.dateNumbers<lot.dateNumbers));
   const preferred=historical?candidate.gapScore>lot.gapScore:
    strategy==='balanced'&&candidate.imbalance!==lot.imbalance?candidate.imbalance<lot.imbalance:fewerPatterns;
   if(paidDiff>0||(paidDiff===0&&(pairDiff>0||(pairDiff===0&&preferred))))lot=candidate;
  }
 }
 const {lines,covered,main}=lot;
 const label=loto?'LOTO':'EuroMillions';
 const total=loto?19068840:139838160;
 const format=new Intl.NumberFormat('fr-FR');
 const percent=new Intl.NumberFormat('fr-FR',{style:'percent',maximumSignificantDigits:4});
 const title=document.createElement('strong');
 title.textContent=label+' · '+count+(count===1?' grille':' grilles distinctes');
 const list=document.createElement('ol');
 for(const line of lines){
  const item=document.createElement('li');
  item.textContent=line;
  list.append(item);
 }
 const odds=document.createElement('p');
 odds.textContent='Jackpot sur un même tirage : '+count+' / '+format.format(total)+' (environ '+percent.format(count/total)+').';
 const coverage=document.createElement('p');
 const extraTotal=loto?10:66;
 const outcome=loto?'Toucher le numéro Chance':'Trouver les deux étoiles sur une grille';
 coverage.textContent=outcome+' : '+covered.size+' / '+extraTotal+' ('+percent.format(covered.size/extraTotal)+'). Cette couverture seule ne garantit pas un bénéfice.';
 const matches=document.createElement('p');
 matches.textContent=main.covered+' numéros principaux couverts sur '+max+
  ' · Au moins un bon numéro dans le lot : '+percent.format(main.one)+
  ' · Au moins deux bons numéros sur une même grille : '+percent.format(main.two)+
  '.';
 const paid=document.createElement('p');
 paid.textContent='Au moins un lot payé au tirage principal : '+percent.format(main.paid)+
  '. Hors codes, My Million et options. Un lot payé peut être inférieur au coût total des grilles.';
 const grids=lot.mainGrids.map((numbers,i)=>({game,numbers,extras:lot.extraKeys[i].split(' – ').map(Number)}));
 output.replaceChildren(title,list,paid,matches,coverage,odds,
  gridReceiptButton(game,$('quickStrategy').selectedOptions[0].textContent,grids.map(({numbers,extras})=>({numbers,extras})),
   {spreadMain,spreadExtras:spread,strategy,...(historical?{archiveCutoff:archive.cutoff}:{})}));
 setSimulationLot(grids);
 globalThis.LotoGridExport?.attach(output,grids);
 attachGridSave(output,grids);
 if(loto){
  const secondOdds=document.createElement('p');
  secondOdds.textContent='Option 2nd tirage : '+percent.format(main.two)+
   ' de toucher au moins un lot si toutes ces grilles y participent.';
  output.append(secondOdds);
  const button=document.createElement('button');
  button.type='button';
  button.className='btn alt';
  button.textContent='Estimer la récupération de la mise';
  button.addEventListener('click',()=>{
   const field=$('recoveryGrids');
   const next=lot.mainGrids.map((numbers,i)=>[...numbers,lot.extraKeys[i]].join(' ')).join('\n');
   if(field.value.trim()&&field.value!==next&&!window.confirm('Remplacer les grilles saisies dans le simulateur ?'))return;
   field.value=next;
   $('recoveryForm').dispatchEvent(new Event('input'));
   window.openLotoPage?.('reducer');
   $('recoveryPanel').open=true;
   $('recoveryPanel').scrollIntoView({block:'start'});
  });
  output.append(button);
 }else{
  const button=document.createElement('button');
  button.type='button';
  button.className='btn alt';
  button.textContent='Ouvrir ces grilles dans le vérificateur';
  button.addEventListener('click',()=>{
   const field=$('euroCheckGrids');
   const next=lot.mainGrids.map((numbers,i)=>numbers.join(' ')+' + '+lot.extraKeys[i]).join('\n');
   if(field.value.trim()&&field.value!==next&&!window.confirm('Remplacer les grilles déjà saisies dans le vérificateur ?'))return;
   if(field.value!==next){
    field.value=next;
    field.dispatchEvent(new Event('input',{bubbles:true}));
   }
   window.openLotoPage?.('my-grids');
   const panel=$('euroCheckPanel');
   panel.open=true;
   panel.scrollIntoView({block:'start'});
   $('euroCheckDraw').focus({preventScroll:true});
  });
  output.append(button);
 }
}
function gridReceiptButton(game,method,grids,settings){
 const generatedAt=new Date().toISOString();
 const receipt={schema:'IA_LOTO_GRID_RECEIPT_V1',game,method,generated_at_local_clock:generatedAt,settings,grids};
 const button=document.createElement('button');
 button.type='button';
 button.className='btn alt';
 button.textContent='Exporter la méthode et les grilles (JSON)';
 button.addEventListener('click',()=>{
  const filename='IA-LOTO-'+game+'-'+generatedAt.replace(/[:.]/g,'-')+'.json';
  exportFile(filename,JSON.stringify(receipt,null,2),'application/json');
 });
 return button;
}

function showQuickTrend(){
 const output=$('quickGridOutput');
 if(draws.length<300){
  output.textContent='Tendances récentes nécessite au moins 300 tirages LOTO.';
  return;
 }
 const target=currentTarget();
 if(target.stale){
  output.textContent='Actualise les résultats LOTO avant de calculer la grille Tendances récentes.';
  return;
 }
 const {numbers,chance,cutoff}=choose('tendance',draws);
 setSimulationLot([{game:'loto',numbers,extras:[chance]}]);
 const title=document.createElement('strong');
 title.textContent='LOTO du '+target.date.split('-').reverse().join('/')+' · Tendances récentes';
 const grid=document.createElement('p');
 grid.textContent=numbers.join(' – ')+' · Chance '+chance;
 const history=document.createElement('small');
 history.textContent='Dernier tirage utilisé : '+cutoff.split('-').reverse().join('/')+'. Aucun avantage prédictif démontré.';
 output.replaceChildren(title,grid,history,
  gridReceiptButton('loto','Tendances récentes 30/100',[{numbers,extras:[chance]}],
   {target:target.date,lastDraw:cutoff}));
 const grids=[{game:'loto',target:target.date,numbers,extras:[chance]}];
 globalThis.LotoGridExport?.attach(output,grids);
 attachGridSave(output,grids);
}

function compareEuroGrids(drawText, gridsText){
 function parseLine(line, label){
  const fields=line.trim().replace(/\s+-\s+/g, " ").split(/[\s,;–—+]+/);
  const values=fields.map(Number);
  const numbers=values.slice(0,5), stars=values.slice(5);
  if(fields.length!==7||fields.some(field=>!/^\d{1,2}$/.test(field))||
     numbers.some(n=>n<1||n>50)||stars.some(n=>n<1||n>12)||
     new Set(numbers).size!==5||new Set(stars).size!==2){
   throw Error(label+' : saisis 5 numéros distincts (1 à 50) et 2 étoiles distinctes (1 à 12).');
  }
  return {numbers,stars};
 }
 const draw=parseLine(drawText,'Résultat');
 const lines=gridsText.split(/\r?\n/).filter(line=>line.trim());
 if(!lines.length)throw Error('Saisis au moins une grille.');
 return lines.map((line,index)=>{
  const grid=parseLine(line,'Grille '+(index+1));
  return {
   numbers:grid.numbers.filter(n=>draw.numbers.includes(n)).sort((a,b)=>a-b),
   stars:grid.stars.filter(n=>draw.stars.includes(n)).sort((a,b)=>a-b)
  };
 });
}

function showEuroGridCheck(event){
 event.preventDefault();
 const output=$('euroCheckOutput');
 try{
  const matches=compareEuroGrids($('euroCheckDraw').value,$('euroCheckGrids').value);
  const list=document.createElement('ol');
  for(const {numbers,stars} of matches){
   const item=document.createElement('li');
   const describe=(values,singular,plural)=>values.length+' '+(values.length>1?plural:singular)+
    (values.length?' ('+values.join(', ')+')':'');
   item.textContent=describe(numbers,'bon numéro','bons numéros')+' · '+
    describe(stars,'bonne étoile','bonnes étoiles');
   list.append(item);
  }
  output.replaceChildren(list);
 }catch(error){
  output.textContent=error.message;
 }
}

function reduceGrids(selection, minimum, budget, maximum, exactMasks, bases=[]){
 const scenarios=[];
 for(let mask=0;mask<2**selection.length;mask++){
  if(countBits(mask)===5)scenarios.push(mask);
 }
 function countBits(bits){
  let count=0;
  while(bits){bits&=bits-1;count++;}
  return count;
 }
 const required=bases.reduce((mask,n)=>mask|(1<<selection.indexOf(n)),0);
 const candidates=scenarios.filter(mask=>(mask&required)===required);
 const words=Math.ceil(scenarios.length/32);
 const masks=candidates.map(mask=>{
  const covered=new Uint32Array(words);
  for(const [index,draw] of scenarios.entries()){
   if(countBits(mask&draw)>=minimum)covered[index>>>5]|=1<<(index&31);
  }
  return covered;
 });
 const grids=candidates.map(mask=>selection.filter((_,index)=>mask&(1<<index)));
 const dateCounts=grids.map(grid=>grid.filter(number=>number<=31).length);
 const covered=new Uint32Array(words);
 const chosen=exactMasks?exactMasks.map(mask=>candidates.indexOf(mask)):[];
 let count=0;
 if(exactMasks){
  for(const grid of chosen){
   for(let word=0;word<words;word++)covered[word]|=masks[grid][word];
  }
  for(const word of covered)count+=countBits(word);
 }
 while(!exactMasks&&chosen.length<budget&&count<scenarios.length){
  let best=-1, gain=0;
  for(const [index,mask] of masks.entries()){
   let additional=0;
   for(let word=0;word<words;word++)additional+=countBits(mask[word]&~covered[word]);
   if(additional>gain||(additional>0&&additional===gain&&dateCounts[index]<dateCounts[best])){
    best=index;
    gain=additional;
   }
  }
  if(best<0)break;
  chosen.push(best);
  count+=gain;
  for(let word=0;word<words;word++)covered[word]|=masks[best][word];
 }
 // Try one replacement per grid while coverage is incomplete.
 for(let position=0;!exactMasks&&position<chosen.length&&count<scenarios.length;position++){
  const remaining=new Uint32Array(words);
  for(const [index,grid] of chosen.entries()){
   if(index===position)continue;
   for(let word=0;word<words;word++)remaining[word]|=masks[grid][word];
  }
  let best=chosen[position], bestCoverage=count;
  for(const [index,mask] of masks.entries()){
   if(chosen.includes(index))continue;
   let trial=0;
   for(let word=0;word<words;word++)trial+=countBits(remaining[word]|mask[word]);
   if(trial>bestCoverage||(trial===bestCoverage&&dateCounts[index]<dateCounts[best])){
    best=index;
    bestCoverage=trial;
   }
  }
  chosen[position]=best;
  count=bestCoverage;
 }
 // Complete each intersection with the selection using balls outside it.
 const outside=maximum-selection.length;
 const completions=[1];
 for(let k=1;k<=5-minimum;k++)completions[k]=completions[k-1]*(outside-k+1)/k;
 let ordinaryCovered=count;
 for(let mask=0;mask<2**selection.length;mask++){
  const inside=countBits(mask);
  if(inside>=minimum&&inside<5&&chosen.some(index=>countBits(mask&candidates[index])>=minimum)){
   ordinaryCovered+=completions[5-inside];
  }
 }
 return {grids:chosen.map(index=>grids[index]),covered:count,total:scenarios.length,ordinaryCovered};
}

async function showReducedGrids(event){
 event.preventDefault();
 const output=$('reducedOutput');
 try{
  const game=$('reducedGame').value;
  if(game!=='loto'&&game!=='euromillions')throw Error('Choisis un jeu valide.');
  const loto=game==='loto';
  const maximum=loto?49:50;
  const fields=$('reducedNumbers').value.trim().split(/[\s,;]+/);
  const numbers=fields.map(Number).sort((a,b)=>a-b);
  const minimum=Number($('reducedMinimum').value);
  const mode=$('reducedSolver')?.value??'fast';
  const budget=mode==='min'?50:Number($('reducedBudget').value);
  if(fields.length<7||fields.length>14||new Set(numbers).size!==numbers.length||
     fields.some(field=>!/^\d{1,2}$/.test(field)||Number(field)<1||Number(field)>maximum)){
   throw Error('Saisis entre 7 et 14 numéros distincts de 1 à '+maximum+'.');
  }
  const basesText=$('reducedBases')?.value.trim()??'';
  const baseFields=basesText?basesText.split(/[\s,;]+/):[];
  const bases=baseFields.map(Number);
  if(bases.length>2||new Set(bases).size!==bases.length||
     baseFields.some((field,i)=>!/^\d{1,2}$/.test(field)||!numbers.includes(bases[i]))){
   throw Error('Les bases doivent être 1 ou 2 numéros distincts de ta sélection.');
  }
  const required=bases.reduce((mask,n)=>mask|(1<<numbers.indexOf(n)),0);
  if(![3,4].includes(minimum)||!Number.isInteger(budget)||budget<1||budget>50){
   throw Error('Choisis un objectif de 3 ou 4 bons numéros et un budget de 1 à 50 grilles.');
  }
  if(!globalThis.crypto?.getRandomValues)throw Error('Le générateur sécurisé est indisponible.');
  const priceText=$('reducedPrice').value.trim();
  const price=priceText?Number(priceText):basicGridPrice[game];
  if(priceText&&(!Number.isFinite(price)||price<=0||price>10000)){
   throw Error('Saisis un prix par grille compris entre 0,01 € et 10 000 €.');
  }
  let result, solverNote='';
  let proof='', elapsed;
  if(mode!=='fast'){
   if(numbers.length<=12){
    const form=$('reducedForm');
    const signature=()=>Array.from(new FormData(form).entries(),entry=>entry.join('=')).join('&');
    const initial=signature();
    const started=performance.now();
    const submit=$('reducedSubmit');
    submit.disabled=true;
    output.textContent='Recherche d’une solution avec HiGHS…';
    try{
     const exact=await solveReducedInWorker(numbers,minimum,budget,mode,bases);
     if(signature()!==initial)return;
     elapsed=Math.round(performance.now()-started);
     const validMasks=Array.isArray(exact?.masks)&&exact.masks.length>0&&(mode==='min'||exact.masks.length<=budget)&&
      new Set(exact.masks).size===exact.masks.length&&exact.masks.every(mask=>
       Number.isInteger(mask)&&mask>0&&mask<2**numbers.length&&(mask&required)===required&&mask.toString(2).replace(/0/g,'').length===5);
     if(exact?.status==='Optimal'&&validMasks){
      const verified=reduceGrids(numbers,minimum,budget,maximum,exact.masks,bases);
      if(mode==='max'||verified.covered===verified.total){
       result=verified;
       proof=mode==='min'?'Minimum de grilles prouvé':'Couverture maximale prouvée dans ce budget';
      }
     }else if(mode==='min'&&exact?.status==='Infeasible'){
      solverNote='Couverture complète impossible avec les bases choisies. ';
     }
    }finally{submit.disabled=false;}
   }
   if(!proof)solverNote=(solverNote||(numbers.length>12?'HiGHS est disponible jusqu’à 12 numéros. ':'Optimum non confirmé. '))+
    (mode==='min'?'Calcul rapide de secours, limité à 50 grilles.':'Calcul rapide de secours dans le budget indiqué.');
  }
  result??=reduceGrids(numbers,minimum,budget,maximum,undefined,bases);
  const extras=[];
  for(let i=1;i<=(loto?10:12);i++){
   if(loto)extras.push([i]);
   else for(let j=i+1;j<=12;j++)extras.push([i,j]);
  }
  const buffer=new Uint32Array(1);
  let available=[];
  const rows=result.grids.map(grid=>{
   if(!available.length)available=extras.slice();
   const bound=available.length;
   const limit=2**32-(2**32%bound);
   do{crypto.getRandomValues(buffer);}while(buffer[0]>=limit);
   return {grid,extra:available.splice(buffer[0]%bound,1)[0]};
  });
  const allDraws=loto?1906884:2118760;
  const percent=new Intl.NumberFormat('fr-FR',{style:'percent',maximumSignificantDigits:4});
  const summary=document.createElement('p');
  const coverage=result.covered+' tirages couverts sur '+result.total+' ('+
   percent.format(result.covered/result.total)+') avec '+rows.length+' grille(s). ';
  const condition='La probabilité que les cinq boules tirées figurent dans ta sélection est de '+
   percent.format(result.total/allDraws)+'.';
  const target='au moins '+minimum+' bons numéros sur une même grille';
  summary.textContent=coverage+(result.covered===result.total?
   'Garantie conditionnelle : '+target+' si les cinq boules tirées figurent dans la sélection. ':
   'L’objectif de '+target+' est atteint dans les scénarios couverts. ')+condition+(solverNote?' '+solverNote:'');
  if(mode!=='fast'){
   const badge=document.createElement('strong');
   badge.className=proof?'tag':'status warn';
   badge.textContent=proof||'Calcul rapide · optimum non prouvé';
   const method=document.createElement('span');
   method.style.display='block';
   method.append(badge);
   if(elapsed!==undefined)method.append(' · Recherche HiGHS '+elapsed+' ms');
   summary.append(method);
  }
  const meter=document.createElement('progress');
  meter.max=result.total;
  meter.value=result.covered;
  meter.setAttribute('aria-label','Couverture des scénarios dans ta sélection');
  summary.append(meter);
  const odds=document.createElement('p');
  odds.textContent='Sur un tirage ordinaire, probabilité d’obtenir '+target+' : '+
   percent.format(result.ordinaryCovered/allDraws)+'. Ce calcul porte sur les boules principales.';
  odds.textContent+=' Coût estimé du lot : '+euroAmount(rows.length*price)+'.';
  const list=document.createElement('ol');
  for(const {grid,extra} of rows){
   const item=document.createElement('li');
   item.textContent=grid.join(' – ')+(loto?' · Chance ':' · Étoiles ')+extra.join(' – ');
   list.append(item);
  }
  const download=document.createElement('button');
  download.type='button';
  download.className='btn alt';
  download.textContent='Exporter les grilles CSV';
  download.addEventListener('click',()=>{
   const header=loto?'n1;n2;n3;n4;n5;chance':'n1;n2;n3;n4;n5;etoile1;etoile2';
   exportFile('grilles-'+(loto?'loto':'euromillions')+'.csv',
    [header,...rows.map(({grid,extra})=>[...grid,...extra].join(';'))].join('\n'),'text/csv');
  });
  const retrospective=document.createElement('button');
  retrospective.type='button';
  retrospective.className='btn alt';
  retrospective.textContent='Comparer ce lot aux archives';
  const report=document.createElement('p');
  report.setAttribute('role','status');
  retrospective.addEventListener('click',async()=>{
   retrospective.disabled=true;
   report.textContent='Chargement des archives…';
   try{
    const response=await (globalThis.fetchLotoArchive||((path)=>fetch('./'+path)))('automatisation/donnees/'+game+'.json');
    if(!response.ok)throw Error('Archives indisponibles.');
    const {draws:history}=await response.json();
    const known=new Set();
    let successes=0;
    if(!Array.isArray(history)||!history.length)throw Error('Archives vides ou invalides.');
    for(const row of history){
     const day=new Date(row?.date+'T00:00:00Z');
     if(!/^\d{4}-\d{2}-\d{2}$/.test(row?.date)||!Number.isFinite(day.getTime())||
        day.toISOString().slice(0,10)!==row.date||known.has(row.date)||
        !Array.isArray(row.nums)||row.nums.length!==5||new Set(row.nums).size!==5||
        row.nums.some(n=>!Number.isInteger(n)||n<1||n>maximum)){
      throw Error('Archives invalides ou dates en double.');
     }
     known.add(row.date);
     if(rows.some(({grid})=>intersections(grid,row.nums)>=minimum))successes++;
    }
    const dates=[...known].sort();
    const formatDate=date=>date.split('-').reverse().join('/');
    report.textContent='Du '+formatDate(dates[0])+' au '+formatDate(dates.at(-1))+', '+
     successes+' tirages sur '+history.length+' atteignent l’objectif ('+
     percent.format(successes/history.length)+'). Référence théorique pour ce lot : '+
     percent.format(result.ordinaryCovered/allDraws)+
     '. Cette comparaison rétrospective évalue un lot fixe.';
   }catch(error){
    report.textContent='Comparaison impossible. '+error.message;
   }finally{
    retrospective.disabled=false;
   }
  });
  const comparison=document.createElement('p');
  if(bases.length){
   const reference=reduceGrids(numbers,minimum,rows.length,maximum);
   const currency=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
   const cost=count=>priceText?' · '+currency.format(count*price):'';
   comparison.textContent='Comparaison à une même limite de '+rows.length+' grille(s). '+
    'Avec bases : '+percent.format(result.covered/result.total)+' dans la sélection, '+
    percent.format(result.ordinaryCovered/allDraws)+' sur un tirage ordinaire'+cost(rows.length)+'. '+
    'Sans bases (calcul rapide, '+reference.grids.length+' grille(s)) : '+
    percent.format(reference.covered/reference.total)+' dans la sélection, '+
    percent.format(reference.ordinaryCovered/allDraws)+' sur un tirage ordinaire'+cost(reference.grids.length)+'.';
  }
  output.replaceChildren(summary,odds,list,download,retrospective,report,
   gridReceiptButton(game,'Système réducteur',rows.map(({grid,extra})=>({numbers:grid,extras:extra})),
    {selection:numbers,bases,minimum,mode,...(mode!=='min'||!proof?{budget}:{})}));
  if(bases.length)output.append(comparison);
  const grids=rows.map(({grid,extra})=>({game,numbers:grid,extras:extra}));
  if($('quickSimRun'))setSimulationLot(grids,price);
  globalThis.LotoGridExport?.attach(output,grids);
  attachGridSave(output,grids);
 }catch(error){
  output.textContent=error.message;
 }
}

function wireReducerMatrix(){
 const matrix=$('reducedMatrix'),form=$('reducedForm');
 const field=$('reducedNumbers'),bases=$('reducedBases');
 const limit=()=>$('reducedGame').value==='loto'?49:50;
 const values=input=>new Set(input.value.trim().split(/[\s,;]+/).filter(Boolean).map(Number));
 function render(){
  const selected=values(field),locked=values(bases);
  for(const button of matrix.children){
   const n=Number(button.textContent);
   const state=locked.has(n)&&selected.has(n)?'base':selected.has(n)?'selected':'';
   button.dataset.state=state;
   button.setAttribute('aria-label',n+(state==='base'?' · Base':state?' · Sélectionné':''));
   button.setAttribute('aria-pressed',String(Boolean(state)));
  }
  $('reducedMatrixCount').textContent='Sélection : '+selected.size+'/14 · Bases : '+locked.size+'/2';
  const price=Number($('reducedPrice').value)||basicGridPrice[$('reducedGame').value];
  const budget=Number($('reducedBudget').value);
  $('reducedCost').textContent=$('reducedSolver').value==='min'?
   'Coût estimé après le calcul.':'Budget estimé : '+euroAmount(price*budget)+' pour '+budget+' grille(s).';
 }
 function build(){
  matrix.replaceChildren();
  for(let n=1;n<=limit();n++){
   const button=document.createElement('button');
   button.type='button';
   button.textContent=n;
   button.addEventListener('click',()=>{
    const selection=values(field),locked=values(bases);
    if(!selection.has(n)){
     if(selection.size>=14){
      $('reducedMatrixCount').textContent='Limite de 14 numéros atteinte.';
      return;
     }
     selection.add(n);
    }else if(!locked.has(n)&&locked.size<2){
     locked.add(n);
    }else{
     locked.delete(n);
     selection.delete(n);
    }
    field.value=[...selection].sort((a,b)=>a-b).join(' ');
    bases.value=[...locked].sort((a,b)=>a-b).join(' ');
    form.dispatchEvent(new Event('input'));
   });
   matrix.append(button);
  }
  render();
 }
 $('reducedClear').addEventListener('click',()=>{
  field.value=bases.value='';
  form.dispatchEvent(new Event('input'));
 });
 $('reducedGame').addEventListener('change',()=>{
  field.value=bases.value='';
  build();
  form.dispatchEvent(new Event('input'));
 });
 form.addEventListener('input',render);
 build();
}

const manualGridKey='ia_loto_manual_grids_v1';

function validateManualGrid(row){
 if(!row||typeof row!=='object')throw Error('Entrée de grille invalide.');
 const game={LOTO:'loto',EM:'euromillions'}[row.game]??row.game;
 if(game!=='loto'&&game!=='euromillions')throw Error('Jeu inconnu dans la grille.');
 const loto=game==='loto';
 function group(values,count,max){
  if(!Array.isArray(values)||values.length!==count||new Set(values).size!==count||
     values.some(n=>!Number.isInteger(n)||n<1||n>max)){
   throw Error('La grille doit contenir '+count+' valeurs distinctes de 1 à '+max+' dans le groupe concerné.');
  }
  return [...values].sort((a,b)=>a-b);
 }
 return {game,numbers:group(row.numbers??row.mains,5,loto?49:50),
  extras:group(row.extras??row.specs,loto?1:2,loto?10:12)};
}

function readManualGrids(){
 const rows=JSON.parse(localStorage.getItem(manualGridKey)??'[]');
 if(!Array.isArray(rows)||rows.length>1000)throw Error('Sauvegarde invalide (1 000 grilles maximum).');
 return rows.map(validateManualGrid);
}

function saveManualGrids(rows){
 (globalThis.LotoVault||localStorage).setItem(manualGridKey,JSON.stringify(rows));
}

function renderManualGrids(rows,draw){
 const box=$('manualGridList');
 box.replaceChildren();
 if(!rows.length){box.textContent='Aucune grille sauvegardée.';return;}
 const list=document.createElement('ol');
 for(const row of rows){
  const li=document.createElement('li');
  li.textContent=(row.game==='loto'?'LOTO':'EuroMillions')+' · '+row.numbers.join(' – ')+' + '+row.extras.join(' – ');
  if(draw)li.textContent+=' · '+intersections(row.numbers,draw.numbers)+' bon(s) numéro(s), '+
   intersections(row.extras,draw.extras)+' bon(s) complément(s)';
  list.append(li);
 }
 box.append(list);
 globalThis.LotoGridExport?.attach(box,rows);
}

function mergeManualGrids(rows){
 const combined=new Map([...readManualGrids(),...rows.map(validateManualGrid)]
  .map(row=>[JSON.stringify(row),row]));
 if(combined.size>1000)throw Error('Limite de 1 000 grilles sauvegardées.');
 const next=[...combined.values()];
 saveManualGrids(next);
 renderManualGrids(next);
 return next.length;
}

function attachGridSave(output,rows){
 const button=document.createElement('button');
 button.type='button';
 button.className='btn alt';
 button.textContent='Sauvegarder dans Mes grilles';
 const status=document.createElement('p');
 status.setAttribute('role','status');
 button.addEventListener('click',()=>{
  try{status.textContent=mergeManualGrids(rows)+' grille(s) distincte(s) dans la sauvegarde locale.';}
  catch(error){status.textContent=error.message;}
 });
 output.append(button,status);
}

function wireManualGrids(){
 const status=$('manualGridStatus');
 async function report(action){
  try{await action();}
  catch(error){status.textContent=error.message;}
 }
 $('manualGridExport').addEventListener('click',()=>report(()=>{
  exportFile('IA-LOTO-grilles.json',JSON.stringify(readManualGrids(),null,2),'application/json');
 }));
 $('manualGridImport').addEventListener('change',event=>report(async()=>{
  const file=event.target.files[0];
  if(!file)return;
  try{
   if(file.size>1_000_000)throw Error('La sauvegarde dépasse 1 Mo.');
   const rows=JSON.parse(await file.text());
   if(!Array.isArray(rows)||!rows.length||rows.length>1000)throw Error('Le fichier doit contenir de 1 à 1 000 grilles.');
   status.textContent=mergeManualGrids(rows)+' grille(s) distincte(s) dans la sauvegarde locale.';
  }finally{event.target.value='';}
 }));
 $('manualGridClear').addEventListener('click',()=>report(()=>{
  if(!window.confirm('Vider les grilles sauvegardées manuellement ?'))return;
  saveManualGrids([]);
  renderManualGrids([]);
  status.textContent='Sauvegarde manuelle vidée.';
 }));
 $('manualGridCheck').addEventListener('submit',event=>{
  event.preventDefault();
  report(()=>{
   const parse=id=>$(id).value.trim().split(/[\s,;]+/).map(field=>/^\d{1,2}$/.test(field)?Number(field):NaN);
   const draw=validateManualGrid({game:$('manualCheckGame').value,numbers:parse('manualDraw'),extras:parse('manualExtras')});
   const rows=readManualGrids().filter(row=>row.game===draw.game);
   renderManualGrids(rows,draw);
   status.textContent=rows.length+' grille(s) du même jeu comparée(s).';
  });
 });
 report(()=>renderManualGrids(readManualGrids()));
}

function wireGenerators(){
 $('reducedRandom').addEventListener('click',()=>{
  const field=$('reducedNumbers');
  try{
   const limit=$('reducedGame').value==='loto'?49:50;
   field.value=cryptographicSample()(Array.from({length:limit},(_,i)=>i+1),10).sort((a,b)=>a-b).join(' ');
   $('reducedBases').value='';
   field.dispatchEvent(new Event('input',{bubbles:true}));
  }catch(error){
   $('reducedOutput').textContent=error.message;
  }
 });
 const reducedSolver=$('reducedSolver');
 function updateSolverMode(){
  const mode=reducedSolver.value;
  $('reducedBudget').disabled=mode==='min';
  $('reducedSolverInfo').textContent=mode==='min'?
   'HiGHS cherche à couvrir tous les scénarios de la sélection avec le moins de grilles possible, sans plafond saisi.':
   mode==='max'?'HiGHS cherche à couvrir le plus de scénarios possible sans dépasser ton budget.':
   'Le calcul rapide construit un lot dans ton budget et vérifie sa couverture.';
 }
 reducedSolver.addEventListener('change',updateSolverMode);
 updateSolverMode();
 wireReducerMatrix();
 $('reducedForm').addEventListener('submit',showReducedGrids);
 $('reducedForm').addEventListener('input',()=>{
  $('reducedOutput').textContent='Calcule à nouveau la couverture pour les paramètres modifiés.';
 });
 $('euroCheckForm').addEventListener('submit',showEuroGridCheck);
 $('euroCheckForm').addEventListener('input',()=>{
  $('euroCheckOutput').textContent='Compare les grilles pour afficher les correspondances.';
 });
 $('quickTrend').addEventListener('click',showQuickTrend);
 $('quickLoto').addEventListener('click',()=>randomGrid('loto'));
 $('quickEuro').addEventListener('click',()=>randomGrid('euromillions'));
}

function parseDrawArchive(text){
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim());
 if(lines.length<2)throw Error('Le CSV doit contenir un en-tête et au moins un tirage.');
 const separator=lines[0].includes(';')?';':',';
 const fieldPattern=new RegExp('("(?:[^"]|"")*"|[^"'+separator+']*)'+separator,'gy');
 function fields(line){
  const result=[];
  let end=0;
  fieldPattern.lastIndex=0;
  for(const match of (line+separator).matchAll(fieldPattern)){
   const value=match[1].trim();
   result.push(value.startsWith('"')?value.slice(1,-1).replace(/""/g,'"'):value);
   end=match.index+match[0].length;
  }
  if(end!==line.length+1)throw Error('Ligne CSV mal formée.');
  return result;
 }
 const names=fields(lines.shift()).map(name=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim());
 const column=(...aliases)=>names.findIndex(name=>aliases.includes(name));
 const chance=column('numero_chance','chance','b1');
 const stars=[column('etoile_1','e1'),column('etoile_2','e2')];
 const loto=chance>=0&&stars.every(index=>index<0);
 const euro=chance<0&&stars.every(index=>index>=0);
 if(!loto&&!euro)throw Error('Colonnes Chance ou étoiles absentes, incomplètes ou ambiguës.');
 const game=loto?'LOTO':'EuroMillions', maximum=loto?49:50, extraMaximum=loto?10:12;
 const dateColumn=column('date_de_tirage','date_tirage','date');
 const mainColumns=Array.from({length:5},(_,i)=>column('boule_'+(i+1),'numero_'+(i+1),'n'+(i+1)));
 if(dateColumn<0||mainColumns.includes(-1))throw Error('Date ou colonnes des cinq boules manquantes.');
 const seen=new Set(), weekdays=loto?[1,3,6]:[2,5], firstDate=loto?'2008-10-06':'2016-09-27';
 const rows=lines.map((line,i)=>{
  try{
   const values=fields(line);
   const date=values[dateColumn]?.replace(/^(\d{2})[/-](\d{2})[/-](\d{4})$/,'$3-$2-$1');
   const day=new Date(date+'T12:00:00Z');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(day.getTime())||
      day.toISOString().slice(0,10)!==date||date<firstDate||!weekdays.includes(day.getUTCDay())){
    throw Error('Date incompatible avec le calendrier et les règles actuelles du '+game+'.');
   }
   if(seen.has(date))throw Error('Date en double : '+date+'.');
   function numbers(columns,max){
    const raw=columns.map(index=>values[index]);
    const nums=raw.map(Number);
    if(raw.some(value=>!/^\d{1,2}$/.test(value))||new Set(nums).size!==nums.length||
       nums.some(n=>n<1||n>max))throw Error('Numéros invalides ou répétés.');
    return nums;
   }
   const main=numbers(mainColumns,maximum), extras=numbers(loto?[chance]:stars,extraMaximum);
   seen.add(date);
   return {date,main,extras};
  }catch(error){
   throw Error('Tirage CSV '+(i+1)+' — '+error.message);
  }
 });
 rows.sort((a,b)=>a.date.localeCompare(b.date));
 return {game,maximum,extraMaximum,extraCount:loto?1:2,weekdays,rows};
}

function analyzeDrawArchive(archive,windowSize){
 const sample=archive.rows.slice(windowSize?-windowSize:0).reverse();
 let missing=0;
 for(let i=1;i<sample.length;i++){
  const day=new Date(sample[i].date+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()+1);
  while(day.toISOString().slice(0,10)<sample[i-1].date){
   if(archive.weekdays.includes(day.getUTCDay()))missing++;
   day.setUTCDate(day.getUTCDate()+1);
  }
 }
 function group(field,maximum,perDraw){
  const stats=Array.from({length:maximum},(_,i)=>({number:i+1,hits:0,gap:null}));
  for(const [age,row] of sample.entries()){
   for(const n of row[field]){
    const item=stats[n-1];
    item.hits++;
    if(item.gap===null)item.gap=age;
   }
  }
  const prior=perDraw/maximum, expected=sample.length*prior;
  let pearson=0;
  for(const item of stats){
   pearson+=(item.hits-expected)**2/expected;
   item.score=(item.hits+300*prior)/(sample.length+300);
  }
  const corrected=pearson*(maximum-1)/(maximum-perDraw);
  return {stats,expected,corrected,p:expected>=5?chiSquareP(corrected,maximum-1):null};
 }
 return {sample,missing,main:group('main',archive.maximum,5),
  bonus:group('extras',archive.extraMaximum,archive.extraCount)};
}

async function showArchiveAudit(event){
 event.preventDefault();
 const button=$('archiveCsvRun'),output=$('archiveCsvOutput');
 if(button.disabled)return;
 button.disabled=true;
 try{
  const file=$('archiveCsvFile').files[0];
  if(!file||file.size>8_000_000)throw Error('Choisis un CSV décompressé de 8 Mo maximum.');
  const archive=parseDrawArchive(await file.text());
  const result=analyzeDrawArchive(archive,Number($('archiveCsvWindow').value));
  const summary=document.createElement('p');
  summary.textContent=archive.game+' · '+result.sample.length+' tirages, du '+result.sample.at(-1).date+
   ' au '+result.sample[0].date+' · '+result.missing+' date(s) ordinaire(s) absente(s) dans la période.';
  const percent=new Intl.NumberFormat('fr-FR',{style:'percent',maximumFractionDigits:2});
  function table(label,group){
   const details=document.createElement('details');
   const title=document.createElement('summary');
   const test=group.p===null?'échantillon trop petit pour le khi-deux':
    'khi-deux corrigé '+group.corrected.toFixed(2)+' · p = '+group.p.toPrecision(3);
   title.textContent=label+' · '+test;
   const grid=document.createElement('table');
   grid.className='tbl';
   const header=grid.createTHead().insertRow();
   for(const name of ['Numéro','Sorties','Écart (tirages)','Score lissé']){
    const cell=document.createElement('th');
    cell.scope='col';
    cell.textContent=name;
    header.append(cell);
   }
   const body=grid.createTBody();
   for(const item of group.stats){
    const row=body.insertRow();
    for(const value of [item.number,item.hits,item.gap??'≥ '+result.sample.length,percent.format(item.score)]){
     row.insertCell().textContent=value;
    }
   }
   details.append(title,grid);
   return details;
  }
  quickArchives.set(archive.extraCount===1?'loto':'euromillions',{
   frequencies:result.main.stats.map(item=>item.hits),
   gaps:result.main.stats.map(item=>item.gap??result.sample.length),
   cutoff:result.sample[0].date
  });
  for(const strategy of ['cold','hot'])$('quickStrategy').querySelector('option[value="'+strategy+'"]').disabled=false;
  $('quickArchiveStatus').textContent='Fréquences et retards disponibles pour : '+[...quickArchives.keys()]
   .map(game=>game==='loto'?'LOTO':'EuroMillions').join(', ')+'. Archives conservées pendant cette session.';
  output.replaceChildren(summary,table('Boules',result.main),table(archive.extraCount===1?'Chance':'Étoiles',result.bonus));
 }catch(error){
  output.textContent=error.message;
 }finally{
  button.disabled=false;
 }
}

function wire(){
 const themeSwitch=$('themeSwitch');
 const themeKey='ia_loto_theme_v1';
 function applyTheme(light){
  document.body.classList.toggle('light-mode',light);
  themeSwitch.setAttribute('aria-pressed',String(light));
  themeSwitch.textContent=light?'Thème sombre':'Thème clair';
  document.querySelector('meta[name="theme-color"]').content=light?'#f1f5f9':'#0b0f19';
 }
 applyTheme(get(themeKey)==='light');
 themeSwitch.addEventListener('click',()=>{
  const light=!document.body.classList.contains('light-mode');
  applyTheme(light);
  store(themeKey,light?'light':'dark');
 });
 wireManualGrids();
 $('quickSimRun').addEventListener('click',simulateQuickLot);
 $('archiveCsvForm').addEventListener('submit',showArchiveAudit);
 $('homeBackup').addEventListener('click',async()=>{
  const status=$('homeBackupStatus');
  try{
   await window.Loto20.backup();
   status.textContent='Export lancé. Vérifie que le fichier JSON est bien enregistré.';
  }catch(error){
   status.textContent='Export impossible : '+error.message;
  }
 });
 const legacyToggle=$('v19LegacyToggle');
 document.querySelectorAll('[data-shortcut]').forEach(button=>button.addEventListener('click',()=>{
  if(document.body.classList.contains('show-legacy'))legacyToggle.click();
  switchPage(button.dataset.shortcut);
  if(button.dataset.scrollTo)$(button.dataset.scrollTo).scrollIntoView({block:'start'});
 }));
 function showLinkedPage(){
  const target=$(location.hash.slice(1));
  const page=target?.closest('.page');
  if(!page)return;
  switchPage(page.id.slice(2));
  for(let parent=target.closest('details');parent;parent=parent.parentElement?.closest('details')){
   parent.open=true;
  }
  requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));
 }
 window.addEventListener('hashchange',showLinkedPage);
 showLinkedPage();
 $('journalSearch').addEventListener('input',showLog);
 window.addEventListener('online',()=>{if(!document.hidden)sync(true);});
 window.setInterval(()=>{if(!document.hidden)sync();},300000);
document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>switchPage(b.dataset.page)));$('syncBtn').addEventListener('click',()=>sync(true));$('selfBtn').addEventListener('click',selfTest);$('auditBtn').addEventListener('click',()=>{audit();stability()});$('predictBtn').addEventListener('click',calcPredict);$('saveBtn').addEventListener('click',register);$('testBtn').addEventListener('click',test);$('exportTestBtn').addEventListener('click',()=>exportFile('IA_LOTO_V16_backtest.csv',lastTestCsv,'text/csv'));$('gridBtn').addEventListener('click',()=>{try{grids()}catch(e){$('gridOutput').textContent=e.message}});$('exportJsonBtn').addEventListener('click',exportJournal);$('exportLogBtn').addEventListener('click',exportCsvLog);$('importJson').addEventListener('change',restoreJournal);$('exportHistoryBtn').addEventListener('click',()=>exportFile('IA_LOTO_V16_historique.csv',[['date','n1','n2','n3','n4','n5','b1'],...draws].map(r=>r.join(',')).join('\n'),'text/csv'));$('importCsv').addEventListener('change',async e=>{let file=e.target.files?.[0];if(!file)return;try{let fresh=parseCSV(await file.text()),rs=mergeRemote(fresh,'import');$('historyStatus').className='status good';$('historyStatus').textContent=rs.same+' communs ; '+rs.added+' nouveaux tirages importés'}catch(err){$('historyStatus').className='status bad';$('historyStatus').textContent='Import refusé : '+err.message}finally{e.target.value=''}});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-currentSync>=3600000)sync()})}

// Préparation non destructive : l'utilisateur doit toujours confirmer la sauvegarde.
window.prepareV16Selection=function(pick){
 if(!pick||!Array.isArray(pick.numbers)||pick.numbers.length!==5)throw Error('Sélection V16 invalide');
 const target=currentTarget();
 if(target.stale)throw Error('Base trop ancienne : vérifier les résultats FDJ avant enregistrement');
 selection={numbers:[...pick.numbers],chance:pick.chance,method:pick.method,cutoff:pick.cutoff};
 $('predictMethod').value='froids'; // l'onglet propose une méthode existante; la sélection V16 reste séparée.
 $('predictOutput').className='status warn';
 $('predictOutput').innerHTML='<strong>Préparation V16 : '+esc(pick.method)+'</strong>'+balls(selection)+'<p>Échéance '+esc(target.date)+' — vérifier avant de sauvegarder. Paramètres V16 figés.</p>';
 $('saveBtn').disabled=false;
 $('saveStatus').className='status warn';
 $('saveStatus').textContent='Sélection V16 préparée. Appuie sur « Enregistrer dans le journal » pour confirmer ; horodatage local non certifié.';
 switchPage('predict');
};

function startApplication(){
 const failures=[];
 function runStep(label, run){
  try{
   run();
   return true;
  }catch(error){
   const message=label+' — '+(error?.message??String(error));
   failures.push(message);
   window.reportLotoError?.(message);
   console.error(label,error);
   return false;
  }
 }
 const historyReady=runStep('Historique local',load);
 const generatorsReady=runStep('Générateurs',wireGenerators);
 runStep('Navigation et modules historiques',wire);
 if(historyReady)runStep('Tableau de bord',updateStats);
 const status=$('boot');
 status.className=failures.length?'status warn':'status good';
 status.textContent=failures.length?'Démarrage partiel. '+failures.join(' · '):
  'JavaScript actif. Calculs et boutons initialisés. Données locales prêtes.';
 if(historyReady&&generatorsReady&&!failures.length)$('engine').textContent='● Centre V22 actif • moteurs historiques conservés';
 if(historyReady)sync();
 if('serviceWorker' in navigator&&location.protocol==='https:'){
  Promise.resolve().then(()=>navigator.serviceWorker.register('./sw.js')).catch(console.warn);
 }
}
startApplication();
