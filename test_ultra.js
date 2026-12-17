'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const html=fs.readFileSync('index.html','utf8');
const source=html.split('<script>')[1].split('</script>')[0];
new vm.Script(source);

const parisClock=source.slice(source.indexOf('const parisFormatter='),source.indexOf('function exportFile'));
const journal=source.slice(source.indexOf('const manualGridKey='),source.indexOf('function readManualGrids'));
const {drawFreshness,expectedDraw,prepareJournalImport}=vm.runInNewContext(
 parisClock+journal+'\n({drawFreshness,expectedDraw,prepareJournalImport})'
);

assert.equal(expectedDraw('loto',new Date('2026-11-30T18:59:00Z')),'2026-11-28');
assert.equal(expectedDraw('loto',new Date('2026-11-30T19:00:00Z')),'2026-11-30');
assert.equal(drawFreshness('loto','2026-11-28',new Date('2026-11-30T20:00:00Z')),'Résultat en attente');
assert.equal(drawFreshness('loto','2026-11-28',new Date('2026-11-30T22:00:00Z')),'Archive en retard');
assert.equal(drawFreshness('euromillions',null),'Archive indisponible');
assert.match(drawFreshness('euromillions','2026-11-27',new Date('2026-11-30T22:00:00Z')),/^À jour/);

const manual={game:'loto',target:'2026-11-28',numbers:[15,24,32,41,49],extras:[3]};
const automatic={game:'euromillions',target:'2026-11-27',createdAt:'2026-11-27T09:00:00.000Z',
 method:'aléatoire uniforme',nums:[12,17,26,34,38],extras:[5,9]};
const backup={format:'ia-loto-journaux-v2',manual:[manual],automatic:[automatic]};
const restored=prepareJournalImport(backup,[],[]);
assert.deepEqual(JSON.parse(JSON.stringify(restored)),{manual:[manual],automatic:[automatic]});
assert.equal(prepareJournalImport(backup,restored.manual,restored.automatic).automatic.length,1);
assert.equal(prepareJournalImport([manual],restored.manual,[]).manual.length,1);
assert.throws(()=>prepareJournalImport({...backup,automatic:[{...automatic,extras:[5,5]}]},[manual],[automatic]),/distinctes/);
assert.throws(()=>prepareJournalImport({...backup,manual:[{...manual,target:'2026-02-31'}]},[],[]),/Date de tirage invalide/);
console.log('ULTRA : fraîcheur, compatibilité JSON, double restauration et validation des deux journaux vérifiées.');

const {groupTicketBalances}=vm.runInNewContext(source.slice(
 source.indexOf('function ticketBalance('),source.indexOf('function ticketGrid(')
)+'\n({groupTicketBalances})');
const groups=groupTicketBalances([
 {date:'2026-11-30',game:'loto',stake:4700,gains:{main:null}},
 {date:'2026-12-01',game:'euromillions',stake:3150,gains:{main:0}},
 {date:'2026-12-02',game:'loto',stake:1900,gains:{main:220,seven:400}},
 {date:'2026-12-02',game:'loto',stake:1900,gains:{main:730}},
 {date:'2026-12-02',game:'euromillions',stake:250,gains:{main:null}}
]);
assert.equal(groups.length,4);
assert.equal(groups[0].game,'euromillions');
assert.equal(groups[1].confirmed-groups[1].stake,-2450);
assert.equal(groups[1].tickets.length,2);
assert.equal(groups[2].pending,0);
assert.equal(groups[2].confirmed-groups[2].stake,-3150);
assert.equal(groups[3].pending,1);

