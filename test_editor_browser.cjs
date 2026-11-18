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
  browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];let renderPayload=null;page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/editing/renders*',async route=>{
   if(route.request().method()==='POST'){renderPayload=JSON.parse(route.request().postData()||'{}');await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:'browser-test'})});return;}
   await route.continue();
  });
  await page.route('**/editing/tasks/browser-test',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:'browser-test',status:'complete',progress:100,message:'Prueba lista',url:'/editing/files/browser-test/output.mp4?signature=x'})}));
  await page.goto('http://127.0.0.1:8069');await page.evaluate(async()=>{base=location.origin;token='browser-test-token-at-least-24-characters';health=await api('/health');connected=true;await window.ClipEditor.open({id:'a'.repeat(32)},{file:'clip-001.mp4',title:'Demo'});});
  await page.waitForFunction(()=>!document.getElementById('clipEditNext').disabled);await page.locator('#clipEditNext').click();
  const card=page.locator('#templateCards [role="radio"]');await card.waitFor({state:'visible'});assert.equal(await card.count(),1);assert.match(await card.innerText(),/Clips Fuego Sencillos/);assert.match(await card.innerText(),/Silencios eliminados/);await card.click();
  assert.equal(await card.getAttribute('aria-checked'),'true');assert.match(await page.locator('#editModeInfo').textContent(),/MAYÚSCULAS/);
  fs.mkdirSync('test-artifacts',{recursive:true});await page.screenshot({path:'test-artifacts/editor-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.locator('#clipEditDialog').evaluate(e=>e.scrollTop=0);await page.screenshot({path:'test-artifacts/editor-mobile.png'});
  assert.equal(await page.locator('#clipEditDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'Mobile editor must not overflow horizontally');
  await page.locator('#clipEditRender').click();await page.locator('#clipEditOutput').waitFor({state:'visible'});
  assert.deepEqual(renderPayload,{job_id:'a'.repeat(32),clip:'clip-001.mp4',start:0,end:3,edit_mode:'template',template_id:'vertical',overrides:{},subtitles:''});
  assert.deepEqual(errors,[]);console.log('Browser checks passed: template card, automatic render request and mobile layout.');
 }finally{await browser?.close();server.kill();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
