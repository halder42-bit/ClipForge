// Real browser, HTTP library/uploads and media playback. AI/render jobs use controlled responses;
// server/test_studio.py independently exercises actual FFmpeg composition and audio samples.
const {chromium}=require('playwright'),{spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clipforge-studio-')),job=path.join(root,'a'.repeat(32));fs.mkdirSync(job);
 const source=path.join(job,'clip-001.mp4'),overlay=path.join(root,'overlay.mp4'),music=path.join(root,'musica.wav'),png=path.join(root,'marca-prueba.png');
 const ffmpeg=args=>execFileSync('ffmpeg',['-v','error','-y',...args]);
 ffmpeg(['-f','lavfi','-i','testsrc2=size=640x360:rate=30:duration=10','-f','lavfi','-i','sine=frequency=440:duration=10','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',source]);
 ffmpeg(['-f','lavfi','-i','color=c=cyan:size=160x90:rate=30:duration=4','-c:v','libx264','-pix_fmt','yuv420p',overlay]);
 ffmpeg(['-f','lavfi','-i','sine=frequency=880:duration=6',music]);
 ffmpeg(['-f','lavfi','-i','color=c=orange:size=100x60','-frames:v','1',png]);
 fs.writeFileSync(path.join(job,'job.json'),JSON.stringify({id:'a'.repeat(32),status:'complete',created:Date.now()/1000,config:{language:'es'},clips:[{file:'clip-001.mp4',title:'Prueba de timeline',start:0,end:10}]}));
 fs.copyFileSync(source,path.join(job,'clip-002.mp4'));
 const metadata=JSON.parse(fs.readFileSync(path.join(job,'job.json')));metadata.clips.push({file:'clip-002.mp4',title:'Otro clip',start:0,end:10});fs.writeFileSync(path.join(job,'job.json'),JSON.stringify(metadata));
 const token='studio-browser-token-at-least-24-characters',server=spawn('python',['server/app.py'],{env:{...process.env,DATA_DIR:root,APP_TOKEN:token,PORT:'8070',GEMINI_API_KEY:''},stdio:'ignore'});
 let browser,page;const errors=[],renders=[],tasks=new Map();let seq=0;
 fs.mkdirSync('test-artifacts',{recursive:true});
 try{
  for(let i=0;i<150;i++){try{if((await fetch('http://127.0.0.1:8070')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/studio-result.mp4',r=>r.fulfill({status:200,contentType:'video/mp4',body:fs.readFileSync(source)}));
  await page.route('**/editing/renders',async r=>{if(r.request().method()!=='POST')return r.continue();const data=JSON.parse(r.request().postData()),id=(++seq).toString(16).padStart(32,'0');renders.push(data);tasks.set(id,{id,kind:'render',status:'complete',progress:100,message:'Resultado de prueba',url:'/studio-result.mp4'});await r.fulfill({status:202,contentType:'application/json',body:JSON.stringify({id})});});
  await page.route(/\/editing\/tasks\/[a-f0-9]{32}$/,r=>{const t=tasks.get(r.request().url().split('/').at(-1));return t?r.fulfill({contentType:'application/json',body:JSON.stringify(t)}):r.continue();});
  await page.route(/\/editing\/tasks\/[a-f0-9]{32}\/captions$/,r=>r.fulfill({contentType:'application/json',body:JSON.stringify({cues:[{start:0,end:1,text:'HOLA CLIPFORGE',words:[{word:'HOLA',start:0,end:.4},{word:'CLIPFORGE',start:.4,end:1}]}]})}));
  await page.route('**/editing/silences',r=>{const data=JSON.parse(r.request().postData()),id=(++seq).toString(16).padStart(32,'0'),end=data.end-(data.end-data.start)*.4;tasks.set(id,{id,kind:'silence',status:'complete',message:'Pausas listas',progress:100,url:'/studio-result.mp4',config:{base_segments:[[data.start,data.end]]},result:{segments:[{start:data.start,end}],settings:data.settings}});return r.fulfill({status:202,contentType:'application/json',body:JSON.stringify({id})});});
  const open=()=>page.evaluate(async token=>{base=location.origin;window.token=token;health=await api('/health');connected=true;await ClipEditor.open({id:'a'.repeat(32)},{file:'clip-001.mp4',title:'Prueba de timeline'});},token);
  await page.goto('http://127.0.0.1:8070');
  // app.js declares token with let; assign it in the same global lexical environment.
  await page.evaluate(t=>{token=t;},token);await open();await page.waitForFunction(()=>!document.getElementById('clipEditNext').disabled);
  await page.locator('#clipEditNext').click();await page.locator('#createTimelineTemplate').click();
  const box=await page.locator('#clipEditDialog').boundingBox();assert.deepEqual(box,{x:0,y:0,width:1440,height:1000});
  const [left,preview,right,timeline]=await Promise.all(['.studio-resources','.timeline-preview','.studio-inspector','.studio-bottom'].map(s=>page.locator(s).boundingBox()));
  assert.ok(left.x<preview.x&&preview.x<right.x&&timeline.y>=preview.y+preview.height-1);
  assert.equal(await page.locator('.timeline-block.base').count(),1);
  await page.locator('#studioMediaFile').setInputFiles(music);await page.getByRole('button',{name:'Añadir musica.wav',exact:true}).waitFor();
  await page.locator('#studioMediaFile').setInputFiles(overlay);await page.getByRole('button',{name:'Añadir overlay.mp4',exact:true}).waitFor();
  const setZoom=async value=>page.locator('#studioZoom').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},value);
  await setZoom(80);
  await page.getByRole('button',{name:'Añadir musica.wav',exact:true}).dragTo(page.locator('.studio-empty-track'),{targetPosition:{x:160,y:20}});
  await page.locator('.timeline-block.audio').waitFor();await page.locator('.timeline-block.audio').click();
  await page.locator('#studioLayerVolume').fill('35');await page.locator('#studioLayerVolume').press('Tab');
  assert.equal(await page.locator('#studioLayerVolume').inputValue(),'35');
  await page.getByRole('button',{name:'Añadir overlay.mp4',exact:true}).click();await page.locator('.timeline-block.video').waitFor();
  const beforeEnd=Number(await page.locator('#timelineLayerEnd').inputValue()),edge=page.locator('.timeline-block.video .timeline-resize-handle.end');
  let edgeBox=await edge.boundingBox();await page.mouse.move(edgeBox.x+edgeBox.width/2,edgeBox.y+15);await page.mouse.down();await page.mouse.move(edgeBox.x-40,edgeBox.y+15,{steps:8});await page.mouse.up();
  assert.ok(Number(await page.locator('#timelineLayerEnd').inputValue())<beforeEnd-.3);
  await page.locator('#timelineImageFile').setInputFiles(png);await page.locator('.timeline-block.image').waitFor();
  await page.locator('#timelineAddText').click();await page.locator('#timelineText').fill('TÍTULO DE PRUEBA');await page.locator('#timelineText').press('Tab');
  await page.getByRole('button',{name:'▢ Redondeado',exact:true}).click();await page.locator('#timelineLayerColor').fill('#d1f567');await page.locator('#timelineLayerColor').press('Tab');
  const shapeBefore=await page.locator('#timelineLayerX').inputValue();
  const c=await page.locator('#timelineCanvas').boundingBox();
  // The canvas uses object-fit:contain; target its actual content center, where the new shape starts.
  await page.mouse.move(c.x+c.width/2,c.y+c.height/2);await page.mouse.down();await page.mouse.move(c.x+c.width*.58,c.y+c.height*.54,{steps:6});await page.mouse.up();
  assert.notEqual(await page.locator('#timelineLayerX').inputValue(),shapeBefore);
  await page.locator('.timeline-block.base').click();
  await page.locator('#timelineRuler').click({position:{x:112+3*80,y:15}});
  await page.locator('#timelineSplit').click();assert.equal(await page.locator('.timeline-block.base').count(),2);
  await page.keyboard.press('Control+d');assert.equal(await page.locator('.timeline-block.base').count(),3);
  await page.keyboard.press('Control+z');assert.equal(await page.locator('.timeline-block.base').count(),2);
  await page.keyboard.press('Control+y');assert.equal(await page.locator('.timeline-block.base').count(),3);
  await setZoom(40);
  const last=await page.locator('.timeline-block.base').last().boundingBox(),lane=await page.locator('.timeline-track[data-kind="base"]').first().locator('.timeline-track-lane').boundingBox();
  await page.mouse.move(last.x+last.width/2,last.y+20);await page.mouse.down();await page.mouse.move(lane.x+5,last.y+20,{steps:10});await page.mouse.up();
  await page.locator('.timeline-block.base').first().click();assert.ok(Number(await page.locator('#timelineSegmentStart').inputValue())>2.9);
  // Space toggles playback; text entry must not trigger editor shortcuts.
  await page.locator('#timelineSplit').focus();await page.keyboard.press('Space');await page.waitForTimeout(250);
  assert.equal(await page.locator('#timelineVideo').evaluate(v=>v.paused),false);await page.keyboard.press('Space');
  await page.locator('.timeline-block.text').click();await page.locator('#timelineText').focus();await page.keyboard.press('Control+d');assert.equal(await page.locator('.timeline-block.text').count(),1);
  await page.locator('#studioSnap').click();assert.equal(await page.locator('#studioSnap').getAttribute('aria-pressed'),'false');await page.locator('#studioSnap').click();
  await page.locator('#timelinePreviewResult').click();await page.locator('#timelineResultVideo').waitFor({state:'visible'});
  const payload=renders.at(-1);assert.equal(payload.timeline.version,2);assert.equal(payload.timeline.layers.find(x=>x.type==='audio').volume,35);
  assert.ok(payload.timeline.layers.some(x=>x.type==='video'));assert.ok(payload.timeline.layers.some(x=>x.type==='shape'));
  assert.ok(payload.timeline.segments[0].start>2.9);
  await page.locator('#studioEditCaptions').click();await page.locator('.timeline-block.caption').waitFor();
  await page.locator('.timeline-block.caption').first().click();await page.locator('#timelineText').fill('SUBTÍTULO CORREGIDO');await page.locator('#timelineText').press('Tab');
  await page.locator('#studioSave > summary').click();await page.locator('#timelineTemplateName').fill('Plantilla multipista');await page.locator('#saveTimelineTemplate').click();
  await page.waitForFunction(()=>document.getElementById('timelineTemplateStatus').textContent.includes('guardada'));
  await page.locator('#templateCoverPreview').waitFor({state:'visible'});
  const saved=await page.evaluate(()=>api('/editing/library').then(x=>x.templates.find(t=>t.name==='Plantilla multipista')));
  assert.equal(saved.composition.version,2);assert.ok(saved.composition.layers.some(x=>x.type==='audio'));assert.ok(saved.composition.layers.some(x=>x.type==='video'));assert.equal(saved.composition.layers.some(x=>x.generated),false);
  // Apply the complete saved composition to another clip after its own silence pass.
  await page.locator('#clipEditClose').click();
  await page.evaluate(async()=>{await ClipEditor.open({id:'a'.repeat(32)},{file:'clip-002.mp4',title:'Otro clip'});});
  await page.waitForFunction(()=>!document.getElementById('clipEditNext').disabled);await page.locator('#clipEditNext').click();
  await page.locator('#templateSearch').fill('no existe');assert.equal(await page.locator('.template-card-shell').count(),0);
  await page.locator('#templateSearch').fill('multipista');await page.locator('#templateFilter').selectOption('personal');assert.equal(await page.locator('.template-card-shell').count(),1);
  await page.locator('.template-card').click();assert.ok(await page.locator('#templateDetail').textContent().then(s=>s.includes('musica.wav')));
  await page.screenshot({path:'test-artifacts/phase4-templates-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-artifacts/phase4-templates-mobile.png'});
  assert.equal(await page.locator('#clipEditDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('#clipEditRender').click();await page.locator('#timelineResultVideo').waitFor({state:'visible'});
  const applied=renders.at(-1);assert.equal(applied.clip,'clip-002.mp4');assert.ok(applied.silence_analysis_id);assert.equal(applied.timeline.segments[0].end,6);
  assert.equal(applied.timeline.layers.length,saved.composition.layers.length);assert.equal(applied.timeline.audio_volume,saved.composition.audio_volume);
  for(let i=0;i<applied.timeline.layers.length;i++){const a=applied.timeline.layers[i],b=saved.composition.layers[i];for(const key of ['type','media_id','image_id','x','y','width','height','volume','opacity','text','color'])assert.equal(a[key],b[key],key);assert.ok(Math.abs(a.start-b.start*6)<.001);assert.ok(Math.abs(a.end-b.end*6)<.001);}
  // Original clip keeps its independent draft and corrected words.
  await page.locator('#clipEditClose').click();await open();await page.locator('#resumeTimelineDraft').waitFor();await page.locator('#resumeTimelineDraft').click();
  // Deletion of an in-use image gives a visible explanation, without removing it.
  await page.getByRole('button',{name:'Eliminar marca-prueba.png',exact:true}).click();assert.match(await page.locator('#studioStatus').textContent(),/Retira este recurso/);
  await page.locator('#clipEditClose').click();await open();await page.locator('#resumeTimelineDraft').waitFor();await page.locator('#resumeTimelineDraft').click();await page.locator('#manualTimeline').waitFor({state:'visible'});
  assert.equal(await page.locator('.timeline-block.base').count(),3);assert.equal(await page.locator('.timeline-block.audio').count(),1);assert.equal(await page.locator('.timeline-block.caption').count(),1);
  await page.locator('#studioSave').evaluate(e=>e.open=false);
  await page.locator('#clipEditError').evaluate(e=>e.textContent='');
  await page.screenshot({path:'test-artifacts/studio-desktop.png'});
  assert.deepEqual(errors,[]);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-artifacts/studio-mobile.png'});
  const dimensions=await page.locator('#clipEditDialog').evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
  assert.ok(dimensions.scroll<=dimensions.width+1,JSON.stringify(dimensions));
  assert.deepEqual(errors,[]);console.log('Studio browser checks passed: fullscreen layout, real media uploads, drag/drop, trimming, canvas movement, split/duplicate/reorder, shortcuts, zoom/snap, captions, template persistence and draft recovery.');
 }catch(e){if(page)await page.screenshot({path:'test-artifacts/studio-failure.png'}).catch(()=>{});throw e;}
 finally{await browser?.close();server.kill();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
