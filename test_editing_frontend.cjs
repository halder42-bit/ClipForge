const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const all=[],ids=new Map();
function node(){const classes=new Set();const n={children:[],listeners:{},dataset:{},value:'',files:[],checked:false,disabled:false,style:{},textContent:'',className:'',classList:{add(x){classes.add(x)},remove(x){classes.delete(x)},toggle(x,on){if(on)classes.add(x);else classes.delete(x)},contains(x){return classes.has(x)}},append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},addEventListener(k,fn){this.listeners[k]=fn},showModal(){this.open=true},close(){this.open=false;this.listeners.close?.()},pause(){},load(){},focus(){},setPointerCapture(i){this.pointer=i},hasPointerCapture(i){return this.pointer===i},releasePointerCapture(){this.pointer=null},getBoundingClientRect(){return {width:600,left:0}}};all.push(n);return n;}
const E=id=>{if(!ids.has(id))ids.set(id,node());return ids.get(id)};
const recipe={aspect:'original',fit:'contain',caption:'pop',font_size:42,color:'#ffffff',highlight:'#ffdc43',position:'bottom',normalize:false};
const fireRecipe={...recipe,aspect:'vertical',fit:'contain',caption:'plain',color:'#ffffff',caption_case:'upper',caption_words:2,caption_y:95,remove_silence:true,silence_min:.35,silence_padding:.08};
const library={skills:[{id:'clean',name:'Limpia',instructions:'Mantén contexto',settings:{}}],templates:[{id:'vertical',name:'Clips Fuego Sencillos',settings:fireRecipe,builtin:true}]};
let fail=false,requests=[],renderState={id:'edit1',status:'complete',progress:100,message:'Lista',url:'/editing/files/edit1/output.mp4?signature=x'};
const context={document:{getElementById:E,createElement:node,createTextNode:text=>({textContent:text}),querySelectorAll:selector=>all.filter(n=>n.className.split(' ').includes(selector.slice(1)))},window:{},Object,Number,Math,Date,JSON,URL,console,confirm:()=>true,base:'http://localhost:8000',token:'test',health:{individual_editing:true},signed:async()=>'/video.mp4',message(){},setTimeout:fn=>{fn();},api:async(path,options={})=>{
 requests.push({path,options});if(fail)throw Error('Sin conexión');
 if(path==='/editing/library')return library;
 if(path.startsWith('/editing/renders?'))return [];
 if(path==='/editing/renders')return {id:'edit1'};
 if(path==='/editing/silences')return {id:'b'.repeat(32)};
 if(path==='/editing/tasks/'+'b'.repeat(32)){const data=JSON.parse(requests.filter(x=>x.path==='/editing/silences').at(-1).options.body);return {id:'b'.repeat(32),status:'complete',progress:100,message:'Cortes listos',url:'/preview.mp4',config:{base_segments:[[data.start,data.end]]},result:{segments:[{start:data.start,end:data.end}],settings:data.settings}};}
 if(path.startsWith('/editing/tasks/'))return renderState;
 if(path==='/editing/skills'){const data=JSON.parse(options.body);const item={...data,id:'custom'};library.skills.push(item);return item;}
 throw Error('Unexpected '+path);
}};
vm.createContext(context);vm.runInContext(fs.readFileSync('dist/editing.js','utf8'),context);
(async()=>{
 const j={id:'a'.repeat(32),clips:[]},c={file:'clip-001.mp4',title:'Historia',start:100,end:160};j.clips=[c];
 await context.window.ClipEditor.open(j,c);
 assert.equal(E('clipEditTrim').classList.contains('hidden'),false);
 assert.equal(E('manualTimeline').classList.contains('hidden'),true);
 assert.equal(E('clipEditNext').disabled,true);
 E('clipEditVideo').duration=60;E('clipEditVideo').onloadedmetadata();E('timelineVideo').duration=60;E('timelineVideo').onloadedmetadata();assert.equal(E('clipEditNext').disabled,false);
 // Drag the START marker independently, then the END marker.
 const ev=(x,id=1)=>({button:0,pointerId:id,clientX:x,preventDefault(){}});
 E('clipEditStart').onpointerdown(ev(0));E('clipEditStart').onpointermove(ev(100));E('clipEditStart').onpointerup(ev(100));
 assert.equal(E('clipEditStartTime').textContent,'00:10.00');assert.equal(E('clipEditEndTime').textContent,'01:00.00');
 E('clipEditEnd').onpointerdown(ev(600));E('clipEditEnd').onpointerup(ev(500));assert.equal(E('clipEditEndTime').textContent,'00:50.00');
 E('clipEditStart').onkeydown({key:'End',preventDefault(){}});assert.equal(Number(E('clipEditStart')['aria-valuenow']),49.75);
 E('clipEditFull').onclick();E('clipEditNext').onclick();assert.equal(E('clipEditOptions').classList.contains('hidden'),false);
 // Selecting one checkbox clears the other; bulk editing is intentionally not enabled.
 context.window.ClipEditor.attach(j);const body=node();context.window.ClipEditor.addCheckbox(body,j,c);context.window.ClipEditor.addCheckbox(body,j,{...c,file:'clip-002.mp4'});
 E('editClips').onclick();const [one,two]=body.children.map(x=>x.children[0]);one.checked=true;one.onchange();two.checked=true;two.onchange();assert.equal(one.checked,false);assert.equal(E('editSelectedClip').disabled,false);
 // Imported structured recipes persist via the actual endpoint, not localStorage.
 E('addEditSkill').onclick();E('importSkillFile').files=[{name:'skill.json',size:50,text:async()=>JSON.stringify({name:'Mi skill',instructions:'Pop',settings:{caption:'pop'}})}];
 await E('importSkillFile').onchange();assert.equal(E('saveEditAsset').disabled,false);await E('saveEditAsset').onclick();assert.equal(E('editSkill').value,'custom');
 // Seleccionar la tarjeta aplica la plantilla automática y crea una versión nueva.
 const templateCard=E('templateCards').children[0].children[0];assert.ok(templateCard);templateCard.onclick();assert.equal(E('editTemplate').value,'vertical');assert.match(E('editModeInfo').textContent,/Clips Fuego Sencillos/);
 await E('clipEditRender').onclick();const post=requests.find(x=>x.path==='/editing/renders');const payload=JSON.parse(post.options.body);assert.equal(payload.start,0);assert.equal(payload.end,60);assert.equal(payload.edit_mode,'manual');assert.equal(payload.template_id,'vertical');assert.equal(payload.skill_id,undefined);
 assert.equal(E('manualTimeline').classList.contains('hidden'),false);assert.equal(E('timelineResultVideo').classList.contains('hidden'),false);assert.ok(requests.findIndex(x=>x.path==='/editing/silences')<requests.findIndex(x=>x.path==='/editing/renders'));
 // The default manual editor starts with the original style and exports its real timeline payload.
 E('timelineTemplates').onclick();E('createTimelineTemplate').onclick();E('timelineVideo').currentTime=0;assert.equal(E('timelineExport').disabled,false);
 E('timelineAddText').onclick();E('timelineText').value='Texto en línea';E('timelineText').onfocus();E('timelineText').oninput();E('timelineText').onchange();
 await E('timelineExport').onclick();const manual=JSON.parse(requests.filter(x=>x.path==='/editing/renders').at(-1).options.body);assert.equal(manual.edit_mode,'manual');assert.equal(manual.template_id,null);assert.equal(manual.overrides.caption,'none');assert.deepEqual(manual.timeline.segments,[{start:0,end:60}]);assert.equal(manual.timeline.layers.length,1);assert.equal(manual.timeline.layers[0].text,'Texto en línea');
 // Leaving an in-flight recipe request must not overwrite a newly opened form.
 const originalApi=context.api;let finishCompile;
 context.api=(path,options)=>path==='/editing/compile-skill'?new Promise(resolve=>{finishCompile=resolve;}):originalApi(path,options);
 E('addEditSkill').onclick();E('editSkillText').value='formato: 9:16';const pending=E('compileEditSkill').onclick();
 E('cancelEditAsset').onclick();E('addEditTemplate').onclick();E('editAssetName').value='Nueva plantilla';finishCompile({id:'cancelled-request'});await pending;
 assert.equal(E('editAssetName').value,'Nueva plantilla');assert.equal(E('saveEditAsset').disabled,false);
 context.api=originalApi;
 fail=true;await E('resumeClipEdit').onclick();assert.equal(E('resumeClipEdit').classList.contains('hidden'),false);
 console.log('Individual editor checks passed: both markers, selection, recipe import/save, render and reconnect.');
})().catch(e=>{console.error(e);process.exitCode=1});