const dashboard=vm.runInNewContext(parisClock+source.slice(
 source.indexOf('function ticketBalance('),source.indexOf('function ticketGrid(')
)+'\n({ticketTotals,ticketDateRange,normalizeTicketReference})');
const period=dashboard.ticketTotals([
 {stake:7000,gains:{total:1860,main:1200}},
 {stake:3150,gains:{total:0,main:null}},
 {stake:3800,gains:{main:950,seven:400}},
 {stake:250,gains:{main:null,code:0}}
]);
assert.equal(period.stake,14200);
assert.equal(period.confirmed,3210);
assert.equal(period.settledNet,-10740);
assert.equal(period.pending,1);
assert.deepEqual([...dashboard.ticketDateRange('week','','',new Date('2026-12-03T08:00:00Z'))],['2026-11-30','2026-12-03']);
assert.deepEqual([...dashboard.ticketDateRange('month','','',new Date('2026-12-03T08:00:00Z'))],['2026-12-01','2026-12-03']);
assert.equal(dashboard.normalizeTicketReference('  abc 123 '),'ABC123');

const ticketImport=vm.runInNewContext(journal+source.slice(
 source.indexOf('function ticketBalance('),source.indexOf('function ticketGrid(')
)+'\n({prepareTicketImport,restoreTicketBackup,prepareJournalImport,ticketTotals})');
const input={game:'loto',date:'2026-12-02',time:'17:12',stake:1900,gain:0};
const batch=tickets=>({format:'ia-loto-bilans-v1',tickets});
const distinct=ticketImport.prepareTicketImport(batch([input,{...input,stake:1300}]),[]);
assert.equal(distinct.length,2);
assert.equal(ticketImport.prepareTicketImport(batch([input]),distinct).length,2);
const corrected=ticketImport.prepareTicketImport(batch([{...input,gain:730}]),distinct,()=> 'replace');
assert.equal(corrected.length,2);
assert.equal(corrected[0].gains.total,730);
const both=ticketImport.prepareTicketImport(batch([input]),corrected,()=> 'add');
assert.equal(new Set(both.map(row=>row.id)).size,3);
const restoredBackup=ticketImport.prepareJournalImport(
 {format:'ia-loto-journaux-v3',manual:[manual],automatic:[automatic],tickets:corrected},[],[],[]
);
assert.equal(restoredBackup.tickets.length,2);
assert.equal(ticketImport.ticketTotals(restoredBackup.tickets).settledNet,-2470);
assert.throws(()=>ticketImport.restoreTicketBackup([{...corrected[0],stake:-1}],[]),/invalide/);
assert.throws(()=>ticketImport.restoreTicketBackup(corrected,distinct),/conflit/);
console.log('ULTRA : collisions à la même minute, correction des gains et sauvegarde des tickets vérifiées.');

const gridMetrics=vm.runInNewContext(
 source.slice(source.indexOf('function popcount32'),source.indexOf('function maskGrids'))+
 source.slice(source.indexOf('function gridMetrics'),source.indexOf('function renderBalls'))+'\ngridMetrics'
);
assert.equal(gridMetrics([1,9,25,33,41],49).antiShare,32); // LOTO diagonal
assert.equal(gridMetrics([16,22,28,34,40],50).antiShare,11); // EuroMillions diagonal and progression
assert.equal(gridMetrics([33,36,39,43,47],49).antiShare,83); // High sum with 3 and 7 endings
assert.equal(gridMetrics([1,2,3,4,5],50).antiShare,0); // Several overlapping patterns
console.log('ULTRA : score anti-partage vérifié pour les deux jeux.');

const simulationSource=fs.readFileSync('lot-simulation.js','utf8');
function encodeChoices(choices,firstBound){
 return choices.reduceRight((word,choice,i)=>word*(firstBound+i)+choice,0);
}
function scriptedSimulation(words){
 return vm.runInNewContext(simulationSource+'\nLotoSimulation',{
  crypto:{getRandomValues(buffer){
   for(let i=0;i<buffer.length;i++)buffer[i]=words[i%words.length];
   return buffer;
  }}
 });
}
const engine=scriptedSimulation([0xffffffff,encodeChoices([0,1,2,3,4],45),0,encodeChoices([5,6,7,8,9],45),1]);
const rankPayout=new Float64Array(18);
rankPayout[5*3+1]=0;
rankPayout[1]=220;
engine.run({
 loto:true,masks:{low:Uint32Array.of(31,992),high:Uint32Array.of(0,0),bonus:Uint32Array.of(1,1)},
 stake:440,trials:2,rankPayout,withPayouts:true
}).then(result=>{
 assert.equal(result.atLeastThree,2);
 assert.equal(result.paid,2);
 assert.equal(result.jackpots,1);
 assert.equal(result.distribution.get(0),1);
 assert.equal(result.distribution.get(220),1);
 assert.equal(result.returned,220);
 assert.equal(result.recovered,0);
 console.log('ULTRA : simulation du lot, jackpot et distribution des gains vérifiés.');
}).catch(error=>{console.error(error);process.exitCode=1;});

