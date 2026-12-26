import { UMAP } from 'umap-js';

export const distance = (a,b) => Math.sqrt(a.reduce((sum,v,i)=>sum+(v-b[i])**2,0));
export function quantile(values,p) {
  const sorted=[...values].sort((a,b)=>a-b),position=(sorted.length-1)*p;
  const lo=Math.floor(position),hi=Math.ceil(position);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(position-lo);
}
export function robustStandardize(vectors) {
  const parameters=vectors[0].map((_,i)=>{
    const column=vectors.map(v=>v[i]);
    return {median:quantile(column,.5),iqr:quantile(column,.75)-quantile(column,.25)||1};
  });
  return {parameters,vectors:vectors.map(v=>v.map((value,i)=>Math.max(-5,Math.min(5,(value-parameters[i].median)/parameters[i].iqr))))};
}
export function neighborhoodQuality(vectors,projection,k=10,metric=distance) {
  const n=vectors.length;
  let retained=0,penalty=0;
  for(let i=0;i<n;i++) {
    const original=vectors.map((v,j)=>({j,d:j===i?Infinity:metric(vectors[i],v)})).sort((a,b)=>a.d-b.d);
    const ranks=new Map(original.map((v,index)=>[v.j,index+1]));
    const expected=new Set(original.slice(0,k).map(v=>v.j));
    const neighbors=projection.map((v,j)=>({j,d:j===i?Infinity:distance(projection[i],v)})).sort((a,b)=>a.d-b.d).slice(0,k);
    for(const {j} of neighbors){if(expected.has(j))retained++;else penalty+=ranks.get(j)-k;}
  }
  return {neighbors:k,neighborRetention:retained/(n*k),trustworthiness:1-2*penalty/(n*k*(2*n-3*k-1))};
}
export function pcaProjection(vectors) {
  const n=vectors.length,d=vectors[0].length;
  const means=Array.from({length:d},(_,i)=>vectors.reduce((s,v)=>s+v[i],0)/n);
  const centered=vectors.map(v=>v.map((x,i)=>x-means[i]));
  const covariance=Array.from({length:d},(_,i)=>Array.from({length:d},(_,j)=>centered.reduce((s,v)=>s+v[i]*v[j],0)/(n-1)));
  const basis=[],eigenvalues=[];
  for(let component=0;component<2;component++) {
    let vector=Array.from({length:d},(_,i)=>Math.sin(i+1+component));
    for(let iteration=0;iteration<200;iteration++){
      let next=covariance.map(row=>row.reduce((s,x,i)=>s+x*vector[i],0));
      for(const prior of basis){const dot=next.reduce((s,x,i)=>s+x*prior[i],0);next=next.map((x,i)=>x-dot*prior[i]);}
      const norm=Math.hypot(...next)||1;vector=next.map(x=>x/norm);
    }
    basis.push(vector);
    eigenvalues.push(vector.reduce((s,x,i)=>s+x*covariance[i].reduce((t,y,j)=>t+y*vector[j],0),0));
  }
  return {projection:centered.map(v=>basis.map(axis=>v.reduce((s,x,i)=>s+x*axis[i],0))),explainedVariance:eigenvalues.reduce((a,b)=>a+b,0)/covariance.reduce((s,row,i)=>s+row[i],0)};
}
export function normalizeProjection(projection) {
  const bounds=[0,1].map(i=>[Math.min(...projection.map(p=>p[i])),Math.max(...projection.map(p=>p[i]))]);
  // Preserve geometric aspect ratio, rather than stretching each coordinate separately.
  const scale=Math.min(1040/(bounds[0][1]-bounds[0][0]||1),740/(bounds[1][1]-bounds[1][0]||1));
  const center=bounds.map(([lo,hi])=>(lo+hi)/2);
  return projection.map(p=>[600+(p[0]-center[0])*scale,450+(p[1]-center[1])*scale]);
}

// A minimum spanning tree identifies empty gaps without assigning categories.
// Shorten only unusually long edges. Every group joined by shorter edges moves
// by one translation, preserving its internal geometry and scale.
export function compactProjectionGaps(projection, gapFactor=6) {
  if(projection.length<3)return projection.map(p=>[...p]);
  const n=projection.length,visited=new Set(),parents=Array(n).fill(-1);
  const nearest=Array(n).fill(Infinity),edges=[];
  nearest[0]=0;
  for(let step=0;step<n;step++){
    let next=-1;
    for(let i=0;i<n;i++)if(!visited.has(i)&&(next<0||nearest[i]<nearest[next]))next=i;
    visited.add(next);
    if(parents[next]>=0)edges.push({from:parents[next],to:next,length:nearest[next]});
    for(let i=0;i<n;i++)if(!visited.has(i)){
      const length=distance(projection[next],projection[i]);
      if(length<nearest[i]){nearest[i]=length;parents[i]=next;}
    }
  }
  const lengths=edges.map(e=>e.length).filter(length=>length>0);
  if(!lengths.length)return projection.map(p=>[...p]);
  const maxGap=quantile(lengths,.5)*gapFactor;
  const result=projection.map(p=>[...p]);
  // Prim's traversal visits each parent before its children.
  for(const {from,to,length} of edges){
    const ratio=length>maxGap?maxGap/length:1;
    result[to]=projection[to].map((value,axis)=>result[from][axis]+(value-projection[from][axis])*ratio);
  }
  return result;
}
export function compareLayouts(vectors) {
  const pca=pcaProjection(vectors);
  const candidates=[{id:'pca',name:'PCA',projection:pca.projection,explainedVariance:pca.explainedVariance}];
  for(const parameters of [{nNeighbors:15,minDist:.25},{nNeighbors:30,minDist:.45}]){
    let seed=4021;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const projection=new UMAP({nComponents:2,nNeighbors:Math.min(parameters.nNeighbors,vectors.length-1),minDist:parameters.minDist,random,distanceFn:distance}).fit(vectors);
    candidates.push({id:`umap-${parameters.nNeighbors}`,name:`UMAP (${parameters.nNeighbors} neighbors)`,parameters,projection});
  }
  for(const candidate of candidates)candidate.quality=neighborhoodQuality(vectors,candidate.projection);
  // Compare local retrieval against the same measurements. This is not a musical quality score.
  candidates.sort((a,b)=>b.quality.neighborRetention-a.quality.neighborRetention||b.quality.trustworthiness-a.quality.trustworthiness);
  return {selected:candidates[0],candidates};
}
