// Contract tests: execute the real UI script with an isolated DOM/API harness.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes=new Map();
function node(){return {children:[],isConnected:true,value:'',textContent:'',dataset:{},style:{},classList:{add(){},remove(){},toggle(){},contains(){return false;}},querySelector(){return node();},addEventListener(){},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(){},showModal(){this.open=true;},close(){this.open=false;},pause(){},load(){},removeAttribute(){}};}
const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
const context={document:{getElementById:get,querySelector:()=>node(),querySelectorAll:()=>[],createElement:()=>node()},localStorage:{getItem(){return null;},setItem(){},removeItem(){}},sessionStorage:{getItem(){return null;},setItem(){}},location:{hostname:'clipforge-online.navypoppy512.chatgpt.site',origin:'https://clipforge-online.navypoppy512.chatgpt.site'},window:{addEventListener(){}},URL,AbortController,TypeError,console,setInterval(){},clearTimeout(){},setTimeout(fn,ms){context.lastDelay=ms;return 1;},fetch:async()=>{throw new TypeError('network');}};
vm.createContext(context);vm.runInContext(fs.readFileSync('dist/app.js','utf8'),context);
async function run(code){return vm.runInContext(code,context);}
(async()=>{
 assert.equal(get('endpoint').value,'http://localhost:8000');
 await run("usageData={providers:{gemini:{total_tokens:12,prompt_tokens:10,completion_tokens:2,requests:1},groq:{rate_limit_remaining_tokens:0}}};renderUsage()");
 assert.equal(get('geminiRemaining').textContent,'No disponible');
 assert.equal(get('groqRemaining').textContent,'0');
 assert.equal(get('geminiJobUsed').textContent,'—');
 await run("usageData.providers.gemini.estimated_remaining_tokens=88;usageData.providers.gemini.daily_token_budget=100;jobUsage={providers:{gemini:{total_tokens:12}}};renderUsage()");
 assert.match(get('geminiRemainingLabel').textContent,/Estimados/);assert.equal(get('geminiJobUsed').textContent,'12');
 await run("connected=true;active='sample';poll()");assert.equal(context.lastDelay,5000);assert.match(get('notice').textContent,/No se pudo consultar/);
 context.fetch=async()=>({ok:false,status:404,json:async()=>({error:'No encontrado'})});
 await run('poll()');assert.equal(await run('active'),null);
 context.fetch=async()=>({ok:false,status:401,json:async()=>({error:'Clave de conexión incorrecta.'})});
 await assert.rejects(run("api('/health')"),/Clave de conexión incorrecta/);
 await run("refreshUsage()");assert.match(get('geminiUsageNote').textContent,/desactualizados/);

 // Confirm cancellation leaves the server and card untouched; confirmation uses DELETE.
 await run("loadThumbnail=()=>{};history=async()=>{};active='sample';renderClips({id:'sample',name:'Stream',clips:[{file:'clip-001.mp4',title:'Historia',start:0,end:10,reason:'Consejo'}]})");
 const card=get('clipGrid').children[0],visual=card.children[0];
 assert.equal(visual.children[0].className,'clipthumbnail');
 assert.equal(visual.children[1].className,'clipplay');
 const actions=card.children[1].children[3];
 assert.equal(actions.children.length,2);
 const trash=actions.children[1];let calls=0;
 context.confirm=()=>false;
 context.fetch=async()=>{calls++;throw Error('should not call');};
 await trash.onclick();assert.equal(calls,0);assert.equal(get('clipGrid').children[0],card);
 context.confirm=()=>true;
 context.fetch=async(url,options)=>{
   calls++;assert.match(url,/\/jobs\/sample\/clips\/clip-001\.mp4$/);assert.equal(options.method,'DELETE');
   return {ok:true,json:async()=>({id:'sample',name:'Stream',clips:[],message:'Todos los clips fueron eliminados.'})};
 };
 await trash.onclick();
 assert.equal(calls,1);assert.equal(get('resultsTitle').textContent,'0 clips encontrados');
 assert.equal(get('downloadAll').disabled,true);
 assert.equal(get('clipGrid').children[0].textContent,'Todos los clips fueron eliminados.');

 // Duration is never user-entered; the field is read-only until metadata is detected.
 await run("sourceDuration=null;trimDraft={start:0,end:0};trimPreviewAvailable=false;updateTrimControls()");
 assert.equal(get('trimDuration').readOnly,true);
 assert.match(get('trimDuration').value,/Detectando automáticamente/);

 // Duration is detected from video metadata; choose the last 30 minutes and cancel edits.
 assert.equal(await run("parseTrimTime('01:30:00')"),5400);
 assert.equal(await run("parseTrimTime('30:00')"),1800);
 assert.ok(Number.isNaN(await run("parseTrimTime('01:99:00')")));
 assert.equal(await run("validTrim(5400,7200,7200)"),true);
 assert.equal(await run("validTrim(7200,5400,7200)"),false);
 await run("sourceDuration=7200;file={name:'Stream.mp4',size:100};trimPreviewAvailable=true;trimRange=null");
 get('editRange').onclick();get('trimLast30').onclick();get('trimApply').onclick();
 assert.equal(await run('trimRange.start'),5400);assert.equal(await run('trimRange.end'),7200);
 assert.match(get('rangeSummary').textContent,/01:30:00 → 02:00:00/);
 get('editRange').onclick();get('trimFull').onclick();get('trimCancel').onclick();
 assert.equal(await run('trimRange.start'),5400);
 get('editRange').onclick();get('trimStart').value='02:01:00';get('trimEnd').value='02:00:00';
 get('trimApply').onclick();assert.equal(get('trimApply').disabled,true);assert.equal(await run('trimRange.start'),5400);
 get('editRange').onclick();get('trimFull').onclick();get('trimApply').onclick();
 assert.equal(await run('trimRange'),null);
 // A range must never be silently ignored by an older motor.
 await run("trimRange={start:5400,end:7200};connected=true;health={semantic:true};mode='keywords'");
 get('criterion').value='consejo';get('minimum').value='20';get('maximum').value='90';get('context').value='5';get('file').dataset.max='1000';
 const before=calls;await get('analyze').onclick();assert.equal(calls,before);assert.match(get('notice').textContent,/Actualiza el motor/);
 // Verify the selected bounds are sent to the API when supported.
 await run("health.range_selection=true;upload=async()=>{};poll=async()=>{}");
 context.fetch=async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.range_start,5400);assert.equal(body.range_end,7200);
   return {ok:true,json:async()=>({id:'trim-job'})};
 };
 await get('analyze').onclick();assert.equal(await run('active'),'trim-job');
 // Unsupported formats reuse the uploaded preview source instead of uploading the same multi-GB file twice.
 let uploadedAgain=0;
 await run("file={name:'Stream.mpg',size:100};previewUploadId='0123456789abcdef0123456789abcdef';previewReady=true;previewUsingServer=true;trimRange={start:5400,end:7200};upload=async()=>{uploadedAgain++};poll=async()=>{}");
 context.fetch=async(url,options)=>{
   const body=JSON.parse(options.body);
   assert.equal(body.preview_id,'0123456789abcdef0123456789abcdef');
   assert.equal(body.range_start,5400);assert.equal(body.range_end,7200);
   return {ok:true,json:async()=>({id:'preview-job'})};
 };
 await get('analyze').onclick();
 assert.equal(uploadedAgain,0);assert.equal(await run('active'),'preview-job');
 assert.equal(await run('previewUploadId'),null);
 // Each handle changes only its own boundary and seeks the preview to that time.
 await run("sourceDuration=7200;trimDraft={start:0,end:7200};trimPreviewAvailable=true;updateTrimControls()");
 get('trimStartSlider').value='5400';get('trimStartSlider').oninput();
 assert.equal(await run('trimDraft.start'),5400);assert.equal(await run('trimDraft.end'),7200);
 assert.equal(get('trimStart').value,'01:30:00');assert.equal(get('trimVideo').currentTime,5400);
 get('trimEndSlider').value='6900';get('trimEndSlider').oninput();
 assert.equal(await run('trimDraft.start'),5400);assert.equal(await run('trimDraft.end'),6900);
 assert.equal(get('trimVideo').currentTime,6900);
 get('trimStartSlider').value='7000';get('trimStartSlider').oninput();
 assert.equal(await run('trimDraft.start'),6899);
 // Read-only duration styling must not paint the upper slider over the lower one.
 const css=fs.readFileSync('dist/style.css','utf8');
 assert.ok(!/#trimDialog\s+input:read-only/.test(css));
 assert.ok(css.includes('#trimDialog input[type=text]:read-only'));
 assert.ok(css.includes('#trimDialog .trim-timeline input[type=range]{background:transparent'));
 console.log('Frontend contract checks passed: thumbnails, deletion, range selection and API bounds');
})().catch(e=>{console.error(e);process.exitCode=1;});



