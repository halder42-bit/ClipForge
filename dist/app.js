const $=id=>document.getElementById(id);let mode='semantic',file=null,base=localStorage.getItem('clipforge-endpoint')||'',token=sessionStorage.getItem('clipforge-token')||'',connected=false,active=null,timer=null,uploading=false,health=null,usageTimer=null,usageData=null,jobUsage=null;
const APP_VERSION='0.18.2';
function updateThemeButton(){
  const dark=document.documentElement.dataset.theme==='dark';
  $('themeToggle').textContent=dark?'☀ Modo claro':'☾ Modo oscuro';
  $('themeToggle').setAttribute('aria-pressed',String(dark));
  $('themeToggle').setAttribute('aria-label',dark?'Activar modo claro':'Activar modo oscuro');
}
$('themeToggle').onclick=()=>{
  const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  applyTheme(theme);try{localStorage.setItem('clipforge-theme',theme);}catch(e){}
  updateThemeButton();
};
updateThemeButton();

if(!base)base=['localhost','127.0.0.1'].includes(location.hostname)?location.origin:'http://localhost:8000';
$('endpoint').value=base;$('token').value=token;$('originText').textContent='Origen de esta web: '+location.origin;
const message=t=>$('notice').textContent=t;
const time=s=>new Date(Math.round(s)*1000).toISOString().slice(11,19);
async function api(path,options={}){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
 try{
  const r=await fetch(base+path,{...options,cache:'no-store',signal:controller.signal,headers:{Authorization:'Bearer '+token,...options.headers}});
  let data;try{data=await r.json();}catch{throw Error('El servidor no devolvió JSON. Comprueba la dirección del motor.');}
  if(!r.ok){const error=Error(data.error||'Error HTTP '+r.status);error.status=r.status;throw error;}
  return data;
 }catch(e){if(e.name==='AbortError')throw Error('El motor tardó en responder. Se volverá a consultar; no reinicies Docker durante el análisis.');if(e instanceof TypeError)throw Error('No se pudo acceder al motor. Comprueba Docker, ALLOWED_ORIGINS y el permiso de acceso a la red local del navegador.');throw e;}
 finally{clearTimeout(timeout);}
}
function openSettings(){$('settings').showModal();}
['connection','settingsNav'].forEach(id=>$(id).onclick=openSettings);
$('connect').onclick=async()=>{try{const url=new URL($('endpoint').value);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Usa HTTPS o un servidor local.');base=url.origin;token=$('token').value.trim();$('connect').disabled=true;$('connectionResult').textContent='Conectando…';await connect();localStorage.setItem('clipforge-endpoint',base);sessionStorage.setItem('clipforge-token',token);$('connectionResult').textContent='Conexión lista.';$('settings').close();message(health?.version===APP_VERSION?'Motor '+APP_VERSION+' conectado. Ya puedes analizar tu stream.':'Tu motor es antiguo. Ejecuta git pull en la carpeta original y deja que el hook reconstruya Docker antes de analizar.');}catch(e){connected=false;$('connection').classList.remove('online');$('connection').querySelector('span').textContent='Motor sin conectar';$('connectionResult').textContent=e.message||'No se pudo conectar.';}finally{$('connect').disabled=false;}};
async function connect(){const h=await api('/health');health=h;renderUsage();connected=true;$('connection').classList.add('online');$('connection').querySelector('span').textContent='Motor '+h.version+' conectado';$('file').dataset.max=h.max_bytes;updateHint();if(h.version!==APP_VERSION)message('Las versiones no coinciden: interfaz '+APP_VERSION+' y motor '+h.version+'. Actualiza el proyecto y recarga la página.');await history();active=localStorage.getItem('clipforge-job');if(active)poll();await refreshUsage();resumeImport();if(!usageTimer)usageTimer=setInterval(()=>{if(connected)refreshUsage();},10000);}
function updateHint(){$('aiSettings')?.classList.toggle('hidden',mode!=='semantic');$('modeHint').textContent=mode==='keywords'?'Busca frases en la voz transcrita, sin API de pago. Contexto añade segundos antes y después de cada coincidencia.':health?.semantic?'IA disponible: '+(health.provider||'OpenAI')+(health.fallback?' · respaldo automático: '+(health.fallbacks||[health.fallback]).join(' → '):'')+'. Analiza la transcripción; se aplican las cuotas del proveedor.':'Configura una clave de IA y su proveedor en el .env del motor y reinícialo.';}
function setMode(m){mode=m;$('semantic').classList.toggle('chosen',m==='semantic');$('keywords').classList.toggle('chosen',m==='keywords');$('criterionLabel').textContent=m==='semantic'?'¿Qué momentos quieres encontrar?':'Palabras o frases, separadas por comas';$('criterion').placeholder=m==='semantic'?'Ej.: Cuando cuenta una anécdota graciosa con un final inesperado…':'Ej.: Colombia, no lo puedo creer, torneo';updateHint();document.querySelector('.chips').classList.toggle('hidden',m!=='semantic');}
$('semantic').onclick=()=>setMode('semantic');$('keywords').onclick=()=>setMode('keywords');document.querySelectorAll('[data-prompt]').forEach(b=>b.onclick=()=>{$('criterion').value=b.dataset.prompt;});
let sourceURL=null,sourceDuration=null,trimRange=null,trimDraft={start:0,end:0},trimPreviewAvailable=false;
let previewUploadId=null,previewPreparing=false,previewReady=false,previewUsingServer=false;
let sourceMode='file',remoteSource=null,importGeneration=0,importPolling=false;
const selectedSource=()=>sourceMode==='link'?remoteSource:file;

function validTrim(start,end,duration){
  return Number.isFinite(duration)&&duration>=1&&duration<=43200&&Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end<=duration&&end-start>=1;
}
function updateRangeSummary(){
  $('rangeSummary').textContent=trimRange?time(trimRange.start)+' → '+time(trimRange.end)+' · '+time(trimRange.end-trimRange.start)+' a procesar':'Stream completo'+(sourceDuration?' · '+time(sourceDuration):'');
}
function updateTrimControls(){
  const duration=sourceDuration||0,valid=trimPreviewAvailable&&validTrim(trimDraft.start,trimDraft.end,duration);
  for(const [id,bound] of [['trimStartSlider','start'],['trimEndSlider','end']]){
    const handle=$(id),value=trimDraft[bound];
    handle.disabled=!duration||!trimPreviewAvailable;
    handle.style.left=(duration?value/duration*100:0)+'%';
    handle.setAttribute('aria-valuemin',bound==='start'?0:trimDraft.start+1);
    handle.setAttribute('aria-valuemax',bound==='start'?Math.max(0,trimDraft.end-1):duration);
    handle.setAttribute('aria-valuenow',value);
    handle.setAttribute('aria-valuetext',time(value));
  }
  $('trimStart').textContent=time(trimDraft.start);$('trimEnd').textContent=duration?time(trimDraft.end):'—';
  $('trimSelected').style.left=(duration?trimDraft.start/duration*100:0)+'%';
  $('trimSelected').style.width=(duration?(trimDraft.end-trimDraft.start)/duration*100:100)+'%';
  $('trimRulerEnd').textContent=duration?time(duration):'—';
  $('trimLength').textContent=valid?time(trimDraft.end-trimDraft.start)+' de '+time(duration)+' para analizar':duration?'Arrastra los extremos para elegir el fragmento':'La duración se detectará automáticamente del archivo';
  $('trimApply').disabled=!valid;
  $('trimLast30').disabled=!duration;$('trimFull').disabled=!duration;
}

function seekTrim(position){
  
  if(trimPreviewAvailable){$('trimVideo').pause();$('trimVideo').currentTime=position;}
}
async function discardPreviewUpload(id){
  if(!id||!connected)return;
  try{await api('/previews/'+id,{method:'DELETE'});}catch(e){}
}
function choose(f){
  if(!f||uploading||previewPreparing||sourceMode!=='file')return;
  if(previewUploadId)discardPreviewUpload(previewUploadId);
  previewUploadId=null;previewReady=false;previewUsingServer=false;
  file=f;trimRange=null;sourceDuration=null;trimPreviewAvailable=false;
  const video=$('trimVideo');video.pause();video.removeAttribute('src');video.load();
  if(sourceURL)URL.revokeObjectURL(sourceURL);
  sourceURL=URL.createObjectURL(f);video.src=sourceURL;video.load();
  $('trimPreviewNote').textContent='Cargando la vista previa y detectando la duración del archivo…';
  $('fileTitle').textContent=f.name;$('fileDesc').textContent=(f.size/1024**3).toFixed(2)+' GB · Listo para subir';
  $('rangeSelection').classList.remove('hidden');updateRangeSummary();updateTrimControls();
}
$('trimVideo').addEventListener('loadedmetadata',()=>{
  if(previewUsingServer){
    trimPreviewAvailable=true;
    $('trimPreviewNote').textContent='Vista previa lista. Arrastra los extremos o reproduce el stream para elegir el fragmento exacto.';
    $('trimError').textContent='';updateTrimControls();return;
  }
  const duration=Math.floor($('trimVideo').duration);
  if(!Number.isFinite(duration)||duration<1||duration>43200)return;
  sourceDuration=duration;trimPreviewAvailable=true;
  if(trimRange&&!validTrim(trimRange.start,trimRange.end,duration))trimRange=null;
  trimDraft=trimRange?{...trimRange}:{start:0,end:duration};
  $('trimPreviewNote').textContent='Arrastra el marcador izquierdo para el inicio y el derecho para el final.';
  $('trimError').textContent='';updateTrimControls();updateRangeSummary();
});
$('trimVideo').addEventListener('error',()=>{
  trimPreviewAvailable=false;
  $('trimPreviewNote').textContent=previewUsingServer
    ?'La vista previa convertida no pudo reproducirse en este navegador. Comprueba el motor y vuelve a abrir Editar.'
    :'Este formato no se puede previsualizar directamente en el navegador. ClipForge puede preparar una vista previa compatible al abrir Editar.';
  updateTrimControls();
  if(!$('trimDialog').open||previewUsingServer)return;
  prepareServerPreview();
});
function uploadPreviewSource(id,f){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();xhr.open('PUT',base+'/previews/'+id+'/source');
    xhr.setRequestHeader('Authorization','Bearer '+token);
    xhr.upload.onprogress=e=>{
      if(e.lengthComputable)$('trimPreviewNote').textContent='Subiendo video para preparar la vista previa… '+Math.round(e.loaded/e.total*100)+'%';
    };
    xhr.onload=()=>{
      let data={};try{data=JSON.parse(xhr.responseText);}catch(e){}
      if(xhr.status>=200&&xhr.status<300)resolve(data);
      else reject(Error(data.error||'No se pudo subir el video para preparar la vista previa.'));
    };
    xhr.onerror=()=>reject(Error('Se perdió la conexión durante la subida de la vista previa.'));
    xhr.send(f);
  });
}
async function prepareServerPreview(){
  if(previewPreparing||previewReady||!file||sourceMode!=='file')return;
  if(!connected){$('trimError').textContent='Conecta primero el motor de ClipForge para preparar la vista previa.';return;}
  if(file.size>Number($('file').dataset.max||Infinity)){$('trimError').textContent='El archivo supera el límite de tu servidor.';return;}
  previewPreparing=true;$('trimApply').disabled=true;
  try{
    const session=await api('/previews',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name})});
    previewUploadId=session.id;
    $('trimPreviewNote').textContent='Subiendo el archivo al motor para detectar su duración real…';
    await uploadPreviewSource(previewUploadId,file);
    let state;
    while(true){
      state=await api('/previews/'+previewUploadId);
      if(state.status==='ready')break;
      if(state.status==='failed')throw Error(state.message||'No se pudo preparar la vista previa.');
      $('trimPreviewNote').textContent=state.message||'Preparando la vista previa…';
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
    sourceDuration=Number(state.duration);
    if(!Number.isFinite(sourceDuration)||sourceDuration<1||sourceDuration>43200)throw Error('El motor devolvió una duración inválida.');
    previewReady=true;previewUsingServer=true;trimPreviewAvailable=false;
    trimDraft=trimRange&&validTrim(trimRange.start,trimRange.end,sourceDuration)?{...trimRange}:{start:0,end:sourceDuration};
    const video=$('trimVideo');video.pause();video.removeAttribute('src');video.src=base+state.preview_url;video.load();
    if(sourceURL){URL.revokeObjectURL(sourceURL);sourceURL=null;}
    $('trimPreviewNote').textContent='Cargando vista previa compatible…';
    $('trimError').textContent='';updateTrimControls();updateRangeSummary();
  }catch(e){
    $('trimError').textContent=e.message;
    $('trimPreviewNote').textContent='No se pudo preparar la vista previa. Puedes volver a intentarlo.';
    if(previewUploadId){const old=previewUploadId;previewUploadId=null;previewReady=false;discardPreviewUpload(old);}
  }finally{previewPreparing=false;updateTrimControls();}
}
$('editRange').onclick=()=>{
  if(!selectedSource()||uploading)return;
  trimDraft=trimRange?{...trimRange}:{start:0,end:sourceDuration||0};
  $('trimError').textContent='';updateTrimControls();$('trimDialog').showModal();
  if(!trimPreviewAvailable)prepareServerPreview();else seekTrim(trimDraft.start);
};
function moveTrimMarker(bound,value){
  if(!sourceDuration||!trimPreviewAvailable||!Number.isFinite(value))return;
  trimDraft[bound]=bound==='start'
    ?Math.max(0,Math.min(Math.round(value),trimDraft.end-1))
    :Math.min(sourceDuration,Math.max(Math.round(value),trimDraft.start+1));
  $('trimError').textContent='';updateTrimControls();seekTrim(trimDraft[bound]);
}
for(const [id,bound] of [['trimStartSlider','start'],['trimEndSlider','end']]){
  const handle=$(id);let drag=null;
  handle.onpointerdown=e=>{
    if(handle.disabled||e.button!==0)return;
    const width=$('trimTimeline').getBoundingClientRect().width;
    if(!width)return;
    e.preventDefault();handle.focus();handle.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,value:trimDraft[bound],width};
  };
  handle.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    moveTrimMarker(bound,drag.value+(e.clientX-drag.x)/drag.width*sourceDuration);
  };
  handle.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    handle.onpointermove(e);drag=null;
    if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
  };
  handle.onpointercancel=handle.onlostpointercapture=()=>{drag=null;};
  handle.onkeydown=e=>{
    const step=e.shiftKey?10:1;
    const values={ArrowLeft:trimDraft[bound]-step,ArrowDown:trimDraft[bound]-step,ArrowRight:trimDraft[bound]+step,ArrowUp:trimDraft[bound]+step,Home:0,End:sourceDuration};
    if(Object.prototype.hasOwnProperty.call(values,e.key)){e.preventDefault();moveTrimMarker(bound,values[e.key]);}
  };
}
$('trimLast30').onclick=()=>{trimDraft={start:Math.max(0,sourceDuration-1800),end:sourceDuration};$('trimError').textContent='';updateTrimControls();seekTrim(trimDraft.start);};
$('trimFull').onclick=()=>{trimDraft={start:0,end:sourceDuration};$('trimError').textContent='';updateTrimControls();seekTrim(0);};
$('trimVideo').addEventListener('timeupdate',()=>{
  if(sourceDuration)$('trimCursor').style.left=Math.min(100,$('trimVideo').currentTime/sourceDuration*100)+'%';
});
$('trimTimeline').querySelector('.trim-track').addEventListener('click',e=>{
  if(!sourceDuration)return;
  const rect=e.currentTarget.getBoundingClientRect();
  if(!rect.width)return;
  const position=Math.max(0,Math.min(sourceDuration,((e.clientX-rect.left)/rect.width)*sourceDuration));
  seekTrim(position);
});
$('trimApply').onclick=()=>{
  if(!trimPreviewAvailable||!validTrim(trimDraft.start,trimDraft.end,sourceDuration))return;
  trimRange=trimDraft.start===0&&trimDraft.end===sourceDuration?null:{...trimDraft};
  updateRangeSummary();$('trimDialog').close();
};
$('trimCancel').onclick=()=>$('trimDialog').close();
$('trimDialog').addEventListener('close',()=>{$('trimVideo').pause();});


