// Share the API request across mounts. Failed requests never poison later retries.
let apiPromise=null;
export function loadYouTubeAPI(report=()=>{}) {
 if(window.YT?.Player)return Promise.resolve();
 if(apiPromise)return apiPromise;
 const attempt=number=>new Promise((resolve,reject)=>{
  if(window.YT?.Player){resolve();return;}
  document.querySelector('script[src="https://www.youtube.com/iframe_api"]')?.remove();
  const script=document.createElement('script');
  script.src='https://www.youtube.com/iframe_api';
  script.async=true;
  const previous=window.onYouTubeIframeAPIReady;
  let settled=false,timer;
  const finish=error=>{
   if(settled)return;
   settled=true;clearTimeout(timer);script.onerror=null;
   if(window.onYouTubeIframeAPIReady===ready)window.onYouTubeIframeAPIReady=previous;
   if(error){script.remove();reject(error);}else resolve();
  };
  const ready=()=>{if(window.YT?.Player)finish();};
  window.onYouTubeIframeAPIReady=ready;
  script.onerror=()=>finish(new Error('YouTube API connection failed'));
  timer=setTimeout(()=>finish(new Error('YouTube API connection timed out')),12000);
  document.head.append(script);
 }).catch(async error=>{
  if(number>=3)throw error;
  report(`YouTube connection interrupted. Reconnecting (${number+1}/3)…`);
  await new Promise(resolve=>setTimeout(resolve,number*1500));
  return attempt(number+1);
 });
 const request=attempt(1);
 apiPromise=request;
 request.catch(()=>{if(apiPromise===request)apiPromise=null;});
 return request;
}

