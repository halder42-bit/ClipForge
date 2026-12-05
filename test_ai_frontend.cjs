const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes=new Map();
function node(){const classes=new Set();return {children:[],value:'',textContent:'',dataset:{},listeners:{},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),toggle(c,v){if(v??!classes.has(c))classes.add(c);else classes.delete(c);}},append(...c){this.children.push(...c);},replaceChildren(){this.children=[];},addEventListener(k,fn){this.listeners[k]=fn;}};}
const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
for(const [id,value] of Object.entries({aiStrategy:'fast',aiOrder:'adaptive',aiTimeout:'10',aiWorkers:'2'}))get(id).value=value;
get('history').classList.add('hidden');
const c={document:{getElementById:get,createElement:node},window:{},Date,Number,console,api:async()=>({options:{strategy:'economy',order:'configured',timeout:8,workers:1},providers:[],hedge_seconds:3,block_budget:40})};
vm.createContext(c);vm.runInContext(fs.readFileSync('dist/ai-status.js','utf8'),c);
const api=c.window.AIStatus,strings=n=>n.textContent+' '+n.children.map(strings).join(' ');
(async()=>{
 await api.refreshHealth(true);assert.equal(api.options().timeout,8);assert.equal(api.options().strategy,'economy');
 get('aiStrategy').value='fast';get('aiStrategy').listeners.change();
 await api.refreshHealth(true);assert.equal(api.options().strategy,'fast');assert.match(get('aiStrategyHint').textContent,/cuota/);
 api.renderHealth({providers:[{provider:'gemini',model:'flash',samples:2,success_rate:.5,seconds:8,blocked:true,last_error:'HTTP 401'}]});
 assert.match(strings(get('aiProviderHealth')),/Revisa la clave/);assert.match(strings(get('aiProviderHealth')),/50%/);
 api.renderJob({name:'Prueba',status:'running',stage:'transcribe',config:{mode:'semantic'}});
 assert.match(get('aiLogSummary').textContent,/Transcribiendo en tu equipo/);assert.equal(get('aiLogPanel').classList.contains('hidden'),false);
 api.renderJob({name:'Prueba',status:'running',stage:'select',config:{mode:'semantic'},ai_diagnostics:{completed:18,total:46,waiting:[{provider:'gemini',retry_at:Date.now()/1000+30}],events:[{block:19,provider:'gemini',status:'waiting',started:Date.now()/1000,reason:'Pausa temporal'}]}});
 assert.match(get('aiLogSummary').textContent,/Pausa temporal.*reanudación automática.*18\/46/);
 assert.match(strings(get('aiLogRows')),/Esperando al proveedor/);
 api.renderJob({name:'Prueba',status:'failed',stage:'select',config:{mode:'semantic'},ai_diagnostics:{completed:1,total:3,events:[{block:2,provider:'gemini',model:'flash',status:'timeout',started:1,seconds:10,reason:'<img src=x onerror=alert(1)>'},{block:2,provider:'groq',model:'fast',status:'selected',started:2,seconds:1.2,matches:1}]}});
 assert.match(get('aiLogSummary').textContent,/detenido.*1\/3/);assert.equal(get('aiLogRows').children.length,2);
 assert.match(strings(get('aiLogRows')),/Respuesta elegida/);assert.match(strings(get('aiLogRows')),/10.0 s/);
 assert.equal(get('aiLogRows').children[1].children[4].children[1].textContent,'<img src=x onerror=alert(1)>');
 assert.equal(get('aiLogRows').children[1].children[4].children[1].innerHTML,undefined);
 api.renderJob({status:'complete',stage:'complete',config:{mode:'keywords'}});assert.equal(get('aiLogPanel').classList.contains('hidden'),true);
 console.log('AI UI checks passed: settings, health, stages, fallback details, error escaping and keyword compatibility');
})().catch(e=>{console.error(e);process.exit(1);});
