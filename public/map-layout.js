export const MIN_ZOOM=0.2;
export const MAX_ZOOM=24;
export const clampZoom=(scale,min=MIN_ZOOM,max=MAX_ZOOM)=>Math.max(min,Math.min(max,scale));
export function zoomRangeForFit(fitScale){
  const base=Number.isFinite(fitScale)&&fitScale>0?fitScale:1;
  const min=clampZoom(base*0.65,0.1,MAX_ZOOM);
  const max=clampZoom(Math.max(18,base*16),min,MAX_ZOOM);
  return {min,max};
}
export function clampPanTransform(transform,worldBounds,visibleBounds){
  if(!transform||!worldBounds||!visibleBounds)return transform;
  const {k,x,y}=transform;
  const vw=Math.max(80,visibleBounds.right-visibleBounds.left);
  const vh=Math.max(80,visibleBounds.bottom-visibleBounds.top);
  const padX=Math.min(vw*0.12,160);
  const padY=Math.min(vh*0.12,100);
  const boundAx=visibleBounds.right-padX-worldBounds.xmax*k;
  const boundBx=visibleBounds.left+padX-worldBounds.xmin*k;
  const minTx=Math.min(boundAx,boundBx);
  const maxTx=Math.max(boundAx,boundBx);
  const boundAy=visibleBounds.bottom-padY-worldBounds.ymax*k;
  const boundBy=visibleBounds.top+padY-worldBounds.ymin*k;
  const minTy=Math.min(boundAy,boundBy);
  const maxTy=Math.max(boundAy,boundBy);
  return {
    k,
    x:Math.max(minTx,Math.min(maxTx,x)),
    y:Math.max(minTy,Math.min(maxTy,y)),
  };
}

// Pointy-top axial hexagons in the supplied coordinate system. Navigation bins
// data coordinates; viewport translation never participates in membership.
// No records are discarded, relocated, or assigned a musical category.
export function hexbinScreen(points,radius=14) {
  const bins=new Map();
  for(const point of points){
    const q=(Math.sqrt(3)/3*point.x-point.y/3)/radius;
    const r=(2/3*point.y)/radius;
    let x=Math.round(q),z=Math.round(r),y=Math.round(-q-r);
    const dx=Math.abs(x-q),dy=Math.abs(y+q+r),dz=Math.abs(z-r);
    if(dx>dy&&dx>dz)x=-y-z;else if(dy>dz)y=-x-z;else z=-x-y;
    const key=`${x},${z}`;
    if(!bins.has(key))bins.set(key,{key,x:radius*Math.sqrt(3)*(x+z/2),y:radius*1.5*z,members:[]});
    bins.get(key).members.push(point);
  }
  return [...bins.values()];
}
export function hexagonPath(x,y,radius=13){
  return Array.from({length:6},(_,i)=>{
    const angle=(60*i-30)*Math.PI/180;
    return `${i?'L':'M'}${x+radius*Math.cos(angle)},${y+radius*Math.sin(angle)}`;
  }).join(' ')+'Z';
}
export function densityColor(count,max,dark=false){
  const t=max<=1?0:Math.log(count)/Math.log(max);
  const low=dark?[28,53,77]:[216,236,249],high=dark?[91,200,250]:[20,91,142];
  return `rgb(${low.map((x,i)=>Math.round(x+(high[i]-x)*t)).join(',')})`;
}

export function ticksInRange(min,max,target=6){
  if(!Number.isFinite(min)||!Number.isFinite(max)||max<=min)return [];
  const raw=(max-min)/target,power=10**Math.floor(Math.log10(raw));
  const fraction=raw/power,step=(fraction<=1?1:fraction<=2?2:fraction<=5?5:10)*power;
  const start=Math.ceil(min/step)*step,result=[];
  for(let i=0;i<100;i++){const value=start+i*step;if(value>max+step*1e-8)break;result.push(Number(value.toPrecision(12)));}
  return result;
}

