// Contract tests: execute the real UI script with an isolated DOM/API harness.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes=new Map(),preferences=new Map();
function node(){return {focus(){},setPointerCapture(id){this.pointer=id;},hasPointerCapture(id){return this.pointer===id;},releasePointerCapture(){this.pointer=null;},getBoundingClientRect(){return {left:100,width:600};},children:[],isConnected:true,value:'',textContent:'',dataset:{},style:{},classList:{add(){},remove(){},toggle(){},contains(){return false;}},querySelector(){return node();},addEventListener(){},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(k,v){this[k]=v;},showModal(){this.open=true;},close(){this.open=false;},pause(){},load(){},removeAttribute(){}};}
const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
const context={document:{documentElement:node(),getElementById:get,querySelector:()=>node(),querySelectorAll:()=>[],createElement:()=>node()},localStorage:{getItem(k){return preferences.get(k)||null;},setItem(k,v){preferences.set(k,v);},removeItem(k){preferences.delete(k);}},sessionStorage:{getItem(){return null;},setItem(){}},Blob,location:{hostname:'clipforge-online.navypoppy512.chatgpt.site',origin:'https://clipforge-online.navypoppy512.chatgpt.site'},window:{addEventListener(){}},URL,AbortController,TypeError,console,setInterval(){},clearTimeout(){},setTimeout(fn,ms){context.lastDelay=ms;return 1;},fetch:async()=>{throw new TypeError('network');}};
vm.createContext(context);vm.runInContext(fs.readFileSync('dist/theme.js','utf8'),context);vm.runInContext(fs.readFileSync('dist/app.js','utf8'),context);
async function run(code){return vm.runInContext(code,context);}
(async()=>{
 // Theme persists, supports system preference, and survives blocked storage.
 assert.equal(context.document.documentElement.dataset.theme,'light');
 get('themeToggle').onclick();
 assert.equal(context.document.documentElement.dataset.theme,'dark');
 assert.equal(preferences.get('clipforge-theme'),'dark');
 assert.equal(get('themeToggle')['aria-pressed'],'true');
 await run("applyTheme(preferredTheme());updateThemeButton()");
 assert.match(get('themeToggle').textContent,/Modo claro/);
 get('themeToggle').onclick();assert.equal(preferences.get('clipforge-theme'),'light');
 preferences.delete('clipforge-theme');context.matchMedia=()=>({matches:true});
 assert.equal(await run('preferredTheme()'),'dark');
 const storage=context.localStorage;context.localStorage={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
 assert.equal(await run('preferredTheme()'),'dark');get('themeToggle').onclick();
 context.localStorage=storage;
 const version=fs.readFileSync('VERSION','utf8').trim();
 assert.equal(await run('APP_VERSION'),version);
 assert.ok(fs.readFileSync('dist/index.html','utf8').includes('CLIPFORGE STUDIO / V'+version));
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

 // Mistral is visible only when configured; showing consumption makes no provider call.
 await run("health={providers:{mistral:{configured:false}}};renderUsage()");
 let mistralHidden=null;get('mistralUsageCard').classList.toggle=(name,value)=>{mistralHidden=value;};
 await run("renderUsage()");assert.equal(mistralHidden,true);
 await run("health.providers.mistral.configured=true;usageData.providers.mistral={total_tokens:27,requests:2};renderUsage()");
 assert.equal(mistralHidden,false);assert.equal(get('mistralUsed').textContent,'27');
 await run("health.providers.mistral.configured=false;renderUsage()");assert.equal(mistralHidden,true);
 // Confirm cancellation leaves the server and card untouched; confirmation uses DELETE.
 await run("loadThumbnail=()=>{};history=async()=>{};active='sample';renderClips({id:'sample',name:'Stream',clips:[{file:'clip-001.mp4',title:'Historia',start:0,end:10,reason:'Consejo'}]})");
 const card=get('clipGrid').children[0],visual=card.children[0];
 assert.equal(visual.children[0].className,'clipthumbnail');
 assert.equal(visual.children[1].className,'clipplay');
 const actions=card.children[1].children[3];
 assert.equal(actions.children.length,3);
 assert.equal(actions.children[1].textContent,'Editar');
 const trash=actions.children[2];let calls=0;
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

 // No manual duration or editable timestamp fields remain.
 const html=fs.readFileSync('dist/index.html','utf8');
 assert.ok(!/trimDuration|trimPlay|trimMarkStart|trimMarkEnd/.test(html));
 assert.ok(html.includes('<output id="trimStart">'));
 assert.ok(html.includes('class="trim-handle trim-handle-start"'));
 await run("sourceDuration=null;trimDraft={start:0,end:0};trimPreviewAvailable=false;updateTrimControls()");
 assert.equal(get('trimStartSlider').disabled,true);
 assert.equal(get('trimApply').disabled,true);
 assert.equal(await run("validTrim(5400,7200,7200)"),true);
 assert.equal(await run("validTrim(7200,5400,7200)"),false);
 await run("sourceDuration=7200;file={name:'Stream.mp4',size:100};trimPreviewAvailable=true;trimRange=null");
 get('editRange').onclick();get('trimLast30').onclick();get('trimApply').onclick();
 assert.equal(await run('trimRange.start'),5400);assert.equal(await run('trimRange.end'),7200);
 assert.match(get('rangeSummary').textContent,/01:30:00 → 02:00:00/);
 get('editRange').onclick();get('trimFull').onclick();get('trimCancel').onclick();
 assert.equal(await run('trimRange.start'),5400);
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
 // Simulate captured pointer drags using actual handler code on a 600px timeline.
 await run("sourceDuration=7200;trimDraft={start:0,end:7200};trimPreviewAvailable=true;updateTrimControls()");
 const start=get('trimStartSlider'),end=get('trimEndSlider');
 const pointer=(x,id=1)=>({clientX:x,pointerId:id,button:0,preventDefault(){}});
 start.onpointerdown(pointer(90));
 start.onpointermove(pointer(540)); // 450px = 90 minutes; retain pointer's grab offset.
 assert.equal(await run('trimDraft.start'),5400);assert.equal(await run('trimDraft.end'),7200);
 assert.equal(get('trimStart').textContent,'01:30:00');
 assert.equal(start.style.left,'75%');assert.equal(get('trimVideo').currentTime,5400);
 start.onpointerup(pointer(540));assert.equal(start.pointer,null);
 start.onpointermove(pointer(600));assert.equal(await run('trimDraft.start'),5400);
 end.onpointerdown(pointer(710,2));end.onpointerup(pointer(685,2));
 assert.equal(await run('trimDraft.end'),6900);assert.equal(await run('trimDraft.start'),5400);
 assert.equal(get('trimVideo').currentTime,6900);
 // Handles cannot cross, including drags past either side of the track.
 start.onpointerdown(pointer(540));start.onpointerup(pointer(900));
 assert.equal(await run('trimDraft.start'),6899);
 end.onpointerdown(pointer(685));end.onpointerup(pointer(-100));
 assert.equal(await run('trimDraft.end'),6900);
 start.onpointerdown(pointer(675));start.onpointerup(pointer(-100));
 assert.equal(await run('trimDraft.start'),0);
 end.onpointerdown(pointer(685));end.onpointerup(pointer(1000));
 assert.equal(await run('trimDraft.end'),7200);
 // Touch cancellation / lost capture stops further changes; keyboard is also supported.
 start.onpointerdown(pointer(90));start.onpointercancel();start.onpointermove(pointer(500));
 assert.equal(await run('trimDraft.start'),0);
 start.onkeydown({key:'ArrowRight',shiftKey:true,preventDefault(){}});
 assert.equal(await run('trimDraft.start'),10);
 start.onpointerdown(pointer(90));start.onlostpointercapture();start.onpointermove(pointer(500));
 assert.equal(await run('trimDraft.start'),10);
 get('trimApply').onclick();assert.equal(await run('trimRange.start'),10);
 get('editRange').onclick();start.onkeydown({key:'End',preventDefault(){}});get('trimCancel').onclick();
 get('editRange').onclick();assert.equal(await run('trimDraft.start'),10);
 // Selected bounds from the actual drag path reach the job API.
 context.fetch=async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.range_start,10);assert.equal(body.range_end,7200);
   return {ok:true,json:async()=>({id:'drag-job'})};
 };
 await run("upload=async()=>{}");await get('analyze').onclick();assert.equal(await run('active'),'drag-job');
 // Link import uses a server preview; analyzing never sends a file PUT.
 await run("previewPreparing=false;uploading=false;previewUploadId=null;previewReady=false;health.url_import=true;switchSource('link')");
 get('streamUrl').value='https://youtu.be/BaW_jenozKc';let linkCalls=[];
 context.fetch=async(url,options)=>{
   linkCalls.push([url,options.method]);
   if(url.endsWith('/imports'))return {ok:true,json:async()=>({id:'abcdefabcdefabcdefabcdefabcdefab',status:'downloading'})};
   return {ok:true,json:async()=>({id:'abcdefabcdefabcdefabcdefabcdefab',status:'ready',name:'From YouTube',duration:7200,preview_url:'/signed-preview'})};
 };
 await get('importLink').onclick();
 assert.equal(await run('remoteSource.name'),'From YouTube');assert.equal(await run('previewReady'),true);
 assert.equal(preferences.has('clipforge-import'),true);
 await run("trimPreviewAvailable=true;trimRange={start:5400,end:7200}");
 context.fetch=async(url,options)=>{
   assert.equal(options.method,'POST');assert.ok(url.endsWith('/jobs'));
   const body=JSON.parse(options.body);assert.equal(body.preview_id,'abcdefabcdefabcdefabcdefabcdefab');assert.equal(body.name,'From YouTube');assert.equal(body.range_start,5400);
   return {ok:true,json:async()=>({id:'link-job'})};
 };
 await get('analyze').onclick();assert.equal(await run('active'),'link-job');assert.equal(await run('remoteSource'),null);assert.equal(preferences.has('clipforge-import'),false);
 // A disconnected poll is resumable rather than starting another download.
 await run("previewUploadId='abcdefabcdefabcdefabcdefabcdefab';previewReady=false;rememberImport(previewUploadId)");
 context.fetch=async()=>{throw new TypeError('offline');};
 await run('watchImport(previewUploadId,++importGeneration)');
 assert.equal(get('importLink').textContent,'Continuar importación');assert.equal(preferences.has('clipforge-import'),true);
 context.fetch=async(url,options)=>{assert.equal(options.method,'DELETE');return {ok:true,json:async()=>({ok:true})};};
 await get('cancelImport').onclick();assert.equal(await run('previewUploadId'),null);assert.equal(preferences.has('clipforge-import'),false);assert.equal(await run('previewPreparing'),false);
 // Server rejection shows an actionable error and releases controls.
 context.fetch=async()=>({ok:false,status:400,json:async()=>({error:'Enlace no compatible'})});
 await get('importLink').onclick();assert.equal(get('importStatus').textContent,'Enlace no compatible');assert.equal(get('importLink').disabled,false);
 await run("switchSource('file')");assert.equal(await run('sourceMode'),'file');
 await run('renderImportProgress({status:"downloading",download_percent:42})');
 assert.equal(get('importProgress').value,42);assert.match(get('importProgressLabel').textContent,/42%/);
 await run('renderImportProgress({status:"converting",download_percent:99})');
 assert.equal(get('importProgressLabel').textContent,'Preparando vista previa…');
 await run('renderImportProgress({status:"ready"})');assert.equal(get('importProgress').value,100);
 await run('renderImportProgress({status:"paused"})');assert.equal(get('importProgress').value,0);
 console.log('Frontend contract checks passed: deletion, marker drags, preview seeking, cancellation and API bounds');
})().catch(e=>{console.error(e);process.exitCode=1;});


