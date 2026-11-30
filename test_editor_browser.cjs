// Real browser and isolated engine. Only analysis/render work is replaced by controlled replies.
const {chromium}=require('playwright');
const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clipforge-browser-')),job=path.join(root,'a'.repeat(32));fs.mkdirSync(job);
 const source=path.join(job,'clip-001.mp4');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=30','-t','3','-c:v','libx264','-pix_fmt','yuv420p','-y',source]);
 const movie=fs.readFileSync(source);
 fs.writeFileSync(path.join(job,'job.json'),JSON.stringify({id:'a'.repeat(32),name:'Demo',status:'complete',created:Date.now()/1000,config:{language:'es'},clips:[{file:'clip-001.mp4',title:'Demo',start:0,end:3}]}));
 const server=spawn('python',['server/app.py'],{env:{...process.env,DATA_DIR:root,APP_TOKEN:'browser-test-token-at-least-24-characters',PORT:'8069',GEMINI_API_KEY:''},stdio:'ignore'});
 let browser,page;const errors=[],requests=[],tasks=new Map();let seq=0,failSilence=false,acceptDialog=true;
 fs.mkdirSync('test-artifacts',{recursive:true});
 try{
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:8069')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>acceptDialog?dialog.accept():dialog.dismiss());
  await page.route('**/browser-result.mp4',route=>route.fulfill({status:200,contentType:'video/mp4',body:movie}));
  await page.route('**/editing/silences',async route=>{
   const data=JSON.parse(route.request().postData());requests.push({kind:'silence',data});const id=(++seq).toString(16).padStart(32,'0');
   const length=data.end-data.start,segments=data.preview_only?data.segments:[{start:data.start,end:data.start+length*.3},{start:data.start+length*.7,end:data.end}];
   tasks.set(id,failSilence?{id,status:'failed',message:'Falló FFmpeg: prueba de error visible'}:{id,kind:'silence',status:'complete',progress:100,message:'Cortes listos. Revisa los segmentos.',url:'/browser-result.mp4',config:{base_segments:[[data.start,data.end]]},result:{segments,original_duration:length,final_duration:segments.reduce((n,s)=>n+s.end-s.start,0),settings:data.settings,crossfade_ms:20}});
   await route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({id,status:'queued'})});
  });
  await page.route(/\/editing\/tasks\/[a-f0-9]{32}$/,async route=>{
   const task=tasks.get(route.request().url().split('/').at(-1));if(!task)return route.continue();
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(task)});
  });
  await page.route('**/editing/renders*',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   const data=JSON.parse(route.request().postData());requests.push({kind:'render',data});const id=(++seq).toString(16).padStart(32,'0');
   tasks.set(id,{id,kind:'render',status:'complete',progress:100,message:'Resultado listo',url:'/browser-result.mp4'});
   await route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({id})});
  });
  const open=()=>page.evaluate(async()=>{base=location.origin;token='browser-test-token-at-least-24-characters';health=await api('/health');connected=true;await window.ClipEditor.open({id:'a'.repeat(32)},{file:'clip-001.mp4',title:'Demo'});});
  const lastRender=()=>requests.filter(x=>x.kind==='render').at(-1).data;
  const setTrim=async(start,end)=>{await page.locator('#clipTrimStartInput').fill(String(start));await page.locator('#clipTrimStartInput').press('Tab');await page.locator('#clipTrimEndInput').fill(String(end));await page.locator('#clipTrimEndInput').press('Tab');};
  const card=name=>page.locator('.template-card-shell').filter({has:page.locator('.template-card-name',{hasText:name})});
  await page.goto('http://127.0.0.1:8069');await open();await page.locator('#clipEditNext').waitFor({state:'visible'});
  await page.waitForFunction(()=>!document.getElementById('clipEditNext').disabled);
  assert.equal(await page.locator('#manualTimeline').isVisible(),false);await setTrim(.25,2.75);
  await page.screenshot({path:'test-artifacts/phase2-trim.png'});await page.locator('#clipEditNext').click();
  assert.match(await page.locator('#templateRange').textContent(),/2.50 s/);
  for(const id of ['chooseTemplates','createTimelineTemplate','manageTemplates','removeTemplates'])assert.equal(await page.locator('#'+id).isVisible(),true);
  assert.equal(await page.locator('.template-card-shell').count(),2);
  assert.equal(await card('Original').locator('svg.template-card-art').count(),1,'Older recipes get a graphical scheme');
  await page.screenshot({path:'test-artifacts/phase2-library-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.locator('#clipEditDialog').evaluate(e=>e.scrollTop=0);await page.screenshot({path:'test-artifacts/phase2-library-mobile.png'});
  assert.equal(await page.locator('#clipEditDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  await page.setViewportSize({width:1440,height:1000});await card('Clips Fuego Sencillos').locator('.template-card').click();await page.locator('#clipEditRender').click();
  await page.locator('#timelineResultVideo').waitFor({state:'visible'});
  assert.deepEqual(requests.slice(0,2).map(x=>x.kind),['silence','render']);assert.equal(lastRender().start,.25);assert.equal(lastRender().end,2.75);assert.ok(lastRender().silence_analysis_id);
  assert.equal(lastRender().overrides.caption,'plain');assert.equal(lastRender().overrides.caption_case,'upper');assert.equal(lastRender().overrides.caption_words,2);
  assert.equal(await page.locator('#timelineTracks .timeline-track[data-kind="base"]').first().locator('.timeline-block').count(),2);
  await page.locator('#studioSilences > summary').click();
  await page.locator('#silenceResults details').nth(1).locator('summary').click();await page.locator('#silenceRemoved button').first().click();
  assert.equal(await page.locator('#timelineResultVideo').isVisible(),false);
  await page.locator('#timelineUndo').click();assert.equal(await page.locator('#timelineTracks .timeline-track[data-kind="base"]').first().locator('.timeline-block').count(),2);
  await page.locator('#silenceRestoreAll').click();await page.locator('#silenceRefresh').click();await page.waitForFunction(()=>!document.getElementById('timelineExport').disabled);
  assert.equal(requests.filter(x=>x.kind==='silence').at(-1).data.preview_only,true);
  await page.locator('#timelineExport').click();await page.locator('#clipEditOutput').waitFor({state:'visible'});
  assert.deepEqual(lastRender().timeline.segments,[{start:.25,end:2.75}]);
  await page.locator('#clipEditAgain').click();await page.locator('#timelineTemplates').click();await page.locator('#createTimelineTemplate').click();
  assert.equal(await page.locator('#timelineTracks .timeline-track').count(),3);assert.equal(await page.locator('.timeline-block.text').count(),0);
  await page.locator('#timelineAddText').click();await page.locator('#timelineText').fill('Título reutilizable');await page.locator('#timelineText').press('Tab');
  await page.locator('#studioLibrary').getByRole('button',{name:/^Añadir KICK/}).click();
  await page.locator('#timelineStylePanel summary').click();await page.locator('#flowAspect').selectOption('vertical');
  await page.locator('#flowZoom').fill('120');await page.locator('#flowZoom').press('Tab');
  await page.locator('#studioSaveShortcut').click();await page.locator('#timelineTemplateName').fill('Plantilla de prueba');
  await page.locator('#captureTemplateCover').click();await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('Portada capturada'));
  const pinnedCover=await page.locator('#templateCoverPreview').getAttribute('src');
  await page.locator('#saveTimelineTemplate').click();
  await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('guardada'));
  let library=await page.evaluate(()=>api('/editing/library'));let saved=library.templates.find(x=>x.name==='Plantilla de prueba');assert.ok(saved);assert.equal(saved.composition.layers.length,2);
  assert.equal(saved.composition.layers[0].start,0);assert.equal(saved.composition.layers[0].end,1);assert.equal(saved.settings.remove_silence,true);
  assert.ok(saved.thumbnail.startsWith('data:image/png;base64,'));
  assert.equal(saved.thumbnail,pinnedCover);assert.equal(saved.settings.zoom,120);
  await page.locator('#timelineTemplates').click();await page.locator('#manageTemplates').click();await card('Plantilla de prueba').getByRole('button',{name:'Editar plantilla',exact:false}).click();
  await page.locator('.timeline-block.text').click();await page.locator('#timelineText').fill('Título actualizado');await page.locator('#timelineText').press('Tab');
  if(!await page.locator('#flowAspect').isVisible())await page.locator('#timelineStylePanel summary').click();await page.locator('#flowAspect').selectOption('square');
  await page.locator('#saveTimelineTemplate').click();await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('guardada'));
  library=await page.evaluate(()=>api('/editing/library'));assert.equal(library.templates.filter(x=>!x.builtin).length,1);saved=library.templates.find(x=>x.id===saved.id);
  assert.equal(saved.composition.layers[0].text,'Título actualizado');assert.equal(saved.settings.aspect,'square');
  assert.equal(saved.thumbnail,pinnedCover,'Editing a recipe must not silently replace its chosen cover');
  await page.locator('#clearTemplateCover').click();await page.locator('#saveTimelineTemplate').click();await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('guardada'));
  assert.equal((await page.evaluate(id=>api('/editing/templates/'+id),saved.id)).thumbnail,'');
  await page.locator('#timelineTemplates').click();
  assert.equal(await card('Plantilla de prueba').locator('svg.template-card-art').count(),1);
  await page.locator('#manageTemplates').click();
  await card('Plantilla de prueba').getByRole('button',{name:'Editar plantilla',exact:false}).click();
  await page.locator('#captureTemplateCover').click();await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('Portada capturada'));
  await page.locator('#saveTimelineTemplate').click();await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('guardada'));
  await page.locator('#timelineTemplates').click();await page.locator('#clipEditBack').click();await setTrim(1,2.75);await page.locator('#clipEditNext').click();
  await card('Plantilla de prueba').locator('.template-card').click();await page.locator('#clipEditRender').click();await page.locator('#timelineResultVideo').waitFor({state:'visible'});
  assert.equal(lastRender().start,1);assert.equal(lastRender().timeline.layers.length,2);assert.equal(lastRender().timeline.layers[0].start,0);assert.ok(Math.abs(lastRender().timeline.layers[0].end-1.05)<.001);assert.equal(lastRender().overrides.aspect,'square');
  await page.locator('#clipEditClose').click();await open();await page.locator('#resumeTimelineDraft').waitFor({state:'visible'});await page.locator('#resumeTimelineDraft').click();await page.locator('#manualTimeline').waitFor({state:'visible'});
  assert.equal(await page.locator('.timeline-block.text').count(),1);assert.equal(await page.locator('#clipTrimStartInput').inputValue(),'1.00');
  // A failed resumed analysis must stop even when the draft has an older valid receipt.
  await page.locator('#clipEditClose').click();const pendingId=(++seq).toString(16).padStart(32,'0'),requestCount=requests.length;
  tasks.set(pendingId,{id:pendingId,status:'failed',message:'Falló el análisis pendiente: FFmpeg interrumpido'});
  await page.evaluate(id=>{const key='clipforge-timeline-v1:'+'a'.repeat(32)+':clip-001.mp4',draft=JSON.parse(localStorage.getItem(key));draft.silence_pending=id;draft.flow.preparing=true;localStorage.setItem(key,JSON.stringify(draft));},pendingId);
  await open();await page.locator('#resumeTimelineDraft').waitFor({state:'visible'});await page.locator('#resumeTimelineDraft').click();
  await page.waitForFunction(()=>document.getElementById('templatePreparationError').textContent.includes('FFmpeg interrumpido'));
  assert.equal(requests.length,requestCount,'Resuming a failed analysis must not reuse old cuts or silently start another task');
  assert.equal(await page.locator('#manualTimeline').isVisible(),false);await page.locator('#templatePreparationBack').click();
  await page.locator('#timelineTemplates').click();await page.locator('#removeTemplates').click();acceptDialog=false;await card('Plantilla de prueba').getByRole('button',{name:'Eliminar plantilla',exact:false}).click();assert.equal(await card('Plantilla de prueba').count(),1);
  acceptDialog=true;await card('Plantilla de prueba').getByRole('button',{name:'Eliminar plantilla',exact:false}).click();await card('Plantilla de prueba').waitFor({state:'detached'});
  assert.equal((await page.evaluate(()=>api('/editing/library'))).templates.filter(x=>!x.builtin).length,0);
  // Recheck resources at click time, even if they existed when the gallery opened.
  await page.locator('#chooseTemplates').click();await card('Clips Fuego Sencillos').locator('.template-card').click();
  const beforeMissing=requests.length;
  await page.route('**/editing/templates/vertical',async route=>{const response=await route.fetch(),item=await response.json();await route.fulfill({response,json:{...item,available:false,resources:[{name:'Logo extraviado.png',available:false,kind:'image'}]}});},{times:1});
  await page.locator('#clipEditRender').click();await page.waitForFunction(()=>document.getElementById('clipEditError').textContent.includes('Logo extraviado.png'));
  assert.equal(requests.length,beforeMissing,'A missing resource must stop before silence analysis or render');
  await page.waitForFunction(()=>!document.getElementById('clipEditRender').disabled);
  await page.locator('#chooseTemplates').click();await card('Clips Fuego Sencillos').locator('.template-card').click();failSilence=true;const renders=requests.filter(x=>x.kind==='render').length;
  await page.locator('#clipEditRender').click();await page.waitForFunction(()=>document.getElementById('templatePreparationError').textContent.includes('Falló FFmpeg'));
  assert.equal(requests.filter(x=>x.kind==='render').length,renders,'A failed silence pass must stop template rendering');assert.equal(await page.locator('#manualTimeline').isVisible(),false);
  await page.locator('#templatePreparationBack').click();await page.locator('#createTimelineTemplate').click();
  for(const theme of ['dark','light']){
   const contrast=await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;const luminance=color=>{const v=color.match(/[\d.]+/g).slice(0,3).map(x=>{const n=Number(x)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});return v[0]*.2126+v[1]*.7152+v[2]*.0722;};const bg=luminance(getComputedStyle(document.getElementById('silencePanel')).backgroundColor);return [...document.querySelectorAll('#silenceTitle,.silence-controls label,#silenceStatus')].map(el=>{const fg=luminance(getComputedStyle(el).color);return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);});},theme);
   assert.ok(contrast.every(x=>x>=4.5),'Silence labels remain readable in '+theme);
  }
  await page.locator('#clipEditDialog').evaluate(e=>e.scrollTop=0);await page.screenshot({path:'test-artifacts/editor-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-artifacts/editor-mobile.png'});assert.equal(await page.locator('#clipEditDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  assert.deepEqual(errors,[]);console.log('Browser checks passed: trim, graphical library, silence-first preparation, restoration, create/edit/reuse/delete templates, draft resume, errors and responsive layout.');
 }catch(e){if(page)await page.screenshot({path:'test-artifacts/phase2-failure.png'}).catch(()=>{});throw e;}
 finally{await browser?.close();server.kill();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
