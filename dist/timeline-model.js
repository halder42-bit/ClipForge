/* Pure timeline operations, shared by the editor and its contract tests. */
(function(root){
  'use strict';
  const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));
  const total=rows=>rows.reduce((n,row)=>n+row.end-row.start,0);
  function spans(rows){let offset=0;return rows.map(row=>{const item={...row,at:offset,until:offset+row.end-row.start};offset=item.until;return item;});}
  function sourceAt(rows,time){const items=spans(rows),item=items.find(x=>time<x.until-1e-7)||items.at(-1);return item?{item,time:clamp(item.start+time-item.at,item.start,item.end)}:{item:null,time:0};}
  function outputAt(rows,time,id){const items=spans(rows),item=items.find(x=>(!id||x.id===id)&&time>=x.start-1e-6&&time<=x.end+1e-6)||items.find(x=>time<x.start)||items.at(-1);return item?item.at+clamp(time-item.start,0,item.end-item.start):0;}
  function snap(value,points,pixelsPerSecond,enabled=true){if(!enabled)return value;const limit=8/Math.max(1,pixelsPerSecond);let best=value,distance=limit;for(const point of points){const d=Math.abs(value-point);if(d<=distance){distance=d;best=point;}}return best;}
  function union(rows){const out=[];for(const row of [...rows].sort((a,b)=>a.start-b.start)){const last=out.at(-1);if(last&&row.start<=last.end+1e-6)last.end=Math.max(last.end,row.end);else out.push({start:row.start,end:row.end});}return out;}
  function convertLayers(layers,rows,id){
    const result=[],items=spans(rows);
    for(const layer of layers){
      if(layer.timebase==='output'){result.push({...layer});continue;}
      for(const item of items){const a=Math.max(layer.start,item.start),b=Math.min(layer.end,item.end);if(b>a)result.push({...layer,id:id(),timebase:'output',start:item.at+a-item.start,end:item.at+b-item.start,track:layer.track??result.length});}
    }
    return result;
  }
  function fitLayers(layers,length,media=[]){
    const result=[];
    for(const layer of layers){
      const row={...layer,start:clamp(layer.start,0,length),end:clamp(layer.end,0,length)};
      if(['video','audio'].includes(row.type)){const asset=media.find(x=>x.id===row.media_id);if(asset)row.end=Math.min(row.end,row.start+Math.max(0,asset.duration-(row.source_in||0)));}
      if(row.end-row.start>.001)result.push(row);
    }
    return result;
  }
  function splitLayer(layer,time,id){if(time<=layer.start+.04||time>=layer.end-.04)return null;const right={...layer,id:id(),start:time};if(['video','audio'].includes(layer.type))right.source_in=(layer.source_in||0)+time-layer.start;return [{...layer,end:time},right];}
  function shiftLayer(layer,start,length,mediaDuration=Infinity){const span=layer.end-layer.start;const a=clamp(start,0,Math.max(0,length-span));return {...layer,start:a,end:Math.min(length,a+span,a+mediaDuration-(layer.source_in||0))};}
  function trimLayer(layer,edge,time,length,mediaDuration=Infinity){
    const row={...layer};if(edge==='start'){const low=['video','audio'].includes(row.type)?Math.max(0,row.start-(row.source_in||0)):0;const a=clamp(time,low,row.end-.04);if(['video','audio'].includes(row.type))row.source_in=(row.source_in||0)+a-row.start;row.start=a;}
    else row.end=clamp(time,row.start+.04,Math.min(length,row.start+mediaDuration-(row.source_in||0)));return row;
  }
  const api={clamp,total,spans,sourceAt,outputAt,snap,union,convertLayers,fitLayers,splitLayer,shiftLayer,trimLayer};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TimelineModel=api;
})(globalThis);
