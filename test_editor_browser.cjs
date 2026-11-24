// Navegador real contra un motor aislado; la solicitud de edición se intercepta para no usar videos del usuario.
const {chromium}=require('playwright');
const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clipforge-browser-')),job=path.join(root,'a'.repeat(32));fs.mkdirSync(job);
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=30','-t','3','-c:v','libx264','-pix_fmt','yuv420p','-y',path.join(job,'clip-001.mp4')]);
 fs.writeFileSync(path.join(job,'job.json'),JSON.stringify({id:'a'.repeat(32),name:'Demo',status:'complete',created:Date.now()/1000,config:{language:'es'},clips:[{file:'clip-001.mp4',title:'Demo',start:0,end:3}]}));
 const server=spawn('python',['server/app.py'],{env:{...process.env,DATA_DIR:root,APP_TOKEN:'browser-test-token-at-least-24-characters',PORT:'8069',GEMINI_API_KEY:''},stdio:'ignore'});let browser;
 try{
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:8069')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];let renderPayload=null,sourceURL='',failSilence=false;const silenceRequests=[],silenceTasks=new Map();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/editing/silences',async route=>{
   const data=JSON.parse(route.request().postData());silenceRequests.push(data);
   const id=(failSilence?'d':data.preview_only?'c':'b').repeat(32),segments=data.preview_only?data.segments:[{start:0,end:.8},{start:1.8,end:3}];
   silenceTasks.set(id,failSilence?{id,status:'failed',message:'Falló FFmpeg: prueba de error visible'}:{id,kind:'silence',status:'complete',progress:100,message:'Cortes listos. Revisa los segmentos.',url:sourceURL,config:{base_segments:[[0,3]]},result:{segments,removed:data.preview_only?[]:[{start:.8,end:1.8}],original_duration:3,final_duration:segments.reduce((n,s)=>n+s.end-s.start,0),settings:data.settings,crossfade_ms:20}});
   await route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({id,status:'queued'})});
  });
  await page.route(/\/editing\/tasks\/[bcd]{32}$/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(silenceTasks.get(route.request().url().split('/').at(-1)))}));
  await page.route('**/editing/renders*',async route=>{
   if(route.request().method()==='POST'){renderPayload=JSON.parse(route.request().postData()||'{}');await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:'browser-test'})});return;}
   await route.continue();
  });
  await page.route('**/editing/tasks/browser-test',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:'browser-test',status:'complete',progress:100,message:'Prueba lista',url:'/editing/files/browser-test/output.mp4?signature=x'})}));
  await page.goto('http://127.0.0.1:8069');await page.evaluate(async()=>{base=location.origin;token='browser-test-token-at-least-24-characters';health=await api('/health');connected=true;await window.ClipEditor.open({id:'a'.repeat(32)},{file:'clip-001.mp4',title:'Demo'});});
  await page.waitForFunction(()=>!document.getElementById('timelineExport').disabled);assert.equal(await page.locator('#manualTimeline').isVisible(),true);
  sourceURL=await page.locator('#timelineVideo').evaluate(e=>e.src.replace(location.origin,''));
  assert.equal(await page.locator('#timelineTracks .timeline-track').count(),2);await page.locator('#timelineAddText').click();await page.locator('#timelineText').fill('CapCut');await page.locator('#timelineBase').selectOption('vertical');
  await page.waitForFunction(()=>document.getElementById('silenceSummary').textContent.includes('1.00 s menos'));
  assert.equal(silenceRequests.length,1,'Selecting a template must analyze silence before export');
  assert.equal(await page.locator('#timelineTracks .timeline-track').first().locator('.timeline-block').count(),2);
  assert.equal(await page.locator('#silenceRemoved button').count(),1);
  assert.equal(await page.locator('#silenceProgress').evaluate(el=>el.previousElementSibling.id),'silenceAnalyze');
  await page.locator('#silenceComparison summary').click();await page.locator('#silenceAfter').waitFor({state:'visible'});
  for(const theme of ['dark','light']){
   const contrast=await page.evaluate(theme=>{
    document.documentElement.dataset.theme=theme;
    const luminance=color=>{const values=color.match(/[\d.]+/g).slice(0,3).map(x=>{const v=Number(x)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return values[0]*.2126+values[1]*.7152+values[2]*.0722;};
    const background=luminance(getComputedStyle(document.getElementById('silencePanel')).backgroundColor);
    return [...document.querySelectorAll('#silenceTitle,.silence-controls label,#silenceStatus,#silenceComparison summary')].map(el=>{const foreground=luminance(getComputedStyle(el).color);return (Math.max(background,foreground)+.05)/(Math.min(background,foreground)+.05);});
   },theme);
   assert.ok(contrast.every(ratio=>ratio>=4.5),'Silence labels must remain readable in '+theme+' mode');
  }
  fs.mkdirSync('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/editor-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.locator('#clipEditDialog').evaluate(e=>e.scrollTop=0);await page.screenshot({path:'test-artifacts/editor-mobile.png'});
  assert.equal(await page.locator('#clipEditDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'Mobile editor must not overflow horizontally');
  await page.locator('#silenceResults details').nth(1).locator('summary').click();await page.locator('#silenceRemoved button').first().click();
  assert.equal(await page.locator('#timelineTracks .timeline-track').first().locator('.timeline-block').count(),1);
  await page.locator('#timelineUndo').click();
  assert.equal(await page.locator('#timelineTracks .timeline-track').first().locator('.timeline-block').count(),2);
  await page.locator('#silenceRestoreAll').click();
  await page.locator('#silenceRefresh').waitFor({state:'visible'});await page.locator('#silenceRefresh').click();
  await page.waitForFunction(()=>!document.getElementById('timelineExport').disabled);
  assert.equal(silenceRequests[1].preview_only,true,'Restoring cuts refreshes preview without another detection');
  await page.locator('#timelineExport').click();await page.locator('#clipEditOutput').waitFor({state:'visible'});
  assert.equal(renderPayload.job_id,'a'.repeat(32));assert.equal(renderPayload.clip,'clip-001.mp4');assert.equal(renderPayload.start,0);assert.equal(renderPayload.end,3);assert.equal(renderPayload.edit_mode,'manual');assert.equal(renderPayload.template_id,'vertical');assert.deepEqual(renderPayload.overrides,{});assert.equal(renderPayload.subtitles,'');
  assert.deepEqual(renderPayload.timeline.segments,[{start:0,end:3}]);assert.equal(renderPayload.timeline.layers.length,1);assert.equal(renderPayload.timeline.layers[0].type,'text');assert.equal(renderPayload.timeline.layers[0].text,'CapCut');
  assert.equal(renderPayload.silence_analysis_id,'c'.repeat(32));assert.deepEqual(renderPayload.silence_settings,{silence_db:-35,silence_min:.35,silence_padding:.1});
  await page.locator('#clipEditAgain').click();await page.locator('#silenceDB').fill('-30');failSilence=true;await page.locator('#silenceAnalyze').click();
  await page.waitForFunction(()=>document.getElementById('silenceError').textContent.includes('Falló FFmpeg'));
  assert.equal(await page.locator('#timelineTracks .timeline-track').first().locator('.timeline-block').count(),1,'A failed analysis must preserve manual restores');
  assert.deepEqual(errors,[]);console.log('Browser checks passed: automatic silence analysis, cut segments, restore, preview refresh, export receipt, visible errors and mobile layout.');
 }finally{await browser?.close();server.kill();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
