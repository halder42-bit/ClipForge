// Real UI and authenticated job API; provider output is a controlled fixture.
// test_ai_selection.py separately exercises the actual scheduler and HTTP transport.
const {chromium}=require('playwright'),{spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clipforge-ai-')),token='ai-browser-token-at-least-24-characters';
 const server=spawn('python',['server/app.py'],{env:{...process.env,DATA_DIR:root,APP_TOKEN:token,PORT:'8072',GEMINI_API_KEY:'gemini-browser-fixture',GROQ_API_KEY:'groq-browser-fixture',AI_PROVIDER:'gemini',AI_FALLBACK_PROVIDERS:'groq'},stdio:'ignore'});
 let browser,page,id;const errors=[];fs.mkdirSync('test-artifacts',{recursive:true});
 const state=(changes,diagnostics)=>{const folder=path.join(root,id),file=path.join(folder,'job.json'),tmp=file+'.test-tmp';fs.writeFileSync(tmp,JSON.stringify({...JSON.parse(fs.readFileSync(file)),...changes}));fs.renameSync(tmp,file);if(diagnostics)fs.writeFileSync(path.join(folder,'ai-diagnostics.json'),JSON.stringify(diagnostics));};
 try{
  for(let i=0;i<150;i++){try{if((await fetch('http://127.0.0.1:8072')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
  // Intercept upload only: never invoke Whisper or a real provider in this browser journey.
  await page.route(/\/jobs\/[a-f0-9]{32}\/source$/,async route=>{
   id=route.request().url().split('/').at(-2);state({status:'running',stage:'transcribe',progress:30,message:'Transcribiendo bloque local'});
   await route.fulfill({contentType:'application/json',body:'{"ok":true}'});
  });
  await page.goto('http://127.0.0.1:8072');
  await page.locator('#connection').click();await page.locator('#endpoint').fill('http://localhost:8072');
  // Keep a same-origin endpoint to avoid involving CORS in the UI fixture.
  await page.locator('#endpoint').fill('http://127.0.0.1:8072');await page.locator('#token').fill(token);await page.locator('#connect').click();
  await page.locator('#settings').waitFor({state:'hidden'});
  await page.locator('#aiSettings summary').click();await page.locator('#aiStrategy').selectOption('economy');await page.locator('#aiWorkers').selectOption('1');await page.locator('#aiTimeout').fill('8');await page.locator('#aiTimeout').press('Tab');
  await page.locator('#file').setInputFiles({name:'stream-prueba.mp4',mimeType:'video/mp4',buffer:Buffer.from('fixture media upload')});
  await page.locator('#criterion').fill('Una anécdota que se entienda completa');await page.locator('#analyze').click();
  await page.waitForFunction(()=>document.getElementById('aiLogSummary').textContent.includes('Transcribiendo en tu equipo'));
  const job=JSON.parse(fs.readFileSync(path.join(root,id,'job.json')));assert.equal(job.config.ai_options.timeout,8);assert.equal(job.config.ai_options.strategy,'economy');assert.equal(job.config.ai_options.workers,1);
  const now=Date.now()/1000,events=[{id:'1',block:1,provider:'gemini',model:'gemini-2.5-flash',status:'timeout',started:now-10,seconds:8,reason:'Agotó el límite de 8 segundos.'},{id:'2',block:1,provider:'groq',model:'openai/gpt-oss-120b',status:'selected',started:now-2,seconds:1.4,matches:2}];
  state({status:'running',stage:'select',progress:67,message:'IA: 1/2 bloques completados'},{completed:1,total:2,events});
  await page.evaluate(()=>poll());await page.locator('#aiLogDetails summary').click();
  assert.match(await page.locator('#aiLogSummary').textContent(),/1\/2 bloques/);assert.match(await page.locator('#aiLogRows').textContent(),/Respuesta elegida/);assert.match(await page.locator('#aiLogRows').textContent(),/Tiempo agotado/);
  assert.match(await page.locator('#aiLogRows').textContent(),/8.0 s/);
  await page.evaluate(()=>applyTheme('dark'));await page.locator('#aiLogPanel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-artifacts/ai-log-desktop.png'});
  // Temporary outages remain running at 20/21: no retry action is required.
  state({status:'running',stage:'select',progress:74,message:'Pausa temporal; próximo intento automático'},{completed:20,total:21,waiting:[{provider:'gemini',block:21,retry_at:Date.now()/1000+180}],events});
  await page.evaluate(()=>poll());
  assert.match(await page.locator('#aiLogSummary').textContent(),/intento automático.*20\/21/);
  assert.equal(await page.locator('#failureActions').isVisible(),false);
  assert.equal(await page.locator('#processing').isVisible(),true);
  await page.reload();await page.waitForFunction(()=>document.getElementById('aiLogSummary').textContent.includes('20/21'));
  assert.equal(await page.locator('#pauseAnalysis').isVisible(),true);
  assert.equal(await page.locator('#failureActions').isVisible(),false);
  await page.locator('#pauseAnalysis').click();
  await page.waitForFunction(()=>document.getElementById('pauseAnalysis').textContent.includes('Pausando'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,id,'job.json'))).pause_requested,true);
  state({status:'paused',pause_requested:false,message:'Análisis pausado por ti. Los bloques completados se conservan.'},{completed:20,total:21,waiting:[],events});
  await page.evaluate(()=>poll());
  assert.match(await page.locator('#aiLogSummary').textContent(),/pausado por ti/);
  assert.match(await page.locator('#retry').textContent(),/Continuar análisis/);
  assert.equal(await page.locator('#failureDiagnostic').isVisible(),false);
  await page.screenshot({path:'test-artifacts/ai-pause-resume.png'});
  const dangerous='<img src=x onerror="window.injected=true">';events.push({id:'3',block:2,provider:'groq',model:'openai/gpt-oss-120b',status:'quota',started:now,seconds:.5,reason:'HTTP 429 · '+dangerous});
  state({status:'failed',stage:'select',message:'No quedan respaldos disponibles.',error_detail:'HTTP 401'},{completed:1,total:2,events});await page.evaluate(()=>poll());
  assert.match(await page.locator('#notice').textContent(),/No quedan respaldos/);assert.match(await page.locator('#aiLogSummary').textContent(),/detenido/);await page.locator('#retry').waitFor({state:'visible'});
  assert.equal(await page.locator('#aiLogRows img').count(),0);assert.equal(await page.evaluate(()=>window.injected),undefined);
  // The button resumes the same job and makes the temporary wait visible.
  let retries=0;
  await page.route(/\/jobs\/[a-f0-9]{32}\/retry$/,async route=>{
   assert.equal(route.request().url().split('/').at(-2),id);retries++;
   events.push({id:'4',block:2,provider:'groq',status:'waiting',started:Date.now()/1000,reason:'Pausa temporal del proveedor'});
   state({status:'running',stage:'select',progress:67,message:'Pausa temporal de IA'},{completed:1,total:2,waiting:[{provider:'groq',block:2,retry_at:Date.now()/1000+60}],events});
   await route.fulfill({contentType:'application/json',body:'{"ok":true}'});
  });
  await page.locator('#retry').click();
  await page.waitForFunction(()=>document.getElementById('aiLogSummary').textContent.includes('intento automático'));
  assert.equal(retries,1);assert.equal(await page.locator('#failureActions').isVisible(),false);
  assert.equal(await page.locator('#notice').textContent(),'');
  await page.locator('#aiLogDetails summary').click();
  assert.match(await page.locator('#aiLogRows').textContent(),/Esperando al proveedor/);
  await page.screenshot({path:'test-artifacts/ai-retry-wait.png'});
  events.at(-1).status='resumed';events.at(-1).seconds=60;
  // A completed historical job still exposes its diagnostics on reopen/reload.
  state({status:'complete',stage:'complete',progress:100,clips:[],message:'Sin coincidencias.'},{completed:2,total:2,events});
  await page.evaluate(()=>poll());await page.reload();await page.waitForFunction(()=>document.getElementById('aiLogSummary').textContent.includes('Análisis terminado'));
  await page.locator('#aiLogDetails summary').click();assert.equal(await page.locator('#aiLogRows tr').count(),4);
  await page.setViewportSize({width:390,height:844});await page.locator('#aiLogPanel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-artifacts/ai-log-mobile.png'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('#keywords').click();assert.equal(await page.locator('#aiSettings').isVisible(),false);assert.deepEqual(errors,[]);
  console.log('AI browser checks passed: configurable jobs, local transcription stage, fallback log, elapsed times, visible errors, safe text, history/reload and mobile.');
 }catch(e){if(page)await page.screenshot({path:'test-artifacts/ai-failure.png'}).catch(()=>{});throw e;}
 finally{await browser?.close();server.kill();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
