/* Read the automation outputs without changing local journals. */
(async function () {
  'use strict';
  const node = document.getElementById('githubPipelineStatus');
  if (!node) return;
  async function readJSON(path) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Délai réseau dépassé'));
        controller?.abort();
      }, 4000);
    });
    try {
      const read = globalThis.fetchLotoArchive || ((name, options) => fetch('./' + name, options));
      const request = read(path, {cache:'no-store', ...(controller ? {signal:controller.signal} : {})})
        .then(response => {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        });
      return await Promise.race([request, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
  function officialResult(history, extraCount, numberMax, extraMax) {
    const draws = history?.draws;
    if (!Array.isArray(draws) || !draws.length) throw new Error('Historique vide');
    const result = draws.at(-1);
    const validNumbers = (values, count, max) => Array.isArray(values) &&
      values.length === count && new Set(values).size === count &&
      values.every(value => Number.isInteger(value) && value >= 1 && value <= max);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result?.date) ||
        !validNumbers(result.nums, 5, numberMax) ||
        (extraCount > 0 && !validNumbers(result.extras, extraCount, extraMax))) throw new Error('Résultat invalide');
    const date = result.date.split('-').reverse().join('/');
    const extraLabel = extraCount === 1 ? 'Chance' : 'Étoiles';
    const numbers = 'Dernier tirage dans les archives FDJ du ' + date + ' : ' + result.nums.join(' – ');
    return extraCount ? numbers + ' · ' + extraLabel + ' : ' + result.extras.join(' – ') : numbers;
  }
  const collectionRequest = readJSON('automatisation/collecte.json').catch(() => null);
  const summaryRequest = readJSON('automatisation/tableau.json').catch(() => null);
  const games = [
    ['loto', 'LOTO', 1, 49, 10],
    ['loto-second-tirage', 'LOTO · 2nd tirage', 0, 49, 0],
    ['euromillions', 'EuroMillions', 2, 50, 12]
  ];
  const lines = await Promise.all(games.map(async ([game, label, extraCount, numberMax, extraMax]) => {
    const parts = [];
    try {
      const history = await readJSON('automatisation/donnees/' + game + '.json');
      parts.push(officialResult(history, extraCount, numberMax, extraMax));
    } catch {
      parts.push('historique GitHub indisponible');
    }

    const summary = await summaryRequest;
    const status = summary?.games?.[game];
    const collection=(await collectionRequest)?.games?.[game];
    if(collection?.status==='waiting')parts.push('archive FDJ en attente du tirage du '+collection.expected);
    if(collection?.status==='unavailable')parts.push('dernière collecte indisponible');
    if(collection?.status==='current')parts.push('collecte FDJ à jour');
    if(!status&&extraCount)parts.push(collection?'bilan prospectif indisponible':'état de l’automatisation indisponible');
    if (status?.target) parts.push('grille expérimentale pour le ' + status.target);
    if (status?.status === 'blocked') parts.push('collecte ou prévision bloquée : ' + status.reason);
    if (Array.isArray(status?.evaluated)) {
      const certified = status.evaluated.filter(x => x?.status === 'certified_prospective_result').length;
      const pending = status.evaluated.filter(x => x?.status === 'uncertified_no_result_published').length;
      parts.push('journal : ' + certified + ' résultat(s) certifié(s), ' + pending + ' sans preuve vérifiée');
      if(game==='loto'){
        let paired=0, trendHits=0, randomHits=0;
        for(const row of status.evaluated){
          if(row?.status!=='certified_prospective_result'||!Array.isArray(row.comparisons))continue;
          const trend=row.comparisons.find(item=>item.method==='TENDANCES_30_100_FIGE_V1');
          const random=row.comparisons.find(item=>item.method==='TEMOIN_UNIFORME_V1');
          if(![trend?.number_hits,random?.number_hits].every(n=>Number.isInteger(n)&&n>=0&&n<=5))continue;
          paired++;
          trendHits+=trend.number_hits;
          randomHits+=random.number_hits;
        }
        if(paired)parts.push(paired+' tirage(s) certifié(s) comparables · Tendances '+trendHits+
         ' bons numéros · Témoin aléatoire '+randomHits);
      }
    }
    return label + ' · ' + parts.join(' · ');
  }));
  node.className = 'status warn';
  node.replaceChildren(...lines.map(line => {
    const row = document.createElement('p');
    row.textContent = line;
    return row;
  }));
})();