export function relativeLuminance(color){
  const rgb=color.startsWith('#')?color.slice(1).match(/.{2}/g).map(x=>parseInt(x,16)):color.match(/[\d.]+/g).slice(0,3).map(Number);
  const linear=rgb.map(value=>{const s=value/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});
  return linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
}
export function countTextColor(fill){
  const luminance=relativeLuminance(fill);
  return 1.05/(luminance+.05)>=(luminance+.05)/.05?'#ffffff':'#000000';
}

const intersects=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
function collides(x,y,w,h,obstacles,placed){
  const x2=x+w,y2=y+h;
  for(let i=0;i<obstacles.length;i++){
    const o=obstacles[i];
    if(x<o.x+o.w&&x2>o.x&&y<o.y+o.h&&y2>o.y)return true;
  }
  for(let i=0;i<placed.length;i++){
    const b=placed[i].box;
    if(x<b.x+b.w&&x2>b.x&&y<b.y+b.h&&y2>b.y)return true;
  }
  return false;
}
export function placeTrackLabels(candidates,{bounds,obstacles=[],padding=3}){
  const placed=[];
  const pad2=2*padding;
  for(let ci=0;ci<candidates.length;ci++){
    const candidate=candidates[ci];
    const {x,y,width:w,height:h=18}=candidate;
    const bw=w+pad2,bh=h+pad2;
    const gap=candidate.gap??(candidate.selected?14:11);
    const positions=candidate.preferred?[[x+candidate.preferred.dx,y+candidate.preferred.dy]]:[];
    if(!candidate.preferredOnly)positions.push(
      [x+gap,y-h/2],[x-gap-w,y-h/2],
      [x-w/2,y-gap-h],[x-w/2,y+gap],
      [x+gap,y-gap-h],[x+gap,y+gap],
      [x-gap-w,y-gap-h],[x-gap-w,y+gap],
    );
    if(candidate.selected&&!candidate.preferredOnly)for(const distance of [28,44,60,84])positions.push([x+distance,y-h/2],[x-distance-w,y-h/2],[x-w/2,y-distance-h],[x-w/2,y+distance]);
    let matched=false;
    for(let pi=0;pi<positions.length;pi++){
      const left=positions[pi][0],top=positions[pi][1];
      const bx=left-padding,by=top-padding;
      if(bx<bounds.left||bx+bw>bounds.right||by<bounds.top||by+bh>bounds.bottom)continue;
      if(collides(bx,by,bw,bh,obstacles,placed))continue;
      placed.push({...candidate,left,top,box:{x:bx,y:by,w:bw,h:bh}});matched=true;break;
    }
    if(!matched&&candidate.selected&&!candidate.preferredOnly){
      const freeGrid=[];
      for(let top=bounds.top+padding;top+h+padding<=bounds.bottom;top+=18){
        for(let left=bounds.left+padding;left+w+padding<=bounds.right;left+=18){
          freeGrid.push({left,top,d2:(left+w/2-x)**2+(top+h/2-y)**2});
        }
      }
      freeGrid.sort((a,b)=>a.d2-b.d2);
      for(let gi=0;gi<freeGrid.length;gi++){
        const {left,top}=freeGrid[gi];
        const bx=left-padding,by=top-padding;
        if(collides(bx,by,bw,bh,obstacles,placed))continue;
        placed.push({...candidate,left,top,box:{x:bx,y:by,w:bw,h:bh}});break;
      }
    }
  }
  return placed;
}

// Keep a data-anchored grid until cells genuinely need another resolution.
// Different thresholds for refinement/coarsening prevent boundary oscillation.
export function binResolution(scale,previousLevel=null){
  let level=previousLevel??Math.round(Math.log2(scale));
  while(14*scale/2**level>28)level++;
  while(14*scale/2**level<12)level--;
  return {level,radius:14/2**level};
}
export function dataAnchoredBins(points,scale,previousLevel=null){
  const resolution=binResolution(scale,previousLevel);
  return {...resolution,bins:hexbinScreen(points,resolution.radius)};
}
