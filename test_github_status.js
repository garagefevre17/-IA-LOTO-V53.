const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const source = fs.readFileSync('github_status.js', 'utf8');

async function status(files, stalled=false) {
  const node = {className: '', replaceChildren(...children) {
    this.textContent = children.map(child => child.textContent).join(' | ');
  }};
  await vm.runInNewContext(source, {
    AbortController,
    setTimeout: stalled ? callback=>setTimeout(callback,10) : setTimeout,
    clearTimeout,
    document: {getElementById: () => node, createElement: () => ({})},
    fetch: async (url, {signal}) => {
      assert(signal instanceof AbortSignal);
      if(stalled) return {ok:true,json:()=>new Promise(()=>{})};
      if (files[url] instanceof Error) throw files[url];
      return Object.hasOwn(files, url)
        ? {ok:true,json:async()=>files[url]}
        : {ok:false,status:404};
    }
  });
  assert.strictEqual(node.className, 'status warn');
  return node.textContent;
}

(async () => {
  assert.match(await status({},true), /LOTO.*indisponible.*EuroMillions.*indisponible/);
  assert.match(await status({}), /LOTO.*indisponible.*EuroMillions.*indisponible/);
  const files = {
    './automatisation/donnees/loto.json': {draws:[{date:'2026-11-23',nums:[2,10,24,30,45],extras:[1]}]},
    './automatisation/donnees/loto-second-tirage.json': {draws:[{date:'2026-11-25',nums:[9,16,21,29,37]}]},
    './automatisation/donnees/euromillions.json': {draws:[{date:'2026-11-24',nums:[3,5,37,44,49],extras:[5,6]}]},
    './automatisation/tableau.json': {games:{
      loto:{target:'2026-11-25',evaluated:[
        {status:'certified_prospective_result'},
        {status:'uncertified_no_result_published'}
      ]},
      euromillions:{status:'blocked',reason:'Tirage manquant'}
    }}
  };
  const result = await status(files);
  assert.match(result, /LOTO.*23\/11\/2026.*2 – 10 – 24 – 30 – 45.*Chance : 1.*2026-11-25.*1 résultat\(s\) certifié\(s\), 1 sans preuve/);
  assert.match(result, /EuroMillions.*24\/11\/2026.*3 – 5 – 37 – 44 – 49.*Étoiles : 5 – 6.*Tirage manquant/);
  const partial = await status({...files, './automatisation/tableau.json': new Error('Timeout')});
  assert.match(partial, /LOTO.*23\/11\/2026.*automatisation indisponible.*EuroMillions.*24\/11\/2026.*automatisation indisponible/);
  const invalid = await status({...files, './automatisation/donnees/euromillions.json': {draws:[{date:'2026-11-24',nums:[3,5,5,44,49],extras:[5,6]}]}});
  assert.match(invalid, /EuroMillions · historique GitHub indisponible/);
  assert.match(result, /LOTO · 2nd tirage · [^|]*25\/11\/2026 : 9 – 16 – 21 – 29 – 37 \|/);
  const missingSecond = await status({...files, './automatisation/donnees/loto-second-tirage.json': new Error('Timeout')});
  assert.match(missingSecond, /LOTO · 2nd tirage · historique GitHub indisponible.*EuroMillions.*24\/11\/2026/);
  files['./automatisation/collecte.json']={games:{loto:{status:'waiting',expected:'2026-11-28'}}};
  files['./automatisation/tableau.json'].games.loto.evaluated.push({
    status:'certified_prospective_result', comparisons:[
      {method:'TENDANCES_30_100_FIGE_V1',number_hits:2},
      {method:'TEMOIN_UNIFORME_V1',number_hits:1}
    ]
  });
  const compared=await status(files);
  assert.match(compared,/archive FDJ en attente du tirage du 2026-11-28/);
  assert.match(compared,/1 tirage\(s\) certifié\(s\) comparables · Tendances 2 bons numéros · Témoin aléatoire 1/);
  console.log('GitHub status JS: collecte et bilan apparié vérifiés.');
})().catch(error => {console.error(error);process.exitCode=1;});