// Repeated choices in Floyd's algorithm resolve to unused upper indices in both pools.
scriptedSimulation([0,0]).run({
 loto:false,masks:{low:Uint32Array.of(1),high:Uint32Array.of(0x3c000),bonus:Uint32Array.of(0x801)},
 stake:250,trials:1,rankPayout:Float64Array.from({length:18},(_,rank)=>rank===17?500:0),withPayouts:true
}).then(result=>{
 assert.equal(result.jackpots,1);
 assert.equal(result.distribution.get(500),1);
 assert.equal(result.profitable,1);
}).catch(error=>{console.error(error);process.exitCode=1;});

const chooseSource=source.slice(source.indexOf('function combinationsCount'),source.indexOf('function maskGrids'));
const reduceSource=source.slice(source.indexOf('function reduceGrids'),source.indexOf('function reducerBudget'));
const reduce=vm.runInNewContext(chooseSource+reduceSource+'\nreduceGrids');
const allMasks=(n,k)=>Array.from({length:2**n},(_,mask)=>mask).filter(mask=>mask.toString(2).replaceAll('0','').length===k);
const toMask=grid=>grid.reduce((mask,n)=>mask|(1<<(n-1)),0);
const ordinaryDraws=allMasks(11,5);
const available=allMasks(8,5).filter(mask=>mask&1);
const countCovered=(a,b)=>ordinaryDraws.filter(draw=>[a,b].some(grid=>
 (grid&draw).toString(2).replaceAll('0','').length>=3)).length;
let optimum=0;
for(const a of available)for(const b of available)optimum=Math.max(optimum,countCovered(a,b));
const ordinary=reduce([1,2,3,4,5,6,7,8],3,2,11,[1],false,true);
assert(ordinary.optimalCoverage);
assert.equal(ordinary.ordinaryCovered,optimum);
assert.equal(countCovered(...ordinary.grids.map(toMask)),optimum);
console.log('ULTRA : optimum du tirage ordinaire vérifié par énumération indépendante.');

const matchesThree=new Map(available.map(mask=>[mask,ordinaryDraws.map(draw=>
 (mask&draw).toString(2).replaceAll('0','').length>=3)]));
let bestThree=0;
for(let a=0;a<available.length;a++){
 for(let b=a+1;b<available.length;b++){
  for(let c=b+1;c<available.length;c++){
   const [first,second,third]=[a,b,c].map(i=>matchesThree.get(available[i]));
   const count=first.reduce((sum,value,i)=>sum+Number(value||second[i]||third[i]),0);
   bestThree=Math.max(bestThree,count);
  }
 }
}
const triple=reduce([1,2,3,4,5,6,7,8],3,3,11,[1],false,true);
assert(triple.optimalCoverage);
assert.equal(triple.ordinaryCovered,bestThree);
assert.equal(triple.grids.length,3);

const exactRiskCode=source.slice(source.indexOf('function jointHitProfiles'),source.indexOf('function payoutVector'));
const {jointHitProfiles,exactLotRisk}=vm.runInNewContext(chooseSource+exactRiskCode+'\n({jointHitProfiles,exactLotRisk})');
const sets=[[1,2,3,4,5],[1,2,3,6,7],[1,4,5,7,8]];
const expectedProfiles=new Map();
for(const draw of allMasks(8,5)){
 const key=sets.map(group=>(draw&toMask(group)).toString(2).replaceAll('0','').length).join(',');
 expectedProfiles.set(key,(expectedProfiles.get(key)??0)+1);
}
assert.deepEqual(new Map(jointHitProfiles(sets,8,5).map(({hits,ways})=>[hits.join(','),ways])),expectedProfiles);
const testPayouts=new Float64Array(18);
testPayouts[5*3]=900;
const exactRisk=exactLotRisk(sets.map((numbers,i)=>({game:'loto',numbers,extras:[i+1]})),testPayouts,660);
assert.equal(exactRisk.refund,27/19068840);
assert.equal(exactRisk.zero,1-27/19068840);
console.log('ULTRA : optimum de trois grilles et risque conjoint exact vérifiés indépendamment.');

