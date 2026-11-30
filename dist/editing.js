/* Individual editor. Recipes are data, never executable browser code. */
(()=>{
  const E=id=>document.getElementById(id);
  let job=null,clip=null,library=null,range={start:0,end:0},duration=0,loaded=false,epoch=0,taskId=null,editMode='template',selectedTemplateId='';
  let timelineSegments=[],timelineLayers=[],timelineSelected=null,timelineImageCache=new Map(),timelineUndoStack=[],timelineRedoStack=[],timelineFrame=0,timelineReady=false;
  let silenceState=null,silenceBusy=false,silencePendingId=null,studio=null,gallery=null,templateCover='',coverAuto=true,timelineAudioVolume=100;
  let selectMode=false,selection=null,currentJob=null,assetKind=null,assetBusy=false,compiled=false,referenceId=null,referenceURL=null;
  const defaults={aspect:'original',fit:'contain',caption:'pop',font_size:42,color:'#ffffff',highlight:'#ffdc43',position:'bottom',normalize:false,zoom:100,focus_x:50,focus_y:50,title:'',title_y:12,title_size:48,title_color:'#ffffff',title_bg_enabled:false,title_bg_color:'#ffffff',title_bg_shape:'rounded',title_bg_fit:'fit',title_bg_opacity:100,title_bg_padding:18,logo_id:'',logo_x:88,logo_y:12,logo_width:16,remove_silence:false,silence_db:-35,silence_min:.5,silence_padding:.12,remove_fillers:false,filler_words:'eh, em, este, o sea',fps:60,caption_words:4,caption_y:84,caption_outline:2,caption_shadow:1,caption_case:'title'};
  const fields={aspect:'editAspect',fit:'editFit',caption:'editCaption',font_size:'editFontSize',color:'editColor',highlight:'editHighlight',position:'editPosition',normalize:'editNormalize',zoom:'editZoom',focus_x:'editFocusX',focus_y:'editFocusY',title:'editTitle',title_y:'editTitleY',title_size:'editTitleSize',title_color:'editTitleColor',title_bg_enabled:'editTitleBgEnabled',title_bg_color:'editTitleBgColor',title_bg_shape:'editTitleBgShape',title_bg_fit:'editTitleBgFit',title_bg_opacity:'editTitleBgOpacity',title_bg_padding:'editTitleBgPadding',logo_id:'editLogo',logo_x:'editLogoX',logo_y:'editLogoY',logo_width:'editLogoWidth',remove_silence:'editRemoveSilence',silence_db:'editSilenceDB',silence_min:'editSilenceMin',silence_padding:'editSilencePadding',remove_fillers:'editRemoveFillers',filler_words:'editFillers',fps:'editFPS',caption_words:'editCaptionWords',caption_y:'editCaptionY',caption_outline:'editCaptionOutline',caption_shadow:'editCaptionShadow',caption_case:'editCaptionCase'};
  const jsonPost=(url,data)=>api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const show=(id,yes)=>E(id).classList.toggle('hidden',!yes);
  const error=e=>{E('clipEditError').textContent=e?.message||String(e||'');};
  const format=n=>{const m=Math.floor(n/60);return String(m).padStart(2,'0')+':'+(n%60).toFixed(2).padStart(5,'0');};
  const pause=()=>{E('clipEditVideo').pause();E('timelineVideo').pause();E('clipEditOutput').pause();E('editReferenceVideo').pause();E('silenceBefore').pause();E('silenceAfter').pause();E('timelineResultVideo').pause();};
  function step(n){
    flowStep=n;E('clipEditDialog').classList.toggle('studio-open',n===5);if(n!==5){studio?.stop();pause();}for(const [id,k] of [['clipEditTrim',1],['clipEditOptions',2],['editAssetForm',3],['clipEditRenderState',4],['manualTimeline',5],['templatePreparation',6]])show(id,n===k);
    E('editStepLabel').textContent=({1:'1 · Selecciona el tramo',2:'2 · Elige una plantilla',3:'Biblioteca de edición',4:'Exportación',5:'3 · Revisa y ajusta',6:'Preparando la edición'})[n];error('');if(n===2){E('templateRange').textContent='Tramo seleccionado: '+format(range.start)+' → '+format(range.end)+' · '+(range.end-range.start).toFixed(2)+' s';renderTemplateCards();}if(n===5){studio?.open();renderTimeline();startTimelinePreview();}
  }
  const booleanKeys=['normalize','remove_silence','remove_fillers','title_bg_enabled'];
  const numberKeys=Object.keys(defaults).filter(k=>typeof defaults[k]==='number');
  const captionKeys=['caption','font_size','color','highlight','position','caption_words','caption_y','caption_outline','caption_shadow','caption_case'];
  let assetEpoch=0,uploadXHR=null,logoImage=null,previewLogo='',previewLoop=false;
  function settings(){const s={};for(const [k,id] of Object.entries(fields))s[k]=booleanKeys.includes(k)?E(id).checked:numberKeys.includes(k)?Number(E(id).value):E(id).value;return s;}
  function fill(s){s={...defaults,...s};for(const [k,id] of Object.entries(fields)){if(booleanKeys.includes(k))E(id).checked=!!s[k];else E(id).value=s[k];}updatePreview();}
  // Phase 2: trim -> library -> preparation -> editable timeline.
  let flowStep=1,flowBusy=false,flowReturn=2,libraryMode='choose',timelineStyle=null,timelineTemplate=null;
  let templateEditingId=null,templateRevision=null,resultPreview=null,showResult=false,pendingRender=null,pendingPreparation=false,timelineInitialized=false;
  const clone=value=>JSON.parse(JSON.stringify(value));
  const flowFields={aspect:'flowAspect',fit:'flowFit',caption:'flowCaption',caption_case:'flowCase',caption_words:'flowWords',color:'flowColor',zoom:'flowZoom',focus_x:'flowFocusX',focus_y:'flowFocusY',font_size:'flowFontSize',caption_y:'flowCaptionY'};
  function currentStyle(){return {...defaults,caption:'none',...(timelineStyle||{})};}
  function fillFlowStyle(){const s=currentStyle();for(const [key,id] of Object.entries(flowFields))E(id).value=s[key];}
  function setLibraryMode(mode){
    libraryMode=mode;
    for(const [id,value] of [['chooseTemplates','choose'],['manageTemplates','edit'],['removeTemplates','delete']])E(id).setAttribute('aria-pressed',String(mode===value));
    E('templateLibraryHint').textContent=mode==='choose'?'Elige una tarjeta. Primero se cortan las pausas y después se aplica su estilo.':mode==='edit'?'Abre una plantilla en la timeline. Las incluidas se guardan como una copia; las personales se actualizan.':'Confirma antes de eliminar una plantilla personal. Los videos exportados y las imágenes se conservan.';
    show('clipEditRender',mode==='choose');renderTemplateCards();
  }
  function templateSummary(item){
    const s=item.settings||{},formatName={vertical:'9:16',landscape:'16:9',square:'1:1',original:'Original'}[s.aspect]||'Original';
    return formatName+' · '+(!s.caption||s.caption==='none'?'Sin subtítulos':s.caption==='plain'?'Subtítulos clásicos':'Subtítulos '+s.caption)+' · '+(item.composition?.layers?.length||0)+' capas · Corte de pausas';
  }
  async function deleteFlowTemplate(item){
    if(item.builtin||flowBusy)return;
    if(!confirm('¿Eliminar la plantilla «'+item.name+'»? Los clips exportados y los recursos guardados se conservarán.'))return;
    try{
      await api('/editing/templates/'+item.id,{method:'DELETE'});
      if(timelineTemplate?.id===item.id)timelineTemplate=null;
      if(templateEditingId===item.id){templateEditingId=null;templateRevision=null;}
      if(selectedTemplateId===item.id)selectedTemplateId='';
      await loadLibrary();setLibraryMode('delete');saveTimelineDraft();
      error('Plantilla eliminada.');
    }catch(e){error(e);}
  }
  function resetComposition(item=null,editing=false){
    studio?.reset();templateCover=item?.thumbnail||'';coverAuto=!templateCover;showTemplateCover();timelineAudioVolume=item?.composition?.audio_volume??100;
    timelineSegments=[{id:timelineId(),start:range.start,end:range.end}];
    timelineLayers=(item?.composition?.layers||[]).map(row=>({...row,id:timelineId(),start:(item?.composition?.version===2?0:range.start)+row.start*(range.end-range.start),end:(item?.composition?.version===2?0:range.start)+row.end*(range.end-range.start)}));
    timelineTemplate=item?clone(item):null;timelineStyle={...defaults,caption:'none',...(item?.settings||{})};
    templateEditingId=editing&&item&&!item.builtin?item.id:null;templateRevision=templateEditingId?(item.updated??item.created):null;
    E('timelineTemplateName').value=editing?item.name+(item.builtin?' · Mi copia':''):item?item.name+' · Mi versión':'';
    E('timelineTemplateStatus').textContent='';E('timelineHeading').textContent=editing?'Editar plantilla':item?'Revisa tu clip':'Crea tu plantilla';
    E('saveTimelineTemplate').textContent=templateEditingId?'Guardar cambios':'Guardar como plantilla';show('saveTimelineCopy',!!templateEditingId);
    E('timelineBase').value=item?.id==='vertical'?'vertical':'original';
    E('timelineBaseHint').textContent=item?'Plantilla: '+item.name+' · '+format(range.start)+' → '+format(range.end):'Empieza con el tramo seleccionado. Añade texto e imágenes y guarda tu composición.';
    silenceState=null;silencePendingId=null;pendingRender=null;pendingPreparation=false;resultPreview=null;showResult=false;
    timelineSelected=null;timelineUndoStack=[];timelineRedoStack=[];timelineInitialized=true;E('timelinePlayhead').max=duration;
    fillSilenceSettings(item?.settings||{silence_db:-35,silence_min:.35,silence_padding:.1});fillFlowStyle();
    E('silenceError').textContent='';E('silenceStatus').textContent='Analiza las pausas cuando quieras revisar los cortes.';
    E('silenceAnalyze').textContent='Analizar y cortar pausas';E('timelineResultVideo').removeAttribute('src');
    E('timelineVideo').currentTime=range.start;setSilenceBusy(false);renderTimeline();updateTimelineInspector();syncResultView();
  }
  function enterTemplateEditor(item=null){
    if(!timelineReady){error('Espera a que cargue el video.');return;}
    if(timelineInitialized&&!confirm('Se abrirá una composición nueva con este tramo. ¿Reemplazar el borrador actual?'))return;
    resetComposition(item,!!item);step(5);
  }
  function fingerprint(){return JSON.stringify({range,settings:currentStyle(),audio_volume:timelineAudioVolume,segments:segmentValues(timelineSegments),layers:timelineLayers.map(({id,...row})=>row)});}
  function resultIsCurrent(){return !!resultPreview&&resultPreview.fingerprint===fingerprint();}
  function syncResultView(){
    if(showResult&&!resultIsCurrent()){showResult=false;E('timelineResultVideo').pause();}
    show('timelineResultVideo',showResult);show('timelineCanvas',!showResult);show('timelineAdjust',showResult);
    E('timelineResultHint').textContent=showResult?'Resultado generado: cortes, subtítulos y capas aplicados.':'Vista de ajuste. Actualiza el resultado para revisar los subtítulos y el estilo exportado.';
  }
  function beginAdjusting(){showResult=false;E('timelineResultVideo').pause();syncResultView();startTimelinePreview();}
  function outputToSource(time){let offset=0;for(const row of timelineSegments){const length=row.end-row.start;if(time<offset+length)return row.start+Math.max(0,time-offset);offset+=length;}return timelineSegments.at(-1)?.end||range.end;}
  function sourceToOutput(time){let offset=0;for(const row of timelineSegments){if(time<=row.end)return offset+Math.max(0,time-row.start);offset+=row.end-row.start;}return offset;}
  function seekTimeline(time){if(studio){studio.sourceSeek(time);return;}const t=snapTimelineTime(time);E('timelineVideo').currentTime=t;if(showResult)E('timelineResultVideo').currentTime=sourceToOutput(t);updateTimelineCursor();}
  function draftValue(){return {range:{...range},base:E('timelineBase').value,segments:segmentValues(timelineSegments),layers:timelineLayers,silence:silenceState,silence_pending:silencePendingId,silence_settings:silenceSettings(),flow:{version:studio?2:1,cover:templateCover,cover_auto:coverAuto,audio_volume:timelineAudioVolume,style:currentStyle(),template:timelineTemplate,editing_id:templateEditingId,revision:templateRevision,name:E('timelineTemplateName').value,result:resultPreview,pending_render:pendingRender,preparing:pendingPreparation}};}
  async function renderPayload(){
    if(studio){await studio.load();studio.convert();timelineLayers=studio.fitted();}
    let subtitles='';const file=E('editSubtitles').files[0];if(file){if(file.size>200000)throw Error('Subtítulos: máximo 200 KB.');subtitles=await file.text();}
    const payload={job_id:job.id,clip:clip.file,start:range.start,end:range.end,edit_mode:'manual',template_id:timelineTemplate?.id||null,overrides:currentStyle(),subtitles,timeline:{version:studio?2:1,audio_volume:timelineAudioVolume,segments:segmentValues(timelineSegments),layers:timelineLayers}};
    if(silenceState){payload.silence_analysis_id=silenceState.id;payload.silence_settings=silenceSettings();}
    return payload;
  }
  function preparationStatus(message,progress){E('templatePreparationStatus').textContent=message;E('templatePreparationProgress').value=progress;}
  async function waitPreparedRender(id,mine,stamp){
    while(mine===epoch){
      const state=await api('/editing/tasks/'+id);if(mine!==epoch)return false;
      preparationStatus(state.message,45+(state.progress||0)*.55);
      if(state.status==='failed'){pendingRender=null;saveTimelineDraft();throw Error(state.message);}
      if(state.status==='complete'){
        resultPreview={id,url:state.url,fingerprint:stamp};pendingRender=null;pendingPreparation=false;
        E('timelineResultVideo').src=base+state.url;showResult=true;E('timelineVideo').pause();
        saveTimelineDraft();step(5);syncResultView();await versions();return true;
      }
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    return false;
  }
  async function prepareComposition(fromPicker=false){
    if(flowBusy||silenceBusy||!timelineReady)return;
    const mine=epoch;flowReturn=fromPicker?2:5;flowBusy=true;pause();step(6);
    E('templatePreparationError').textContent='';show('templatePreparationBack',false);show('templatePreparationResume',false);
    try{
      pendingPreparation=true;saveTimelineDraft();
      if(pendingRender){await waitPreparedRender(pendingRender.id,mine,pendingRender.fingerprint);return;}
      if(silencePendingId){const ok=await resumeSilences();if(mine!==epoch)return;if(!ok)throw Error(E('silenceError').textContent||'No se completó el análisis pendiente.');}
      if((timelineTemplate||silenceState)&&!sameSilenceSettings()){
        preparationStatus('1/2 · Cortando pausas con análisis local…',0);
        const ok=await analyzeSilences();if(mine!==epoch)return;
        if(!ok)throw Error(E('silenceError').textContent||'No se completó el corte de pausas.');
      }
      preparationStatus('2/2 · Aplicando el estilo, los subtítulos y las capas…',45);
      const payload=await renderPayload(),stamp=fingerprint(),state=await jsonPost('/editing/renders',payload);
      if(mine!==epoch)return;pendingRender={id:state.id,fingerprint:stamp};saveTimelineDraft();
      await waitPreparedRender(state.id,mine,stamp);
    }catch(e){if(mine===epoch){E('templatePreparationError').textContent=e.message||String(e);show('templatePreparationBack',true);show('templatePreparationResume',!!pendingRender||!!silencePendingId);}}
    finally{if(mine===epoch){flowBusy=false;setSilenceBusy(false);}}
  }
  function showTemplateCover(){
    const img=E('templateCoverPreview');if(templateCover)img.src=templateCover;else img.removeAttribute('src');
    show('templateCoverPreview',!!templateCover);show('clearTemplateCover',!!templateCover);
    E('templateCoverHint').textContent=templateCover?'Esta portada se conserva al guardar. Captura otra si cambias el diseño.':coverAuto?'Al guardar se captura la vista actual; si no está lista, la tarjeta mostrará un esquema del estilo.':'Sin fotograma de portada: la tarjeta mostrará un esquema del estilo.';
  }
  E('captureTemplateCover').onclick=async()=>{
    const mine=epoch;E('captureTemplateCover').disabled=true;
    try{const cover=studio?await studio.thumbnail():templateThumbnail();if(mine!==epoch)return;if(!cover)throw Error('Espera a que cargue la vista previa y elige un fotograma.');templateCover=cover;coverAuto=false;showTemplateCover();saveTimelineDraft();E('timelineTemplateStatus').textContent='Portada capturada. Guarda la plantilla para conservarla.';}
    catch(e){if(mine===epoch)E('timelineTemplateStatus').textContent=e.message;}
    finally{E('captureTemplateCover').disabled=false;}
  };
  E('clearTemplateCover').onclick=()=>{templateCover='';coverAuto=false;showTemplateCover();saveTimelineDraft();};
  function templateThumbnail(){
    try{const source=showResult?E('timelineResultVideo'):E('timelineCanvas'),w=source.videoWidth||source.width,h=source.videoHeight||source.height;if(!w||!h)return '';const c=document.createElement('canvas'),scale=Math.min(180/w,320/h);c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));c.getContext('2d').drawImage(source,0,0,c.width,c.height);return c.toDataURL('image/png');}catch{return '';}
  }
  async function saveComposition(copy=false){
    if(flowBusy||silenceBusy||!timelineInitialized)return;
    const mine=epoch,name=E('timelineTemplateName').value.trim();if(!name){E('timelineTemplateStatus').textContent='Escribe un nombre para la plantilla.';E('timelineTemplateName').focus();return;}
    E('saveTimelineTemplate').disabled=true;E('saveTimelineCopy').disabled=true;
    try{
      if(studio){await studio.load();studio.convert();timelineLayers=studio.fitted();}
      const span=studio?timelineSegments.reduce((n,row)=>n+row.end-row.start,0):range.end-range.start,offset=studio?0:range.start;
      const composition={version:studio?2:1,...(studio?{audio_volume:timelineAudioVolume}:{}),layers:timelineLayers.filter(row=>!row.generated).map(({id,...row})=>({...row,start:Math.max(0,(row.start-offset)/span),end:Math.min(1,(row.end-offset)/span)}))};
      const payload={name,settings:{...currentStyle(),...silenceSettings(),remove_silence:true},composition,thumbnail:templateCover||(coverAuto?(studio?await studio.thumbnail():templateThumbnail()):'')};
      if(mine!==epoch)return;
      if(templateEditingId&&!copy){payload.id=templateEditingId;payload.expected_updated=templateRevision;}
      const item=await jsonPost('/editing/templates',payload);if(mine!==epoch)return;
      templateEditingId=item.id;templateRevision=item.updated??item.created;templateCover=item.thumbnail||'';coverAuto=false;showTemplateCover();
      if(timelineTemplate?.id===item.id)timelineTemplate=clone(item);
      library.templates=library.templates.filter(x=>x.id!==item.id);library.templates.push(item);
      E('saveTimelineTemplate').textContent='Guardar cambios';show('saveTimelineCopy',true);
      E('timelineTemplateStatus').textContent='Plantilla «'+item.name+'» guardada. Ya aparece en las tarjetas para otros clips.';
      saveTimelineDraft();renderTemplateCards();
    }catch(e){if(mine===epoch)E('timelineTemplateStatus').textContent=e.message||String(e);}
    finally{if(mine===epoch){E('saveTimelineTemplate').disabled=false;E('saveTimelineCopy').disabled=false;}}
  }
  E('chooseTemplates').onclick=()=>setLibraryMode('choose');E('manageTemplates').onclick=()=>setLibraryMode('edit');E('removeTemplates').onclick=()=>setLibraryMode('delete');
  E('createTimelineTemplate').onclick=()=>enterTemplateEditor();
  E('timelineTemplates').onclick=()=>{if(flowBusy||silenceBusy)return;step(2);setLibraryMode('choose');};
  E('timelineAdjust').onclick=beginAdjusting;E('timelinePreviewResult').onclick=()=>prepareComposition();
  E('saveTimelineTemplate').onclick=()=>saveComposition();E('saveTimelineCopy').onclick=()=>saveComposition(true);
  E('timelineTemplateName').oninput=saveTimelineDraft;
  E('templatePreparationBack').onclick=()=>{pendingPreparation=false;saveTimelineDraft();step(flowReturn);};
  E('templatePreparationResume').onclick=()=>prepareComposition(flowReturn===2);
  E('resumeTimelineDraft').onclick=async()=>{if(!timelineReady)return;if(!restoreTimelineDraft(duration)){error('El borrador ya no es válido para este clip.');return;}drawRange();step(5);renderTimeline();updateTimelineInspector();if(pendingPreparation||pendingRender||silencePendingId)await prepareComposition();else if(resultPreview){try{const mine=epoch,state=await api('/editing/tasks/'+resultPreview.id);if(mine!==epoch)return;resultPreview.url=state.url;E('timelineResultVideo').src=base+state.url;showResult=state.status==='complete';syncResultView();}catch(e){error(e);}}};
  for(const [key,id] of Object.entries(flowFields))E(id).onchange=()=>{saveTimelineUndo();timelineStyle={...currentStyle(),[key]:numberKeys.includes(key)?Number(E(id).value):E(id).value};beginAdjusting();renderTimeline();};
  E('timelineResultVideo').ontimeupdate=()=>{if(!showResult)return;E('timelineVideo').currentTime=outputToSource(E('timelineResultVideo').currentTime);updateTimelineCursor();};
  E('timelineResultVideo').onplay=()=>E('timelineVideo').pause();
  E('timelineResultVideo').onerror=()=>{if(!resultPreview)return;showResult=false;syncResultView();error('No se pudo reproducir el resultado. Pulsa Actualizar resultado para renovar la vista.');};

  function useRecipe(){
    const skill=library.skills.find(x=>x.id===E('editSkill').value),template=library.templates.find(x=>x.id===selectedTemplateId);
    const chosen=template;
    E('editTemplate').value=chosen?.id||'';
    fill({...defaults,...chosen?.settings});
    show('skillModeFields',false);show('templateModeFields',false);show('editStyleFields',false);
    E('editSkillInfo').textContent=skill?'Los ajustes de la skill ya están cargados. Puedes afinarlos en los controles antes de exportar.':'';
    E('editTemplateInfo').textContent=template?'Esta plantilla aplica sus ajustes guardados como un estilo completo.':'';
    E('editModeInfo').textContent=chosen?'Se aplicará «'+chosen.name+'»: '+templateSummary(chosen)+'. Luego podrás revisar y corregir el resultado en la timeline.':'Selecciona una tarjeta o crea tu propia plantilla.';
    E('clipEditRender').disabled=!chosen;renderTemplateCards();
    updateDeleteButtons();
  }
  function renderTemplateCards(){
    if(gallery){gallery.render(library?.templates||[],selectedTemplateId,libraryMode,timelineReady);return;}
    const root=E('templateCards');if(!root)return;root.replaceChildren();
    const items=[...(library?.templates||[])].sort((a,b)=>(a.id==='vertical'?-1:b.id==='vertical'?1:0));
    if(!items.length)root.textContent='Todavía no hay plantillas. Crea la primera con tu clip.';
    for(const item of items){
      const selected=selectedTemplateId===item.id,wrap=document.createElement('div');wrap.className='template-card-shell';
      const card=document.createElement('button');card.type='button';card.className='template-card'+(selected?' selected':'');
      card.setAttribute('role','radio');card.setAttribute('aria-checked',String(selected));card.setAttribute('aria-label',libraryMode==='choose'?'Seleccionar plantilla '+item.name:'Ver plantilla '+item.name);
      const art=document.createElement(item.thumbnail||item.id==='vertical'?'img':'span');
      if(item.thumbnail||item.id==='vertical'){art.className='template-card-art';art.src=item.thumbnail||'/template-vertical.svg?v=0.15.0';art.alt='Vista previa de '+item.name;}
      else{art.className='template-card-art-fallback';art.textContent=(item.settings?.aspect==='vertical'?'9:16':'VIDEO')+' · '+(item.settings?.caption==='none'?'LIMPIO':'SUBTÍTULOS');}
      const info=document.createElement('span');info.className='template-card-info';const name=document.createElement('strong');name.className='template-card-name';name.textContent=item.name;
      const details=document.createElement('span');details.className='template-card-tags';details.textContent=templateSummary(item);
      const badge=document.createElement('span');badge.className='template-card-selected';badge.textContent=selected?'✓ Seleccionada':item.builtin?'Incluida':'Personal';info.append(name,details,badge);card.append(art,info);
      card.onclick=()=>{selectedTemplateId=item.id;E('editTemplate').value=item.id;useRecipe();};wrap.append(card);
      if(libraryMode!=='choose'){
        const actions=document.createElement('div');actions.className='template-card-actions';const button=document.createElement('button');button.type='button';button.className='secondary';
        button.textContent=libraryMode==='edit'?(item.builtin?'✎ Editar una copia':'✎ Editar plantilla'):(item.builtin?'Incluida · se conserva':'⌫ Eliminar plantilla');
        button.disabled=libraryMode==='delete'&&!!item.builtin;button.onclick=()=>libraryMode==='edit'?enterTemplateEditor(item):deleteFlowTemplate(item);actions.append(button);wrap.append(actions);
      }
      root.append(wrap);
    }
    E('clipEditRender').disabled=!timelineReady||!items.some(x=>x.id===selectedTemplateId);
  }
  async function loadLibrary(kind,id){
    const oldSkill=E('editSkill').value,oldTemplate=E('editTemplate').value;
    library=await api('/editing/library');
    for(const [k,target] of [['skills','editSkill'],['templates','editTemplate']]){
      E(target).replaceChildren();for(const item of library[k]){const o=document.createElement('option');o.value=item.id;o.textContent=item.name;E(target).append(o);}
      E(target).value=kind===k?id:(k==='skills'?oldSkill||'clean':oldTemplate||selectedTemplateId||'');
      if(!E(target).value&&k==='skills')E(target).value='clean';
    }
    selectedTemplateId=E('editTemplate').value||'';
    populateExtras();populateTimelineImages();useRecipe();updateDeleteButtons();
  }
  function populateTimelineImages(selected=''){const select=E('timelineImageLibrary');if(!select)return;const old=selected||select.value;select.replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent='Selecciona una imagen';select.append(empty);for(const item of library?.logos||[]){const option=document.createElement('option');option.value=item.id;option.textContent=item.name;select.append(option);}select.value=old||'';}
  function drawRange(){
    const d=duration||1;E('clipTrimStartInput').value=range.start.toFixed(2);E('clipTrimEndInput').value=range.end.toFixed(2);
    E('clipEditStartTime').textContent=format(range.start);E('clipEditEndTime').textContent=format(range.end);
    E('clipEditSelected').style.left=range.start/d*100+'%';E('clipEditSelected').style.width=(range.end-range.start)/d*100+'%';
    for(const [id,bound] of [['clipEditStart','start'],['clipEditEnd','end']]){
      const h=E(id);h.style.left=range[bound]/d*100+'%';h.disabled=!loaded;
      h.setAttribute('aria-valuemin',bound==='start'?0:range.start+.25);h.setAttribute('aria-valuemax',bound==='start'?Math.max(0,range.end-.25):duration);
      h.setAttribute('aria-valuenow',range[bound]);h.setAttribute('aria-valuetext',format(range[bound]));
    }
    E('clipEditNext').disabled=!loaded||range.end-range.start<.25;
  }
  function move(bound,value){
    if(!loaded||!Number.isFinite(value))return;
    range[bound]=bound==='start'?Math.max(0,Math.min(value,range.end-.25)):Math.min(duration,Math.max(value,range.start+.25));
    E('clipEditVideo').currentTime=Math.min(range[bound],Math.max(0,duration-.03));drawRange();
  }
  for(const [id,bound] of [['clipEditStart','start'],['clipEditEnd','end']]){
    const h=E(id);let drag=null;
    h.onpointerdown=e=>{if(!loaded||e.button!==0)return;e.preventDefault();h.focus();h.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,value:range[bound],width:E('clipEditTimeline').getBoundingClientRect().width};};
    h.onpointermove=e=>{if(drag&&e.pointerId===drag.id&&drag.width)move(bound,drag.value+(e.clientX-drag.x)/drag.width*duration);};
    h.onpointerup=e=>{h.onpointermove(e);drag=null;if(h.hasPointerCapture(e.pointerId))h.releasePointerCapture(e.pointerId);};
    h.onlostpointercapture=h.onpointercancel=()=>{drag=null;};
    h.onkeydown=e=>{const delta=e.shiftKey?1:.1,keys={ArrowLeft:range[bound]-delta,ArrowRight:range[bound]+delta,Home:0,End:duration};if(Object.hasOwn(keys,e.key)){e.preventDefault();move(bound,keys[e.key]);}};
  }
  E('clipTrimStartInput').onchange=()=>move('start',Number(E('clipTrimStartInput').value));E('clipTrimEndInput').onchange=()=>move('end',Number(E('clipTrimEndInput').value));
  E('clipEditVideo').onloadedmetadata=()=>{
    const d=E('clipEditVideo').duration;if(!Number.isFinite(d)||d<.25){error('El clip no tiene una duración válida.');return;}
    duration=d;if(!loaded)range={start:0,end:d};loaded=true;drawRange();
  };
  E('clipEditVideo').onerror=()=>{loaded=false;drawRange();error('No se pudo cargar el clip. Vuelve a abrir Editar para renovar el enlace.');};
  E('clipEditVideo').ontimeupdate=()=>{if(loaded&&E('clipEditVideo').currentTime>range.end){E('clipEditVideo').pause();E('clipEditVideo').currentTime=range.start;}};
  E('clipEditVideo').onplay=()=>{if(E('clipEditVideo').currentTime<range.start||E('clipEditVideo').currentTime>=range.end)E('clipEditVideo').currentTime=range.start;};
  const timelineId=()=>globalThis.crypto?.randomUUID?.()||('layer-'+Date.now()+'-'+Math.random().toString(16).slice(2));
  const segmentValues=rows=>rows.map(({start,end})=>({start,end}));
  const timelineState=()=>({segments:timelineSegments,layers:timelineLayers,silence:silenceState,style:currentStyle(),audio_volume:timelineAudioVolume});
  function silenceSettings(){
    const values={silence_db:Number(E('silenceDB').value),silence_min:Number(E('silenceMin').value),silence_padding:Number(E('silencePadding').value)/1000};
    const limits={silence_db:[-60,-15],silence_min:[.2,3],silence_padding:[0,.5]};
    for(const [key,[lo,hi]] of Object.entries(limits))if(!Number.isFinite(values[key])||values[key]<lo||values[key]>hi)throw Error('Revisa los parámetros: umbral −60 a −15 dB, pausa 0,2 a 3 s y respiro 0 a 500 ms.');
    return values;
  }
  function fillSilenceSettings(settings){
    E('silenceDB').value=settings?.silence_db??-35;E('silenceMin').value=settings?.silence_min??.35;
    E('silencePadding').value=Math.round((settings?.silence_padding??.1)*1000);
  }
  function sameSilenceSettings(){try{return !!silenceState&&JSON.stringify(silenceSettings())===JSON.stringify(silenceState.params);}catch{return false;}}
  function missingSegments(baseRows,currentRows){
    const gaps=[];currentRows=[...currentRows].sort((a,b)=>a.start-b.start);
    for(const original of baseRows){
      let cursor=original.start;
      for(const row of currentRows){
        if(row.end<=cursor||row.start>=original.end)continue;
        if(row.start>cursor+.001)gaps.push({start:cursor,end:Math.min(row.start,original.end)});
        cursor=Math.max(cursor,row.end);if(cursor>=original.end)break;
      }
      if(cursor<original.end-.001)gaps.push({start:cursor,end:original.end});
    }
    return gaps;
  }
  function silencePreviewCurrent(){
    const rows=silenceState?.result?.segments;
    return !!rows&&rows.length===timelineSegments.length&&rows.every((row,i)=>Math.abs(row.start-timelineSegments[i].start)<1e-6&&Math.abs(row.end-timelineSegments[i].end)<1e-6);
  }
  function setSilenceBusy(busy){
    silenceBusy=busy;
    for(const id of ['silenceAnalyze','silenceRefresh','silenceDB','silenceMin','silencePadding','timelineBase','timelineExport','timelineAddText','timelineAddImage','timelineAddSavedImage','timelineSplit','timelineSegmentStart','timelineSegmentEnd'])E(id).disabled=busy||!timelineReady;
    E('timelineDelete').disabled=busy||!timelineSelected;
    E('silenceRestoreAll').disabled=busy;
    if(busy){pause();E('timelineUndo').disabled=true;E('timelineRedo').disabled=true;}
    else timelineHistoryButtons();
    E('silencePanel').setAttribute('aria-busy',String(busy));
    show('silenceProgress',busy);
  }
  function updateSilenceSummary(){
    show('silenceResults',!!silenceState?.result);
    if(!silenceState?.result)return;
    const before=silenceState.baseSegments.reduce((n,row)=>n+row.end-row.start,0),after=timelineSegments.reduce((n,row)=>n+row.end-row.start,0);
    const missing=missingSegments(silenceState.baseSegments,timelineSegments),current=silencePreviewCurrent(),paramsMatch=sameSilenceSettings();
    E('silenceSummary').textContent='Antes '+format(before)+' → Después '+format(after)+' · '+Math.max(0,before-after).toFixed(2)+' s menos · '+missing.length+(missing.length===1?' pausa cortada':' pausas cortadas');
    E('silenceBeforeDuration').textContent=format(before);E('silenceAfterDuration').textContent=format(after);
    E('silencePreviewNotice').textContent=!paramsMatch?'Los parámetros cambiaron. Reanaliza para aplicarlos.':!current?'Ajustaste los segmentos. Actualiza la comparación para escuchar el resultado con uniones suaves.':'Comparación del corte de pausas, con uniones de audio de 20 ms. La exportación añade el estilo y tus capas.';
    show('silenceRefresh',!current&&paramsMatch);show('silenceAfter',current&&paramsMatch);
    if(!current||!paramsMatch)E('silenceAfter').pause();
    E('silenceAnalyze').textContent='Reanalizar desde el tramo anterior a los cortes';
    const list=E('silenceRemoved');list.replaceChildren();
    for(const gap of missing){
      const button=document.createElement('button');button.type='button';button.className='secondary';button.disabled=silenceBusy;
      button.textContent='↶ Restaurar '+format(gap.start)+' → '+format(gap.end);button.onclick=()=>restoreSilenceGap(gap);list.append(button);
    }
    if(!missing.length)list.textContent='No hay pausas eliminadas. Los segmentos actuales se conservarán al exportar.';
    E('silenceRestoreAll').disabled=silenceBusy||!missing.length;
  }
  function restoreSilenceGap(gap){
    if(silenceBusy)return;saveTimelineUndo();
    if(studio){const at=timelineSegments.findIndex(row=>row.start>=gap.end-.001);timelineSegments.splice(at<0?timelineSegments.length:at,0,{...gap,id:timelineId()});timelineSelected=null;renderTimeline();updateTimelineInspector();return;}
    const rows=[...segmentValues(timelineSegments),gap].sort((x,y)=>x.start-y.start),merged=[];
    for(const row of rows){const last=merged[merged.length-1];if(last&&row.start<=last.end+.001)last.end=Math.max(last.end,row.end);else merged.push({...row});}
    timelineSegments=merged.map(row=>({...row,id:timelineId()}));timelineSelected=null;renderTimeline();updateTimelineInspector();
  }
  function appendSilenceTrack(root,d){
    if(!silenceState?.result)return;
    const row=document.createElement('div');row.className='timeline-track';
    const title=document.createElement('span');title.className='timeline-track-label';title.textContent='PAUSAS';
    const lane=document.createElement('div');lane.className='timeline-track-lane';
    for(const gap of missingSegments(silenceState.baseSegments,timelineSegments)){
      const b=document.createElement('button');b.type='button';b.className='timeline-removed';b.disabled=silenceBusy;
      b.style.left=(gap.start/d*100)+'%';b.style.width=((gap.end-gap.start)/d*100)+'%';b.textContent='↶';
      b.title='Restaurar pausa '+format(gap.start)+' → '+format(gap.end);
      b.setAttribute('aria-label',b.title);b.onclick=()=>restoreSilenceGap(gap);lane.append(b);
    }
    row.append(title,lane);root.append(row);
  }
  async function watchSilences(id,mine,baseRows,previewOnly=false){
    while(mine===epoch){
      const state=await api('/editing/tasks/'+id);if(mine!==epoch)return false;
      E('silenceProgress').value=state.progress||0;E('silenceStatus').textContent=state.message;if(flowBusy)preparationStatus('1/2 · '+state.message,(state.progress||0)*.45);
      if(state.status==='failed'){silencePendingId=null;saveTimelineDraft();throw Error(state.message);}
      if(state.status==='complete'){
        if(!state.result?.segments?.length)throw Error('El análisis no devolvió segmentos de video.');
        silencePendingId=null;
        const oldLength=timelineSegments.reduce((n,row)=>n+row.end-row.start,0),retime=studio&&!silenceState&&timelineTemplate?.composition?.version===2;
        silenceState={id,result:state.result,params:state.result.settings,baseSegments:baseRows||state.config.base_segments.map(([start,end])=>({start,end}))};
        // Undo of automatic cuts is a manual restore, so retain the completed
        // analysis receipt and never cut those restored pauses again at export.
        if(!previewOnly){saveTimelineUndo();timelineSegments=state.result.segments.map(row=>({...row,id:timelineId()}));timelineSelected=null;}
        if(retime&&!previewOnly)studio.retime(oldLength);
        E('silenceBefore').src=E('timelineVideo').src;E('silenceAfter').src=base+state.url;
        renderTimeline();updateTimelineInspector();return true;
      }
      await new Promise(resolve=>setTimeout(resolve,800));
    }
    return false;
  }
  async function analyzeSilences(previewOnly=false){
    if(!timelineReady||silenceBusy)return false;
    const mine=epoch,key=timelineDraftKey(),baseRows=previewOnly?segmentValues(timelineSegments):silenceState?.baseSegments||(studio?window.TimelineModel.union(timelineSegments):segmentValues(timelineSegments));
    let snapshot;
    try{
      const settings=silenceSettings();setSilenceBusy(true);E('silenceError').textContent='';show('silenceResume',false);
      E('silenceProgress').value=0;E('silenceStatus').textContent=previewOnly?'Actualizando comparación con tus cortes…':'Iniciando detección local. El primer uso de Whisper puede descargar su modelo…';
      snapshot=draftValue();
      const state=await jsonPost('/editing/silences',{job_id:job.id,clip:clip.file,start:range.start,end:range.end,settings,segments:baseRows,sequence:!!studio,preview_only:previewOnly,analysis_id:previewOnly?silenceState?.id:undefined});
      try{globalThis.localStorage?.setItem(key,JSON.stringify({...snapshot,silence_pending:state.id}));}catch{}
      if(mine!==epoch)return false;
      silencePendingId=state.id;
      return await watchSilences(state.id,mine,previewOnly?silenceState.baseSegments:baseRows,previewOnly);
    }catch(e){
      if(mine===epoch){E('silenceError').textContent=e.message||String(e);E('silenceStatus').textContent='No se completó el análisis. Los segmentos anteriores se conservaron.';show('silenceResume',!!silencePendingId);}
      return false;
    }finally{if(mine===epoch){setSilenceBusy(false);updateSilenceSummary();}}
  }
  async function resumeSilences(){
    if(!silencePendingId||silenceBusy)return false;
    const mine=epoch;
    try{setSilenceBusy(true);E('silenceError').textContent='';show('silenceResume',false);return await watchSilences(silencePendingId,mine,null);}
    catch(e){if(mine===epoch){E('silenceError').textContent=e.message||String(e);show('silenceResume',!!silencePendingId);}return false;}
    finally{if(mine===epoch){setSilenceBusy(false);updateSilenceSummary();}}
  }
  function loadSilenceComparison(){
    if(!silenceState)return;
    const id=silenceState.id,mine=epoch;E('silenceBefore').src=E('timelineVideo').src;
    E('silenceAfter').pause();E('silenceAfter').removeAttribute('src');
    api('/editing/tasks/'+id).then(state=>{
      if(mine!==epoch||silenceState?.id!==id)return;
      if(state.status!=='complete')throw Error('El análisis guardado no está disponible. Analiza de nuevo.');
      E('silenceAfter').src=base+state.url;updateSilenceSummary();
    }).catch(e=>{if(mine===epoch&&silenceState?.id===id)E('silenceError').textContent=e.message;});
  }
  E('silenceAnalyze').onclick=()=>analyzeSilences();
  E('silenceRefresh').onclick=()=>analyzeSilences(true);
  E('silenceResume').onclick=resumeSilences;
  E('silenceRestoreAll').onclick=()=>{if(silenceBusy||!silenceState)return;saveTimelineUndo();timelineSegments=silenceState.baseSegments.map(row=>({...row,id:timelineId()}));timelineSelected=null;renderTimeline();updateTimelineInspector();};
  for(const id of ['silenceDB','silenceMin','silencePadding'])E(id).oninput=()=>{updateSilenceSummary();saveTimelineDraft();};
  E('silenceBefore').onplay=()=>{E('silenceAfter').pause();E('timelineVideo').pause();const v=E('silenceBefore'),first=silenceState?.baseSegments[0];if(first&&(v.currentTime<first.start||v.currentTime>=range.end))v.currentTime=first.start;};
  E('silenceBefore').ontimeupdate=()=>{
    const v=E('silenceBefore');if(v.paused||!silenceState)return;
    const rows=silenceState.baseSegments;
    for(const row of rows){if(v.currentTime>=row.start&&v.currentTime<row.end)return;if(v.currentTime<row.start){v.currentTime=row.start;return;}}
    v.pause();
  };
  E('silenceAfter').onplay=()=>{E('silenceBefore').pause();E('timelineVideo').pause();};
  const timelineDraftKey=()=>`clipforge-timeline-v1:${job?.id||''}:${clip?.file||''}`;
  function saveTimelineDraft(){
    if(!timelineInitialized)return;syncResultView();try{
      globalThis.localStorage?.setItem(timelineDraftKey(),JSON.stringify(draftValue()));
      E('timelineDraftHint').textContent='Borrador guardado en este navegador.';
    }catch{E('timelineDraftHint').textContent='No se pudo guardar el borrador en este navegador.';}
  }
  function restoreTimelineDraft(d){
    try{
      const raw=globalThis.localStorage?.getItem(timelineDraftKey());if(!raw)return false;
      const saved=JSON.parse(raw);if(!Array.isArray(saved.segments)||!Array.isArray(saved.layers))return false;
      const selection=saved.range||{start:0,end:d};if(!Number.isFinite(selection.start)||!Number.isFinite(selection.end)||selection.start<0||selection.end>d+.01||selection.end-selection.start<.25)return false;
      const rows=saved.segments.filter(row=>Number.isFinite(row.start)&&Number.isFinite(row.end)&&row.start>=selection.start&&row.end<=selection.end&&row.end-row.start>=.039999),segments=[];if(saved.flow?.version!==2)rows.sort((x,y)=>x.start-y.start);
      for(const row of rows){if(segments.length>=500)break;if(saved.flow?.version===2||!segments.length||row.start>=segments.at(-1).end-.000001)segments.push({...row,id:timelineId()});}
      if(!segments.length)return false;range=selection;timelineSegments=segments;
      timelineLayers=saved.layers.slice(0,550).filter(row=>['text','image','video','audio','shape','caption'].includes(row.type)&&Number.isFinite(row.start)&&Number.isFinite(row.end)&&row.start>=(row.timebase==='output'?0:range.start)&&row.end<=(row.timebase==='output'?segments.reduce((n,s)=>n+s.end-s.start,0):range.end)&&row.end>row.start).map(row=>({...row,id:timelineId()}));
      const flow=saved.flow||{};templateCover=flow.cover||'';coverAuto=flow.cover_auto??!templateCover;showTemplateCover();timelineAudioVolume=flow.audio_volume??100;timelineTemplate=flow.template||(saved.base==='vertical'?clone(library.templates.find(x=>x.id==='vertical')):null);
      timelineStyle=flow.style||{...defaults,caption:'none',...timelineTemplate?.settings};templateEditingId=flow.editing_id||null;templateRevision=flow.revision??null;
      E('timelineTemplateName').value=flow.name||'';E('saveTimelineTemplate').textContent=templateEditingId?'Guardar cambios':'Guardar como plantilla';show('saveTimelineCopy',!!templateEditingId);
      E('timelineBase').value=timelineTemplate?.id==='vertical'?'vertical':'original';E('timelineBaseHint').textContent=timelineTemplate?'Plantilla: '+timelineTemplate.name:'Composición manual recuperada.';
      silenceState=saved.silence&&/^[a-f0-9]{32}$/.test(saved.silence.id)&&Array.isArray(saved.silence.baseSegments)&&Array.isArray(saved.silence.result?.segments)?saved.silence:null;
      silencePendingId=/^[a-f0-9]{32}$/.test(saved.silence_pending||'')?saved.silence_pending:null;
      resultPreview=flow.result||null;pendingRender=flow.pending_render||null;pendingPreparation=!!flow.preparing;showResult=false;timelineInitialized=true;
      fillSilenceSettings(saved.silence_settings||silenceState?.params);fillFlowStyle();E('timelinePlayhead').max=d;
      E('timelineVideo').currentTime=segments[0].start;E('timelineDraftHint').textContent='Borrador recuperado.';
      if(silenceState)loadSilenceComparison();return true;
    }catch{return false;}
  }
  function snapTimelineTime(t){if(!timelineSegments.length)return 0;if(t<timelineSegments[0].start)return timelineSegments[0].start;for(const s of timelineSegments){if(t>=s.start-.01&&t<s.end-.02)return t;if(t<s.start)return s.start;}return timelineSegments[timelineSegments.length-1].end;}
  function timelineHistoryButtons(){E('timelineUndo').disabled=!timelineUndoStack.length;E('timelineRedo').disabled=!timelineRedoStack.length;}
  function saveTimelineUndo(){beginAdjusting();timelineUndoStack.push(JSON.stringify(timelineState()));if(timelineUndoStack.length>30)timelineUndoStack.shift();timelineRedoStack=[];timelineHistoryButtons();}
  function restoreTimelineState(raw){const previousId=silenceState?.id,s=JSON.parse(raw);timelineSegments=s.segments||[];timelineLayers=s.layers||[];timelineStyle=s.style||currentStyle();timelineAudioVolume=s.audio_volume??100;fillFlowStyle();silenceState=s.silence||null;if(silenceState)fillSilenceSettings(silenceState.params);if(previousId!==silenceState?.id)loadSilenceComparison();timelineSelected=null;renderTimeline();updateTimelineInspector();}
  function updateTimelineCursor(){if(studio)return;const v=showResult?E('timelineResultVideo'):E('timelineVideo'),sourceTime=showResult?outputToSource(v.currentTime):v.currentTime,t=Number.isFinite(sourceTime)?sourceTime:0;E('timelinePlayhead').value=Math.min(duration,t);E('timelineTime').textContent=format(t);const line=E('timelinePlayheadLine');if(line){const root=E('timelineTracks'),width=root.scrollWidth||root.getBoundingClientRect().width;line.style.left=(78+Math.max(0,width-78)*(duration?Math.min(1,t/duration):0))+'px';}E('timelinePlay').textContent=v.paused?'▶':'Ⅱ';E('timelinePlay').setAttribute('aria-label',v.paused?'Reproducir':'Pausar');}
  function renderTimeline(){
    if(studio){studio.render();return;}
    const d=duration||1,ruler=E('timelineRuler'),root=E('timelineTracks');if(!ruler||!root)return;ruler.replaceChildren();root.replaceChildren();
    const rulerWidth=ruler.clientWidth||root.clientWidth;for(let i=0;i<=4;i++){const mark=document.createElement('span');mark.style.left=(78+Math.max(0,rulerWidth-78)*i/4)+'px';mark.textContent=format(d*i/4);ruler.append(mark);}
    const addTrack=(label,items,type)=>{const row=document.createElement('div');row.className='timeline-track';const title=document.createElement('span');title.className='timeline-track-label';title.textContent=label;const lane=document.createElement('div');lane.className='timeline-track-lane';lane.onclick=e=>{if(type==='video'){const r=lane.getBoundingClientRect(),t=Math.max(0,Math.min(d,(e.clientX-r.left)/r.width*d));seekTimeline(t);}};row.append(title,lane);for(const item of items){const block=document.createElement('button');block.type='button';block.className='timeline-block '+type+(timelineSelected?.type===type&&timelineSelected.id===item.id?' selected':'');const start=item.start,end=item.end;block.style.left=(start/d*100)+'%';block.style.width=(Math.max(.5,(end-start)/d*100))+'%';block.textContent=type==='video'?(silenceState?'Voz '+(items.indexOf(item)+1):'Clip'):(type==='text'?item.text.slice(0,18):item.name||'Imagen');block.title=type==='video'?'Seleccionar segmento de video':(type==='text'?'Capa de texto · arrastra para mover y usa los bordes para recortar':'Capa de imagen · arrastra para mover y usa los bordes para recortar');block.onclick=e=>{if(silenceBusy)return;if(block.dataset.dragged){delete block.dataset.dragged;e.preventDefault();return;}e.stopPropagation();timelineSelected={type,id:item.id};seekTimeline(item.start);if(type==='video'){show('timelineLayerInspector',false);show('timelineVideoInspector',true);}else{show('timelineVideoInspector',false);show('timelineLayerInspector',true);}updateTimelineInspector();renderTimeline();};if(type!=='video'){for(const edge of ['start','end']){const handle=document.createElement('span');handle.className='timeline-resize-handle '+edge;handle.dataset.edge=edge;handle.setAttribute('aria-hidden','true');block.append(handle);}block.onpointerdown=e=>{const l=timelineLayers.find(x=>x.id===item.id);if(!l)return;beginAdjusting();e.preventDefault();e.stopPropagation();block.setPointerCapture(e.pointerId);const laneWidth=lane.getBoundingClientRect().width,originX=e.clientX,originStart=l.start,originEnd=l.end,edge=e.target.closest('[data-edge]')?.dataset.edge||'move',before=JSON.stringify(timelineState());let changed=false;block.onpointermove=ev=>{if(!block.hasPointerCapture(ev.pointerId)||!laneWidth)return;const delta=(ev.clientX-originX)/laneWidth*d;if(edge==='start')l.start=Math.max(range.start,Math.min(originStart+delta,originEnd-.1));else if(edge==='end')l.end=Math.min(range.end,Math.max(originEnd+delta,originStart+.1));else{const span=originEnd-originStart,lStart=Math.max(range.start,Math.min(range.end-span,originStart+delta));l.start=lStart;l.end=lStart+span;}changed=Math.abs(l.start-originStart)>.005||Math.abs(l.end-originEnd)>.005;block.style.left=(l.start/d*100)+'%';block.style.width=(Math.max(.5,(l.end-l.start)/d*100))+'%';startTimelinePreview();};block.onpointerup=ev=>{block.onpointermove(ev);if(block.hasPointerCapture(ev.pointerId))block.releasePointerCapture(ev.pointerId);if(changed){timelineUndoStack.push(before);if(timelineUndoStack.length>30)timelineUndoStack.shift();timelineRedoStack=[];timelineHistoryButtons();timelineSelected={type,id:item.id};renderTimeline();updateTimelineInspector();}block.onpointermove=block.onpointerup=null;block.dataset.dragged=changed?'1':'';};};}lane.append(block);}root.append(row);};
    addTrack('VIDEO',timelineSegments,'video');addTrack('AUDIO · ORIGINAL',timelineSegments,'video');
    timelineLayers.forEach(layer=>addTrack(layer.type==='text'?'TEXTO':'IMAGEN',[layer],layer.type));
    appendSilenceTrack(root,d);updateSilenceSummary();
    const line=document.createElement('div');line.id='timelinePlayheadLine';line.className='timeline-playhead';root.append(line);updateTimelineCursor();if(timelineReady)saveTimelineDraft();
  }
  function updateTimelineInspector(){
    if(studio){studio.inspect();return;}
    const selected=timelineSelected;show('timelineLayerInspector',!!selected&&selected.type!=='video');show('timelineVideoInspector',!!selected&&selected.type==='video');show('timelineSelectionHint',!selected);E('timelineDelete').disabled=!selected;
    if(!selected)return;
    if(selected.type==='video'){
      const s=timelineSegments.find(x=>x.id===selected.id);if(!s){timelineSelected=null;show('timelineVideoInspector',false);show('timelineSelectionHint',true);return;}
      E('timelineSegmentStart').value=s.start.toFixed(2);E('timelineSegmentEnd').value=s.end.toFixed(2);return;
    }
    const l=timelineLayers.find(x=>x.id===selected.id);if(!l){timelineSelected=null;show('timelineLayerInspector',false);show('timelineSelectionHint',true);return;}
    E('timelineLayerTitle').textContent=l.type==='text'?'Capa de texto':'Capa de imagen';E('timelineText').value=l.text||'';show('timelineTextField',l.type==='text');show('timelineSizeField',l.type==='text');show('timelineColorField',l.type==='text');show('timelineWidthField',true);
    E('timelineLayerStart').value=l.start.toFixed(2);E('timelineLayerEnd').value=l.end.toFixed(2);E('timelineLayerX').value=l.x;E('timelineLayerY').value=l.y;E('timelineLayerWidth').value=l.width;E('timelineLayerSize').value=l.size||48;E('timelineLayerColor').value=l.color||'#ffffff';
  }
  function wrapTimelineText(ctx,text,max){const out=[];let line='';for(const word of String(text).split(/\s+/)){const next=(line+' '+word).trim();if(line&&ctx.measureText(next).width>max){out.push(line);line=word;}else line=next;}if(line)out.push(line);return out;}
  function timelineImage(id){if(!id||timelineImageCache.has(id))return;timelineImageCache.set(id,null);api('/editing/logos/'+id).then(data=>{const img=new Image();img.onload=()=>{timelineImageCache.set(id,img);};img.src=data.data;}).catch(e=>error(e));}
  function startTimelinePreview(){if(studio){studio.start();return;}if(timelineFrame||typeof globalThis.requestAnimationFrame!=='function')return;const draw=()=>{if(!E('clipEditDialog').open||E('manualTimeline').classList.contains('hidden')){timelineFrame=0;return;}const c=E('timelineCanvas'),ctx=c.getContext('2d'),v=E('timelineVideo'),s=currentStyle();
      const ratio={vertical:16/9,square:1,landscape:9/16}[s.aspect]||(v.videoWidth?v.videoHeight/v.videoWidth:9/16);c.width=540;c.height=Math.round(540*ratio);ctx.fillStyle='#050706';ctx.fillRect(0,0,c.width,c.height);
      if(s.logo_id)timelineImage(s.logo_id);const logo=s.logo_id?timelineImageCache.get(s.logo_id):null;
      if(v.readyState>=2){
        if(logo&&s.logo_placement==='below_video'){
          const lw=c.width,lh=lw*logo.height/logo.width,maxH=(c.height-c.height*.1-lh)/1.1,scale=Math.min(c.width/v.videoWidth,maxH/v.videoHeight),w=v.videoWidth*scale,h=v.videoHeight*scale,x=(c.width-w)/2,y=(c.height-h-lh-h*.1)/2;
          ctx.drawImage(v,x,y,w,h);ctx.drawImage(logo,0,y+h+h*.1,lw,lh);
        }else{
          const scale=(s.fit==='cover'?Math.max:Math.min)(c.width/v.videoWidth,c.height/v.videoHeight)*(s.zoom||100)/100,w=v.videoWidth*scale,h=v.videoHeight*scale;
          ctx.drawImage(v,w<c.width?(c.width-w)/2:-(w-c.width)*(s.focus_x??50)/100,h<c.height?(c.height-h)/2:-(h-c.height)*(s.focus_y??50)/100,w,h);
          if(logo){const scale=Math.min(c.width*s.logo_width/100/logo.width,c.height*.9/logo.height),w=logo.width*scale,h=logo.height*scale;ctx.drawImage(logo,(c.width-w)*s.logo_x/100,(c.height-h)*s.logo_y/100,w,h);}
        }
      }
      if(s.title){ctx.font=`bold ${s.title_size*c.width/720}px sans-serif`;ctx.fillStyle=s.title_color;ctx.textAlign='center';ctx.fillText(s.title,c.width/2,c.height*s.title_y/100,c.width*.88);}
      const t=v.currentTime;for(const l of timelineLayers){if(t<l.start||t>l.end)continue;if(l.type==='image'){timelineImage(l.image_id);const img=timelineImageCache.get(l.image_id);if(img){const w=c.width*l.width/100,h=w*img.height/img.width;ctx.drawImage(img,(c.width-w)*l.x/100,(c.height-h)*l.y/100,w,h);}}else{const size=l.size*c.width/540,max=c.width*l.width/100;ctx.save();ctx.font=`700 ${size}px Manrope,Arial,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=Math.max(1,size*.07);ctx.strokeStyle='#111';ctx.fillStyle=l.color;const lines=wrapTimelineText(ctx,l.text,max),lineH=size*1.2,x=c.width*l.x/100,y=c.height*l.y/100;lines.forEach((line,i)=>{const yy=y+(i-(lines.length-1)/2)*lineH;ctx.strokeText(line,x,yy,max);ctx.fillText(line,x,yy,max);});ctx.restore();}}updateTimelineCursor();timelineFrame=requestAnimationFrame(draw);};timelineFrame=requestAnimationFrame(draw);}
  function addTimelineText(){if(studio){studio.addText();return;}if(!timelineReady){error('Espera a que cargue el video.');return;}if(timelineLayers.filter(x=>x.type!=='caption').length>=50){error('La línea de tiempo admite hasta 50 capas.');return;}saveTimelineUndo();const start=Math.max(range.start,Math.min(E('timelineVideo').currentTime,range.end-.1)),end=Math.min(range.end,start+4);const l={id:timelineId(),type:'text',name:'Texto',text:'Escribe tu texto',start,end,x:50,y:50,width:80,size:48,color:'#ffffff'};timelineLayers.push(l);timelineSelected={type:'text',id:l.id};renderTimeline();updateTimelineInspector();}
  function addTimelineImageLayer(imageId,name){if(studio){studio.addImage(imageId,name);return;}if(!timelineReady){error('Espera a que cargue el video.');return;}if(timelineLayers.filter(x=>x.type!=='caption').length>=50){error('La línea de tiempo admite hasta 50 capas.');return;}saveTimelineUndo();const start=Math.max(range.start,Math.min(E('timelineVideo').currentTime,range.end-.1)),layer={id:timelineId(),type:'image',name,image_id:imageId,start,end:Math.min(range.end,start+5),x:30,y:25,width:40};timelineLayers.push(layer);timelineSelected={type:'image',id:layer.id};timelineImage(imageId);renderTimeline();updateTimelineInspector();}
  function timelineLayerBounds(layer,c,ctx){if(layer.type==='image'){const img=timelineImageCache.get(layer.image_id);if(!img)return null;const w=c.width*layer.width/100,h=w*img.height/img.width,x=(c.width-w)*layer.x/100,y=(c.height-h)*layer.y/100;return{x,y,w,h};}const size=layer.size*c.width/540;ctx.save();ctx.font=`700 ${size}px Manrope,Arial,sans-serif`;const lines=wrapTimelineText(ctx,layer.text,c.width*layer.width/100),w=Math.min(c.width*layer.width/100,Math.max(12,...lines.map(line=>ctx.measureText(line).width))),h=lines.length*size*1.2;ctx.restore();return{x:c.width*layer.x/100-w/2,y:c.height*layer.y/100-h/2,w,h};}
  const timelineCanvas=E('timelineCanvas');let canvasDrag=null;
  timelineCanvas.onpointerdown=e=>{const c=timelineCanvas,rect=c.getBoundingClientRect(),px=(e.clientX-rect.left)*c.width/rect.width,py=(e.clientY-rect.top)*c.height/rect.height,t=E('timelineVideo').currentTime,ctx=c.getContext('2d');for(const l of [...timelineLayers].reverse()){if(t<l.start||t>l.end)continue;const box=timelineLayerBounds(l,c,ctx);if(!box||px<box.x||px>box.x+box.w||py<box.y||py>box.y+box.h)continue;e.preventDefault();c.setPointerCapture(e.pointerId);timelineSelected={type:l.type,id:l.id};updateTimelineInspector();const image=timelineImageCache.get(l.image_id);canvasDrag={pointer:e.pointerId,before:JSON.stringify(timelineState()),layer:l,changed:false,w:box.w,h:box.h,image:!!image};return;}};
  timelineCanvas.onpointermove=e=>{if(!canvasDrag||e.pointerId!==canvasDrag.pointer)return;const c=timelineCanvas,rect=c.getBoundingClientRect(),px=(e.clientX-rect.left)*c.width/rect.width,py=(e.clientY-rect.top)*c.height/rect.height,l=canvasDrag.layer;if(l.type==='text'){l.x=Math.max(0,Math.min(100,px/c.width*100));l.y=Math.max(0,Math.min(100,py/c.height*100));}else{l.x=Math.max(0,Math.min(100,(px-canvasDrag.w/2)/Math.max(1,c.width-canvasDrag.w)*100));l.y=Math.max(0,Math.min(100,(py-canvasDrag.h/2)/Math.max(1,c.height-canvasDrag.h)*100));}canvasDrag.changed=true;updateTimelineInspector();startTimelinePreview();};
  timelineCanvas.onpointerup=timelineCanvas.onpointercancel=e=>{if(!canvasDrag||e.pointerId!==canvasDrag.pointer)return;const drag=canvasDrag;canvasDrag=null;if(timelineCanvas.hasPointerCapture(e.pointerId))timelineCanvas.releasePointerCapture(e.pointerId);if(drag.changed){timelineUndoStack.push(drag.before);if(timelineUndoStack.length>30)timelineUndoStack.shift();timelineRedoStack=[];timelineHistoryButtons();renderTimeline();updateTimelineInspector();}};
  E('timelineAddText').onclick=addTimelineText;
  E('timelineAddImage').onclick=()=>E('timelineImageFile').click();E('timelineAddSavedImage').onclick=()=>{const item=(library?.logos||[]).find(x=>x.id===E('timelineImageLibrary').value);if(!item){error('Selecciona una imagen guardada.');return;}addTimelineImageLayer(item.id,item.name);};
  E('timelineImageFile').onchange=async()=>{const file=E('timelineImageFile').files[0];E('timelineImageFile').value='';if(!file)return;if(!timelineReady){error('Espera a que cargue el video.');return;}if(timelineLayers.filter(x=>x.type!=='caption').length>=50){error('La línea de tiempo admite hasta 50 capas.');return;}try{if(file.size>10*1024*1024)throw Error('La imagen original debe pesar 10 MB o menos.');if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Elige una imagen PNG, JPG o WebP.');let png=file;if(file.type!=='image/png'){const bitmap=await createImageBitmap(file);if(bitmap.width>4096||bitmap.height>4096)throw Error('La imagen no puede superar 4096×4096.');const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;c.getContext('2d').drawImage(bitmap,0,0);png=await new Promise(resolve=>c.toBlob(resolve,'image/png'));bitmap.close?.();}if(!png||png.size>2*1024*1024)throw Error('La imagen convertida debe pesar 2 MB o menos.');const bytes=new Uint8Array(await png.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));const item=await jsonPost('/editing/logos',{name:file.name.replace(/\.[^.]+$/,'')+'.png',data:btoa(binary)});if(!timelineReady)throw Error('Espera a que cargue el video.');library.logos=library.logos||[];library.logos=library.logos.filter(x=>x.id!==item.id);library.logos.unshift(item);populateTimelineImages(item.id);addTimelineImageLayer(item.id,file.name.replace(/\.[^.]+$/,''));}catch(e){error(e);}};
  E('timelineVideo').onloadedmetadata=()=>{
    const d=E('timelineVideo').duration;if(!Number.isFinite(d)||d<.25){error('El clip no tiene una duración válida.');return;}
    timelineReady=true;E('timelinePlay').disabled=false;E('timelinePlayhead').disabled=false;setSilenceBusy(false);renderTemplateCards();
    try{show('resumeTimelineDraft',!!globalThis.localStorage?.getItem(timelineDraftKey()));}catch{}
  };
  E('timelineVideo').onplay=()=>{const v=E('timelineVideo'),t=snapTimelineTime(v.currentTime);if(Math.abs(t-v.currentTime)>.02)v.currentTime=t;};E('timelineVideo').ontimeupdate=()=>{const v=E('timelineVideo');if(!v.paused){const t=snapTimelineTime(v.currentTime),last=timelineSegments[timelineSegments.length-1];if(last&&Math.abs(t-v.currentTime)>.02){if(t>=last.end-.02)v.pause();else v.currentTime=t;}}updateTimelineCursor();};E('timelineVideo').onseeked=updateTimelineCursor;
  E('timelinePlay').onclick=()=>{if(!timelineReady)return;const v=showResult?E('timelineResultVideo'):E('timelineVideo');if(v.paused){if(showResult&&v.currentTime>=v.duration-.03)v.currentTime=0;v.play().catch(error);}else v.pause();};
  E('timelinePlayhead').oninput=()=>{if(!timelineReady)return;seekTimeline(Number(E('timelinePlayhead').value));};
  E('timelineBase').onchange=async()=>{
    E('timelineBaseHint').textContent=E('timelineBase').value==='vertical'?'Clips Fuego Sencillos: primero corta las pausas; después añade 9:16, subtítulos y logo.':'El estilo Original conserva el encuadre; puedes cortar pausas y añadir tus capas.';
    renderTimeline();startTimelinePreview();
    if(E('timelineBase').value==='vertical'&&timelineReady&&!sameSilenceSettings())await analyzeSilences();
  };
  E('timelineSplit').onclick=()=>{if(!timelineReady)return;if(timelineSegments.length>=500){error('La línea de tiempo admite hasta 500 segmentos.');return;}const time=E('timelineVideo').currentTime;const s=timelineSegments.find(x=>time>x.start+.1&&time<x.end-.1);if(!s){error('Coloca el cabezal dentro de un segmento de video para dividirlo.');return;}saveTimelineUndo();const at=timelineSegments.indexOf(s),right={id:timelineId(),start:time,end:s.end};s.end=time;timelineSegments.splice(at+1,0,right);timelineSelected={type:'video',id:right.id};error('');renderTimeline();updateTimelineInspector();};
  E('timelineDelete').onclick=()=>{if(!timelineSelected)return;saveTimelineUndo();if(timelineSelected.type==='video'){if(timelineSegments.length===1){error('La línea de tiempo debe conservar al menos un segmento de video.');timelineUndoStack.pop();timelineHistoryButtons();return;}timelineSegments=timelineSegments.filter(s=>s.id!==timelineSelected.id);}else timelineLayers=timelineLayers.filter(l=>l.id!==timelineSelected.id);timelineSelected=null;E('timelineVideo').currentTime=snapTimelineTime(E('timelineVideo').currentTime);show('timelineLayerInspector',false);show('timelineVideoInspector',false);updateTimelineInspector();renderTimeline();};
  E('timelineUndo').onclick=()=>{if(!timelineUndoStack.length)return;timelineRedoStack.push(JSON.stringify(timelineState()));restoreTimelineState(timelineUndoStack.pop());timelineHistoryButtons();};
  E('timelineRedo').onclick=()=>{if(!timelineRedoStack.length)return;timelineUndoStack.push(JSON.stringify(timelineState()));restoreTimelineState(timelineRedoStack.pop());timelineHistoryButtons();};
  function updateTimelineLayer(key,value){beginAdjusting();const l=timelineLayers.find(x=>x.id===timelineSelected?.id);if(!l)return;if((typeof value==='number'&&!Number.isFinite(value)))return;if(key==='start')l.start=Math.max(range.start,Math.min(Number(value),l.end-.1));else if(key==='end')l.end=Math.min(range.end,Math.max(Number(value),l.start+.1));else if(key==='size')l.size=Math.max(12,Math.min(180,Number(value)));else if(key==='width')l.width=Math.max(1,Math.min(100,Number(value)));else if(key==='x'||key==='y')l[key]=Math.max(0,Math.min(100,Number(value)));else l[key]=value;}
  const layerFields=[['timelineText','text'],['timelineLayerStart','start'],['timelineLayerEnd','end'],['timelineLayerX','x'],['timelineLayerY','y'],['timelineLayerWidth','width'],['timelineLayerSize','size'],['timelineLayerColor','color']];
  for(const [id,key] of layerFields){const el=E(id);el.onfocus=el.onpointerdown=()=>{el.dataset.before=JSON.stringify(timelineState());};el.onchange=()=>{const before=el.dataset.before;if(before&&before!==JSON.stringify(timelineState())){timelineUndoStack.push(before);timelineRedoStack=[];timelineHistoryButtons();}updateTimelineLayer(key,key==='text'||key==='color'?el.value:Number(el.value));renderTimeline();updateTimelineInspector();};el.oninput=()=>{updateTimelineLayer(key,key==='text'||key==='color'?el.value:Number(el.value));startTimelinePreview();};}
  for(const [id,bound] of [['timelineSegmentStart','start'],['timelineSegmentEnd','end']]){const el=E(id);el.onchange=()=>{const s=timelineSegments.find(x=>x.id===timelineSelected?.id),value=Number(el.value);if(!s||!Number.isFinite(value))return;saveTimelineUndo();const at=timelineSegments.indexOf(s),low=at?timelineSegments[at-1].end:range.start,high=at<timelineSegments.length-1?timelineSegments[at+1].start:range.end;if(bound==='start')s.start=Math.max(low,Math.min(value,s.end-.1));else s.end=Math.min(high,Math.max(value,s.start+.1));E('timelineVideo').currentTime=snapTimelineTime(E('timelineVideo').currentTime);renderTimeline();updateTimelineInspector();};}
  E('timelineExport').onclick=async()=>{
    if(!timelineReady||flowBusy||silenceBusy)return;
    if((timelineTemplate||silenceState)&&!sameSilenceSettings()){await prepareComposition();return;}
    E('timelineExport').disabled=true;error('');
    try{
      const state=resultIsCurrent()?{id:resultPreview.id}:await jsonPost('/editing/renders',await renderPayload());
      taskId=state.id;step(4);await watchRender(taskId,++epoch);
    }catch(e){error(e);}finally{E('timelineExport').disabled=!timelineReady;}
  };
  E('clipEditFull').onclick=()=>{range={start:0,end:duration};drawRange();};
  E('clipEditNext').onclick=()=>{if(loaded){step(2);setLibraryMode('choose');E('clipEditVideo').currentTime=range.start;}};E('clipEditBack').onclick=()=>step(1);
  E('editSkill').onchange=E('editTemplate').onchange=()=>useRecipe();
  document.querySelectorAll('input[name="editMode"]').forEach(r=>r.onchange=()=>{if(r.checked&&r.value!=='automatic'){editMode=r.value;useRecipe();}});
  E('clearEditSubtitles').onclick=()=>{E('editSubtitles').value='';};
  async function versions(){
    const mine=epoch,rows=await api('/editing/renders?job='+job.id+'&clip='+encodeURIComponent(clip.file));
    if(mine!==epoch)return;E('clipEditVersions').replaceChildren();
    if(!rows.length){E('clipEditVersions').textContent='Todavía no hay versiones editadas.';return;}
    for(const row of rows){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=new Date(row.created*1000).toLocaleString('es-CO')+' · '+({complete:'Lista',failed:'Error',running:'Editando',queued:'En cola'}[row.status]||row.status);b.onclick=()=>{taskId=row.id;step(4);watchRender(row.id,++epoch);};E('clipEditVersions').append(b);}
  }
  async function open(j,c){
    if(assetBusy){message('Espera a que termine la importación de la receta.');return;}
    studio?.reset();templateCover='';coverAuto=true;showTemplateCover();E('templateSearch').value='';E('templateFilter').value='all';timelineAudioVolume=100;job=j;clip=c;timelineInitialized=false;flowBusy=false;pendingRender=null;pendingPreparation=false;timelineStyle={...defaults,caption:'none'};timelineTemplate=null;templateEditingId=null;templateRevision=null;resultPreview=null;showResult=false;show('resumeTimelineDraft',false);selectedTemplateId='';E('editTemplate').value='';E('clipEditRender').disabled=true;const mine=++epoch;loaded=false;duration=0;range={start:0,end:0};taskId=null;
    silenceState=null;silencePendingId=null;silenceBusy=false;fillSilenceSettings();show('silenceResults',false);show('silenceProgress',false);show('silenceResume',false);E('silenceError').textContent='';E('silenceStatus').textContent='Elige una plantilla o pulsa Analizar para ver los cortes.';E('silenceAnalyze').textContent='Analizar y cortar pausas';E('silenceAnalyze').disabled=true;E('silenceBefore').removeAttribute('src');E('silenceAfter').removeAttribute('src');
    timelineSegments=[];timelineLayers=[];timelineSelected=null;timelineUndoStack=[];timelineRedoStack=[];timelineImageCache.clear();timelineReady=false;for(const id of ['timelinePlay','timelinePlayhead','timelineAddText','timelineAddImage','timelineAddSavedImage','timelineSplit','timelineExport'])E(id).disabled=true;E('timelineBase').value='original';E('timelinePlayhead').value=0;E('clipEditTitle').textContent=c.title||'Editar clip';E('editSubtitles').value='';E('clipEditVideo').removeAttribute('src');E('timelineVideo').removeAttribute('src');E('clipEditOutput').removeAttribute('src');
    E('clipEditDialog').showModal();step(1);drawRange();
    try{if(!health?.individual_editing)throw Error('Actualiza el motor a 0.9.1 para editar clips.');await loadLibrary();const url=await signed(j.id,c.file);if(mine!==epoch)return;E('clipEditVideo').src=url;E('clipEditVideo').load();E('timelineVideo').src=url;E('timelineVideo').load();await versions();}
    catch(e){if(mine===epoch)error(e);}
  }
  function close(){++assetEpoch;uploadXHR?.abort();busy(false);E('clipEditDialog').close();}
  E('clipEditClose').onclick=close;
  E('clipEditDialog').addEventListener('cancel',()=>{++assetEpoch;uploadXHR?.abort();busy(false);});
  E('clipEditDialog').addEventListener('close',()=>{if(E('clipEditDialog').open)return;++epoch;studio?.stop();pause();if(referenceURL){URL.revokeObjectURL(referenceURL);referenceURL=null;}});
  function selectionUI(){show('clipSelection',selectMode);E('editSelectedClip').disabled=!selection;document.querySelectorAll('.clip-edit-selection').forEach(x=>x.classList.toggle('hidden',!selectMode));}
  E('editClips').onclick=()=>{selectMode=true;selectionUI();};
  E('cancelClipSelection').onclick=()=>{selectMode=false;selection=null;document.querySelectorAll('.clip-edit-checkbox').forEach(x=>x.checked=false);selectionUI();};
  E('editSelectedClip').onclick=()=>{if(selection&&currentJob)open(currentJob,selection);};
  window.ClipEditor={open,attach(j){if(currentJob?.id!==j.id){selectMode=false;selection=null;}currentJob=j;if(selection&&!j.clips.some(c=>c.file===selection.file))selection=null;E('editClips').disabled=!j.clips.length;selectionUI();},
    addCheckbox(body,j,c){const label=document.createElement('label');label.className='clip-edit-selection'+(selectMode?'':' hidden');const check=document.createElement('input');check.type='checkbox';check.className='clip-edit-checkbox';check.checked=selection?.file===c.file;check.setAttribute('aria-label','Seleccionar para editar: '+c.title);check.onchange=()=>{document.querySelectorAll('.clip-edit-checkbox').forEach(x=>{if(x!==check)x.checked=false;});selection=check.checked?c:null;selectionUI();};label.append(check,document.createTextNode(' Seleccionar para editar'));body.append(label);}
  };
  async function watchRender(id,mine){
    show('clipEditOutput',false);show('clipEditDownload',false);show('clipEditAgain',false);show('resumeClipEdit',false);error('');
    try{while(mine===epoch){const state=await api('/editing/tasks/'+id);if(mine!==epoch)return;
      E('clipEditProgress').value=state.progress||0;E('clipEditProgressText').textContent=state.message+(state.note?' '+state.note:'');
      if(state.status==='failed'){show('clipEditAgain',true);throw Error(state.message);}
      if(state.status==='complete'){E('clipEditOutput').src=base+state.url;E('clipEditDownload').href=base+state.url+'&download=1';show('clipEditOutput',true);show('clipEditDownload',true);show('clipEditAgain',true);await versions();return;}
      await new Promise(resolve=>setTimeout(resolve,1500));
    }}catch(e){if(mine===epoch){error(e);show('resumeClipEdit',true);}}
  }
  E('resumeClipEdit').onclick=()=>{if(taskId)return watchRender(taskId,++epoch);};
  E('clipEditAgain').onclick=()=>{++epoch;step(timelineInitialized?5:1);};
  E('clipEditRender').onclick=async()=>{
    const item=library?.templates?.find(x=>x.id===selectedTemplateId);if(!item||!timelineReady)return;
    if(timelineInitialized&&!confirm('Aplicar esta plantilla reemplazará las capas y cortes del borrador actual. ¿Continuar?'))return;
    const mine=epoch;E('clipEditRender').disabled=true;
    try{
      const fresh=gallery?await api('/editing/templates/'+item.id):item;
      if(mine!==epoch)return;
      if(fresh.available===false)throw Error('Faltan recursos de la plantilla: '+fresh.resources.filter(x=>!x.available).map(x=>x.name).join(', ')+'. Edita la plantilla para sustituirlos o retirarlos.');
      resetComposition(fresh);await prepareComposition(true);
    }catch(e){if(mine===epoch){error(e);try{await loadLibrary();}catch{}}}
    finally{if(mine===epoch)renderTemplateCards();}
  };
  function asset(kind){
    assetKind=kind;compiled=kind!=='skills';referenceId=null;step(3);E('editAssetName').value='';E('editSkillText').value='';assetSettings(kind==='templates'?settings():kind==='caption_styles'?Object.fromEntries(captionKeys.map(k=>[k,settings()[k]])):{});
    E('editAssetTitle').textContent=kind==='skills'?'Crear o importar skill':kind==='templates'?'Calibrar y guardar plantilla':'Guardar o importar estilo de subtítulos';
    show('editSkillFields',kind==='skills');show('editTemplateFields',kind==='templates');show('editCaptionStyleFields',kind==='caption_styles');show('editAssetProgress',false);show('editReferenceProgress',false);show('editReferenceVideo',false);
    for(const id of ['editAssetDescription','editAssetUnsupported','editAssetStatus'])E(id).textContent='';
    for(const id of ['importSkillFile','importTemplateFile','editReference'])E(id).value='';
    E('editTemplateLogoFile').value='';populateTemplateLogos(kind==='templates'?settings().logo_id:'');
    E('saveEditAsset').disabled=kind==='skills';
  }
  E('addEditSkill').onclick=()=>asset('skills');E('addEditTemplate').onclick=()=>asset('templates');
  function updateDeleteButtons(){
    if(!library)return;
    for(const [kind,select] of [['skills','editSkill'],['templates','editTemplate']]){
      const item=library[kind].find(x=>x.id===E(select).value);
      E(kind==='skills'?'deleteEditSkill':'deleteEditTemplate').disabled=!item||!!item.builtin||assetBusy;
    }
  }
  async function deleteRecipe(kind){
    const select=kind==='skills'?'editSkill':'editTemplate',item=library?.[kind]?.find(x=>x.id===E(select).value),current=settings();
    if(!item||item.builtin)return;
    const label=kind==='skills'?'skill':'plantilla';
    if(!confirm('¿Eliminar '+label+' «'+item.name+'» de forma permanente? No se podrá seleccionar en nuevas ediciones. Los clips y versiones ya exportados se conservarán.'))return;
    const button=E(kind==='skills'?'deleteEditSkill':'deleteEditTemplate');button.disabled=true;
    try{await api('/editing/'+kind+'/'+encodeURIComponent(item.id),{method:'DELETE'});await loadLibrary(kind,kind==='skills'?'clean':'original');fill(current);E('clipEditError').textContent='Se eliminó '+label+' «'+item.name+'». Los videos ya exportados se conservaron.';}
    catch(e){E('clipEditError').textContent=e.message;updateDeleteButtons();}
  }
  E('deleteEditSkill').onclick=()=>deleteRecipe('skills');E('deleteEditTemplate').onclick=()=>deleteRecipe('templates');
  E('cancelEditAsset').onclick=()=>{++assetEpoch;uploadXHR?.abort();busy(false);step(2);};
  E('editSkillText').oninput=()=>{compiled=false;E('saveEditAsset').disabled=true;};
  function busy(v){assetBusy=v;show('editSkillProgress',(v||compiled)&&assetKind==='skills');if(v){E('editAssetProgress').removeAttribute('value');E('editSkillProgress').removeAttribute('value');}for(const id of ['compileEditSkill','analyzeEditReference','importSkillFile','importTemplateFile','editReference','editAssetName','editSkillText','editAssetSettings','editTemplateLogo','editTemplateLogoFile'])E(id).disabled=v;E('saveEditAsset').disabled=v||!compiled;show('editAssetProgress',v);}
  const calibrationControls=new Map(),calibrationApplies=new Map();
  function assetSettings(value){
    E('editAssetSettings').value=JSON.stringify(value);E('editAssetControls').replaceChildren();calibrationControls.clear();calibrationApplies.clear();
    const labels={aspect:'Formato',fit:'Encuadre',caption:'Subtítulos',position:'Posición',font_size:'Tamaño de letra',color:'Color del texto',highlight:'Color destacado',normalize:'Normalizar audio',zoom:'Zoom (%)',focus_x:'Centro horizontal (%)',focus_y:'Centro vertical (%)',title:'Título',title_y:'Altura título (%)',title_size:'Tamaño título',title_color:'Color título',title_bg_enabled:'Fondo del título',title_bg_color:'Color de fondo',title_bg_shape:'Forma del fondo',title_bg_fit:'Ancho del fondo',title_bg_opacity:'Opacidad del fondo (%)',title_bg_padding:'Relleno del fondo (%)',logo_id:'ID de logo guardado',logo_x:'Logo horizontal (%)',logo_y:'Logo vertical (%)',logo_width:'Ancho logo (%)',remove_silence:'Eliminar silencios',silence_db:'Umbral (dB)',silence_min:'Silencio mínimo (s)',silence_padding:'Margen voz (s)',remove_fillers:'Eliminar muletillas',filler_words:'Lista de muletillas',fps:'FPS',caption_words:'Palabras por grupo',caption_y:'Altura subtítulos (%)',caption_outline:'Contorno',caption_shadow:'Sombra',caption_case:'Mayúsculas de subtítulos'};
    const choices={aspect:{original:'Original',vertical:'Vertical 9:16',square:'Cuadrado',landscape:'Horizontal'},fit:{contain:'Conservar todo',cover:'Recortar al centro'},caption:{none:'Sin subtítulos',plain:'Clásicos',pop:'Animados pop',karaoke:'Palabra destacada',fade:'Entrada suave',slide:'Entrada desde abajo'},position:{bottom:'Abajo',center:'Centro',top:'Arriba'},title_bg_shape:{square:'Cuadrado',rounded:'Redondeado'},title_bg_fit:{fit:'Acompañar el texto',wide:'Ancho fijo'},caption_case:{upper:'TT · MAYÚSCULAS',lower:'tt · minúsculas',title:'Tt · Iniciales en mayúscula'}};
    const categories={aspect:'Formato y encuadre',fit:'Formato y encuadre',zoom:'Formato y encuadre',focus_x:'Formato y encuadre',focus_y:'Formato y encuadre',title:'Título',title_y:'Título',title_size:'Título',title_color:'Título',title_bg_enabled:'Título',title_bg_color:'Título',title_bg_shape:'Título',title_bg_fit:'Título',title_bg_opacity:'Título',title_bg_padding:'Título',logo_x:'Logo',logo_y:'Logo',logo_width:'Logo',caption:'Subtítulos',position:'Subtítulos',font_size:'Subtítulos',color:'Subtítulos',highlight:'Subtítulos',caption_words:'Subtítulos',caption_y:'Subtítulos',caption_outline:'Subtítulos',caption_shadow:'Subtítulos',caption_case:'Subtítulos',normalize:'Audio y limpieza',remove_silence:'Audio y limpieza',silence_db:'Audio y limpieza',silence_min:'Audio y limpieza',silence_padding:'Audio y limpieza',remove_fillers:'Audio y limpieza',filler_words:'Audio y limpieza',fps:'Exportación'};
    const groupHelp={'Formato y encuadre':'Proporción final, recorte, zoom y centro del video.','Título':'Texto nuevo que se agregará encima del video.','Logo':'Posición y tamaño del PNG nuevo elegido arriba.','Subtítulos':'Estilo, aspecto y ubicación de los subtítulos.','Audio y limpieza':'Normaliza el volumen y recorta silencios o muletillas.','Exportación':'Cadencia del video final.'};
    const selected={...value},groupBodies=new Map();
    for(const key of Object.keys(labels).filter(k=>(assetKind!=='caption_styles'||captionKeys.includes(k))&&k!=='logo_id')){
      const groupName=categories[key]||'Otros';let body=groupBodies.get(groupName);if(!body){const details=document.createElement('details');details.className='edit-option-group';details.open=groupName==='Formato y encuadre';const summary=document.createElement('summary');summary.textContent=groupName;const help=document.createElement('p');help.className='hint';help.textContent=groupHelp[groupName]||'';body=document.createElement('div');details.append(summary,help,body);E('editAssetControls').append(details);groupBodies.set(groupName,body);}
      const label=document.createElement('label');label.textContent=labels[key];
      const control=document.createElement(choices[key]?'select':'input');control.setAttribute('aria-label',labels[key]);
      calibrationControls.set(key,control);
      if(choices[key])for(const [v,t] of Object.entries(choices[key])){const o=document.createElement('option');o.value=v;o.textContent=t;control.append(o);}
      else if(booleanKeys.includes(key))control.type='checkbox';else if(numberKeys.includes(key)){control.type='number';control.step='any';}else control.type=['color','highlight','title_color'].includes(key)?'color':'text';
      if(booleanKeys.includes(key))control.checked=value[key]??defaults[key];else control.value=value[key]??defaults[key];
      if(assetKind==='skills'||assetKind==='templates'){
        const apply=document.createElement('input');apply.type='checkbox';apply.checked=Object.hasOwn(value,key);apply.setAttribute('aria-label','Aplicar '+labels[key]);calibrationApplies.set(key,apply);control.disabled=!apply.checked;
        apply.onchange=()=>{control.disabled=!apply.checked;if(!apply.checked)delete selected[key];else selected[key]=booleanKeys.includes(key)?control.checked:numberKeys.includes(key)?Number(control.value):control.value;E('editAssetSettings').value=JSON.stringify(selected);updateTemplateCalibration();};
        label.append(apply,document.createTextNode(assetKind==='skills'?' Guardar ajuste':' Guardar este ajuste'));
      }
      control.oninput=control.onchange=()=>{selected[key]=booleanKeys.includes(key)?control.checked:numberKeys.includes(key)?Number(control.value):control.value;E('editAssetSettings').value=JSON.stringify(selected);updateTemplateCalibration();};label.append(control);body.append(label);
    }
    updateTemplateCalibration();
  }
  let calibrationLogoId='',calibrationLogo=null,calibrationLogoRect=null,calibrationTitleRect=null,calibrationVideoSize={w:0,h:0},calibrationDrag=null;
  function calibrationSettings(){let selected={};try{selected=JSON.parse(E('editAssetSettings').value||'{}');}catch{}return {...defaults,...selected,logo_id:E('editTemplateLogo')?.value||selected.logo_id||''};}
  async function updateTemplateCalibration(){
    const canvas=E('templateCalibrationCanvas'),video=E('editReferenceVideo');if(!canvas||typeof canvas.getContext!=='function'||assetKind!=='templates'||!referenceURL||E('editTemplateFields').classList.contains('hidden'))return;
    show('templateCalibration',!!referenceURL);const s=calibrationSettings();
    if(s.logo_id!==calibrationLogoId){calibrationLogoId=s.logo_id;calibrationLogo=null;if(calibrationLogoId)try{const data=await api('/editing/logos/'+calibrationLogoId);if(calibrationLogoId!==s.logo_id)return;calibrationLogo=new Image();calibrationLogo.onload=()=>drawTemplateCalibration();calibrationLogo.src=data.data;}catch{}}
    drawTemplateCalibration();
  }
  function drawTemplateCalibration(){
    const canvas=E('templateCalibrationCanvas'),video=E('editReferenceVideo');if(!canvas||typeof canvas.getContext!=='function'||assetKind!=='templates'||!referenceURL||E('editTemplateFields').classList.contains('hidden'))return;
    const s=calibrationSettings(),dim={vertical:[9,16],square:[1,1],landscape:[16,9]}[s.aspect]||[(video.videoWidth||9),(video.videoHeight||16)];
    canvas.width=450;canvas.height=Math.round(450*dim[1]/dim[0]);const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;ctx.fillStyle='#080b09';ctx.fillRect(0,0,w,h);calibrationLogoRect=null;calibrationTitleRect=null;
    if(video.readyState>=2&&video.videoWidth){const factor=(s.fit==='cover'?Math.max:Math.min)(w/video.videoWidth,h/video.videoHeight)*(Number(s.zoom)||100)/100,sw=video.videoWidth*factor,sh=video.videoHeight*factor;calibrationVideoSize={w:Math.max(0,sw-w),h:Math.max(0,sh-h)};ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();ctx.drawImage(video,sw<w?(w-sw)/2:-(sw-w)*(Number(s.focus_x)||0)/100,sh<h?(h-sh)/2:-(sh-h)*(Number(s.focus_y)||0)/100,sw,sh);ctx.restore();}
    if(calibrationLogo){const scale=Math.min(w*(Number(s.logo_width)||16)/100/calibrationLogo.width,h*.9/calibrationLogo.height),lw=calibrationLogo.width*scale,lh=calibrationLogo.height*scale,x=(w-lw)*(Number(s.logo_x)||0)/100,y=(h-lh)*(Number(s.logo_y)||0)/100;ctx.drawImage(calibrationLogo,x,y,lw,lh);calibrationLogoRect={x,y,w:lw,h:lh};}else{const lw=w*(Number(s.logo_width)||16)/100,lh=Math.max(32,lw*.36),x=(w-lw)*(Number(s.logo_x)||0)/100,y=(h-lh)*(Number(s.logo_y)||0)/100;ctx.save();ctx.strokeStyle='#c9f36a';ctx.setLineDash([8,6]);ctx.lineWidth=3;ctx.strokeRect(x,y,lw,lh);ctx.fillStyle='rgba(9,15,10,.78)';ctx.fillRect(x,y,lw,lh);ctx.fillStyle='#e7ffc0';ctx.font=`bold ${Math.max(14,w*.035)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('ARRASTRA AQUÍ EL PNG',x+lw/2,y+lh/2,lw-8);ctx.restore();calibrationLogoRect={x,y,w:lw,h:lh};}
    if(s.title){const size=Math.max(12,Number(s.title_size)||48)*w/720,pad=size*(Number(s.title_bg_padding)||0)/100,max=w*.9;ctx.font=`bold ${size}px sans-serif`;const words=String(s.title).split(/\s+/),lines=[];let line='';for(const word of words){const next=(line+' '+word).trim();if(line&&ctx.measureText(next).width>max){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);const lineH=size*1.2,boxW=s.title_bg_fit==='wide'?w*.9:Math.min(w*.9,Math.max(...lines.map(t=>ctx.measureText(t).width))+pad*2),boxH=lines.length*lineH+pad*2,x=(w-boxW)/2,y=Math.max(0,Math.min(h-boxH,h*(Number(s.title_y)||12)/100));
      if(s.title_bg_enabled){ctx.globalAlpha=(Number(s.title_bg_opacity)||100)/100;ctx.fillStyle=s.title_bg_color||'#ffffff';ctx.beginPath();const r=s.title_bg_shape==='rounded'?Math.min(size*.2,boxH/2):0;if(ctx.roundRect)ctx.roundRect(x,y,boxW,boxH,r);else ctx.rect(x,y,boxW,boxH);ctx.fill();ctx.globalAlpha=1;}
      ctx.fillStyle=s.title_color||'#ffffff';ctx.textAlign='center';ctx.textBaseline='middle';lines.forEach((t,i)=>ctx.fillText(t,w/2,y+pad+(i+.5)*lineH,max));calibrationTitleRect={x,y,w:boxW,h:boxH};}else{const boxW=w*.78,boxH=Math.max(42,w*.11),x=(w-boxW)/2,y=Math.max(0,Math.min(h-boxH,h*(Number(s.title_y)||12)/100));ctx.save();ctx.strokeStyle='#c9f36a';ctx.setLineDash([8,6]);ctx.lineWidth=3;ctx.strokeRect(x,y,boxW,boxH);ctx.fillStyle='rgba(9,15,10,.72)';ctx.fillRect(x,y,boxW,boxH);ctx.fillStyle='#e7ffc0';ctx.font=`bold ${Math.max(14,w*.035)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('ARRASTRA PARA UBICAR EL TÍTULO',w/2,y+boxH/2,boxW-8);ctx.restore();calibrationTitleRect={x,y,w:boxW,h:boxH};}
    if(s.caption!=='none'){ctx.font=`bold ${Math.max(12,Number(s.font_size)||42)*w/720}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=s.color||'#ffffff';ctx.strokeStyle='#111';ctx.lineWidth=3;const label=s.caption_case==='upper'?'CLIPFORGE':s.caption_case==='lower'?'clipforge':'ClipForge',y=h*(Number(s.caption_y)||84)/100;ctx.strokeText(label,w/2,y);ctx.fillText(label,w/2,y);}
  }
  function updateCalibrationSetting(key,value){const control=calibrationControls.get(key),apply=calibrationApplies.get(key);if(!control)return;if(apply&&!apply.checked){apply.checked=true;apply.dispatchEvent(new Event('change'));}control.disabled=false;control.value=String(value);control.dispatchEvent(new Event('input',{bubbles:true}));}
  const calibrationCanvas=E('templateCalibrationCanvas');
  calibrationCanvas?.addEventListener('pointerdown',event=>{const rect=calibrationCanvas.getBoundingClientRect(),scaleX=calibrationCanvas.width/rect.width,scaleY=calibrationCanvas.height/rect.height,x=(event.clientX-rect.left)*scaleX,y=(event.clientY-rect.top)*scaleY;if(calibrationLogoRect&&x>=calibrationLogoRect.x&&x<=calibrationLogoRect.x+calibrationLogoRect.w&&y>=calibrationLogoRect.y&&y<=calibrationLogoRect.y+calibrationLogoRect.h)calibrationDrag='logo';else if(calibrationTitleRect&&x>=calibrationTitleRect.x&&x<=calibrationTitleRect.x+calibrationTitleRect.w&&y>=calibrationTitleRect.y&&y<=calibrationTitleRect.y+calibrationTitleRect.h)calibrationDrag='title';else calibrationDrag='frame';calibrationCanvas.setPointerCapture(event.pointerId);calibrationCanvas.dataset.lastX=String(x);calibrationCanvas.dataset.lastY=String(y);});
  calibrationCanvas?.addEventListener('pointermove',event=>{if(!calibrationDrag)return;const rect=calibrationCanvas.getBoundingClientRect(),x=(event.clientX-rect.left)*calibrationCanvas.width/rect.width,y=(event.clientY-rect.top)*calibrationCanvas.height/rect.height,s=calibrationSettings(),dx=x-Number(calibrationCanvas.dataset.lastX),dy=y-Number(calibrationCanvas.dataset.lastY);if(calibrationDrag==='logo'&&calibrationLogoRect){updateCalibrationSetting('logo_x',Math.max(0,Math.min(100,Math.round((s.logo_x||0)+dx/Math.max(1,calibrationCanvas.width-calibrationLogoRect.w)*100))));updateCalibrationSetting('logo_y',Math.max(0,Math.min(100,Math.round((s.logo_y||0)+dy/Math.max(1,calibrationCanvas.height-calibrationLogoRect.h)*100))));}else if(calibrationDrag==='title'&&calibrationTitleRect){updateCalibrationSetting('title_y',Math.max(5,Math.min(95,Math.round((y-calibrationTitleRect.h/2)/calibrationCanvas.height*100))));}else if(calibrationDrag==='frame'){updateCalibrationSetting('focus_x',Math.max(0,Math.min(100,Math.round((s.focus_x||0)-dx/Math.max(1,calibrationVideoSize.w||calibrationCanvas.width)*100))));updateCalibrationSetting('focus_y',Math.max(0,Math.min(100,Math.round((s.focus_y||0)-dy/Math.max(1,calibrationVideoSize.h||calibrationCanvas.height)*100))));}calibrationCanvas.dataset.lastX=String(x);calibrationCanvas.dataset.lastY=String(y);});
  calibrationCanvas?.addEventListener('wheel',event=>{event.preventDefault();const s=calibrationSettings();updateCalibrationSetting('zoom',Math.max(50,Math.min(300,Math.round((Number(s.zoom)||100)+(event.deltaY<0?5:-5)))));},{passive:false});
  calibrationCanvas?.addEventListener('pointerup',()=>{calibrationDrag=null;});calibrationCanvas?.addEventListener('pointercancel',()=>{calibrationDrag=null;});
  async function watchAsset(id,mine=++assetEpoch){
    const started=Date.now();
    while(mine===assetEpoch){if(Date.now()-started>360000)throw Error('La consulta superó 6 minutos. Ya puedes volver al editor; el motor conserva la tarea. Revisa su conexión antes de reintentar.');const state=await api('/editing/tasks/'+id);if(mine!==assetEpoch)return;E('editAssetProgress').value=state.progress||0;if(assetKind==='templates')E('editReferenceProgress').value=state.progress||0;if(assetKind==='skills')E('editSkillProgress').value=state.progress||0;E('editAssetStatus').textContent=state.message+' · '+Math.round(state.progress||0)+'%';
      if(state.status==='failed')throw Error((state.message||'No se pudo interpretar la receta.').replace(/^(?:ValueError|TypeError|RuntimeError|Error):\s*/,''));
      if(state.status==='complete'){const result=state.result;if(!E('editAssetName').value&&result.name)E('editAssetName').value=result.name;const logoMeasured=['logo_x','logo_y','logo_width'].every(key=>Object.hasOwn(result.settings||{},key));if(assetKind==='templates'&&!logoMeasured)E('editTemplateLogo').value='';assetSettings({...result.settings,logo_id:assetKind==='templates'&&logoMeasured?E('editTemplateLogo').value:''});E('editAssetDescription').textContent=result.description||'';
        E('editAssetUnsupported').textContent=result.unsupported?.length?'Elementos que requieren revisión: '+result.unsupported.join(' · '):'';referenceId=result.reference_id||null;compiled=true;return;}
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
  }
  E('compileEditSkill').onclick=async()=>{const mine=++assetEpoch;busy(true);try{const task=await jsonPost('/editing/compile-skill',{name:E('editAssetName').value,instructions:E('editSkillText').value});if(mine===assetEpoch)await watchAsset(task.id,mine);}catch(e){if(mine===assetEpoch)E('editAssetStatus').textContent=e.message;}finally{if(mine===assetEpoch)busy(false);}};
  async function importRecipe(input,kind){
    try{const f=input.files[0];if(!f)return;if(f.size>20000)throw Error('Máximo 20 KB por receta.');const text=await f.text();
      if(!f.name.toLowerCase().endsWith('.json')){E('editSkillText').value=text;E('editAssetName').value=f.name.replace(/\.[^.]+$/,'');compiled=false;const mine=++assetEpoch;busy(true);try{const task=await jsonPost('/editing/compile-skill',{name:E('editAssetName').value,instructions:text});if(mine===assetEpoch)await watchAsset(task.id,mine);}finally{if(mine===assetEpoch)busy(false);}return;}
      const data=JSON.parse(text);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Receta JSON inválida.');
      E('editAssetName').value=data.name||f.name.replace(/\.[^.]+$/,'');assetSettings(data.settings||data);if(kind==='templates')populateTemplateLogos((data.settings||data).logo_id||'');
      if(kind==='skills')E('editSkillText').value=data.instructions||'Aplicar los ajustes importados.';
      compiled=true;E('saveEditAsset').disabled=false;E('editAssetStatus').textContent='Revisa los ajustes importados antes de guardar.';
    }catch(e){E('editAssetStatus').textContent=e.message;}
  }
  E('importSkillFile').onchange=()=>importRecipe(E('importSkillFile'),'skills');E('importTemplateFile').onchange=()=>importRecipe(E('importTemplateFile'),'templates');
  E('editReference').onchange=()=>{referenceId=null;const f=E('editReference').files[0];if(referenceURL)URL.revokeObjectURL(referenceURL);referenceURL=f?URL.createObjectURL(f):null;if(f){E('editReferenceVideo').src=referenceURL;E('editReferenceVideo').load();show('editReferenceVideo',true);}updateTemplateCalibration();};
  for(const event of ['loadeddata','seeked','timeupdate'])E('editReferenceVideo').addEventListener(event,drawTemplateCalibration);
  function populateTemplateLogos(selected=''){
    const select=E('editTemplateLogo');if(!select)return;select.replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent='Sin logo';select.append(empty);
    for(const item of library?.logos||[]){const option=document.createElement('option');option.value=item.id;option.textContent=item.name;select.append(option);}select.value=selected||'';
  }
  function syncTemplateLogo(){
    try{const value=JSON.parse(E('editAssetSettings').value||'{}');value.logo_id=E('editTemplateLogo').value;E('editAssetSettings').value=JSON.stringify(value);}catch{}
  }
  E('editTemplateLogo').onchange=()=>{syncTemplateLogo();updateTemplateCalibration();};
  E('editTemplateLogoFile').onchange=async()=>{
    const f=E('editTemplateLogoFile').files[0];if(!f)return;
    if(f.size>2*1024**2){E('editAssetStatus').textContent='El PNG puede pesar hasta 2 MB.';E('editTemplateLogoFile').value='';return;}
    busy(true);E('editAssetStatus').textContent='Guardando PNG…';
    try{const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('No se pudo leer el PNG.'));reader.readAsDataURL(f);});
      const item=await jsonPost('/editing/logos',{name:f.name,data});library.logos=library.logos||[];library.logos.push(item);populateTemplateLogos(item.id);syncTemplateLogo();updateTemplateCalibration();E('editAssetStatus').textContent='PNG guardado y asociado a esta plantilla.';
    }catch(e){E('editAssetStatus').textContent=e.message;}finally{busy(false);}
  };
  E('analyzeEditReference').onclick=async()=>{
    const f=E('editReference').files[0];if(!f){E('editAssetStatus').textContent='Selecciona primero un video de ejemplo.';return;}if(f.size>200*1024**2){E('editAssetStatus').textContent='La referencia debe pesar hasta 200 MB.';return;}
    const mine=++assetEpoch;busy(true);show('editReferenceProgress',true);E('editReferenceProgress').value=0;let id=null,uploaded=false;
    try{E('editAssetStatus').textContent='Subiendo referencia…';const task=await jsonPost('/editing/references',{name:E('editAssetName').value||f.name,mode:E('editReferenceMode').value||'local'});id=task.id;if(mine!==assetEpoch){api('/editing/tasks/'+id,{method:'DELETE'}).catch(()=>{});return;}
      await new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();uploadXHR=xhr;xhr.open('PUT',base+'/editing/references/'+id+'/source');xhr.setRequestHeader('Authorization','Bearer '+token);xhr.timeout=600000;
        xhr.upload.onprogress=e=>{if(e.lengthComputable){E('editReferenceProgress').value=e.loaded/e.total*100;E('editAssetProgress').value=e.loaded/e.total*100;E('editAssetStatus').textContent='Subiendo referencia · '+Math.round(e.loaded/e.total*100)+'%';}};
        xhr.onload=()=>{let data={};try{data=JSON.parse(xhr.responseText);}catch(e){}if(xhr.status>=200&&xhr.status<300)resolve();else reject(Error(data.error||'No se pudo subir.'));};xhr.onabort=xhr.onerror=xhr.ontimeout=()=>reject(Error('Se interrumpió la subida.'));xhr.send(f);});
      uploaded=true;if(mine!==assetEpoch)return;E('editAssetStatus').textContent='Analizando referencia…';await watchAsset(id,mine);
    }catch(e){if(mine===assetEpoch)E('editAssetStatus').textContent=e.message;if(id&&!uploaded)api('/editing/tasks/'+id,{method:'DELETE'}).catch(()=>{});}finally{if(mine===assetEpoch)busy(false);}
  };
  E('saveEditAsset').onclick=async()=>{
    if(!compiled)return;E('saveEditAsset').disabled=true;
    try{const current=settings(),savedSettings=JSON.parse(E('editAssetSettings').value);if(assetKind==='templates')savedSettings.logo_id=E('editTemplateLogo').value;const recipe=await jsonPost('/editing/'+assetKind,{name:E('editAssetName').value,instructions:E('editSkillText').value,settings:savedSettings,description:E('editAssetDescription').textContent,unsupported:E('editAssetUnsupported').textContent,reference_id:referenceId});if(assetKind==='caption_styles'){library=await api('/editing/library');populateExtras();E('editCaptionStyle').value=recipe.id;fill({...current,...recipe.settings});}else{await loadLibrary(assetKind,recipe.id);if(assetKind==='templates')fill(current);}step(2);}
    catch(e){E('editAssetStatus').textContent=e.message;}finally{E('saveEditAsset').disabled=false;}
  };
  function populateExtras(){
    for(const [id,items,label] of [['editLogo',library.logos||[],'Sin logo'],['editCaptionStyle',library.caption_styles||[],'Ajustes actuales']]){
      const old=E(id).value;E(id).replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent=label;E(id).append(empty);
      for(const item of items){const o=document.createElement('option');o.value=item.id;o.textContent=item.name;E(id).append(o);}E(id).value=old||'';
    }
  }
  function updatePreview(){
    if(!E('editCanvas').getContext)return;
    const id=E('editLogo').value;
    if(id!==previewLogo){previewLogo=id;logoImage=null;if(id)api('/editing/logos/'+id).then(data=>{if(id!==previewLogo)return;const img=new Image();img.onload=()=>{if(id===previewLogo)logoImage=img;};img.src=data.data;}).catch(error);}
    if(previewLoop)return;previewLoop=true;
    const draw=()=>{
      if(!E('clipEditDialog').open||E('clipEditOptions').classList.contains('hidden')){previewLoop=false;return;}
      const c=E('editCanvas'),ctx=c.getContext('2d'),v=E('clipEditVideo'),s=settings();
      const dim={vertical:[1080,1920],square:[1080,1080],landscape:[1920,1080]}[s.aspect]||[v.videoWidth||1920,v.videoHeight||1080];
      c.width=540;c.height=Math.round(540*dim[1]/dim[0]);const w=c.width,h=c.height;
      ctx.fillStyle='#080b09';ctx.fillRect(0,0,w,h);
      if(v.readyState>=2){const factor=(s.fit==='cover'?Math.max:Math.min)(w/v.videoWidth,h/v.videoHeight)*(s.zoom||100)/100;
        const sw=v.videoWidth*factor,sh=v.videoHeight*factor;
        ctx.drawImage(v,sw<w?(w-sw)/2:-(sw-w)*s.focus_x/100,sh<h?(h-sh)/2:-(sh-h)*s.focus_y/100,sw,sh);
      }
      if(logoImage){const scale=Math.min(w*s.logo_width/100/logoImage.width,h*.9/logoImage.height),lw=logoImage.width*scale,lh=logoImage.height*scale;ctx.drawImage(logoImage,(w-lw)*s.logo_x/100,(h-lh)*s.logo_y/100,lw,lh);}
      function text(t,y,size,color,scale=1){ctx.save();ctx.translate(w/2,y);ctx.scale(scale,scale);ctx.font=`bold ${size*w/720}px "DejaVu Sans",sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=s.caption_outline*w/360;ctx.strokeStyle='#101010';ctx.fillStyle=color;ctx.shadowColor='#000';ctx.shadowBlur=s.caption_shadow;if(ctx.lineWidth)ctx.strokeText(t,0,0,w*.84);ctx.fillText(t,0,0,w*.84);ctx.restore();}
      if(s.title){
        const px=s.title_size*w/720;ctx.font=`bold ${px}px "DejaVu Sans",sans-serif`;const max=w*.88,lines=[];let line='';
        for(const word of s.title.split(/\s+/)){if(ctx.measureText(word).width>max){if(line){lines.push(line);line='';}let part='';for(const ch of word){if(part&&ctx.measureText(part+ch).width>max){lines.push(part);part=ch;}else part+=ch;}if(part)line=part;continue;}const next=(line+' '+word).trim();if(line&&ctx.measureText(next).width>max){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);
        const gap=Math.max(2,px*.14),pad=px*s.title_bg_padding/100,heights=lines.map(t=>px*1.15),boxH=heights.reduce((a,b)=>a+b,0)+gap*(lines.length-1)+pad*2;
        const boxW=s.title_bg_fit==='wide'?w*.9:Math.min(w*.9,Math.max(...lines.map(t=>ctx.measureText(t).width))+pad*2),x=(w-boxW)/2,y=Math.min(Math.max(0,h-boxH),Math.max(0,h*s.title_y/100));
        if(s.title_bg_enabled){ctx.save();ctx.globalAlpha=s.title_bg_opacity/100;ctx.fillStyle=s.title_bg_color;const radius=s.title_bg_shape==='rounded'?Math.min(px*.24,boxH/2,boxW/2):0;ctx.beginPath();ctx.moveTo(x+radius,y);ctx.arcTo(x+boxW,y,x+boxW,y+boxH,radius);ctx.arcTo(x+boxW,y+boxH,x,y+boxH,radius);ctx.arcTo(x,y+boxH,x,y,radius);ctx.arcTo(x,y,x+boxW,y,radius);ctx.closePath();ctx.fill();ctx.restore();}
        lines.forEach((t,i)=>text(t,y+pad+(i+.5)*(px*1.15+gap)-gap/2,s.title_size,s.title_color));
      }
      if(s.caption!=='none'){
        const t=(Date.now()%1800)/1800,cy=s.caption_y!==84?s.caption_y:({top:16,center:50,bottom:84}[s.position]||84);
        ctx.globalAlpha=s.caption==='fade'?Math.min(1,t*8,(1-t)*8):1;
        text('ClipForge',h*cy/100+(s.caption==='slide'?Math.max(0,1-t*8)*20:0),s.font_size,s.caption==='karaoke'&&t>.4?s.highlight:s.color,s.caption==='pop'?Math.min(1,.85+t*2):1);ctx.globalAlpha=1;
      }
      window.requestAnimationFrame(draw);
    };window.requestAnimationFrame(draw);
  }
  for(const id of Object.values(fields))E(id).addEventListener('input',updatePreview);
  E('editPosition').addEventListener('change',()=>{E('editCaptionY').value={top:16,center:50,bottom:84}[E('editPosition').value];updatePreview();});
  E('editPreviewFrame').onclick=()=>{E('clipEditVideo').currentTime=range.start;updatePreview();};
  E('saveCurrentTemplate').onclick=()=>asset('templates');
  E('saveCaptionStyle').onclick=()=>asset('caption_styles');
  E('editCaptionStyle').onchange=()=>{const item=(library.caption_styles||[]).find(x=>x.id===E('editCaptionStyle').value);if(item)fill({...settings(),...item.settings});};
  E('importCaptionStyle').onchange=async()=>{
    const f=E('importCaptionStyle').files[0];if(!f)return;compiled=false;busy(true);
    try{if(f.size>200000)throw Error('Máximo 200 KB por estilo.');const r=await jsonPost('/editing/parse-caption-style',{text:await f.text()});assetSettings(r.settings);E('editAssetName').value=f.name.replace(/\.[^.]+$/,'');E('editAssetDescription').textContent=r.description;E('editAssetUnsupported').textContent=r.unsupported.join(' · ');compiled=true;}
    catch(e){E('editAssetStatus').textContent=e.message;}finally{busy(false);}
  };
  E('editLogoFile').onchange=async()=>{
    const f=E('editLogoFile').files[0];if(!f)return;E('editLogoFile').disabled=true;error('Guardando PNG…');
    try{if(f.size>2*1024*1024)throw Error('PNG: máximo 2 MB.');
      const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('No se pudo leer el PNG.'));reader.readAsDataURL(f);});
      const item=await jsonPost('/editing/logos',{name:f.name,data});library.logos=library.logos||[];library.logos.push(item);populateExtras();E('editLogo').value=item.id;updatePreview();error('PNG guardado. Se incluirá al guardar la plantilla.');
    }catch(e){error(e);}finally{E('editLogoFile').disabled=false;}
  };
  E('exportEditTemplate').onclick=()=>{
    const item={name:clip?.title||'Mi plantilla',settings:settings()};const blob=new Blob([JSON.stringify(item,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='clipforge-plantilla.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    error(item.settings.logo_id?'Ajustes exportados. El PNG permanece guardado en este motor; en otro motor deberás cargarlo de nuevo.':'Ajustes exportados.');
  };

  if(window.ClipStudio&&window.TimelineModel)studio=window.ClipStudio.create({
    E,id:timelineId,format,base:()=>base,token:()=>token,api:(...args)=>api(...args),post:jsonPost,error,
    get:()=>({range,segments:timelineSegments,layers:timelineLayers,selected:timelineSelected,style:currentStyle(),silence:silenceState,library,initialized:timelineInitialized,ready:timelineReady,busy:silenceBusy||flowBusy,step:flowStep,audioVolume:timelineAudioVolume,result:showResult&&resultIsCurrent()?resultPreview:null,renderId:resultPreview?.id}),
    set:next=>{if(next.segments)timelineSegments=next.segments;if(next.layers)timelineLayers=next.layers;},
    select:value=>{timelineSelected=value;},
    restoreGap:restoreSilenceGap,summary:updateSilenceSummary,adjust:beginAdjusting,draft:saveTimelineDraft,snapshot:()=>JSON.stringify(timelineState()),restore:restoreTimelineState,
    reloadLibrary:async()=>{await loadLibrary();populateTimelineImages();},
    commit:(next,before)=>{
      if(before){beginAdjusting();timelineUndoStack.push(before);if(timelineUndoStack.length>30)timelineUndoStack.shift();timelineRedoStack=[];timelineHistoryButtons();}
      else saveTimelineUndo();
      if(next.segments)timelineSegments=next.segments;
      if(next.layers)timelineLayers=next.layers;
      if('selected' in next)timelineSelected=next.selected;
      if('audioVolume' in next)timelineAudioVolume=next.audioVolume;
      if(next.style){timelineStyle=next.style;fillFlowStyle();}
      saveTimelineDraft();
    }
  });
  if(window.TemplateGallery)gallery=window.TemplateGallery.create({E,summary:templateSummary,refresh:renderTemplateCards,
    select:item=>{selectedTemplateId=item.id;E('editTemplate').value=item.id;useRecipe();},edit:enterTemplateEditor,remove:deleteFlowTemplate});
})();
