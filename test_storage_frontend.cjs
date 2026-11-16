const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ids=new Map();
function el(tag,cls='',text=''){const classes=new Set(cls.split(' '));return {tag,className:cls,textContent:text,children:[],checked:false,disabled:false,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle(x,v){v?classes.add(x):classes.delete(x)}},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]}};}
const $=id=>{if(!ids.has(id))ids.set(id,el('div'));return ids.get(id)};
let requests=[],confirmations=0,allow=false,fail=false;
const item={id:'a'.repeat(32),title:'<script>text only</script>',clip:'clip-001.mp4',reason:'Sin original',bytes:2048,fingerprint:'review-1'};
const context={$ ,el,base:'http://localhost:8000',connected:true,openSettings(){},confirm(){confirmations++;return allow},api:async(path,options={})=>{requests.push({path,options});if(fail)throw Error('El listado cambió');if(path==='/editing/orphans')return {items:[item],total_bytes:2048};return {removed:[item.id],failed:[]}}};
vm.createContext(context);vm.runInContext(fs.readFileSync('dist/storage.js','utf8'),context);
(async()=>{
 await $('reviewOrphans').onclick();assert.equal(requests.length,1);assert.equal(requests[0].path,'/editing/orphans');assert.equal($('deleteOrphans').disabled,true);
 const checkbox=$('orphanList').children[0].children[0];checkbox.checked=true;checkbox.onchange();assert.equal($('deleteOrphans').disabled,false);
 await $('deleteOrphans').onclick();assert.equal(confirmations,1);assert.equal(requests.length,1);
 allow=true;await $('deleteOrphans').onclick();assert.equal(requests.length,2);assert.deepEqual(JSON.parse(requests[1].options.body),{items:[{id:item.id,fingerprint:item.fingerprint}]});assert.equal($('deleteOrphans').disabled,true);
 await $('reviewOrphans').onclick();context.base='https://another-motor.test';await $('deleteOrphans').onclick();assert.equal(requests.length,3);assert.match($('orphanStatus').textContent,/Cambió el motor/);
 await $('reviewOrphans').onclick();const second=$('orphanList').children[0].children[0];second.checked=true;second.onchange();fail=true;await $('deleteOrphans').onclick();assert.match($('orphanStatus').textContent,/listado cambió/);assert.equal($('deleteOrphans').disabled,true);
 console.log('Storage UI checks passed: read-only review, selection, cancel, confirmed snapshot, endpoint and stale-report protection.');
})().catch(e=>{console.error(e);process.exitCode=1});
