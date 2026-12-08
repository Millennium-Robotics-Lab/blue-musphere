import test from 'node:test';
import assert from 'node:assert/strict';
import {YouTubePlayback,playerError} from '../public/youtube-player.js';
test('selection queued before ready uses only the latest source; explicit clearing stops old playback',()=>{
 const calls=[],playback=new YouTubePlayback('unused',()=>{});playback.init=()=>{};
 playback.player={loadVideoById:id=>calls.push(['load',id]),cueVideoById:id=>calls.push(['cue',id]),stopVideo:()=>calls.push(['stop']),clearVideo:()=>calls.push(['clear'])};
 playback.load({videoId:'first'},true);playback.load({videoId:'latest'},false);assert.deepEqual(calls,[]);
 playback.ready=true;playback.flush();assert.deepEqual(calls,[['cue','latest']]);
 playback.load(null);assert.deepEqual(calls.slice(-2),[['stop'],['clear']]);assert.equal(playback.source,null);
});
test('embed failures have actionable messages including referrer identification failure',()=>{
 for(const code of [2,5,100,101,150,153,999])assert.match(playerError(code),/Try another listed source/);
 assert.match(playerError(153),/referrer/);assert.match(playerError(100),/removed/);assert.match(playerError(150),/refused embedded playback/);assert.match(playerError(150),/VPN\/proxy IP/);assert.match(playerError(150),/third-party YouTube cookies/);
});
test('failed initialization recovers when another source is selected',()=>{
 const playback=new YouTubePlayback('unused',()=>{});
 let initCount=0;
 playback.init=()=>{initCount++;playback.started=true;};
 playback.load({videoId:'first'},true);
 assert.equal(initCount,1);
 playback.failed=true;
 playback.load({videoId:'second'},true);
 assert.equal(initCount,2);
 assert.equal(playback.failed,false);
});

function browserFixture(t, append) {
 const saved = Object.fromEntries(['window','document','location'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)]));
 let current;
 globalThis.window={};
 globalThis.location={origin:'http://127.0.0.1:4321'};
 globalThis.document={
  getElementById:()=>({}),
  querySelector:()=>current,
  createElement:()=>({remove(){if(current===this)current=null;}}),
  head:{append(script){current=script;append(script);}},
 };
 t.after(()=>{for(const [key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
}
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};

test('an interrupted API request retries automatically and preserves one shared request',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let attempts=0;
 browserFixture(t,script=>{
  if(++attempts===1)script.onerror();
  else {window.YT={Player:class{}};window.onYouTubeIframeAPIReady();}
 });
 const {loadYouTubeAPI}=await import('../public/youtube-player.js?retry-test');
 const messages=[];
 const request=loadYouTubeAPI(message=>messages.push(message));
 assert.equal(loadYouTubeAPI(),request);
 await settle();assert.equal(attempts,1);
 t.mock.timers.tick(1500);await request;
 assert.equal(attempts,2);assert.match(messages[0],/Reconnecting/);
});

test('API retries are bounded and a manual retry starts a fresh request',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let attempts=0;
 browserFixture(t,script=>{attempts++;script.onerror();});
 const {loadYouTubeAPI}=await import('../public/youtube-player.js?bounded-test');
 const failed=assert.rejects(loadYouTubeAPI(),/connection failed/);
 await settle();t.mock.timers.tick(1500);await settle();t.mock.timers.tick(3000);await failed;
 assert.equal(attempts,3);
 window.YT={Player:class{}};
 await loadYouTubeAPI();
});

test('a stalled script is replaced instead of reused forever',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let attempts=0,removed=0;
 browserFixture(t,script=>{
  script.remove=()=>{removed++;};
  if(++attempts===2){window.YT={Player:class{}};window.onYouTubeIframeAPIReady();}
 });
 const {loadYouTubeAPI}=await import('../public/youtube-player.js?stalled-test');
 const request=loadYouTubeAPI();
 t.mock.timers.tick(12000);await settle();t.mock.timers.tick(1500);await request;
 assert.equal(attempts,2);assert.ok(removed>=1);
});

test('callbacks from a destroyed player cannot change the replacement player',async t=>{
 let events;
 browserFixture(t,()=>{});
 window.YT={Player:class{
  constructor(_,options){events=options.events;}
  getIframe(){return {setAttribute(){}};}
  destroy(){}
 }};
 const messages=[],playback=new YouTubePlayback('player',message=>messages.push(message));
 playback.load({videoId:'first'},false);await settle();
 const stale=events;
 playback.destroy();
 const count=messages.length;
 stale.onReady();stale.onStateChange({data:1});stale.onError({data:100});
 assert.equal(playback.ready,false);assert.equal(messages.length,count);
});

test('slow iframe readiness remains pending at eight seconds and fails only at thirty',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 browserFixture(t,()=>{});
 window.YT={Player:class{getIframe(){return {setAttribute(){}};}destroy(){}}};
 const messages=[],playback=new YouTubePlayback('player',message=>messages.push(message));
 playback.load({videoId:'slow'},false);await settle();
 t.mock.timers.tick(8000);
 assert.equal(playback.failed,false);assert.match(messages.at(-1),/Still connecting/);
 t.mock.timers.tick(22000);
 assert.equal(playback.failed,true);assert.match(messages.at(-1),/not responded/);
 playback.destroy();
});

test('retry and play rebuild the player session after an embed error',async t=>{
 browserFixture(t,()=>{});
 let created=0,destroyed=0,loaded=[];
 const instances=[];
 window.YT={Player:class{
  constructor(_,options){created++;this.events=options.events;instances.push(this);}
  getIframe(){return {setAttribute(){}};}
  setVolume(){}
  cueVideoById(id){loaded.push(['cue',id]);}
  loadVideoById(id){loaded.push(['load',id]);}
  playVideo(){loaded.push(['play']);}
  destroy(){destroyed++;}
 }};
 const playback=new YouTubePlayback('player',()=>{});
 playback.load({videoId:'vid1'},false);await settle();
 instances[0].events.onReady();
 assert.equal(created,1);assert.deepEqual(loaded,[['cue','vid1']]);
 instances[0].events.onError({data:150});
 assert.equal(playback.lastError,150);
 playback.play();await settle();
 assert.equal(destroyed,1);assert.equal(created,2);
 instances[1].events.onReady();
 assert.equal(playback.lastError,null);
 assert.deepEqual(loaded.slice(-1),[['load','vid1']]);
 playback.destroy();
});
