// Browser regression against a real isolated API, never the user's videos or keys.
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
  browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:8069');await page.evaluate(async()=>{base=location.origin;token='browser-test-token-at-least-24-characters';health=await api('/health');connected=true;await window.ClipEditor.open({id:'a'.repeat(32)},{file:'clip-001.mp4',title:'Mi plantilla · 1080p / 60 fps'});});
  await page.waitForFunction(()=>!document.getElementById('clipEditNext').disabled);await page.locator('#clipEditNext').click();
  await page.selectOption('#editAspect','vertical');await page.selectOption('#editFit','contain');await page.fill('#editZoom','316');await page.fill('#editTitle','Mi historia en ClipForge');await page.locator('#editTitle').dispatchEvent('input');
  await page.waitForFunction(()=>document.getElementById('editCanvas').height===960);
  fs.mkdirSync('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/editor-desktop.png'});
  await page.locator('#saveCurrentTemplate').click();await page.fill('#editAssetName','Plantilla reutilizable');await page.locator('#saveEditAsset').click();await page.locator('#clipEditOptions').waitFor({state:'visible'});
  assert.equal(await page.inputValue('#editZoom'),'316');assert.equal(await page.inputValue('#editTitle'),'Mi historia en ClipForge');
  await page.locator('#addEditSkill').click();await page.locator('#importSkillFile').setInputFiles({name:'estilo.md',mimeType:'text/markdown',buffer:Buffer.from('- **Formato:** Original · hasta 1920 px\n- **Encuadre:** Conservar todo, con bandas negras.\n- **Subtítulos:** Animados · pop\n- **Posición:** Abajo\n- **Normalizar volumen:** No\n- Eliminación inteligente de silencios, claridad de voz y sincronía.\n- Se preservan los logos existentes.')});
  await page.locator('#editSkillProgress').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('saveEditAsset').disabled);assert.match(await page.locator('#editAssetStatus').textContent(),/100%/);await page.locator('#saveEditAsset').click();await page.locator('#clipEditOptions').waitFor({state:'visible'});
  assert.equal(await page.isChecked('#editRemoveSilence'),true);
  await page.locator('#saveCaptionStyle').click();await page.fill('#editAssetName','Pop reutilizable');await page.locator('#saveEditAsset').click();await page.locator('#clipEditOptions').waitFor({state:'visible'});assert.equal(await page.locator('#editCaptionStyle option').count(),2);
  await page.setViewportSize({width:390,height:844});await page.locator('#clipEditDialog').evaluate(e=>e.scrollTop=0);await page.screenshot({path:'test-artifacts/editor-mobile.png'});
  assert.equal(await page.locator('#clipEditDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'Mobile editor must not overflow horizontally');
  assert.deepEqual(errors,[]);console.log('Browser checks passed: canvas preview, persistent template, Markdown completion, caption library, mobile layout.');
 }finally{await browser?.close();server.kill();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
