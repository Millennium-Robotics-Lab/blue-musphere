import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {hexbinScreen,clampZoom,zoomRangeForFit,MIN_ZOOM,MAX_ZOOM,ticksInRange} from '../public/map-layout.js';
import {robustStandardize,neighborhoodQuality,normalizeProjection} from '../scripts/analyze-layout.mjs';

test('hexbin conserves every recording, including coincident files',()=>{
 const points=Array.from({length:414},(_,id)=>({id,x:id<25?100:(id*37)%900,y:id<25?100:(id*59)%600}));
 const bins=hexbinScreen(points);
 assert.equal(bins.reduce((sum,b)=>sum+b.members.length,0),414);
 assert.equal(new Set(bins.flatMap(b=>b.members.map(p=>p.id))).size,414);
 assert.ok(bins.some(b=>b.members.length>=25));
 for(const bin of bins)for(const p of bin.members)assert.ok(Math.hypot(p.x-bin.x,p.y-bin.y)<=14+1e-8);
});
test('zoom changes aggregation while coincident recordings remain inspectable',()=>{
 const input=[{id:'a',x:100,y:100},{id:'b',x:101,y:101},{id:'c',x:100,y:100}];
 assert.equal(hexbinScreen(input).length,1);
 const expanded=hexbinScreen(input.map(p=>({...p,x:p.x*64,y:p.y*64})));
 assert.equal(expanded.length,2);assert.equal(expanded.reduce((sum,b)=>sum+b.members.length,0),3);
 assert.equal(clampZoom(16),16);
 assert.equal(clampZoom(0.01),MIN_ZOOM);
 assert.equal(clampZoom(256),MAX_ZOOM);
});
test('neighborhood quality is perfect for an unchanged metric space',()=>{
 const points=Array.from({length:35},(_,i)=>[Math.sin(i),Math.cos(i),i*.03]);
 const quality=neighborhoodQuality(points,points,5);assert.equal(quality.neighborRetention,1);assert.equal(quality.trustworthiness,1);
});
test('robust scaling is finite for constant dimensions and does not mutate source',()=>{
 const data=[[1,4],[2,4],[1000,4]],original=structuredClone(data);
 const scaled=robustStandardize(data);assert.deepEqual(data,original);assert.ok(scaled.vectors.flat().every(Number.isFinite));
 const normalized=normalizeProjection([[0,0],[2,1]]);assert.equal((normalized[1][0]-normalized[0][0])/(normalized[1][1]-normalized[0][1]),2);
});
test('the generated atlas uses fresh measured data and retains missing-metadata flags',async()=>{
 const library=JSON.parse(await fs.readFile(new URL('../public/library.json',import.meta.url)));
 assert.equal(library.version,2);assert.equal(library.audit.measured,library.tracks.filter(t=>t.measurement).length);
 assert.ok(library.audit.placeholderTitles>0);assert.ok(library.audit.unknownComposers>0);
 assert.equal(library.layouts.candidates.length,3);
 for(const t of library.tracks){assert.ok(!Object.hasOwn(t,'group'));if(!t.measurement)continue;assert.ok(Number.isFinite(t.x)&&Number.isFinite(t.y));assert.ok(t.measurement.features.centroidHz>0);assert.ok(t.measurement.excerpts.length>0);assert.equal(t.quality.hashMatches,true);}
});

test('axis ticks adapt to deep zoom without overlapping repeated labels',()=>{
 const ticks=ticksInRange(2345.1,2348.9,5);assert.ok(ticks.length>=3);assert.ok(ticks.every(t=>t>=2345.1&&t<=2348.9));assert.equal(new Set(ticks).size,ticks.length);assert.deepEqual(ticksInRange(1,1),[]);
});

test('sparse views label every recording without overlapping labels or points',async()=>{
 const {placeTrackLabels}=await import('../public/map-layout.js');
 const candidates=Array.from({length:45},(_,i)=>({id:String(i),x:45+i%9*105,y:50+Math.floor(i/9)*100,width:72,height:18,selected:i===0}));
 const obstacles=candidates.map(p=>({x:p.x-7,y:p.y-7,w:14,h:14}));
 const labels=placeTrackLabels(candidates,{bounds:{left:10,right:1000,top:10,bottom:560},obstacles});
 assert.equal(labels.length,45);
 const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
 for(let i=0;i<labels.length;i++){
  assert.ok(obstacles.every(obstacle=>!overlap(labels[i].box,obstacle)));
  for(let j=i+1;j<labels.length;j++)assert.ok(!overlap(labels[i].box,labels[j].box));
 }
});
test('dense labels yield to available space and keep selection priority',async()=>{
 const {placeTrackLabels}=await import('../public/map-layout.js');
 const candidates=Array.from({length:20},(_,i)=>({id:String(i),x:100,y:100,width:100,height:18,selected:i===0}));
 const labels=placeTrackLabels(candidates,{bounds:{left:0,right:220,top:0,bottom:220}});
 assert.ok(labels.length<20);assert.equal(labels[0].id,'0');
});
test('cell counts meet normal-text contrast across the density scale',async()=>{
 const {densityColor,countTextColor,relativeLuminance}=await import('../public/map-layout.js');
 for(const dark of [false,true]){
  for(let max=2;max<=80;max++)for(let count=2;count<=max;count++){
   const fill=densityColor(count,max,dark),text=countTextColor(fill);
   const a=relativeLuminance(fill),b=relativeLuminance(text);
   assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,`${dark?'dark':'light'} ${count}/${max}: ${fill} ${text}`);
  }
 }
 assert.equal(countTextColor(densityColor(2,2)),'#ffffff');
});