function exhaustiveFour(draws,threshold){
 const coverage=available.map(grid=>draws.reduce((mask,draw,i)=>
  (grid&draw).toString(2).replaceAll('0','').length>=threshold?mask|(1n<<BigInt(i)):mask,0n));
 let best=0;
 for(let a=0;a<coverage.length;a++){
  for(let b=a+1;b<coverage.length;b++){
   const pair=coverage[a]|coverage[b];
   for(let c=b+1;c<coverage.length;c++){
    const tripleMask=pair|coverage[c];
    for(let d=c+1;d<coverage.length;d++){
     const count=(tripleMask|coverage[d]).toString(2).replaceAll('0','').length;
     if(count>best)best=count;
    }
   }
  }
 }
 return best;
}
for(const ordinaryObjective of [false,true]){
 const draws=ordinaryObjective?ordinaryDraws:allMasks(8,5);
 const quad=reduce([1,2,3,4,5,6,7,8],4,4,11,[1],false,ordinaryObjective);
 assert(quad.optimalCoverage);
 assert.equal(quad.objectiveCovered,exhaustiveFour(draws,4));
}
const fiveSets=[...sets,[2,4,5,6,8],[3,4,5,6,7]];
const profilesFive=new Map();
for(const draw of allMasks(8,5)){
 const key=fiveSets.map(group=>(draw&toMask(group)).toString(2).replaceAll('0','').length).join(',');
 profilesFive.set(key,(profilesFive.get(key)??0)+1);
}
assert.deepEqual(new Map(jointHitProfiles(fiveSets,8,5).map(({hits,ways})=>[hits.join(','),ways])),profilesFive);
testPayouts[5*3]=1500;
const fiveRisk=exactLotRisk(fiveSets.map((numbers,i)=>({game:'euromillions',numbers,extras:[i+1,i+5]})),testPayouts,1250);
assert.equal(fiveRisk.refund,5*45/139838160);
assert.equal(fiveRisk.zero,(139838160-5*45)/139838160);
console.log('ULTRA : optimum de quatre grilles et risque exact de cinq grilles vérifiés.');

const jackpotCode=source.slice(source.indexOf('const jackpotDenominator'),source.indexOf('let activeGame='));
const jackpotSummary=vm.runInNewContext(chooseSource+jackpotCode+'\njackpotSummary');
const ticketGrids=Array.from({length:5},(_,i)=>({numbers:[1,2,3,4,5],extras:[i+1]}));
const simplifySpaces=text=>text.replace(/[\u00a0\u202f]/g,' ');
assert.match(simplifySpaces(jackpotSummary('loto',[...ticketGrids,{numbers:[5,4,3,2,1],extras:[1]}])),
 /1 chance sur 3 813 768.*5 combinaisons complètes distinctes ÷ 19 068 840.*C\(49, 5\) × 10/);
const euroGrids=ticketGrids.map(({numbers,extras})=>({numbers,extras:[...extras,6]}));
assert.match(simplifySpaces(jackpotSummary('euromillions',[...euroGrids,{numbers:[1,2,3,4,5],extras:[6,1]}])),
 /1 chance sur 27 967 632.*5 combinaisons complètes distinctes ÷ 139 838 160.*C\(50, 5\) × C\(12, 2\)/);
const nineGrids=Array.from({length:9},(_,i)=>({numbers:[1,2,3,4,5],extras:[i+1,12]}));
assert.match(jackpotSummary('euromillions',nineGrids),/Environ 1 chance/);
console.log('ULTRA : formule du jackpot et décompte des combinaisons distinctes vérifiés.');

