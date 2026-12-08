/* Text-only selection settings and authenticated diagnostics. No provider keys in the browser. */
(() => {
  const byId=id=>document.getElementById(id);
  const fields={strategy:'aiStrategy',order:'aiOrder',timeout:'aiTimeout',workers:'aiWorkers'};
  const labels={running:'Consultando',selected:'Respuesta elegida',valid:'Respuesta válida',cache:'Reutilizado de caché',
    timeout:'Tiempo agotado',quota:'Cuota / límite',connection:'Fallo de conexión',transient:'Fallo temporal',
    config:'Revisar configuración',request:'Solicitud rechazada',invalid:'Respuesta inválida',cancelled:'Solicitud cancelada',skipped:'Proveedor omitido',
    waiting:'Esperando al proveedor',resumed:'Pausa terminada',split:'Bloque dividido',budget:'Ronda de consultas terminada',interrupted:'Intento interrumpido'};
  const stages={probe:'Comprobando el video',model:'Cargando transcripción local',transcribe:'Transcribiendo en tu equipo',
    select:'Seleccionando momentos con IA',export:'Exportando los clips',complete:'Análisis terminado'};
  let lastRefresh=0,refreshing=false,initialized=false,dirty=false,healthData=null;
  const node=(tag,text,className)=>{const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;};
  const seconds=n=>Number.isFinite(n)?n.toFixed(1)+' s':'—';
  const clock=n=>Number.isFinite(n)?new Date(n*1000).toLocaleTimeString('es-CO'):'—';
  function options(){
    return {strategy:byId(fields.strategy).value,order:byId(fields.order).value,
      timeout:Number(byId(fields.timeout).value),workers:Number(byId(fields.workers).value)};
  }
  function explain(){
    const settings=options();
    byId('aiStrategyHint').textContent=settings.strategy==='fast'
      ?`Si la primera IA tarda ${healthData?.hedge_seconds??3} s, se intenta un respaldo cuando hay un cupo libre. Máximo 2 solicitudes simultáneas. Puede consumir cuota de ambas; cancelar no garantiza devolverla.`
      :'Espera a que termine cada intento antes de probar otro proveedor. Con 1 bloque simultáneo se hace una sola solicitud a la vez.';
  }
  for(const id of Object.values(fields))byId(id).addEventListener('change',()=>{dirty=true;explain();});
  function renderHealth(data){
    healthData=data;
    if(!initialized&&!dirty&&data.options){
      for(const [key,id] of Object.entries(fields))byId(id).value=String(data.options[key]);
      initialized=true;
    }
    explain();
    byId('aiLimitsHint').textContent=`Consultas: hasta ${data.block_budget??40} s por ronda de cada bloque. Ante sobrecarga, cuota temporal o problemas de conexión, el análisis espera y reintenta automáticamente hasta recuperarse o hasta que tú lo pauses. Conserva los bloques terminados. A las IAs solo llega texto con tiempos.`;
    const list=byId('aiProviderHealth');list.replaceChildren();
    if(!data.providers?.length){list.append(node('p','Configura al menos una clave de proveedor en el motor.'));return;}
    for(const p of data.providers){
      const item=node('article','', 'ai-provider');
      item.append(node('strong',p.provider+(p.strong?' · escalado opcional':'')),node('small',p.model));
      const wait=Math.max(0,Math.ceil((p.retry_at||0)-Date.now()/1000));
      const status=p.blocked?'Revisa la clave o el modelo. Reintentar vuelve a comprobar el proveedor':wait?`En pausa · reintento en ${wait} s`:'Disponible';
      item.append(node('span',status,p.blocked||wait?'ai-warning':''));
      item.append(node('small',p.samples?`${seconds(p.seconds)} de media · ${Math.round(p.success_rate*100)}% de respuestas válidas · ${p.samples} intentos medidos`:'Aún sin mediciones'));
      if(p.last_error){const detail=node('details','');detail.append(node('summary','Último fallo'),node('p',p.last_error));item.append(detail);}
      list.append(item);
    }
  }
  async function refreshHealth(force=false){
    if(refreshing||!force&&Date.now()-lastRefresh<10000)return;
    refreshing=true;lastRefresh=Date.now();
    try{renderHealth(await api('/ai/status'));byId('aiHealthError').textContent='';}
    catch(e){byId('aiHealthError').textContent='No se pudo consultar el estado de las IAs: '+e.message;}
    finally{refreshing=false;}
  }
  function clear(){byId('aiLogPanel').classList.add('hidden');byId('aiLogRows').replaceChildren();}
  function renderJob(job){
    const data=job.ai_diagnostics,semantic=job.config?.mode==='semantic'||!!data;
    if(!semantic){clear();return;}
    byId('aiLogPanel').classList.toggle('hidden',!byId('history').classList.contains('hidden'));
    byId('aiLogTitle').textContent='Análisis de IA · '+(job.name||'Stream');
    const waiting=job.status==='running'&&job.stage==='select'&&data?.waiting?.length?data.waiting:[];
    const next=waiting.length?Math.min(...waiting.map(w=>w.retry_at)):0;
    const status=job.status==='paused'?'Análisis pausado por ti':job.pause_requested?'Pausando análisis':job.status==='failed'?'Análisis detenido':next
      ?`Pausa temporal de IA · próximo intento automático en ${Math.max(0,Math.ceil(next-Date.now()/1000))} s`
      :stages[job.stage]||'Preparando análisis';
    byId('aiLogSummary').textContent=status+(data?` · ${data.completed||0}/${data.total||0} bloques completados`:' · la transcripción permanece local');
    byId('aiLogSummary').classList.toggle('ai-warning',job.status==='failed');
    const events=data?.events||[],rows=byId('aiLogRows');rows.replaceChildren();
    byId('aiLogEmpty').classList.toggle('hidden',events.length>0);
    byId('aiLogCount').textContent=events.length?`${events.length} entradas guardadas · se muestran las últimas 100`:'Sin solicitudes a proveedores todavía';
    for(const e of events.slice(-100).reverse()){
      const tr=document.createElement('tr');
      const elapsed=e.status==='running'?Math.max(0,Date.now()/1000-e.started):e.seconds;
      const who=node('td','');who.append(node('strong',e.provider||'Motor'),node('small',e.model||''));
      const result=node('td','');result.append(node('strong',labels[e.status]||e.status));
      if(e.reason)result.append(node('small',e.reason));
      if(e.matches!==undefined)result.append(node('small',e.matches+' coincidencias'));
      if(e.retry_at>Date.now()/1000)result.append(node('small','Disponible desde '+clock(e.retry_at)));
      tr.append(node('td',clock(e.started)),node('td',String(e.block??'—')),who,node('td',seconds(elapsed)),result);
      tr.dataset.status=e.status;rows.append(tr);
    }
  }
  byId('aiRefreshStatus').onclick=()=>refreshHealth(true);
  window.AIStatus={options,renderJob,refreshHealth,renderHealth,clear};
  explain();
})();
