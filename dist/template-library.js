/* Graphical template library. All user-authored labels are text nodes. */
(function(){
'use strict';
window.TemplateGallery={create(h){
 const E=h.E,el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const button=(text,fn,cls='secondary')=>{const n=el('button',cls,text);n.type='button';n.onclick=fn;return n;};
 const label={image:'Imágenes',video:'Videos',audio:'Música',text:'Textos',caption:'Subtítulos',shape:'Objetos'};
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,Number(v)||0));
 function diagram(item){
  const s=item.settings||{},layers=item.composition?.layers||[],vertical=s.aspect==='vertical',w=180,ht=vertical?320:s.aspect==='square'?180:102;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${w} ${ht}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','Esquema de '+item.name);svg.classList.add('template-card-art');
  const node=(tag,attrs,text)=>{const n=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text)n.textContent=text;svg.append(n);return n;};
  const rect=(x,y,width,height,fill,rx=5)=>node('rect',{x,y,width,height,fill,rx});
  const text=(value,x,y,size=9,color='#eff8e9')=>node('text',{x,y,'text-anchor':'middle','font-family':'Arial,sans-serif','font-size':size,'font-weight':'700',fill:color},value);
  rect(0,0,w,ht,'#101c15',9);const vh=s.fit==='cover'?ht:Math.min(ht,101),vy=(ht-vh)/2;
  rect(0,vy,w,vh,'#416b4a');node('circle',{cx:90,cy:vy+vh*.36,r:Math.min(15,vh*.18),fill:'#aac78e'});rect(63,vy+vh*.58,54,vh*.35,'#789661',15);text('VIDEO',90,vy+vh-8,8);
  if(s.title){rect(15,ht*(s.title_y||12)/100-10,150,19,s.title_bg_enabled?s.title_bg_color||'#fff':'#203c29');text('TÍTULO',90,ht*(s.title_y||12)/100+2,9,s.title_color||'#fff');}
  if(s.caption&&s.caption!=='none')text('SUBTÍTULOS',90,vertical?vy+vh-18:ht*.82,9,s.color||'#fff');
  if(s.logo_id){const lw=s.logo_placement==='below_video'?160:clamp(s.logo_width||16,3,100)*w/100,lh=Math.min(32,lw*.25),x=s.logo_placement==='below_video'?10:(w-lw)*(s.logo_x??50)/100,y=s.logo_placement==='below_video'?vy+vh+12:(ht-lh)*(s.logo_y??85)/100;rect(x,y,lw,lh,'#b6ed6b');text('LOGO',x+lw/2,y+lh*.7,Math.min(12,lh*.6),'#182b15');}
  for(const layer of [...layers].sort((a,b)=>(a.track||0)-(b.track||0)).slice(0,50)){
   if(layer.type==='audio')continue;const bw=w*clamp(layer.width||40,1,100)/100,bh=layer.type==='shape'?ht*clamp(layer.height||15,1,100)/100:layer.type==='video'?bw*9/16:Math.min(28,bw*.4),tx=w*clamp(layer.x??50,0,100)/100,ty=ht*clamp(layer.y??50,0,100)/100;
   if(['text','caption'].includes(layer.type)){text(layer.type==='caption'?'SUBTÍTULOS':String(layer.text||'TEXTO').slice(0,22),tx,ty,Math.min(12,Math.max(6,(layer.size||30)/3)),layer.color||'#fff');continue;}
   const x=(w-bw)*clamp(layer.x??50,0,100)/100,y=(ht-bh)*clamp(layer.y??50,0,100)/100;
   rect(x,y,bw,bh,layer.type==='shape'?layer.color||'#b6ed6b':'#244c53');if(layer.type!=='shape')text(layer.type==='video'?'VIDEO +':'IMAGEN',x+bw/2,y+bh*.65,Math.min(9,bh*.4));
  }
  return svg;
 }
 function art(item){
  if(item.thumbnail){const img=el('img','template-card-art');img.src=item.thumbnail;img.alt='Vista previa de '+item.name;img.onerror=()=>img.replaceWith(diagram(item));return img;}
  if(item.id==='vertical'){
   // An SVG loaded through <img> cannot fetch its embedded external PNG.
   // Keep both original assets as images in this inline SVG instead.
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.classList.add('template-card-art');svg.setAttribute('viewBox','0 0 360 640');svg.setAttribute('role','img');svg.setAttribute('aria-label','Vista previa de '+item.name);
   for(const [href,x,y,w,ht] of [['/template-vertical.svg?v=0.17.0',0,0,360,640],['/fuego-b23.png',45,441,270,55]]){const img=document.createElementNS(ns,'image');for(const [key,value] of Object.entries({href,x,y,width:w,height:ht,preserveAspectRatio:'xMidYMid meet'}))img.setAttribute(key,String(value));svg.append(img);}
   return svg;
  }
  return diagram(item);
 }
 function parts(item){const counts={};for(const l of item.composition?.layers||[])counts[l.type]=(counts[l.type]||0)+1;if(item.settings?.logo_id)counts.image=(counts.image||0)+1;return Object.entries(counts).map(([k,v])=>(label[k]||k)+' '+v);}
 function detail(item){
  const root=E('templateDetail');root.replaceChildren();root.classList.toggle('hidden',!item);if(!item)return;
  const visual=el('div','template-detail-art');visual.append(art(item));const info=el('div','template-detail-info');info.append(el('strong','',item.name),el('p','',h.summary(item)));
  info.append(el('p','hint','Conserva formato, encuadre, posiciones, tamaños, colores y volumen. Las capas se adaptan proporcionalmente a la duración final; los cortes de voz se calculan para este clip.'));
  const list=el('ul','template-resources');for(const asset of item.resources||[])list.append(el('li',asset.available?'':'template-missing',(asset.available?'✓ ':'⚠ ')+asset.name+' · '+(label[asset.kind]||asset.kind)));
  if(list.children.length)info.append(list);else info.append(el('p','hint','No necesita archivos de la biblioteca.'));
  if(item.available===false)info.append(el('p','template-missing','Faltan recursos. Edita la plantilla para sustituirlos o retirarlos antes de aplicarla.'));
  info.append(el('p','hint','La portada representa el estilo; el video y las palabras de cada clip cambian. La música y los videos añadidos terminan cuando se agota su recurso.'));
  root.append(visual,info);
 }
 function render(items,selected,mode,ready){
  const root=E('templateCards');root.replaceChildren();const query=E('templateSearch').value.trim().toLocaleLowerCase(),filter=E('templateFilter').value||'all';
  const rows=[...items].filter(x=>(filter==='all'||(filter==='builtin')===!!x.builtin)&&x.name.toLocaleLowerCase().includes(query)).sort((a,b)=>a.id==='vertical'?-1:b.id==='vertical'?1:0);
  E('templateCount').textContent=rows.length+' de '+items.length+' plantillas';
  for(const item of rows){
   const wrap=el('div','template-card-shell'),card=button('',()=>h.select(item),'template-card'+(selected===item.id?' selected':''));card.setAttribute('role','radio');card.setAttribute('aria-checked',String(selected===item.id));card.setAttribute('aria-label',(mode==='choose'?'Seleccionar plantilla ':'Ver plantilla ')+item.name);
   const figure=el('span','template-card-figure');figure.append(art(item),el('small','template-art-label',item.thumbnail?'Fotograma guardado':'Esquema del estilo'));
   const info=el('span','template-card-info');info.append(el('strong','template-card-name',item.name),el('span','template-card-tags',h.summary(item)));
   const chips=el('span','template-parts');for(const value of parts(item))chips.append(el('span','',value));info.append(chips,el('span','template-card-selected',selected===item.id?'✓ Seleccionada':item.builtin?'Incluida':'Personal'));
   if(item.available===false)info.append(el('span','template-missing','⚠ Recursos no disponibles'));
   card.append(figure,info);wrap.append(card);
   if(mode!=='choose'){const actions=el('div','template-card-actions');const action=button(mode==='edit'?(item.builtin?'✎ Editar una copia':'✎ Editar plantilla'):(item.builtin?'Incluida · se conserva':'⌫ Eliminar plantilla'),()=>mode==='edit'?h.edit(item):h.remove(item));action.disabled=mode==='delete'&&!!item.builtin;actions.append(action);wrap.append(actions);}
   root.append(wrap);
  }
  if(!rows.length){const empty=el('div','template-empty');empty.append(el('strong','',items.length?'No hay coincidencias':'Crea tu primera plantilla'),el('p','',items.length?'Prueba otro nombre o cambia el filtro.':'Abre la timeline, diseña la composición y guárdala para otros clips.'));root.append(empty);}
  const chosen=items.find(x=>x.id===selected);detail(chosen);E('clipEditRender').disabled=!ready||!chosen||chosen.available===false;
 }
 E('templateSearch').oninput=E('templateFilter').onchange=()=>h.refresh();
 return {render};
}};
})();
