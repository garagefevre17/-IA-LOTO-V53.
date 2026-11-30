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
