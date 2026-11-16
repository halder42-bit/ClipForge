/* Individual editor. Recipes are data, never executable browser code. */
(()=>{
  const E=id=>document.getElementById(id);
  let job=null,clip=null,library=null,range={start:0,end:0},duration=0,loaded=false,epoch=0,taskId=null;
  let selectMode=false,selection=null,currentJob=null,assetKind=null,assetBusy=false,compiled=false,referenceId=null,referenceURL=null;
  const defaults={aspect:'original',fit:'contain',caption:'pop',font_size:42,color:'#ffffff',highlight:'#ffdc43',position:'bottom',normalize:false};
  const fields={aspect:'editAspect',fit:'editFit',caption:'editCaption',font_size:'editFontSize',color:'editColor',highlight:'editHighlight',position:'editPosition',normalize:'editNormalize'};
  const jsonPost=(url,data)=>api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const show=(id,yes)=>E(id).classList.toggle('hidden',!yes);
  const error=e=>{E('clipEditError').textContent=e?.message||String(e||'');};
  const format=n=>{const m=Math.floor(n/60);return String(m).padStart(2,'0')+':'+(n%60).toFixed(2).padStart(5,'0');};
  const pause=()=>{E('clipEditVideo').pause();E('clipEditOutput').pause();E('editReferenceVideo').pause();};
  function step(n){
    pause();for(const [id,k] of [['clipEditTrim',1],['clipEditOptions',2],['editAssetForm',3],['clipEditRenderState',4]])show(id,n===k);
    E('editStepLabel').textContent=({1:'1 · Selecciona el tramo',2:'2 · Configura la edición',3:'Biblioteca de edición',4:'3 · Tu clip editado'})[n];error('');
  }
  function settings(){const s={};for(const [k,id] of Object.entries(fields))s[k]=k==='normalize'?E(id).checked:k==='font_size'?Number(E(id).value):E(id).value;return s;}
  function fill(s){for(const [k,id] of Object.entries(fields)){if(k==='normalize')E(id).checked=!!s[k];else E(id).value=s[k];}}
  function useRecipe(){
    const skill=library.skills.find(x=>x.id===E('editSkill').value),template=library.templates.find(x=>x.id===E('editTemplate').value);
    fill({...defaults,...template?.settings,...skill?.settings});
    E('editSkillInfo').textContent=(skill?.instructions||'')+(skill?.unsupported?' · '+skill.unsupported:'');E('editTemplateInfo').textContent=(template?.description||'Ajusta el estilo antes de editar.')+(template?.unsupported?' · '+template.unsupported:'');
  }
  async function loadLibrary(kind,id){
    const oldSkill=E('editSkill').value,oldTemplate=E('editTemplate').value;
    library=await api('/editing/library');
    for(const [k,target] of [['skills','editSkill'],['templates','editTemplate']]){
      E(target).replaceChildren();for(const item of library[k]){const o=document.createElement('option');o.value=item.id;o.textContent=item.name;E(target).append(o);}
      E(target).value=kind===k?id:(k==='skills'?oldSkill||'clean':oldTemplate||'original');
    }
    useRecipe();
  }
  function drawRange(){
    const d=duration||1;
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
  E('clipEditVideo').onloadedmetadata=()=>{
    const d=E('clipEditVideo').duration;if(!Number.isFinite(d)||d<.25){error('El clip no tiene una duración válida.');return;}
    duration=d;range={start:0,end:d};loaded=true;drawRange();
  };
  E('clipEditVideo').onerror=()=>{loaded=false;drawRange();error('No se pudo cargar el clip. Vuelve a abrir Editar para renovar el enlace.');};
  E('clipEditVideo').ontimeupdate=()=>{if(loaded&&E('clipEditVideo').currentTime>range.end){E('clipEditVideo').pause();E('clipEditVideo').currentTime=range.start;}};
  E('clipEditVideo').onplay=()=>{if(E('clipEditVideo').currentTime<range.start||E('clipEditVideo').currentTime>=range.end)E('clipEditVideo').currentTime=range.start;};
  E('clipEditFull').onclick=()=>{range={start:0,end:duration};drawRange();};
  E('clipEditNext').onclick=()=>{if(loaded)step(2);};E('clipEditBack').onclick=()=>step(1);
  E('editSkill').onchange=E('editTemplate').onchange=useRecipe;
  E('clearEditSubtitles').onclick=()=>{E('editSubtitles').value='';};
  async function versions(){
    const mine=epoch,rows=await api('/editing/renders?job='+job.id+'&clip='+encodeURIComponent(clip.file));
    if(mine!==epoch)return;E('clipEditVersions').replaceChildren();
    if(!rows.length){E('clipEditVersions').textContent='Todavía no hay versiones editadas.';return;}
    for(const row of rows){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=new Date(row.created*1000).toLocaleString('es-CO')+' · '+({complete:'Lista',failed:'Error',running:'Editando',queued:'En cola'}[row.status]||row.status);b.onclick=()=>{taskId=row.id;step(4);watchRender(row.id,++epoch);};E('clipEditVersions').append(b);}
  }
  async function open(j,c){
    if(assetBusy){message('Espera a que termine la importación de la receta.');return;}
    job=j;clip=c;const mine=++epoch;loaded=false;duration=0;range={start:0,end:0};taskId=null;
    E('clipEditTitle').textContent=c.title||'Editar clip';E('editSubtitles').value='';E('clipEditVideo').removeAttribute('src');E('clipEditOutput').removeAttribute('src');
    E('clipEditDialog').showModal();step(1);drawRange();
    try{if(!health?.individual_editing)throw Error('Actualiza el motor a 0.7.1 para editar clips.');await loadLibrary();const url=await signed(j.id,c.file);if(mine!==epoch)return;E('clipEditVideo').src=url;E('clipEditVideo').load();await versions();}
    catch(e){if(mine===epoch)error(e);}
  }
  function close(){if(assetBusy){error('Espera a que termine el análisis o la subida de la receta.');return;}E('clipEditDialog').close();}
  E('clipEditClose').onclick=close;
  E('clipEditDialog').addEventListener('cancel',e=>{if(assetBusy){e.preventDefault();error('Espera a que termine el análisis de la receta.');}});
  E('clipEditDialog').addEventListener('close',()=>{++epoch;pause();if(referenceURL){URL.revokeObjectURL(referenceURL);referenceURL=null;}});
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
  E('clipEditAgain').onclick=()=>{++epoch;step(2);};
  E('clipEditRender').onclick=async()=>{
    E('clipEditRender').disabled=true;error('');
    try{let subtitles='';const file=E('editSubtitles').files[0];if(file){if(file.size>200000)throw Error('Subtítulos: máximo 200 KB.');subtitles=await file.text();}
      const state=await jsonPost('/editing/renders',{job_id:job.id,clip:clip.file,start:range.start,end:range.end,skill_id:E('editSkill').value,template_id:E('editTemplate').value,overrides:settings(),subtitles});
      taskId=state.id;step(4);await watchRender(taskId,++epoch);
    }catch(e){error(e);}finally{E('clipEditRender').disabled=false;}
  };
  function asset(kind){
    assetKind=kind;compiled=kind==='templates';referenceId=null;step(3);E('editAssetName').value='';E('editSkillText').value='';assetSettings(kind==='templates'?settings():{});
    E('editAssetTitle').textContent=kind==='skills'?'Crear o importar skill':'Crear o importar plantilla';
    show('editSkillFields',kind==='skills');show('editTemplateFields',kind==='templates');show('editAssetProgress',false);show('editReferenceVideo',false);
    for(const id of ['editAssetDescription','editAssetUnsupported','editAssetStatus'])E(id).textContent='';
    for(const id of ['importSkillFile','importTemplateFile','editReference'])E(id).value='';
    E('saveEditAsset').disabled=kind==='skills';
  }
  E('addEditSkill').onclick=()=>asset('skills');E('addEditTemplate').onclick=()=>asset('templates');
  E('cancelEditAsset').onclick=()=>{if(!assetBusy)step(2);};
  E('editSkillText').oninput=()=>{compiled=false;E('saveEditAsset').disabled=true;};
  function busy(v){assetBusy=v;for(const id of ['compileEditSkill','analyzeEditReference','cancelEditAsset','importSkillFile','importTemplateFile','editReference','editAssetName','editSkillText','editAssetSettings'])E(id).disabled=v;E('saveEditAsset').disabled=v||!compiled;show('editAssetProgress',v);}
  function assetSettings(value){
    E('editAssetSettings').value=JSON.stringify(value);E('editAssetControls').replaceChildren();
    const labels={aspect:'Formato',fit:'Encuadre',caption:'Subtítulos',position:'Posición',font_size:'Tamaño de letra',color:'Color del texto',highlight:'Color destacado',normalize:'Normalizar audio'};
    const choices={aspect:{original:'Original',vertical:'Vertical 9:16',square:'Cuadrado',landscape:'Horizontal'},fit:{contain:'Conservar todo',cover:'Recortar al centro'},caption:{none:'Sin subtítulos',plain:'Clásicos',pop:'Animados pop',karaoke:'Palabra destacada'},position:{bottom:'Abajo',center:'Centro',top:'Arriba'}};
    const selected={...value};
    for(const key of Object.keys(labels)){
      const label=document.createElement('label');label.textContent=labels[key];
      const control=document.createElement(choices[key]?'select':'input');control.setAttribute('aria-label',labels[key]);
      if(choices[key])for(const [v,t] of Object.entries(choices[key])){const o=document.createElement('option');o.value=v;o.textContent=t;control.append(o);}
      else if(key==='normalize')control.type='checkbox';else if(key==='font_size'){control.type='number';control.min=20;control.max=80;}else control.type='color';
      if(key==='normalize')control.checked=value[key]??defaults[key];else control.value=value[key]??defaults[key];
      if(assetKind==='skills'){
        const apply=document.createElement('input');apply.type='checkbox';apply.checked=Object.hasOwn(value,key);apply.setAttribute('aria-label','Aplicar '+labels[key]);control.disabled=!apply.checked;
        apply.onchange=()=>{control.disabled=!apply.checked;if(!apply.checked)delete selected[key];else selected[key]=key==='normalize'?control.checked:key==='font_size'?Number(control.value):control.value;E('editAssetSettings').value=JSON.stringify(selected);};
        label.append(apply,document.createTextNode(' Aplicar (sin marcar: heredar plantilla)'));
      }
      control.onchange=()=>{selected[key]=key==='normalize'?control.checked:key==='font_size'?Number(control.value):control.value;E('editAssetSettings').value=JSON.stringify(selected);};label.append(control);E('editAssetControls').append(label);
    }
  }
  async function watchAsset(id){
    while(true){const state=await api('/editing/tasks/'+id);E('editAssetProgress').value=state.progress||0;E('editAssetStatus').textContent=state.message;
      if(state.status==='failed')throw Error(state.message);
      if(state.status==='complete'){const result=state.result;assetSettings(result.settings);E('editAssetDescription').textContent=result.description||'';
        E('editAssetUnsupported').textContent=result.unsupported?.length?'No se aplicará: '+result.unsupported.join(' · '):'';referenceId=result.reference_id||null;compiled=true;return;}
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
  }
  E('compileEditSkill').onclick=async()=>{busy(true);try{const task=await jsonPost('/editing/compile-skill',{name:E('editAssetName').value,instructions:E('editSkillText').value});await watchAsset(task.id);}catch(e){E('editAssetStatus').textContent=e.message;}finally{busy(false);}};
  async function importRecipe(input,kind){
    try{const f=input.files[0];if(!f)return;if(f.size>20000)throw Error('Máximo 20 KB por receta.');const text=await f.text();
      if(kind==='skills'&&!f.name.toLowerCase().endsWith('.json')){E('editSkillText').value=text;E('editAssetName').value=f.name.replace(/\.[^.]+$/,'');compiled=false;E('saveEditAsset').disabled=true;return;}
      const data=JSON.parse(text);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Receta JSON inválida.');
      E('editAssetName').value=data.name||f.name.replace(/\.[^.]+$/,'');assetSettings(data.settings||data);
      if(kind==='skills')E('editSkillText').value=data.instructions||'Aplicar los ajustes importados.';
      compiled=true;E('saveEditAsset').disabled=false;E('editAssetStatus').textContent='Revisa los ajustes importados antes de guardar.';
    }catch(e){E('editAssetStatus').textContent=e.message;}
  }
  E('importSkillFile').onchange=()=>importRecipe(E('importSkillFile'),'skills');E('importTemplateFile').onchange=()=>importRecipe(E('importTemplateFile'),'templates');
  E('editReference').onchange=()=>{referenceId=null;const f=E('editReference').files[0];if(referenceURL)URL.revokeObjectURL(referenceURL);referenceURL=f?URL.createObjectURL(f):null;if(f){E('editReferenceVideo').src=referenceURL;show('editReferenceVideo',true);}};
  E('analyzeEditReference').onclick=async()=>{
    const f=E('editReference').files[0];if(!f){E('editAssetStatus').textContent='Selecciona primero un video de ejemplo.';return;}if(f.size>200*1024**2){E('editAssetStatus').textContent='La referencia debe pesar hasta 200 MB.';return;}
    busy(true);let id=null,uploaded=false;
    try{E('editAssetStatus').textContent='Subiendo referencia…';const task=await jsonPost('/editing/references',{name:E('editAssetName').value||f.name});id=task.id;
      await new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('PUT',base+'/editing/references/'+id+'/source');xhr.setRequestHeader('Authorization','Bearer '+token);xhr.timeout=600000;
        xhr.upload.onprogress=e=>{if(e.lengthComputable){E('editAssetProgress').value=e.loaded/e.total*100;E('editAssetStatus').textContent='Subiendo referencia · '+Math.round(e.loaded/e.total*100)+'%';}};
        xhr.onload=()=>{let data={};try{data=JSON.parse(xhr.responseText);}catch(e){}if(xhr.status>=200&&xhr.status<300)resolve();else reject(Error(data.error||'No se pudo subir.'));};xhr.onerror=xhr.ontimeout=()=>reject(Error('Se interrumpió la subida.'));xhr.send(f);});
      uploaded=true;E('editAssetStatus').textContent='Analizando referencia…';await watchAsset(id);
    }catch(e){E('editAssetStatus').textContent=e.message;if(id&&!uploaded)api('/editing/tasks/'+id,{method:'DELETE'}).catch(()=>{});}finally{busy(false);}
  };
  E('saveEditAsset').onclick=async()=>{
    if(!compiled)return;E('saveEditAsset').disabled=true;
    try{const recipe=await jsonPost('/editing/'+assetKind,{name:E('editAssetName').value,instructions:E('editSkillText').value,settings:JSON.parse(E('editAssetSettings').value),description:E('editAssetDescription').textContent,unsupported:E('editAssetUnsupported').textContent,reference_id:referenceId});await loadLibrary(assetKind,recipe.id);step(2);}
    catch(e){E('editAssetStatus').textContent=e.message;}finally{E('saveEditAsset').disabled=false;}
  };
})();

