/* Review first, delete only explicitly selected versions from that snapshot. */
(()=>{
  let rows=[],reviewBase=null,busy=false;
  const size=n=>(n/1024/1024).toLocaleString('es-CO',{maximumFractionDigits:2})+' MB';
  const selected=()=>rows.filter(x=>x.checkbox.checked);
  const status=t=>$('orphanStatus').textContent=t;
  function clear(){rows=[];reviewBase=null;$('orphanList').replaceChildren();$('deleteOrphans').classList.add('hidden');$('deleteOrphans').disabled=true;}
  async function review(){
    clear();
    const endpoint=base;
    const data=await api('/editing/orphans');
    if(endpoint!==base)throw Error('Cambió el motor. Consulta de nuevo el listado.');
    reviewBase=endpoint;
    for(const item of data.items){
      const label=el('label','orphan-row'),checkbox=el('input');checkbox.type='checkbox';
      checkbox.onchange=()=>{$('deleteOrphans').disabled=busy||!selected().length;};
      const details=el('span');details.append(el('strong','',item.title),el('small','',item.reason+' · '+size(item.bytes)+' · '+item.clip+' · versión '+item.id));
      label.append(checkbox,details);$('orphanList').append(label);rows.push({...item,checkbox});
    }
    $('deleteOrphans').classList.toggle('hidden',!rows.length);
    status(rows.length?rows.length+' versiones · '+size(data.total_bytes)+' en archivos. Selecciona las que quieras eliminar.':'No se encontraron versiones huérfanas.');
  }
  $('reviewOrphans').onclick=async()=>{
    if(busy)return;if(!connected){openSettings();return;}
    busy=true;$('reviewOrphans').disabled=true;status('Revisando archivos…');
    try{await review();}catch(e){clear();status(e.message);}finally{busy=false;$('reviewOrphans').disabled=false;}
  };
  $('deleteOrphans').onclick=async()=>{
    if(busy)return;
    if(base!==reviewBase){clear();status('Cambió el motor. Vuelve a revisar los archivos.');return;}
    const chosen=selected();if(!chosen.length)return;
    if(!confirm('¿Eliminar permanentemente estas '+chosen.length+' versiones editadas ('+size(chosen.reduce((n,x)=>n+x.bytes,0))+')? No se puede deshacer.'))return;
    busy=true;$('deleteOrphans').disabled=true;$('reviewOrphans').disabled=true;
    try{
      const result=await api('/editing/orphans/cleanup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:chosen.map(x=>({id:x.id,fingerprint:x.fingerprint}))})});
      clear();
      status(result.removed.length+' versiones eliminadas.'+(result.failed.length?' No se pudieron borrar '+result.failed.length+'; revisa permisos y consulta de nuevo.':' Consulta de nuevo para revisar lo que queda.'));
    }catch(e){clear();status(e.message+' Vuelve a consultar el listado.');}
    finally{busy=false;$('reviewOrphans').disabled=false;}
  };
})();