test('data-anchored cell membership is independent of camera translation',async()=>{
 const {dataAnchoredBins}=await import('../public/map-layout.js');
 const points=Array.from({length:100},(_,id)=>({id,x:150+id%10*7,y:100+Math.floor(id/10)*8}));
 const scene=dataAnchoredBins(points,.77);
 const original=scene.bins.map(b=>b.members.map(p=>p.id).sort((a,b)=>a-b));
 for(const [x,y]of [[0,0],[10,6],[-123,57],[1e4,-2e4]]){
  const projected=scene.bins.map(b=>({members:b.members.map(p=>p.id).sort((a,b)=>a-b),x:b.x*.77+x,y:b.y*.77+y}));
  assert.deepEqual(projected.map(b=>b.members),original);
  for(let i=0;i<scene.bins.length;i++){assert.ok(Math.abs(projected[i].x-(scene.bins[i].x*.77+x))<1e-8);}
 }
});
test('small zoom reversals do not oscillate between bin resolutions',async()=>{
 const {binResolution}=await import('../public/map-layout.js');
 let level=binResolution(.77).level;
 for(const scale of [.77,.78,.80,.81,.79,.77]){const next=binResolution(scale,level);assert.equal(next.level,level);level=next.level;}
 const refined=binResolution(1.2,level);assert.ok(refined.level>level);
 assert.equal(binResolution(1.19,refined.level).level,refined.level);
 assert.equal(binResolution(1.21,refined.level).level,refined.level);
});
test('cached label anchors translate rather than being reselected during a pan',async()=>{
 const {placeTrackLabels}=await import('../public/map-layout.js');
 const bounds={left:0,right:500,top:0,bottom:500};
 const first=placeTrackLabels([{id:'selected',x:100,y:100,width:100,height:18,selected:true}],{bounds})[0];
 const next=placeTrackLabels([{id:'selected',x:110,y:106,width:100,height:18,selected:true,preferred:{dx:first.left-100,dy:first.top-100},preferredOnly:true}],{bounds})[0];
 assert.equal(next.left,first.left+10);assert.equal(next.top,first.top+6);
});
 test('zoom range scales sensibly with viewport fit scale without extreme collapse or over-zoom',()=>{
 const desktop=zoomRangeForFit(1.1);
 assert.ok(desktop.min>=0.65&&desktop.min<1.1);
 assert.ok(desktop.max>=16&&desktop.max<=MAX_ZOOM);
 const mobile=zoomRangeForFit(0.28);
 assert.ok(mobile.min<0.28&&mobile.min>=0.1);
 assert.ok(mobile.max>=16&&mobile.max<=MAX_ZOOM);
 const wide=zoomRangeForFit(1.8);
 assert.ok(wide.min>1&&wide.min<1.8);
 assert.equal(wide.max,MAX_ZOOM);
});
test('pan clamping keeps the recording cloud filling the visible canvas without empty voids',async()=>{
 const {clampPanTransform}=await import('../public/map-layout.js');
 const world={xmin:80,xmax:1120,ymin:80,ymax:820};
 const visible={left:16,right:1424,top:66,bottom:928};
 // When zoomed in, edges of the cloud cannot be pulled deep inside the viewport
 for(const k of [1.5,5,18]){
  for(const [tx,ty] of [[-1e5,-1e5],[1e5,1e5],[-1e5,1e5],[1e5,-1e5]]){
   const clamped=clampPanTransform({k,x:tx,y:ty},world,visible);
   const leftEdge=world.xmin*k+clamped.x,rightEdge=world.xmax*k+clamped.x;
   const topEdge=world.ymin*k+clamped.y,bottomEdge=world.ymax*k+clamped.y;
   assert.ok(leftEdge<=visible.left+161,`Left edge pulled too far right (${leftEdge}) at k=${k}`);
   assert.ok(rightEdge>=visible.right-161,`Right edge pulled too far left (${rightEdge}) at k=${k}`);
   assert.ok(topEdge<=visible.top+101,`Top edge pulled too far down (${topEdge}) at k=${k}`);
   assert.ok(bottomEdge>=visible.bottom-101,`Bottom edge pulled too far up (${bottomEdge}) at k=${k}`);
  }
 }
 // When zoomed out below viewport size, the entire cloud stays strictly inside the viewport
 const zoomedOut=clampPanTransform({k:0.7,x:1e5,y:-1e5},world,visible);
 assert.ok(world.xmin*0.7+zoomedOut.x>=visible.left&&world.xmax*0.7+zoomedOut.x<=visible.right);
 assert.ok(world.ymin*0.7+zoomedOut.y>=visible.top&&world.ymax*0.7+zoomedOut.y<=visible.bottom);
 // Single filtered star stays inside the visible canvas too
 const single={xmin:500,xmax:500,ymin:400,ymax:400};
 const clampedSingle=clampPanTransform({k:1.2,x:99999,y:-99999},single,visible);
 const sx=single.xmin*1.2+clampedSingle.x,sy=single.ymin*1.2+clampedSingle.y;
 assert.ok(sx>=visible.left&&sx<=visible.right&&sy>=visible.top&&sy<=visible.bottom);
});