// One visible player. Selection is queued until the IFrame API reports readiness.
export class YouTubePlayback extends EventTarget {
 constructor(container, report) {
  super();
  this.container=container;
  this.report=report;
  this.paused=true;
  this.loop=false;
  this.ready=false;
  this.failed=false;
  this.started=false;
  this.lastError=null;
  this.pending=null;
  this.generation=0;
  this._volume=.65;
 }
 emit(name){this.dispatchEvent(new Event(name));}
 ensureContainer(){
  if(typeof document==='undefined')return;
  const el=document.getElementById(this.container);
  if(!el||el.tagName==='IFRAME'){
   const frame=document.querySelector('.youtube-host')||document.querySelector('.video-frame');
   if(frame){const div=document.createElement('div');div.id=this.container;frame.replaceChildren(div);}
  }
 }
 armTimeout(generation){
  clearTimeout(this.timeout);clearTimeout(this.slowTimeout);
  this.slowTimeout=setTimeout(()=>{
   if(this.generation===generation&&!this.ready)this.report('YouTube is taking longer to load. Still connecting…');
  },8000);
  this.timeout=setTimeout(()=>{
   if(this.generation===generation&&!this.ready){
    this.failed=true;
    this.report('YouTube has not responded. Retry, or open the source on YouTube.');
   }
  },30000);
 }
 init(){
  if(this.started)return;
  this.started=true;
  this.failed=false;
  const generation=++this.generation;
  const active=()=>this.started&&this.generation===generation;
  const report=message=>{if(active())this.report(message);};
  this.ensureContainer();
  loadYouTubeAPI(report).then(()=>{
   if(!active())return;
   this.ensureContainer();
   this.player=new window.YT.Player(this.container,{width:'100%',height:'100%',videoId:this.source?.videoId,playerVars:{controls:1,playsinline:1,origin:location.origin},events:{
    onReady:()=>{if(!active())return;this.ready=true;this.failed=false;this.lastError=null;clearTimeout(this.timeout);clearTimeout(this.slowTimeout);this.player.setVolume(this._volume*100);this.flush();},
    onStateChange:({data})=>{
     if(!active()||!this.source)return;
     if(data===1||data===2||data===5)this.lastError=null;
     this.paused=data!==1;this.emit(data===1?'play':'pause');
     if(data===1)report('Playing.');
     if(data===2)report('Paused.');
     if(data===3)report('Buffering on YouTube…');
     if(data===5)report('Ready.');
     if(data===0){if(this.loop){this.player.seekTo(0);this.player.playVideo();}else this.emit('ended');}
    },
    onAutoplayBlocked:()=>{if(!active())return;this.paused=true;this.emit('pause');report('Playback was blocked by the browser. Press Play in the YouTube player.');},
    onError:({data})=>{if(!active())return;clearTimeout(this.timeout);clearTimeout(this.slowTimeout);this.lastError=data;this.paused=true;this.emit('pause');report(playerError(data));}
   }});
   const iframe=this.player.getIframe();
   if(iframe){iframe.title='YouTube music player';iframe.setAttribute('referrerpolicy','strict-origin-when-cross-origin');}
   // The iframe has its own readiness timeout after the API script connects.
   this.armTimeout(generation);
  }).catch(()=>{
   if(!active())return;
   clearTimeout(this.timeout);clearTimeout(this.slowTimeout);
   this.failed=true;this.started=false;clearInterval(this.timer);
   this.report('YouTube could not load. Retry, or open the source on YouTube.');
  });
  clearInterval(this.timer);
  this.timer=setInterval(()=>{if(this.ready){this.emit('timeupdate');this.emit('loadedmetadata');}},500);
 }
 resetPlayer(){
  this.generation++;
  clearTimeout(this.timeout);
  clearTimeout(this.slowTimeout);
  clearInterval(this.timer);
  try{this.player?.destroy?.();}catch{}
  this.player=null;
  this.ready=false;
  this.started=false;
  this.failed=false;
  this.lastError=null;
  this.ensureContainer();
 }
 destroy(){
  this.resetPlayer();
  this.pending=null;
 }
 load(source,autoplay=false){
  this.pending=source?{source,autoplay}:null;
  this.source=source;
  this.lastError=null;
  this.paused=true;
  this.emit('pause');
  if(!source){
   if(this.ready)this.player.stopVideo();
   if(this.ready)this.player.clearVideo();
   return;
  }
  if(this.failed&&!this.ready)this.resetPlayer();
  this.report('Loading YouTube…');
  this.init();
  this.flush();
 }
 flush(){
  if(!this.ready||!this.pending)return;
  const {source,autoplay}=this.pending;
  this.pending=null;
  this.player[autoplay?'loadVideoById':'cueVideoById'](source.videoId);
 }
 retry(){
  if(!this.source)return;
  if(this.ready&&this.lastError===null){this.load(this.source,true);return;}
  this.resetPlayer();
  this.load(this.source,true);
 }
 play(){if(!this.source)return;if(this.lastError!==null){this.retry();return;}if(this.ready&&!this.pending){this.player.playVideo();}else this.load(this.source,true);}
 pause(){if(this.ready)this.player.pauseVideo();else if(this.pending)this.pending.autoplay=false;}
 get currentTime(){return this.ready?this.player.getCurrentTime()||0:0;}
 set currentTime(value){if(this.ready)this.player.seekTo(value,true);}
 get duration(){return this.ready?this.player.getDuration()||0:0;}
 get volume(){return this._volume;}
 set volume(value){this._volume=value;if(this.ready)this.player.setVolume(value*100);}
}
export function playerError(code){
 const messages={2:'Invalid YouTube video ID.',5:'YouTube could not play this video in this browser.',100:'This video is unavailable, removed, or private.',101:'YouTube refused embedded playback. This can be caused by uploader or region restrictions, a VPN/proxy IP, or blocked third-party YouTube cookies.',150:'YouTube refused embedded playback. This can be caused by uploader or region restrictions, a VPN/proxy IP, or blocked third-party YouTube cookies.',153:'YouTube could not identify this site. Check the browser referrer settings.'};
 return `${messages[code]||'YouTube playback failed; availability can vary by region.'} Try another listed source or open it on YouTube. (Error ${code})`;
}
