(function(){
 'use strict';
 function element(tag,text){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  return node;
 }
 function button(label,action){
  const node=element('button',label);
  node.type='button';
  node.className='btn alt';
  node.addEventListener('click',action);
  return node;
 }
 function label(row){
  const game=row.game==='loto'?'LOTO':'EuroMillions';
  return row.target?game+' · '+row.target.split('-').reverse().join('/'):game;
 }
 function complement(row){
  return row.game==='loto'?'Chance':'Étoiles';
 }
 function textFor(rows){
  return rows.map((row,i)=>(i+1)+'. '+label(row)+' · '+row.numbers.join(' – ')+
   ' · '+complement(row)+' '+row.extras.join(' – ')).join('\n');
 }
 function preview(title,build,printable){
  const old=document.getElementById('gridExportPreview');
  if(old)old.close();
  const focused=document.activeElement;
  const panel=element('dialog');
  panel.id='gridExportPreview';
  panel.setAttribute('aria-labelledby','gridExportTitle');
  const heading=element('h2',title);
  heading.id='gridExportTitle';
  const controls=element('div');
  controls.className='controls grid-export-controls';
  if(printable)controls.append(button('Imprimer / Enregistrer en PDF',()=>window.print()));
  controls.append(button('Fermer',()=>panel.close()));
  panel.append(heading,controls);
  build(panel);
  panel.addEventListener('close',()=>{
   document.body.classList.remove('grid-print-preview');
   panel.remove();
   focused?.focus();
  });
  document.body.append(panel);
  panel.showModal();
  if(printable)document.body.classList.add('grid-print-preview');
 }
 function print(rows){
  preview('Fiche de grilles',panel=>{
   panel.append(element('p','Aide à la saisie · billet FDJ à valider séparément.'));
   const list=element('ol');
   for(const row of rows){
    const item=element('li');
    item.className='grid-sheet-row';
    const values=element('div');
    values.className='grid-sheet-values';
    for(const n of row.numbers)values.append(element('span',String(n)));
    values.append(element('strong',complement(row)));
    for(const n of row.extras)values.append(element('span',String(n)));
    item.append(element('strong',label(row)),values);
    list.append(item);
   }
   panel.append(list);
  },true);
 }
 function attach(output,rows){
  if(!rows.length)return;
  const controls=element('div');
  controls.className='controls';
  const status=element('span');
  status.setAttribute('role','status');
  controls.append(button('Fiche imprimable / PDF',()=>print(rows)),
   button('Copier / Texte',async()=>{
    const text=textFor(rows);
    try{
     await navigator.clipboard.writeText(text);
     status.textContent='Grilles copiées.';
    }catch{
     preview('Grilles à copier',panel=>{
      const field=element('textarea');
      field.setAttribute('aria-label','Texte des grilles');
      field.readOnly=true;
      field.rows=8;
      field.value=text;
      panel.append(field);
      requestAnimationFrame(()=>{field.focus();field.select();});
     },false);
    }
   }),status);
  output.append(controls);
 }
 window.LotoGridExport={attach};
})();