const gainSource=source.slice(source.indexOf('function euroGridPayout'),source.indexOf('function wireTickets'));
const assessment=vm.runInNewContext(gainSource+'\neuroTicketAssessment',{
 intersections:(a,b)=>a.filter(number=>b.includes(number)).length
});
const drawDecember={nums:[2,10,16,36,50],extras:[9,10]};
const reportDecember={main:new Map([['2:0',420]]),star:new Map([['0:1',240]])};
const confirmedGrid={numbers:[3,8,10,26,36],extras:[1,7]};
const optionGrid={numbers:[12,21,29,31,32],extras:[3,10]};
const ticketDecember={game:'euromillions',stake:700,grids:[confirmedGrid,optionGrid],gains:{main:null,star:null,code:null}};
let payout=assessment(ticketDecember,drawDecember,reportDecember);
assert.equal(payout.main,420);
assert.equal(payout.star,240);
assert.equal(payout.total,null);
assert.equal(assessment({...ticketDecember,gains:{...ticketDecember.gains,code:0}},drawDecember,reportDecember).total,660);
assert.equal(assessment({...ticketDecember,gains:{...ticketDecember.gains,total:900}},drawDecember,reportDecember).total,900);
assert.equal(assessment({...ticketDecember,stake:1050,gains:{...ticketDecember.gains,code:0}},drawDecember,reportDecember).total,null);
console.log('ULTRA : gains EuroMillions, Étoile+, total FDJ prioritaire et ticket incomplet vérifiés.');

const protocolCode=source.slice(source.indexOf('const fixedProtocolKey='),source.indexOf('async function refreshFixedProtocol'));
const {fixedProtocolDates,fixedProtocolChance,fixedProtocolReport,matchedProtocolChance,matchedProtocolTail,coldProtocolNumbers}=vm.runInNewContext(chooseSource+protocolCode+
 '\n({fixedProtocolDates,fixedProtocolChance,fixedProtocolReport,matchedProtocolChance,matchedProtocolTail,coldProtocolNumbers})',{
 drawDays:{loto:[1,3,6],euromillions:[2,5]},jackpotDenominator:{loto:19068840,euromillions:139838160},
 intersections:(a,b)=>a.filter(number=>b.includes(number)).length
});
const scheduled=fixedProtocolDates('2026-12-08');
assert.equal(scheduled.length,30);
assert.equal(scheduled[1],'2026-12-11');
assert.equal(scheduled.at(-1),'2027-03-19');
const uniform=fixedProtocolChance();
assert(uniform>0.014&&uniform<0.015);
const lotoScheduled=fixedProtocolDates('2026-12-08','loto');
assert.equal(lotoScheduled.length,30);
assert.deepEqual(Array.from(lotoScheduled.slice(0,4)),['2026-12-09','2026-12-12','2026-12-14','2026-12-16']);
assert.equal(lotoScheduled.at(-1),'2027-02-15');
assert(fixedProtocolChance('loto')>uniform&&fixedProtocolChance('loto')<0.016);
for(const game of ['loto','euromillions']){
 const matched=matchedProtocolChance(game);
 assert(matched>fixedProtocolChance(game));
 assert.equal(matchedProtocolTail(30,0,matched),1);
 assert(Math.abs(matchedProtocolTail(30,1,matched)-(1-(1-matched)**30))<1e-12);
}
const coldHistory=new Map(Array.from({length:300},(_,i)=>[
 new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),{nums:[1,2,3,4,5]}
]));
coldHistory.set('2026-12-08',{nums:[6,7,8,9,10]});
assert.deepEqual(Array.from(coldProtocolNumbers(coldHistory,'2026-12-08',50)),
 Array.from({length:15},(_,i)=>i+6));
assert.equal(coldProtocolNumbers(new Map(),'2026-12-08',49),null);


const fixedRun={dates:scheduled,controls:scheduled.map(()=>('1'+'0'.repeat(999))),
 entries:{[scheduled[0]]:{grids:[{numbers:[1,2,3,4,5]}]},[scheduled[1]]:{grids:[{numbers:[6,7,8,9,10]}]}}};
