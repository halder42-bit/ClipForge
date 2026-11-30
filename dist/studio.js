/* Full-window timeline. Media and rendering remain local to the connected engine. */
(function(){
'use strict';
window.ClipStudio={create(h){
  const E=h.E,M=window.TimelineModel,clone=x=>JSON.parse(JSON.stringify(x));
  let cursor=0,playing=false,frame=0,stamp=0,zoom=12,snapping=true,drag=null,media=[],mediaLoaded=false,libraryStamp='',refreshing=false;
  const players=new Map(),images=new Map();let lastSegment=null,autoFit=true;
  const section=E('manualTimeline'),canvas=E('timelineCanvas'),source=E('timelineVideo'),result=E('timelineResultVideo');
  const state=()=>h.get(),length=()=>M.total(state().segments);
  const active=()=>E('clipEditDialog').open&&state().step===5;
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const button=(text,fn,cls='secondary')=>{const n=el('button',cls,text);n.type='button';n.onclick=fn;return n;};
  const labelled=(text,input)=>{const n=el('label','',text);n.append(input);return n;};
  const input=(id,type,min,max,step)=>{const n=el('input');n.id=id;n.type=type;if(min!==undefined)n.min=min;if(max!==undefined)n.max=max;if(step)n.step=step;return n;};
  function message(text){E('studioStatus').textContent=text;}
  function fail(error){message(error?.message||String(error));h.error(error);}
  function stop(){playing=false;source.pause();result.pause();for(const p of players.values())p.pause();updateCursor();}
  function convert(){
    const s=state();if(!s.initialized)return;
    if(s.layers.some(l=>l.timebase!=='output'))h.set({layers:M.convertLayers(s.layers,s.segments,h.id)});
  }
  function commit(next,before){stop();h.commit(next,before);cursor=M.clamp(cursor,0,length());render();inspect();}
  function cleanLayers(rows=state().layers,len=length()){return M.fitLayers(rows,len,media);}
  function points(skip){const s=state();return [0,length(),cursor,...M.spans(s.segments).flatMap(x=>[x.at,x.until]),...s.layers.filter(x=>x.id!==skip).flatMap(x=>[x.start,x.end])];}
  function snap(t,id){return M.snap(t,points(id),zoom,snapping);}
  function image(id){
    if(images.has(id))return images.get(id);
    images.set(id,null);h.api('/editing/logos/'+id).then(data=>{const img=new Image();img.onload=()=>{images.set(id,img);draw();refreshLibrary(true);};img.src=data.data;}).catch(fail);return null;
  }
  function player(layer){
    let p=players.get(layer.id);const item=media.find(x=>x.id===layer.media_id);if(!item)return null;
    if(!p){p=document.createElement(layer.type==='video'?'video':'audio');p.preload='auto';p.playsInline=true;p.src=h.base()+item.url;p.crossOrigin='anonymous';p.onloadeddata=()=>draw();p.onerror=()=>message('No se pudo reproducir «'+item.name+'». Actualiza la biblioteca para renovar el enlace.');players.set(layer.id,p);}
    return p;
  }
  function syncPlayers(){
    const s=state(),show=!!s.result;
    if(show){source.pause();for(const p of players.values())p.pause();return;}
    const mapping=M.sourceAt(s.segments,cursor);
    if(mapping.item){
      if(lastSegment!==mapping.item.id||Math.abs(source.currentTime-mapping.time)>(playing?0.18:0.025)){source.currentTime=mapping.time;lastSegment=mapping.item.id;}
      source.volume=Math.min(1,s.audioVolume/100);source.muted=s.audioVolume===0;
      if(playing&&source.paused)source.play().catch(fail);else if(!playing&&!source.paused)source.pause();
    }
    const live=new Set();
    for(const layer of s.layers.filter(x=>['audio','video'].includes(x.type))){
      const p=player(layer);if(!p)continue;live.add(layer.id);
      const visible=cursor>=layer.start&&cursor<layer.end;
      p.volume=Math.min(1,(layer.volume??(layer.type==='video'?0:100))/100);p.muted=!visible||p.volume===0;
      if(visible){const desired=(layer.source_in||0)+cursor-layer.start;if(Math.abs(p.currentTime-desired)>(playing?0.18:0.025))p.currentTime=desired;if(playing&&p.paused)p.play().catch(fail);}
      if(!playing||!visible)p.pause();
    }
    for(const [id,p] of players)if(!live.has(id)){p.pause();p.removeAttribute('src');players.delete(id);}
  }
  function seek(time){cursor=M.clamp(time,0,length());if(state().result)result.currentTime=cursor;syncPlayers();updateCursor();draw();}
  function toggle(){
    if(!state().ready||state().busy)return;
    if(playing||!result.paused){stop();return;}
    if(cursor>=length()-.03)seek(0);
    if(state().result){result.play().catch(fail);start();return;}
    playing=true;stamp=performance.now();syncPlayers();start();
  }
  function updateCursor(){
    const t=state().result?result.currentTime:cursor;
    E('timelinePlayhead').max=length();E('timelinePlayhead').value=t;E('timelineTime').textContent=h.format(t)+' / '+h.format(length());
    E('timelinePlay').textContent=playing||!result.paused?'Ⅱ':'▶';
    E('timelinePlay').setAttribute('aria-label',playing||!result.paused?'Pausar':'Reproducir');
    const head=E('timelinePlayheadLine');if(head){head.style.left=(112+t*zoom)+'px';head.setAttribute('aria-valuenow',String(t));}
  }
  function start(){
    if(frame||!active())return;
    const tick=now=>{
      if(!active()){frame=0;stop();return;}
      if(playing){cursor=Math.min(length(),cursor+Math.min(.2,(now-stamp)/1000));stamp=now;if(cursor>=length()-.001)stop();}
      if(state().result)cursor=Math.min(length(),result.currentTime);
      syncPlayers();draw();updateCursor();frame=requestAnimationFrame(tick);
    };
    stamp=performance.now();frame=requestAnimationFrame(tick);
  }
  function wrap(ctx,text,width){const rows=[];let row='';for(const word of String(text).split(/\s+/)){const next=(row+' '+word).trim();if(row&&ctx.measureText(next).width>width){rows.push(row);row=word;}else row=next;}if(row)rows.push(row);return rows;}
  function canvasPoint(e){const rect=canvas.getBoundingClientRect(),scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);return {x:(e.clientX-rect.left-(rect.width-canvas.width*scale)/2)/scale,y:(e.clientY-rect.top-(rect.height-canvas.height*scale)/2)/scale};}
  function bounds(layer){
    const w=canvas.width,ht=canvas.height;
    if(['text','caption'].includes(layer.type)){const c=canvas.getContext('2d'),size=layer.size*w/540;c.font='700 '+size+'px "DejaVu Sans",Arial,sans-serif';const rows=wrap(c,layer.text,w*layer.width/100),bw=Math.min(w*layer.width/100,Math.max(12,...rows.map(x=>c.measureText(x).width))),bh=rows.length*size*1.25;return{x:w*layer.x/100-bw/2,y:ht*layer.y/100-bh/2,w:bw,h:bh};}
    if(layer.type==='audio')return null;
    const asset=layer.type==='image'?image(layer.image_id):layer.type==='video'?player(layer):null;
    const bw=w*layer.width/100,bh=layer.type==='shape'?ht*layer.height/100:asset?bw*(asset.videoHeight||asset.height)/(asset.videoWidth||asset.width):0;
    if(!Number.isFinite(bh)||!bh)return null;return{x:(w-bw)*layer.x/100,y:(ht-bh)*layer.y/100,w:bw,h:bh};
  }
  function draw(showSelection=true){
    if(!active()||state().result)return;
    const s=state(),style=s.style,ctx=canvas.getContext('2d');
    const ratio={vertical:16/9,square:1,landscape:9/16}[style.aspect]||(source.videoWidth?source.videoHeight/source.videoWidth:9/16);
    const height=Math.round(540*ratio);if(canvas.width!==540||canvas.height!==height){canvas.width=540;canvas.height=height;}
    const w=canvas.width,ht=canvas.height;ctx.globalAlpha=1;ctx.fillStyle='#060807';ctx.fillRect(0,0,w,ht);
    const logo=style.logo_id?image(style.logo_id):null;
    if(source.readyState>=2){
      if(logo&&style.logo_placement==='below_video'){
        const lh=w*logo.height/logo.width,maxH=(ht-ht*.1-lh)/1.1,scale=Math.min(w/source.videoWidth,maxH/source.videoHeight),sw=source.videoWidth*scale,sh=source.videoHeight*scale,y=(ht-sh-lh-sh*.1)/2;
        ctx.drawImage(source,(w-sw)/2,y,sw,sh);ctx.drawImage(logo,0,y+sh*1.1,w,lh);
      }else{
        const scale=(style.fit==='cover'?Math.max:Math.min)(w/source.videoWidth,ht/source.videoHeight)*(style.zoom||100)/100,sw=source.videoWidth*scale,sh=source.videoHeight*scale;
        ctx.drawImage(source,sw<w?(w-sw)/2:-(sw-w)*(style.focus_x??50)/100,sh<ht?(ht-sh)/2:-(sh-ht)*(style.focus_y??50)/100,sw,sh);
        if(logo){const lw=w*style.logo_width/100,lh=lw*logo.height/logo.width;ctx.drawImage(logo,(w-lw)*style.logo_x/100,(ht-lh)*style.logo_y/100,lw,lh);}
      }
    }
    if(style.title){ctx.font='bold '+style.title_size*w/720+'px Arial';ctx.fillStyle=style.title_color;ctx.textAlign='center';ctx.fillText(style.title,w/2,ht*style.title_y/100,w*.88);}
    for(const layer of [...s.layers].sort((a,b)=>(a.track||0)-(b.track||0))){
      if(cursor<layer.start||cursor>=layer.end||layer.type==='audio')continue;
      const box=bounds(layer);if(!box)continue;ctx.save();ctx.globalAlpha=(layer.opacity??100)/100;
      if(['text','caption'].includes(layer.type)){
        const size=layer.size*w/540;ctx.font='700 '+size+'px "DejaVu Sans",Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=Math.max(1,size*.045);ctx.strokeStyle='#101010';ctx.fillStyle=layer.color;
        wrap(ctx,layer.text,w*layer.width/100).forEach((text,i,rows)=>{const y=ht*layer.y/100+(i-(rows.length-1)/2)*size*1.25;ctx.strokeText(text,w*layer.x/100,y);ctx.fillText(text,w*layer.x/100,y);});
      }else if(layer.type==='shape'){
        ctx.fillStyle=layer.color;ctx.beginPath();
        if(layer.shape==='ellipse')ctx.ellipse(box.x+box.w/2,box.y+box.h/2,box.w/2,box.h/2,0,0,Math.PI*2);
        else if(layer.shape==='rounded')ctx.roundRect(box.x,box.y,box.w,box.h,Math.min(box.w,box.h)*.15);
        else ctx.rect(box.x,box.y,box.w,box.h);ctx.fill();
      }else{const asset=layer.type==='image'?image(layer.image_id):player(layer);if(asset&&(layer.type==='image'||asset.readyState>=2))ctx.drawImage(asset,box.x,box.y,box.w,box.h);}
      ctx.restore();
      if(showSelection&&s.selected?.id===layer.id){ctx.save();ctx.strokeStyle='#c9f96b';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.strokeRect(box.x,box.y,box.w,box.h);ctx.setLineDash([]);ctx.fillStyle='#c9f96b';ctx.fillRect(box.x+box.w-6,box.y+box.h-6,12,12);ctx.restore();}
    }
  }
  function row(label,track,type){
    const n=el('div','timeline-track'),title=el('span','timeline-track-label',label),lane=el('div','timeline-track-lane');n.dataset.track=track;n.dataset.kind=type;
    n.append(title,lane);lane.onclick=e=>{if(e.target===lane)seek((e.clientX-lane.getBoundingClientRect().left)/zoom);};
    lane.ondragover=e=>e.preventDefault();lane.ondrop=e=>{e.preventDefault();try{const value=JSON.parse(e.dataTransfer.getData('application/clipforge'));addAsset(value,(e.clientX-lane.getBoundingClientRect().left)/zoom,Number(track)||0);}catch(err){fail(err);}};
    E('timelineTracks').append(n);return lane;
  }
  function block(lane,item,type,at,end){
    const n=el('button','timeline-block '+type+(state().selected?.id===item.id?' selected':''));n.type='button';n.dataset.id=item.id;
    n.style.left=(at*zoom)+'px';n.style.width=Math.max(3,(end-at)*zoom)+'px';
    n.title=(item.text||item.name||'Video original')+' · '+h.format(at)+' → '+h.format(end);
    const title=el('span','',item.text||item.name||(type==='base'?'Video · voz original':'Capa'));n.append(title);
    for(const edge of ['start','end']){const handle=el('span','timeline-resize-handle '+edge);handle.dataset.edge=edge;handle.setAttribute('aria-hidden','true');n.append(handle);}
    n.onclick=e=>{e.stopPropagation();if(n.dataset.dragged)return;h.select({id:item.id,type});seek(at);inspect();render();};
    n.onpointerdown=e=>{
      if(e.button!==0||state().busy)return;
      e.preventDefault();stop();h.adjust();const before=h.snapshot(),original=clone(state()),edge=e.target.closest('[data-edge]')?.dataset.edge||'move',x=e.clientX;
      n.setPointerCapture(e.pointerId);let next=null,changed=false;
      n.onpointermove=ev=>{
        const delta=(ev.clientX-x)/zoom;changed=changed||Math.abs(ev.clientX-x)>3;if(!changed)return;
        next=clone(original);const overlay=type!=='base',items=overlay?next.layers:next.segments,selected=items.find(v=>v.id===item.id);
        if(!selected)return;
        if(overlay){
          const asset=media.find(a=>a.id===selected.media_id),limit=asset?.duration||Infinity;
          const target=snap((edge==='end'?item.end:item.start)+delta,item.id);
          Object.assign(selected,edge==='move'?M.shiftLayer(item,target,length(),limit):M.trimLayer(item,edge,target,length(),limit));
          const targetRow=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.timeline-track');
          if(edge==='move'&&targetRow&&targetRow.dataset.kind!=='base'&&Number(targetRow.dataset.track)>=0)selected.track=Number(targetRow.dataset.track);
          n.style.left=selected.start*zoom+'px';n.style.width=Math.max(3,(selected.end-selected.start)*zoom)+'px';
        }else if(edge==='move'){
          const target=M.clamp(at+delta,0,length()),others=items.filter(v=>v.id!==item.id),index=M.spans(others).findIndex(v=>target<v.at+(v.end-v.start)/2);
          others.splice(index<0?others.length:index,0,selected);next.segments=others;n.style.transform='translateX('+(ev.clientX-x)+'px)';
        }else{
          if(edge==='start')selected.start=M.clamp(item.start+delta,next.range.start,item.end-.04);
          else selected.end=M.clamp(item.end+delta,item.start+.04,next.range.end);
          n.style.width=Math.max(3,(selected.end-selected.start)*zoom)+'px';
        }
        message('Soltar para aplicar · '+(snapping?'Magnetismo activado':'Movimiento libre'));
      };
      const endDrag=ev=>{if(n.hasPointerCapture(ev.pointerId))n.releasePointerCapture(ev.pointerId);n.onpointermove=n.onpointerup=n.onpointercancel=null;n.dataset.dragged=changed?'1':'';if(changed&&next){next.layers=cleanLayers(next.layers,M.total(next.segments));next.selected={id:item.id,type};commit(next,before);}else{h.select({id:item.id,type});seek(at);render();inspect();}};
      n.onpointerup=endDrag;n.onpointercancel=()=>{n.onpointermove=n.onpointerup=null;render();};
    };
    lane.append(n);
  }
  function render(){
    if(!state().initialized)return;convert();
    const s=state(),total=length(),scroll=E('studioScroll'),width=Math.max(scroll.clientWidth-116,total*zoom);
    const ruler=E('timelineRuler'),tracks=E('timelineTracks');ruler.replaceChildren();tracks.replaceChildren();ruler.style.width=tracks.style.width=(width+112)+'px';
    const interval=[.1,.25,.5,1,2,5,10,15,30,60].find(v=>v*zoom>=65)||120;
    for(let t=0;t<=total+1e-6;t+=interval){const tick=el('span','',h.format(t));tick.style.left=(112+t*zoom)+'px';ruler.append(tick);}
    const groups=new Map();for(const layer of s.layers){const key=layer.type+':'+(layer.track||0);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(layer);}
    const names={text:'T · TEXTO',caption:'CC · SUBTÍTULOS',image:'▧ · IMÁGENES',shape:'◇ · OBJETOS',video:'▸ · VIDEO',audio:'♫ · MÚSICA'};
    const ordered=[...groups.values()].sort((a,b)=>(b[0].track||0)-(a[0].track||0));
    for(const group of ordered.filter(x=>x[0].type!=='audio')){const lane=row(names[group[0].type],group[0].track||0,group[0].type);for(const item of group)block(lane,item,item.type,item.start,item.end);}
    const empty=row('＋ SUPERPONER',Math.min(20,Math.max(0,...s.layers.map(x=>x.track||0))+1),'empty');empty.classList.add('studio-empty-track');empty.textContent='Arrastra aquí un recurso';
    const baseLane=row('▸ · VIDEO',-1,'base');for(const item of M.spans(s.segments))block(baseLane,item,'base',item.at,item.until);
    const audioLane=row('♫ · VOZ',-1,'base');for(const item of M.spans(s.segments)){const n=el('div','studio-voice','Audio vinculado');n.style.left=item.at*zoom+'px';n.style.width=(item.until-item.at)*zoom+'px';audioLane.append(n);}
    if(s.silence){
      const lane=row('↶ · PAUSAS',-2,'pauses'),kept=M.union(s.segments);
      for(const base of s.silence.baseSegments||[]){let from=base.start;for(const row of [...kept,{start:base.end,end:base.end}]){if(row.end<=from||row.start>base.end)continue;if(row.start>from+.001){const gap={start:from,end:Math.min(row.start,base.end)},b=button('↶',()=>h.restoreGap(gap),'studio-restore-gap');b.title='Restaurar pausa original '+h.format(gap.start)+' → '+h.format(gap.end);b.setAttribute('aria-label',b.title);b.style.left=M.outputAt(s.segments,gap.end)*zoom+'px';lane.append(b);}from=Math.max(from,row.end);if(from>=base.end)break;}}
    }
    for(const group of ordered.filter(x=>x[0].type==='audio')){const lane=row(names.audio,group[0].track||0,'audio');for(const item of group)block(lane,item,'audio',item.start,item.end);}
    const head=el('div','timeline-playhead');head.id='timelinePlayheadLine';head.tabIndex=0;head.setAttribute('aria-label','Cabezal de reproducción');head.setAttribute('role','slider');head.setAttribute('aria-valuemin','0');head.setAttribute('aria-valuemax',String(total));head.setAttribute('aria-valuenow',String(cursor));
    tracks.append(head);
    const seekPointer=e=>{e.preventDefault();stop();const target=e.currentTarget;target.setPointerCapture(e.pointerId);const move=ev=>seek((ev.clientX-ruler.getBoundingClientRect().left-112)/zoom);move(e);target.onpointermove=move;target.onpointerup=ev=>{if(target.hasPointerCapture(ev.pointerId))target.releasePointerCapture(ev.pointerId);target.onpointermove=target.onpointerup=null;};};
    head.onpointerdown=seekPointer;ruler.onpointerdown=seekPointer;head.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();seek(cursor+(e.key==='ArrowRight'?1:-1)/60);}};
    E('studioDuration').textContent=h.format(total)+' · '+s.segments.length+' segmentos';
    E('studioZoomValue').textContent=zoom+' px/s';E('studioZoom').value=zoom;
    E('studioOriginalVolume').value=s.audioVolume;E('timelineDelete').disabled=!s.selected||s.busy;E('studioDuplicate').disabled=!s.selected||s.busy;E('timelineSplit').disabled=s.busy;
    updateCursor();h.summary();h.draft();refreshLibrary();start();
  }
  function inspect(){
    const s=state(),selected=s.selected,layer=s.layers.find(x=>x.id===selected?.id),base=s.segments.find(x=>x.id===selected?.id);
    E('timelineLayerInspector').classList.toggle('hidden',!layer);E('timelineVideoInspector').classList.toggle('hidden',!base);E('timelineSelectionHint').classList.toggle('hidden',!!layer||!!base);
    if(base){E('timelineSegmentStart').value=base.start.toFixed(2);E('timelineSegmentEnd').value=base.end.toFixed(2);}
    if(!layer)return;
    const text=['text','caption'].includes(layer.type),visual=layer.type!=='audio',av=['audio','video'].includes(layer.type);
    E('timelineLayerTitle').textContent=({image:'Imagen',text:'Texto',caption:'Subtítulo',shape:'Objeto',video:'Video superpuesto',audio:'Audio / música'})[layer.type];
    for(const [id,show] of [['timelineTextField',text],['timelineSizeField',text],['timelineColorField',text||layer.type==='shape'],['timelineWidthField',visual],['studioVolumeField',av],['studioSourceField',av],['studioHeightField',layer.type==='shape'],['studioOpacityField',visual]])E(id).classList.toggle('hidden',!show);
    E('timelineLayerX').closest('label').classList.toggle('hidden',!visual);E('timelineLayerY').closest('label').classList.toggle('hidden',!visual);
    const values={timelineText:layer.text||'',timelineLayerStart:layer.start.toFixed(2),timelineLayerEnd:layer.end.toFixed(2),timelineLayerX:layer.x,timelineLayerY:layer.y,timelineLayerWidth:layer.width,timelineLayerSize:layer.size||48,timelineLayerColor:layer.color||'#ffffff',studioLayerVolume:layer.volume??100,studioLayerSource:layer.source_in||0,studioLayerHeight:layer.height||15,studioLayerOpacity:layer.opacity??100,studioLayerTrack:layer.track||0};
    for(const [id,value] of Object.entries(values))E(id).value=value;
  }
  function addLayer(layer){
    if(state().busy||!state().ready)return;
    if(state().layers.filter(x=>x.type!=='caption').length>=50){fail('Máximo 50 capas.');return;}
    const s=state(),start=M.clamp(cursor,0,Math.max(0,length()-.1));
    const row={id:h.id(),name:'Capa',start,end:Math.min(length(),start+5),x:50,y:50,width:40,opacity:100,track:Math.min(20,Math.max(0,...s.layers.map(x=>x.track||0))+1),timebase:'output',...layer};
    if(row.end<=row.start)return;
    commit({layers:[...s.layers,row],selected:{id:row.id,type:row.type}});seek(row.start);
  }
  function addAsset(asset,time=cursor,track){
    if(asset.kind==='image'){addLayer({type:'image',image_id:asset.id,name:asset.name,start:Math.max(0,time),end:Math.min(length(),time+5),...(track!==undefined?{track}:{})});return;}
    const item=media.find(x=>x.id===asset.id&&x.status==='ready');if(!item){fail('El recurso aún no está listo.');return;}
    addLayer({type:item.kind,media_id:item.id,name:item.name,source_in:0,volume:item.kind==='audio'?100:0,start:Math.max(0,time),end:Math.min(length(),time+item.duration),...(track!==undefined?{track}:{})});
  }
  function duplicate(){
    const s=state(),selected=s.selected;if(!selected)return;
    if(selected.type==='base'){if(s.segments.length>=500||length()*1+((s.segments.find(x=>x.id===selected.id)?.end||0)-(s.segments.find(x=>x.id===selected.id)?.start||0))>600){fail('Máximo 500 segmentos o 10 minutos.');return;}const rows=clone(s.segments),index=rows.findIndex(x=>x.id===selected.id),copy={...rows[index],id:h.id()};rows.splice(index+1,0,copy);commit({segments:rows,selected:{id:copy.id,type:'base'}});}
    else{const l=s.layers.find(x=>x.id===selected.id);if(l)addLayer({...l,id:h.id(),track:Math.min(20,(l.track||0)+1)});}
  }
  function split(){
    const s=state(),selected=s.selected,layer=s.layers.find(x=>x.id===selected?.id);
    if(layer){const rows=M.splitLayer(layer,cursor,h.id);if(!rows){message('Coloca el cabezal dentro de la capa.');return;}commit({layers:s.layers.flatMap(x=>x.id===layer.id?rows:[x]),selected:{id:rows[1].id,type:layer.type}});return;}
    const mapped=M.sourceAt(s.segments,cursor),item=mapped.item;if(!item||mapped.time<=item.start+.04||mapped.time>=item.end-.04){message('Coloca el cabezal dentro del video para dividir.');return;}
    if(s.segments.length>=500){fail('Máximo 500 segmentos.');return;}
    const right={id:h.id(),start:mapped.time,end:item.end};commit({segments:s.segments.flatMap(x=>x.id===item.id?[{...x,end:mapped.time},right]:[x]),selected:{id:right.id,type:'base'}});
  }
  function remove(){
    const s=state();if(!s.selected)return;
    if(s.selected.type==='base'){if(s.segments.length===1){fail('Conserva al menos un segmento de video.');return;}const rows=s.segments.filter(x=>x.id!==s.selected.id);if(M.total(rows)<.25){fail('La edición debe durar al menos 0,25 s.');return;}commit({segments:rows,layers:cleanLayers(s.layers,M.total(rows)),selected:null});}
    else commit({layers:s.layers.filter(x=>x.id!==s.selected.id),selected:null});
  }
  function changeField(key,value){
    const s=state(),layer=s.layers.find(x=>x.id===s.selected?.id);if(!layer)return;
    const rows=clone(s.layers),row=rows.find(x=>x.id===layer.id),asset=media.find(x=>x.id===layer.media_id);
    if(['start','end'].includes(key))Object.assign(row,M.trimLayer(layer,key,Number(value),length(),asset?.duration||Infinity));
    else if(key==='source_in')row.source_in=M.clamp(Number(value)||0,0,Math.max(0,(asset?.duration||0)-(row.end-row.start)));
    else if(['x','y','opacity','width','height'].includes(key))row[key]=M.clamp(Number(value)||0,['width','height'].includes(key)?1:0,100);
    else if(key==='size')row.size=M.clamp(Number(value)||48,12,180);
    else if(key==='track')row.track=Math.round(M.clamp(Number(value)||0,0,20));
    else if(key==='volume')row.volume=M.clamp(Number(value)||0,0,100);
    else row[key]=value;
    commit({layers:rows});
  }
  async function editableCaptions(){
    const s=state();if(!s.renderId){fail('Actualiza primero el resultado con subtítulos.');return;}
    if(s.layers.some(x=>x.type==='caption')&&!confirm('¿Reemplazar los subtítulos editables por los del último resultado?'))return;
    if(!confirm('Los subtítulos se convertirán en bloques de texto estáticos para corregirlos. Puedes deshacerlo; al guardar una plantilla se conserva el estilo automático. ¿Continuar?'))return;
    try{
      const data=await h.api('/editing/tasks/'+s.renderId+'/captions'),rows=[],style=s.style,group=style.caption_words||2;
      for(const cue of data.cues||[]){
        const words=cue.words?.length?cue.words:[{word:cue.text,start:cue.start,end:cue.end}];
        for(let i=0;i<words.length;i+=group){const chunk=words.slice(i,i+group);let text=chunk.map(x=>x.word).join(' ').trim();if(!text)continue;
          if(style.caption_case==='upper')text=text.toUpperCase();else if(style.caption_case==='lower')text=text.toLowerCase();else text=text.toLowerCase().replace(/(^|\s)\S/g,x=>x.toUpperCase());
          rows.push({id:h.id(),type:'caption',generated:true,name:'Subtítulo',text,start:Math.max(0,chunk[0].start),end:Math.min(length(),chunk.at(-1).end),x:50,y:data.caption_y??style.caption_y??84,width:90,size:style.font_size*540/720,color:style.color||'#ffffff',opacity:100,track:20,timebase:'output'});
        }
      }
      if(!rows.length)throw Error('El último resultado no tiene subtítulos generados.');
      if(rows.length>500)throw Error('Hay más de 500 bloques. Aumenta las palabras por grupo antes de convertir.');
      commit({layers:[...s.layers.filter(x=>x.type!=='caption'),...rows.filter(x=>x.end>x.start)]});message('Subtítulos convertidos en bloques: selecciona uno para editar texto o tiempos. Al guardar plantilla se conserva el estilo, no estas palabras.');
    }catch(e){fail(e);}
  }
  async function refreshMedia(){try{media=(await h.api('/editing/media')).items||[];for(const p of players.values()){p.pause();p.removeAttribute('src');}players.clear();mediaLoaded=true;libraryStamp='';refreshLibrary();}catch(e){fail(e);}}
  function refreshLibrary(force=false){
    const s=state(),signature=JSON.stringify([(s.library?.logos||[]).map(x=>x.id),media.map(x=>[x.id,x.status])]);
    if(!force&&signature===libraryStamp)return;libraryStamp=signature;
    const root=E('studioLibrary');root.replaceChildren();
    for(const item of [...(s.library?.logos||[]).map(x=>({...x,kind:'image',status:'ready'})),...media]){
      const card=el('div','studio-asset'),add=button('',()=>addAsset(item),'studio-asset-add');add.setAttribute('aria-label','Añadir '+item.name);add.draggable=item.status==='ready';
      add.ondragstart=e=>e.dataTransfer.setData('application/clipforge',JSON.stringify({id:item.id,kind:item.kind,name:item.name}));
      if(item.kind==='image'){const img=image(item.id);if(img){const thumb=el('img');thumb.src=img.src;thumb.alt='';add.append(thumb);}else add.append(el('span','','▧'));}
      else add.append(el('span','studio-asset-icon',item.kind==='audio'?'♫':'▶'));
      add.append(el('strong','',item.name));if(item.status!=='ready'){add.disabled=true;add.append(el('small','',item.message||item.status));}
      card.append(add);
      if(!item.builtin){const del=button('Eliminar',async()=>{
        if(state().layers.some(l=>l.image_id===item.id||l.media_id===item.id)||state().style.logo_id===item.id){fail('Retira este recurso de la edición actual antes de borrarlo de la biblioteca.');return;}
        if(!confirm('¿Eliminar «'+item.name+'» de la biblioteca? Los MP4 exportados se conservan.'))return;
        try{await h.api('/editing/'+(item.kind==='image'?'logos/':'media/')+item.id,{method:'DELETE'});await h.reloadLibrary();await refreshMedia();}catch(e){fail(e);}
      },'studio-asset-delete');del.setAttribute('aria-label','Eliminar '+item.name);card.append(del);}
      root.append(card);
    }
    if(!root.children.length)root.append(el('p','hint','Importa recursos para arrastrarlos a una pista.'));
  }
  async function upload(file){
    if(!file)return;const kind=file.type.startsWith('audio/')||/\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name)?'audio':'video';
    if(file.size>(kind==='audio'?50:200)*1024**2){fail('Máximo 50 MB de audio o 200 MB de video.');return;}
    const progress=E('studioImportProgress');progress.classList.remove('hidden');progress.value=0;E('studioImport').disabled=true;let id=null;
    try{
      const item=await h.post('/editing/media',{kind,name:file.name});id=item.id;message('Subiendo '+file.name+'…');
      await new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('PUT',h.base()+'/editing/media/'+id+'/source');xhr.setRequestHeader('Authorization','Bearer '+h.token());xhr.timeout=180000;
        xhr.upload.onprogress=e=>{if(e.lengthComputable)progress.value=e.loaded/e.total*40;};
        xhr.onload=()=>{let data={};try{data=JSON.parse(xhr.responseText);}catch{}if(xhr.status>=200&&xhr.status<300)resolve();else reject(Error(data.error||'No se pudo importar.'));};
        xhr.onerror=xhr.ontimeout=()=>reject(Error('La subida se interrumpió. Revisa la conexión al motor.'));xhr.send(file);
      });
      for(;;){const item=await h.api('/editing/media/'+id);progress.value=40+(item.progress||0)*.6;message(item.message);if(item.status==='failed')throw Error(item.message);if(item.status==='ready')break;await new Promise(r=>setTimeout(r,800));}
      await refreshMedia();message('Recurso guardado. Arrástralo a la timeline para añadirlo.');
    }catch(e){fail(e);await refreshMedia();}
    finally{E('studioImport').disabled=false;progress.classList.add('hidden');}
  }
  function layout(){
    const preview=E('timelineCanvas').closest('.timeline-preview'),layerInspector=E('timelineLayerInspector'),videoInspector=E('timelineVideoInspector'),hint=E('timelineSelectionHint');
    const header=el('header','studio-header'),heading=el('div','studio-heading');
    heading.append(E('timelineHeading'),E('timelineDraftHint'));const saveShortcut=button('Guardar plantilla',()=>{E('studioSave').open=true;E('timelineTemplateName').focus();E('studioSave').scrollIntoView({block:'nearest'});});saveShortcut.id='studioSaveShortcut';header.append(heading,E('timelineTemplates'),saveShortcut,E('timelineExport'));
    const resources=el('aside','studio-resources'),resourceHead=el('div','studio-resource-tools');
    const importButton=button('＋ Importar video / audio',()=>E('studioMediaFile').click());importButton.id='studioImport';
    const file=input('studioMediaFile','file');file.accept='video/*,audio/*,.mp4,.mov,.mkv,.webm,.mp3,.wav,.m4a';file.className='hidden';file.onchange=()=>{upload(file.files[0]);file.value='';};
    resourceHead.append(importButton,E('timelineAddImage'),E('timelineImageFile'),file,E('timelineAddText'));
    resourceHead.append(button('◇ Rectángulo',()=>addLayer({type:'shape',name:'Rectángulo',shape:'rectangle',height:15,color:'#c9f96b'})),button('▢ Redondeado',()=>addLayer({type:'shape',name:'Redondeado',shape:'rounded',height:15,color:'#c9f96b'})),button('○ Elipse',()=>addLayer({type:'shape',name:'Elipse',shape:'ellipse',height:20,color:'#c9f96b'})));
    const subs=button('CC · Editar subtítulos',editableCaptions);subs.id='studioEditCaptions';resourceHead.append(subs,button('↻ Actualizar biblioteca',refreshMedia));
    const progress=el('progress','hidden');progress.id='studioImportProgress';progress.max=100;const library=el('div','studio-library');library.id='studioLibrary';
    const compatibility=el('div','hidden');compatibility.append(E('timelineImageLibrary'),E('timelineAddSavedImage'),E('timelineBase'),E('timelineBaseHint'));
    resources.append(el('h4','','Recursos'),resourceHead,progress,library,compatibility);
    const inspector=el('aside','studio-inspector');inspector.append(el('h4','','Ajustes'),hint,layerInspector,videoInspector);
    const fields=[['studioVolumeField','Volumen (%)','studioLayerVolume',0,100,1],['studioSourceField','Inicio en el recurso (s)','studioLayerSource',0,600,.05],['studioHeightField','Alto (%)','studioLayerHeight',1,100,1],['studioOpacityField','Opacidad (%)','studioLayerOpacity',0,100,1],['studioTrackField','Orden de superposición','studioLayerTrack',0,20,1]];
    for(const [id,label,key,min,max,step] of fields){const l=labelled(label,input(key,'number',min,max,step));l.id=id;layerInspector.append(l);}
    const voice=input('studioOriginalVolume','range',0,100,1);voice.value=100;voice.onchange=()=>commit({audioVolume:Number(voice.value)});inspector.append(labelled('Volumen de la voz original (%)',voice));
    const style=E('timelineStylePanel'),save=el('details','studio-section'),pauses=el('details','studio-section');save.id='studioSave';save.append(el('summary','','Guardar plantilla'),section.querySelector('.flow-save'));
    pauses.id='studioSilences';pauses.append(el('summary','','Pausas · analizar y restaurar'),E('silencePanel'));
    inspector.append(style,save,pauses);
    const resultControls=section.querySelector('.flow-result-controls');preview.append(resultControls);
    const main=el('div','studio-main');main.append(resources,preview,inspector);
    const bottom=el('section','studio-bottom'),toolbar=el('div','studio-toolbar'),dup=button('⧉ Duplicar',duplicate);dup.id='studioDuplicate';
    const snapButton=button('⌁ Magnetismo',()=>{snapping=!snapping;snapButton.setAttribute('aria-pressed',String(snapping));});snapButton.id='studioSnap';snapButton.setAttribute('aria-pressed','true');
    const zoomInput=input('studioZoom','range',1,300,1);zoomInput.value=zoom;zoomInput.oninput=()=>{const old=zoom,scroll=E('studioScroll'),anchor=(scroll.scrollLeft+scroll.clientWidth/2-112)/old;zoom=Number(zoomInput.value);render();scroll.scrollLeft=Math.max(0,112+anchor*zoom-scroll.clientWidth/2);};
    const zoomValue=el('output');zoomValue.id='studioZoomValue';const duration=el('span','studio-duration');duration.id='studioDuration';
    const fit=button('Ajustar',()=>{zoom=Math.max(1,Math.min(300,Math.floor((E('studioScroll').clientWidth-130)/Math.max(1,length()))));render();});
    toolbar.append(E('timelineUndo'),E('timelineRedo'),E('timelineSplit'),dup,E('timelineDelete'),snapButton,labelled('Zoom',zoomInput),zoomValue,fit,duration);
    const scroll=el('div','timeline-scroll');scroll.id='studioScroll';scroll.append(E('timelineRuler'),E('timelineTracks'));
    const status=el('p','studio-status','Espacio: reproducir · Ctrl+Z / Ctrl+Y: historial · Ctrl+B: dividir · Ctrl+D: duplicar · Supr: eliminar');status.id='studioStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    bottom.append(toolbar,scroll,status);section.replaceChildren(header,main,bottom);
    E('timelineSplit').textContent='✂ Dividir';E('timelineAddImage').textContent='＋ Importar imagen';
    E('timelinePlay').onclick=toggle;E('timelinePlayhead').oninput=()=>seek(Number(E('timelinePlayhead').value));
    E('timelineSplit').onclick=split;E('timelineDelete').onclick=remove;
    E('timelineAddText').onclick=()=>addLayer({type:'text',name:'Texto',text:'Escribe tu texto',size:48,color:'#ffffff',width:80});
    const layerFields={timelineText:'text',timelineLayerStart:'start',timelineLayerEnd:'end',timelineLayerX:'x',timelineLayerY:'y',timelineLayerWidth:'width',timelineLayerSize:'size',timelineLayerColor:'color',studioLayerVolume:'volume',studioLayerSource:'source_in',studioLayerHeight:'height',studioLayerOpacity:'opacity',studioLayerTrack:'track'};
    for(const [id,key] of Object.entries(layerFields)){const n=E(id);n.onfocus=n.onpointerdown=n.oninput=null;n.onchange=()=>changeField(key,n.value);}
    for(const [id,key] of [['timelineSegmentStart','start'],['timelineSegmentEnd','end']])E(id).onchange=()=>{const s=state(),rows=clone(s.segments),r=rows.find(x=>x.id===s.selected?.id);if(!r)return;const value=Number(E(id).value);r[key]=key==='start'?M.clamp(value,s.range.start,r.end-.04):M.clamp(value,r.start+.04,s.range.end);commit({segments:rows,layers:cleanLayers(s.layers,M.total(rows))});};
    source.onplay=null;source.ontimeupdate=null;source.onseeked=()=>draw();
    result.ontimeupdate=()=>{cursor=result.currentTime;updateCursor();};result.onplay=()=>{source.pause();for(const p of players.values())p.pause();start();};result.onended=()=>updateCursor();
    canvas.onpointerdown=e=>{
      if(e.button!==0||state().busy)return;
      const {x,y}=canvasPoint(e);
      for(const layer of [...state().layers].sort((a,b)=>(b.track||0)-(a.track||0))){if(cursor<layer.start||cursor>=layer.end)continue;const box=bounds(layer);if(!box||x<box.x-10||x>box.x+box.w+10||y<box.y-10||y>box.y+box.h+10)continue;
        e.preventDefault();stop();h.adjust();h.select({id:layer.id,type:layer.type});inspect();canvas.setPointerCapture(e.pointerId);
        drag={pointer:e.pointerId,before:h.snapshot(),layer:clone(layer),box,x,y,resize:Math.abs(x-box.x-box.w)<14&&Math.abs(y-box.y-box.h)<14};return;
      }
    };
    canvas.onpointermove=e=>{
      if(!drag||drag.pointer!==e.pointerId)return;const {x,y}=canvasPoint(e),rows=clone(state().layers),l=rows.find(v=>v.id===drag.layer.id);if(!l)return;
      if(drag.resize){const scale=Math.max(.1,(x-drag.box.x)/Math.max(1,drag.box.w));if(['text','caption'].includes(l.type))l.size=M.clamp(drag.layer.size*scale,12,180);else l.width=M.clamp(drag.layer.width*scale,1,100);if(l.type==='shape')l.height=M.clamp((y-drag.box.y)/canvas.height*100,1,100);}
      else if(['text','caption'].includes(l.type)){l.x=M.clamp(drag.layer.x+(x-drag.x)/canvas.width*100,0,100);l.y=M.clamp(drag.layer.y+(y-drag.y)/canvas.height*100,0,100);}
      else{l.x=M.clamp(drag.layer.x+(x-drag.x)/Math.max(1,canvas.width-drag.box.w)*100,0,100);l.y=M.clamp(drag.layer.y+(y-drag.y)/Math.max(1,canvas.height-drag.box.h)*100,0,100);}
      h.set({layers:rows});inspect();draw();drag.changed=true;
    };
    canvas.onpointerup=e=>{if(!drag||drag.pointer!==e.pointerId)return;const d=drag;drag=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(d.changed)commit({layers:state().layers},d.before);render();};
    canvas.onpointercancel=()=>{if(drag){const d=drag;drag=null;h.restore(d.before);render();}};
    E('studioScroll').addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();zoom=M.clamp(Math.round(zoom*(e.deltaY<0?1.15:.87)),1,300);render();},{passive:false});
    document.addEventListener('keydown',e=>{
      if(!active()||state().busy||e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
      const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
      if(e.code==='Space'){e.preventDefault();toggle();}
      else if(ctrl&&key==='z'){e.preventDefault();stop();E(e.shiftKey?'timelineRedo':'timelineUndo').click();render();inspect();}
      else if(ctrl&&key==='y'){e.preventDefault();stop();E('timelineRedo').click();render();inspect();}
      else if(ctrl&&key==='b'){e.preventDefault();split();}
      else if(ctrl&&key==='d'){e.preventDefault();duplicate();}
      else if(['delete','backspace'].includes(key)){e.preventDefault();remove();}
    });
  }
  layout();
  return {render,inspect,start,stop,seek,convert,refreshMedia,load:async()=>{if(!mediaLoaded)await refreshMedia();},addImage:(id,name)=>addAsset({id,name,kind:'image'}),addText:()=>addLayer({type:'text',text:'Escribe tu texto',name:'Texto',size:48,color:'#ffffff',width:80}),reset(){stop();cursor=0;lastSegment=null;autoFit=true;for(const p of players.values())p.pause();players.clear();mediaLoaded=false;libraryStamp='';},
    open(){convert();if(!mediaLoaded)refreshMedia();if(autoFit){zoom=M.clamp(Math.floor((E('studioScroll').clientWidth-130)/Math.max(1,length())),1,300);autoFit=false;}render();inspect();start();},
    sourceSeek(time){seek(M.outputAt(state().segments,time));},
    fitted(){convert();return cleanLayers();},
    retime(oldLength){if(!oldLength)return;const factor=length()/oldLength;h.set({layers:cleanLayers(state().layers.map(x=>x.timebase==='output'?{...x,start:x.start*factor,end:x.end*factor}:x))});},
    async thumbnail(){
      stop();syncPlayers();
      const deadline=performance.now()+2500;
      while(active()&&performance.now()<deadline){
        const s=state(),v=s.result?result:source;draw(false);
        const pending=!s.result&&((s.style.logo_id&&!images.get(s.style.logo_id))||s.layers.some(l=>cursor>=l.start&&cursor<l.end&&((l.type==='image'&&!images.get(l.image_id))||(l.type==='video'&&((player(l)?.readyState||0)<2||player(l)?.seeking)))));
        if(v.readyState>=2&&!v.seeking&&!pending){const input=s.result?result:canvas,w=input.videoWidth||input.width,ht=input.videoHeight||input.height,c=document.createElement('canvas'),scale=Math.min(180/w,320/ht);c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(ht*scale));c.getContext('2d').drawImage(input,0,0,c.width,c.height);const value=c.toDataURL('image/png');draw();return value.length<=160000?value:'';}
        await new Promise(r=>setTimeout(r,50));
      }
      draw();return '';
    },getCursor:()=>cursor};
}};
})();
