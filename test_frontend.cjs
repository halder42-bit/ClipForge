// Contract tests: execute the real UI script with an isolated DOM/API harness.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes=new Map();
function node(){return {value:'',textContent:'',dataset:{},style:{},classList:{add(){},remove(){},toggle(){},contains(){return false;}},querySelector(){return node();},addEventListener(){},append(){},replaceChildren(){},setAttribute(){},showModal(){},close(){}};}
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
 console.log('7 frontend contract checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