const fixedReport=fixedProtocolReport(fixedRun,new Map([[scheduled[0],{nums:[1,2,3,11,12]}]]));
assert.equal(fixedReport.compared,1);
assert.equal(fixedReport.successes,1);
assert.equal(fixedReport.counts[0],1);
assert.equal(fixedReport.counts[1],0);
assert.equal(fixedReport.rows[1].success,null);
console.log('ULTRA : calendrier du protocole, référence uniforme et exclusion des résultats en attente vérifiés.');

{
 const worker={postMessage(message){this.message=message;}};
 vm.runInNewContext(fs.readFileSync('covering-worker.js','utf8'),{self:worker});
 const numbers=Array.from({length:30},(_,i)=>i+1);
 const input={numbers,minimum:3,drawSize:4,maximum:50,budget:8,bases:[12],ordinary:false,
  filters:{min:95,max:155,run:3,mixed:true},seed:1,sampleSize:128};
 worker.onmessage({data:input});
 assert.equal(worker.message.error,undefined);
 const result=worker.message.result;
 assert.equal(result.total,27405);
 assert(result.grids.length>0&&result.grids.length<=input.budget);
 for(const grid of result.grids){
  const sum=grid.reduce((a,b)=>a+b,0);
  assert(grid.includes(12)&&sum>=95&&sum<=155);
  assert(grid.some(n=>n%2===0)&&grid.some(n=>n%2===1));
  assert(grid.every((n,i)=>i<3||n-grid[i-3]!==3));
 }
 const chosen=result.grids.map(grid=>new Set(grid));
 let covered=0;
 for(let a=1;a<=27;a++)for(let b=a+1;b<=28;b++)for(let c=b+1;c<=29;c++)for(let d=c+1;d<=30;d++){
  if(chosen.some(grid=>Number(grid.has(a))+Number(grid.has(b))+Number(grid.has(c))+Number(grid.has(d))>=3))covered++;
 }
 assert.equal(result.covered,covered);
 assert.equal(result.objectiveCovered,covered);
 assert(result.objectiveBound>=covered);
 worker.onmessage({data:{...input,filters:{min:240,max:240,run:3,mixed:true}}});
 assert.match(worker.message.error,/Aucune grille/);
 assert.equal(gridMetrics([33,36,39,43,47],49,[33,47]).antiShare,73);
 console.log('Couverture combinatoire : 30 numéros, filtres, bases, objectif conditionnel et recomptage indépendant vérifiés.');
}

{
 const odds=vm.runInNewContext(
  source.slice(source.indexOf('function mainMatchOdds'),source.indexOf('const quickArchives='))+
  source.slice(source.indexOf('function popcount32'),source.indexOf('\n}',source.indexOf('function popcount32'))+2)+
  '\nmainMatchOdds'
 );
 const choose=(n,k)=>Array.from({length:k},(_,i)=>(n-i)/(i+1)).reduce((product,value)=>product*value,1);
 const result=odds(49,[[1,31,32,33,49]],['6'],true);
 const trialCount=choose(49,5);
 const twoOrMore=1-(choose(44,5)+5*choose(44,4))/trialCount;
 assert.equal(result.covered,5);
 assert(Math.abs(result.one-(1-choose(44,5)/trialCount))<1e-12);
 assert(Math.abs(result.two-twoOrMore)<1e-12);
 assert(Math.abs(result.paid-(twoOrMore+(1-twoOrMore)/10))<1e-12);
}