function renderImportProgress(state){
  $('importProgressPanel').classList.remove('hidden');
  const bar=$('importProgress'),label=$('importProgressLabel');
  bar.removeAttribute('value');
  if(state.status==='ready'){bar.value=100;label.textContent='Importación completada · 100%';}
  else if(state.status==='downloading'&&typeof state.download_percent==='number'&&Number.isFinite(state.download_percent)){
    bar.value=Math.max(0,Math.min(100,state.download_percent));
    label.textContent='Pista actual · '+(state.download_estimated?'≈ ':'')+Math.round(bar.value)+'%';
  }else if(['probing','converting'].includes(state.status)){label.textContent='Preparando vista previa…';}
  else if(state.status==='paused'){bar.value=0;label.textContent='Sin actualización de progreso';}
  else{label.textContent=state.message||'Consultando enlace…';}
}
function forgetImport(){localStorage.removeItem('clipforge-import');}
function rememberImport(id){localStorage.setItem('clipforge-import',JSON.stringify({id,base}));}
function resetSource(){
  $('importProgressPanel').classList.add('hidden');
  if(previewUploadId)discardPreviewUpload(previewUploadId);
  forgetImport();previewUploadId=null;previewReady=false;previewUsingServer=false;remoteSource=null;file=null;
  trimRange=null;sourceDuration=null;trimPreviewAvailable=false;
  if(sourceURL){URL.revokeObjectURL(sourceURL);sourceURL=null;}
  $('trimVideo').pause();$('trimVideo').removeAttribute('src');$('trimVideo').load();
  $('file').value='';$('fileTitle').textContent='Arrastra tu video aquí';$('fileDesc').textContent='o explora tus archivos';
  $('rangeSelection').classList.add('hidden');updateRangeSummary();updateTrimControls();
}
function showSourceMode(value){
  sourceMode=value;
  $('filePanel').classList.toggle('hidden',value!=='file');$('linkPanel').classList.toggle('hidden',value!=='link');
  for(const [id,choice] of [['sourceFileTab','file'],['sourceLinkTab','link']]){$(id).classList.toggle('chosen',value===choice);$(id).setAttribute('aria-pressed',String(value===choice));}
}
function switchSource(value){
  if(value===sourceMode)return;
  if(uploading||previewPreparing){message('Termina o cancela la importación antes de cambiar de origen.');return;}
  resetSource();showSourceMode(value);$('importStatus').textContent='';
}
$('sourceFileTab').onclick=()=>switchSource('file');$('sourceLinkTab').onclick=()=>switchSource('link');
function importControls(busy){
  previewPreparing=busy;$('importLink').disabled=busy;$('streamUrl').disabled=busy;
  $('cancelImport').classList.toggle('hidden',!previewUploadId||previewReady);
}
async function watchImport(id,generation){
  importPolling=true;importControls(true);renderImportProgress({});
  try{
    while(generation===importGeneration){
      const state=await api('/previews/'+id);
      if(generation!==importGeneration)return;
      renderImportProgress(state);
      $('importStatus').textContent=state.message||'Importando video…';
      if(state.status==='failed'||state.status==='cancelled'){
        previewUploadId=null;forgetImport();discardPreviewUpload(id);throw Error(state.message||'La importación no se completó.');
      }
      if(state.status==='ready'){
        sourceDuration=Number(state.duration);
        if(!validTrim(0,sourceDuration,sourceDuration))throw Error('Duración de video inválida.');
        remoteSource={name:state.name||'Stream importado'};previewReady=true;previewUsingServer=true;trimPreviewAvailable=false;
        trimRange=null;trimDraft={start:0,end:sourceDuration};
        $('trimVideo').src=base+state.preview_url;$('trimVideo').load();
        $('rangeSelection').classList.remove('hidden');updateRangeSummary();updateTrimControls();
        $('importStatus').textContent=remoteSource.name+' · Listo. Pulsa Editar para seleccionar el tramo o Analizar stream.';
        $('importLink').textContent='Importar otro video';return;
      }
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
  }catch(e){
    if(generation===importGeneration){
      renderImportProgress({status:'paused'});
      if(e.status===404){previewUploadId=null;forgetImport();}
      $('importStatus').textContent=e.message+(previewUploadId?' Pulsa Continuar importación para volver a consultar el avance.':'');
      $('importLink').textContent=previewUploadId?'Continuar importación':'Importar video';
    }
  }finally{if(generation===importGeneration){importPolling=false;importControls(false);}}
}
function resumeImport(){
  if(importPolling||uploading||previewPreparing||previewReady)return;
  let saved;try{saved=JSON.parse(localStorage.getItem('clipforge-import')||'null');}catch(e){forgetImport();return;}
  if(saved&&saved.base===base&&/^[a-f0-9]{32}$/.test(saved.id)){
    showSourceMode('link');previewUploadId=saved.id;watchImport(saved.id,++importGeneration);
  }
}
$('importLink').onclick=async()=>{
  if(!connected){openSettings();return;}
  if(!health?.url_import){message('Actualiza el motor a 0.9.1 para importar enlaces.');return;}
  if(uploading||previewPreparing)return;
  if(previewUploadId&&!previewReady){await watchImport(previewUploadId,++importGeneration);return;}
  const url=$('streamUrl').value.trim();
  if(!url){$('importStatus').textContent='Pega primero el enlace del video.';return;}
  resetSource();const generation=++importGeneration;importControls(true);renderImportProgress({});
  try{
    const state=await api('/imports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
    previewUploadId=state.id;rememberImport(state.id);await watchImport(state.id,generation);
  }catch(e){renderImportProgress({status:'paused'});$('importStatus').textContent=e.message;importControls(false);}
};
$('cancelImport').onclick=async()=>{
  if(!previewUploadId||uploading)return;
  $('cancelImport').disabled=true;
  try{
    await api('/previews/'+previewUploadId,{method:'DELETE'});
    ++importGeneration;importPolling=false;previewUploadId=null;forgetImport();resetSource();importControls(false);
    $('importStatus').textContent='Importación cancelada.';$('importLink').textContent='Importar video';
  }catch(e){$('importStatus').textContent=e.message;}
  finally{$('cancelImport').disabled=false;}
};

$('file').onchange=e=>choose(e.target.files[0]);$('drop').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('file').click();}};
['dragenter','dragover'].forEach(ev=>$('drop').addEventListener(ev,e=>{e.preventDefault();$('drop').classList.add('drag');}));['dragleave','drop'].forEach(ev=>$('drop').addEventListener(ev,e=>{e.preventDefault();$('drop').classList.remove('drag');if(ev==='drop')choose(e.dataTransfer.files[0]);}));
function view(v){$('history').classList.toggle('hidden',v!=='history');$('editor').classList.toggle('hidden',v==='history');document.querySelector('.actionbar').classList.toggle('hidden',v==='history');$('newNav').classList.toggle('active',v!=='history');$('historyNav').classList.toggle('active',v==='history');if(v==='history'){window.AIStatus?.clear();$('results').classList.add('hidden');$('processing').classList.add('hidden');}else if(active)poll();}
$('historyNav').onclick=()=>{view('history');if(connected)history();else $('historyList').innerHTML='<div class="empty">Conecta tu motor para ver tus streams.</div>';};$('newNav').onclick=()=>view('new');$('refresh').onclick=()=>connected?history():openSettings();
function progress(p,title){$('processing').classList.remove('hidden');$('percent').textContent=p+'%';$('progressFill').style.width=p+'%';$('progressMessage').textContent=title;}
const tokenNumber=n=>Number(n||0).toLocaleString('es-CO');
function renderUsage(){
 if(!usageData)return;
 for(const provider of ['gemini','groq','cloudflare','openrouter']){
  const p=usageData.providers?.[provider]||{},j=jobUsage?.providers?.[provider]||{};
  const cap=provider[0].toUpperCase()+provider.slice(1);
  const remaining=$(`${provider}Remaining`),label=$(`${provider}RemainingLabel`),note=$(`${provider}UsageNote`);
  if(p.estimated_remaining_tokens!==null&&p.estimated_remaining_tokens!==undefined){
   remaining.textContent=tokenNumber(p.estimated_remaining_tokens);label.textContent='Estimados restantes del presupuesto diario';
  }else if(p.rate_limit_remaining_tokens!==null&&p.rate_limit_remaining_tokens!==undefined){
   remaining.textContent=tokenNumber(p.rate_limit_remaining_tokens);label.textContent='Tokens restantes en ventana de límite de la API';
  }else{
   remaining.textContent='No disponible';label.textContent='La API no informa el saldo diario restante';
  }
  $(`${provider}Used`).textContent=tokenNumber(p.total_tokens);
  $(`${provider}Requests`).textContent=tokenNumber(p.requests)+' respuestas registradas';
  $(`${provider}JobUsed`).textContent=jobUsage?tokenNumber(j.total_tokens):'—';
  $(`${provider}InOut`).textContent=tokenNumber(p.prompt_tokens)+' / '+tokenNumber(p.completion_tokens);
  const notes=[];if(p.updated_at)notes.push('Última respuesta registrada: '+new Date(p.updated_at).toLocaleString('es-CO')+'.');
  if(p.daily_token_budget)notes.push('Presupuesto diario configurado: '+tokenNumber(p.daily_token_budget)+' tokens; el restante es una estimación local, no un saldo oficial.');
  if(p.rate_limit_remaining_tokens!==null&&p.rate_limit_remaining_tokens!==undefined)notes.push('La API informó '+tokenNumber(p.rate_limit_remaining_tokens)+' tokens disponibles en su ventana de límite'+(p.rate_limit_reset_tokens?' (reinicio: '+p.rate_limit_reset_tokens+')':'')+'.');
  if(!p.daily_token_budget&&!(p.rate_limit_remaining_tokens!==null&&p.rate_limit_remaining_tokens!==undefined))notes.push('El consumo sí se registra. Para estimar un restante diario, configura '+provider.toUpperCase()+'_DAILY_TOKEN_BUDGET en .env con un límite que tú conozcas.');
  if(health?.providers&&!health.providers[provider]?.configured)notes.unshift('Sin configurar: se omite este respaldo.');
  if(!p.total_tokens&&!p.requests)notes.unshift('Aún no hay consumo registrado hoy (UTC).');
  note.textContent=notes.join(' ');
 }
}
async function refreshUsage(currentJobUsage){
 if(arguments.length)jobUsage=currentJobUsage||null;
 if(!connected)return;
 window.AIStatus?.refreshHealth();
 try{usageData=await api('/usage');renderUsage();}
 catch(e){for(const id of ['geminiUsageNote','groqUsageNote','cloudflareUsageNote','openrouterUsageNote'])$(id).textContent=e.status===404?'El motor no expone /usage. Actualízalo a 0.9.1 con git pull.':'No se pudo actualizar el consumo; los datos visibles pueden estar desactualizados. '+e.message;}
}
$('usageRefresh').onclick=()=>refreshUsage();
function upload(id,f){return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('PUT',base+'/jobs/'+id+'/source');xhr.setRequestHeader('Authorization','Bearer '+token);xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.round(e.loaded/e.total*100),'Subiendo archivo al motor…');};xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve();else{try{reject(Error(JSON.parse(xhr.responseText).error));}catch{reject(Error('No se pudo subir el video.'));}}};xhr.onerror=()=>reject(Error('Se perdió la conexión durante la subida.'));xhr.send(f);});}
$('analyze').onclick=async()=>{message('');$('failureActions').classList.add('hidden');if(!connected){openSettings();return;}if(mode==='semantic'&&!health?.semantic){message('Configura un proveedor de IA en el motor o selecciona Palabras clave para continuar sin API.');return;}if(!selectedSource()){message('Selecciona un archivo o importa un enlace antes de analizar.');return;}const minimum=Number($('minimum').value),maximum=Number($('maximum').value),context=Number($('context').value),criterion=$('criterion').value.trim();if(!criterion){message('Escribe el criterio o las palabras que quieres encontrar.');return;}if(minimum<5||minimum>maximum||maximum>300||context<0||context>30){message('Elige duraciones entre 5 y 300 segundos; la máxima debe ser mayor o igual a la mínima. Contexto: 0 a 30 segundos.');return;}if(sourceMode==='file'&&file.size>Number($('file').dataset.max)){message('El archivo supera el límite de tu servidor.');return;}if(trimRange&&!health?.range_selection){message('Actualiza el motor con git pull para procesar solo el tramo elegido.');return;}if(previewPreparing){message('Espera a que termine de prepararse la vista previa antes de analizar.');return;}if(previewUploadId&&!previewReady){message('La vista previa todavía no está lista. Abre Editar y espera a que termine.');return;}const sourceFile=selectedSource(),selectedRange=trimRange?{range_start:trimRange.start,range_end:trimRange.end}:{},selectedPreviewId=previewUploadId&&previewReady?previewUploadId:null;let created=null;try{$('analyze').disabled=true;uploading=true;clearTimeout(timer);const payload={name:sourceFile.name,mode,criterion,minimum,maximum,context,language:$('language').value,...selectedRange};if(mode==='semantic'&&window.AIStatus)payload.ai_options=window.AIStatus.options();if(selectedPreviewId)payload.preview_id=selectedPreviewId;const j=await api('/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});created=j.id;active=j.id;window.AIStatus?.clear();jobUsage=null;renderUsage();localStorage.setItem('clipforge-job',active);$('results').classList.add('hidden');if(selectedPreviewId){forgetImport();if(sourceMode==='link'){remoteSource=null;$('rangeSelection').classList.add('hidden');$('importStatus').textContent='Video enviado a procesamiento. Consulta Mis streams para abrirlo o reintentar.';}previewUploadId=null;previewReady=false;previewUsingServer=false;trimPreviewAvailable=false;$('trimVideo').pause();$('trimVideo').removeAttribute('src');$('trimVideo').load();if(sourceMode==='file'&&file instanceof Blob){if(sourceURL)URL.revokeObjectURL(sourceURL);sourceURL=URL.createObjectURL(file);$('trimVideo').src=sourceURL;$('trimVideo').load();}$('progressTitle').textContent='Procesando tu stream';}else{$('progressTitle').textContent='Subiendo tu stream';await upload(j.id,sourceFile);}uploading=false;$('progressTitle').textContent='Procesando tu stream';await poll();}catch(e){message(e.message);if(created){message(e.message+' El trabajo se conserva en Mis streams para comprobar la subida.');}$('analyze').disabled=false;}finally{uploading=false;}};
async function poll(){
  if(!active||!connected||uploading)return;
  clearTimeout(timer);
  try{
    const j=await api('/jobs/'+active);
    window.AIStatus?.renderJob(j);await refreshUsage(j.ai_usage);
    const canPause=j.status==='running'&&j.stage==='select'&&j.config?.mode==='semantic';
    $('pauseAnalysis').classList.toggle('hidden',!canPause);
    $('pauseAnalysis').disabled=!!j.pause_requested||health?.version!==APP_VERSION;
    $('pauseAnalysis').textContent=j.pause_requested?'Pausando…':'Pausar análisis';
    if(j.status==='complete'){
      $('processing').classList.add('hidden');$('analyze').disabled=false;
      $('failureActions').classList.add('hidden');message('');renderClips(j);await history();
    }else if(j.status==='failed'||j.status==='paused'){
      const paused=j.status==='paused';
      $('analyze').disabled=false;$('processing').classList.add('hidden');message(j.message);
      $('failureActions').classList.remove('hidden');$('retry').disabled=health?.version!==APP_VERSION;
      $('retry').textContent=paused?'▶ Continuar análisis':'↻ Reintentar sin subir de nuevo';
      $('failureDiagnostic').classList.toggle('hidden',paused);
      $('errorDetail').textContent=paused?'':'Trabajo: '+j.id+'\nEtapa: '+(j.stage||'Sin detalle en este motor antiguo')+'\n'+(j.error_detail||'En PowerShell, desde la carpeta original, ejecuta: docker compose logs --tail=100 clipforge');
      await history();
    }else{
      $('analyze').disabled=true;$('failureActions').classList.add('hidden');message('');
      if(!$('editor').classList.contains('hidden')){
        progress(j.progress,j.pause_requested?'Pausando el análisis; se conserva el avance…':j.message);
        $('progressTitle').textContent='Procesando tu stream';
      }
      timer=setTimeout(poll,3000);
    }
  }catch(e){
    message('No se pudo consultar el avance: '+e.message);renderImportProgress({status:'paused'});
    if(e.status===404){active=null;localStorage.removeItem('clipforge-job');$('analyze').disabled=false;}
    else if(e.status===401){connected=false;openSettings();}
    else{timer=setTimeout(poll,5000);}
  }
}
$('pauseAnalysis').onclick=async()=>{
  $('pauseAnalysis').disabled=true;
  try{await api('/jobs/'+active+'/pause',{method:'POST'});await poll();}
  catch(e){message(e.message);$('pauseAnalysis').disabled=false;}
};
$('retry').onclick=async()=>{try{$('retry').disabled=true;await api('/jobs/'+active+'/retry',{method:'POST'});$('failureActions').classList.add('hidden');message('');await poll();}catch(e){message(e.message);}finally{$('retry').disabled=false;}};
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
async function signed(job,name){const r=await api('/jobs/'+job+'/ticket/'+name,{method:'POST'});return base+r.url;}
async function download(job,name){try{const url=await signed(job,name);const a=el('a');a.href=url+'&download=1';a.target='_blank';a.rel='noopener';document.body.append(a);a.click();a.remove();}catch(e){message(e.message);}}
const thumbnailQueue=[];
let thumbnailRequests=0,clipDeletionPending=false;
function loadThumbnail(job,clip,img){
  thumbnailQueue.push(async()=>{
    if(!img.isConnected)return;
    try{
      const url=await signed(job,clip.file.replace(/\.mp4$/,'.jpg'));
      if(img.isConnected)img.src=url;
    }catch(e){/* Playback remains available when a thumbnail cannot be generated. */}
  });
  drainThumbnails();
}
function drainThumbnails(){
  while(thumbnailRequests<3&&thumbnailQueue.length){
    const task=thumbnailQueue.shift();thumbnailRequests++;
    task().finally(()=>{thumbnailRequests--;drainThumbnails();});
  }
}
function renderClips(j){
  window.AIStatus?.renderJob(j);
  if($('history').classList.contains('hidden'))$('results').classList.remove('hidden');
  $('resultsTitle').textContent=j.clips.length+' clips encontrados';
  $('resultsSubtitle').textContent=j.name+(j.processing_range?' · Tramo '+time(j.processing_range.start)+' → '+time(j.processing_range.end)+' del original':'');
  $('clipGrid').replaceChildren();
  if(window.ClipEditor)window.ClipEditor.attach(j);
  $('downloadAll').disabled=!j.clips.length;
  $('downloadAll').onclick=()=>download(j.id,'clips.zip');
  if(!j.clips.length){
    $('clipGrid').append(el('div','empty',j.message==='Todos los clips fueron eliminados.'?j.message:'No hay coincidencias con este criterio. Prueba otras palabras o una descripción más amplia.'));
    return;
  }
  j.clips.forEach((c,i)=>{
    const card=el('article','clip');
    const visual=el('button','clipvisual');
    visual.type='button';
    visual.setAttribute('aria-label','Reproducir '+c.title);
    const img=el('img','clipthumbnail');
    img.alt='';img.decoding='async';
    img.onerror=()=>img.classList.add('hidden');
    const play=el('span','clipplay','▶');
    play.setAttribute('aria-hidden','true');
    visual.append(img,play,el('span','clipduration',Math.round(c.end-c.start)+' s · MP4'));
    visual.onclick=async()=>{
      try{
        $('previewTitle').textContent=c.title;
        $('previewVideo').src=await signed(j.id,c.file);
        $('preview').showModal();
      }catch(e){message(e.message);}
    };
    const body=el('div','clipbody');
    if(window.ClipEditor)window.ClipEditor.addCheckbox(body,j,c);
    body.append(el('h3','',String(i+1).padStart(2,'0')+' · '+c.title),el('p','',time(c.start)+' → '+time(c.end)),el('p','',c.reason));
    const actions=el('div','clipactions');
    const downloadButton=el('button','secondary clipdownload','↓ Descargar MP4');
    downloadButton.onclick=()=>download(j.id,c.file);
    const remove=el('button','secondary clipdelete');
    remove.type='button';remove.title='Eliminar clip';
    remove.setAttribute('aria-label','Eliminar clip: '+c.title);
    // Static icon markup only; clip titles are assigned with textContent.
    remove.innerHTML='<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>';
    remove.onclick=async()=>{
      if(remove.disabled||clipDeletionPending)return;
      if(!confirm('¿Eliminar el clip «'+c.title+'»?\n\nSe quitará del servidor y del ZIP, junto con TODAS sus versiones editadas. Los demás clips y el stream original se conservarán. Esta acción no se puede deshacer.'))return;
      clipDeletionPending=true;remove.disabled=true;downloadButton.disabled=true;visual.disabled=true;
      remove.setAttribute('aria-label','Eliminando clip');
      try{
        const updated=await api('/jobs/'+j.id+'/clips/'+c.file,{method:'DELETE'});
        if(active===j.id){renderClips(updated);message('Clip y versiones editadas eliminados. El ZIP se actualizó.');}
        await history();
      }catch(e){message('No se pudo eliminar el clip: '+e.message);}
      finally{
        clipDeletionPending=false;remove.disabled=false;downloadButton.disabled=false;visual.disabled=false;
        remove.setAttribute('aria-label','Eliminar clip: '+c.title);
      }
    };
    const editButton=el('button','secondary','Editar');
    editButton.onclick=()=>window.ClipEditor?.open(j,c);
    actions.append(downloadButton,editButton,remove);body.append(actions);
    card.append(visual,body);$('clipGrid').append(card);
    loadThumbnail(j.id,c,img);
  });
}

$('preview').addEventListener('close',()=>{$('previewVideo').pause();$('previewVideo').removeAttribute('src');$('previewVideo').load();});
async function history(){try{const jobs=await api('/jobs');$('jobCount').textContent=jobs.length;$('historyList').replaceChildren();if(!jobs.length)$('historyList').append(el('div','empty','Todavía no has analizado ningún stream. Crea tu primer proyecto.'));for(const j of jobs){const r=el('div','historyrow'),info=el('div');info.append(el('strong','',j.name),el('small','',new Date(j.created*1000).toLocaleString('es-CO')+(j.config?.range_end?' · Tramo '+time(j.config.range_start||0)+' → '+time(j.config.range_end):'')+' · '+({complete:'Listo · '+j.clips.length+' clips',failed:'Error',paused:'Pausado por ti',running:'Analizando',queued:'En cola',uploading:'Pendiente de subida'}[j.status]||j.status)));const open=el('button','secondary','Abrir');open.onclick=()=>{active=j.id;localStorage.setItem('clipforge-job',active);view('new');};r.append(info,open);if(['complete','failed','paused','uploading'].includes(j.status)){const del=el('button','secondary','Eliminar');del.onclick=async()=>{if(!confirm('¿Eliminar este stream, su transcripción, sus clips y TODAS sus versiones editadas del servidor? Esta acción no se puede deshacer.'))return;try{await api('/jobs/'+j.id,{method:'DELETE'});if(active===j.id){active=null;window.AIStatus?.clear();clearTimeout(timer);localStorage.removeItem('clipforge-job');jobUsage=null;renderUsage();$('results').classList.add('hidden');$('processing').classList.add('hidden');$('analyze').disabled=false;}await history();}catch(e){message(e.message);}};r.append(del);}$('historyList').append(r);}}catch(e){message(e.message);}}
window.addEventListener('beforeunload',e=>{if(uploading){e.preventDefault();e.returnValue='';}});
if(base&&token)connect().catch(()=>message('Vuelve a conectar el motor para continuar.'));