(async()=>{
 const archivedRow={date:'2026-11-25',nums:[1,9,13,38,47],extras:[5]};
 const laterRow={date:'2026-11-28',nums:[2,8,15,22,44],extras:[10]};
 const snapshot=(draws,date)=>Response.json({draws,retrieved_at:date+'T12:00:00Z'});
 let stored=snapshot([archivedRow],'2026-11-26');
 let network=()=>Promise.resolve(snapshot([],'2026-11-29'));
 const pendingTimers=new Map();
 let timerId=0;
 const notifications=[];
 const background=[];
 const archiveCache={match:async()=>stored.clone(),put:async(_,response)=>{stored=response;}};
 const {serveArchive,archive}=vm.runInNewContext(fs.readFileSync('sw.js','utf8')+
  "\n({serveArchive,archive:[...HISTORIES.values()].find(record=>record.name==='loto')})",{
   URL,Response,Headers,AbortController,Intl,Date,
   setTimeout(fn,delay){pendingTimers.set(++timerId,{fn,delay});return timerId;},
   clearTimeout(id){pendingTimers.delete(id);},
   fetch:()=>network(),caches:{open:async()=>archiveCache},
   self:{registration:{scope:'https://example.test/'},addEventListener(){},
    clients:{get:async()=>({postMessage:message=>notifications.push(message)})}}
  });
 const event={request:{url:'https://example.test/automatisation/donnees/loto.json'},clientId:'page',
  waitUntil:promise=>background.push(promise)};
 const rejected=await serveArchive(event,archive);
 assert.equal(rejected.headers.get('X-IA-Loto-Cache'),'invalid');
 assert.equal((await stored.clone().json()).draws.length,1);
 network=()=>Promise.resolve(snapshot([laterRow],'2026-11-29'));
 const truncated=await serveArchive(event,archive);
 assert.equal(truncated.headers.get('X-IA-Loto-Cache'),'older');
 assert.equal((await stored.clone().json()).draws[0].date,archivedRow.date);
 let finish;
 network=()=>new Promise(resolve=>{finish=resolve;});
 const request=serveArchive(event,archive);
 await new Promise(resolve=>setImmediate(resolve));
 [...pendingTimers.values()].find(timer=>timer.delay===3500).fn();
 assert.equal((await request).headers.get('X-IA-Loto-Cache'),'pending');
 finish(snapshot([archivedRow,laterRow],'2026-11-29'));
 await Promise.all(background);
 assert.equal((await stored.clone().json()).draws.length,2);
 assert.equal(notifications[0].status,'updated');
 console.log('Cache FDJ : archive vide ou tronquée écartée, repli réseau et mise à jour tardive vérifiés.');
})().catch(error=>{console.error(error);process.exitCode=1;});

{
 const helpers=source.slice(source.indexOf('function threeMatchCoverage'),source.indexOf('function randomGrid(game)'));
 const {coverage,pairCosts,lowOverlapGrids}=vm.runInNewContext(chooseSource+helpers+
  '\n({coverage:threeMatchCoverage,pairCosts:threeMatchPairCosts,lowOverlapGrids})',{
   intersections:(a,b)=>a.filter(number=>b.includes(number)).length
  });
 const maximum=13,grids=[[1,4,5,8,9],[3,4,6,9,13]];
 let count=0;
 for(let a=1;a<=9;a++)for(let b=a+1;b<=10;b++)for(let c=b+1;c<=11;c++)
  for(let d=c+1;d<=12;d++)for(let e=d+1;e<=13;e++){
   if(grids.some(grid=>[a,b,c,d,e].filter(n=>grid.includes(n)).length>=3))count++;
  }
 const result=coverage(maximum,grids);
 assert.equal(result.covered,count);
 assert.equal(result.bound-result.covered,pairCosts(maximum)[2]);
 const disjoint=coverage(50,[[1,2,3,4,5],[46,47,48,49,50]]);
 assert.equal(disjoint.covered,disjoint.bound);
 assert.equal(disjoint.covered,20252);
 const high=coverage(50,[[1,2,3,4,50],[30,31,32,33,50]]);
 assert.equal(high.bound-high.covered,36);
 for(const max of [49,50]){
  const numbers=Array.from({length:max},(_,i)=>i+1);
  for(let size=11;size<=20;size++){
   const lot=lowOverlapGrids(numbers,size);
   assert.equal(lot.length,size);
   for(const [index,grid] of lot.entries()){
    assert.equal(new Set(grid).size,5);
    assert(grid.every(n=>n>=1&&n<=max));
    assert(lot.slice(0,index).every(previous=>grid.filter(n=>previous.includes(n)).length<=1));
   }
  }
  const result=coverage(max,lowOverlapGrids(numbers,20));
  assert.equal(result.covered,max===49?191712:200720);
 }

}
