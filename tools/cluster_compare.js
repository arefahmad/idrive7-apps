// ETA Bar's strip and music widget against a recording cluster: the same made-up drive on two trees, every message kept.
//   node8 -r ./tools/node8_shim.js tools/cluster_compare.js <repo tree> <out.txt>     then cmp the two files (Dec 28)
const path=require('path'),Module=require('module'),fs=require('fs'),os=require('os');const R=process.argv[2];
let T=1.8e12;Date.now=()=>T;let timers=[],id=1;const add=(f,ms,rep,a)=>{const t={id:id++,at:T+Math.max(1,ms||0),f,rep:rep?Math.max(1,ms):0,a};timers.push(t);return t};
global.setTimeout=(f,ms,...a)=>add(f,ms,0,a);global.setInterval=(f,ms,...a)=>add(f,ms,1,a);global.clearTimeout=global.clearInterval=(t)=>{timers=timers.filter(x=>x!==t)};
const run=(ms)=>{const e=T+ms;for(;;){const n=timers.filter(x=>x.at<=e).sort((a,b)=>a.at-b.at||a.id-b.id)[0];if(!n)break;T=n.at;if(n.rep)n.at+=n.rep;else timers.splice(timers.indexOf(n),1);n.f(...n.a)}T=e};
const out=[];const h=(b)=>{let x=2166136261;for(let i=0;i<b.length;i+=7)x=Math.imul(x^b[i],16777619);return b.length+'#'+(x>>>0)};
class CR{constructor(){this.ready=true;this.hostLayers=true;this.hostWindow=true;this.renderState=true;this.h={};this.n=1;return new Proxy(this,{get:(o,k)=>{if(k in o)return o[k];if(typeof k!=='string'||k==='then')return undefined;return(...a)=>{out.push((T-1.8e12)+' '+k+' '+JSON.stringify(a,(q,v)=>v&&v.type==='Buffer'?h(v.data):v instanceof Uint8Array||Buffer.isBuffer(v)?h(v):v));return o.n++}}})}on(e,f){(this.h[e]=this.h[e]||[]).push(f)}emit(e,...a){(this.h[e]||[]).forEach(f=>f(...a))}connect(){}status(){out.push((T-1.8e12)+' status');this.emit('status',S)}}
let S='';let cr;const orig=Module._resolveFilename;
Module._resolveFilename=function(q,p,...a){if(q.indexOf('./kit/')===0)return orig.call(this,path.join(R,'kit/runtime',q.slice(6)+'.js'),p,...a);return orig.call(this,q,p,...a)};
const k=require(path.join(R,'kit/runtime/cluster_render.js'));k.loadClient=()=>({ClusterRender:class{constructor(){return cr=new CR()}},sock:'x'});
const {Strip}=require(path.join(R,'apps/aref_eta/eta/strip.js')),SL=require(path.join(R,'apps/aref_eta/eta/slot.js'));
const vals={yield_to_apps:true};const notes=[];const s=new Strip({log:{info(){},warn(){},error(){}},dataDir:fs.mkdtempSync(os.tmpdir()+'/cmp-'),settings:{get:q=>vals[q]}},l=>notes.push(l));
let full=null;const FMp=path.join(R,'apps/aref_eta/eta/fullmap.js');s.start();
if(fs.existsSync(FMp)){const FM=require(FMp);full=s.fullMap=new FM.FullMap({cr:()=>s.cr,mapShown:()=>(s.mapReal||s.map.state)==='shown',foreign:()=>s.foreign(),note(){}});setInterval(()=>{full.tick();if(!full.near()&&s.mapReal&&s.mapReal!==s.map.state)s.map={state:s.mapReal,at:Date.now()}},500)}
s.setStyle({preset:'bottom',every:'stay',look:'black',layout:'row',traffic:true,ampm:false,arrival:true,minutes:true,distance:true,street:false});
const route={travelSec:840,distance:'9.2 mi',src:'carplay',rawDist:14800};let on=true,song={title:'Oceans',artist:'Seafret',position:1000,positionAt:T,playing:true,duration:216000};
setInterval(()=>{try{s.update(on?route:null,on?'6:42':null,null)}catch(e){out.push('E '+e.message)}},1000);
setInterval(()=>{if(full&&s.slot.fade)s.slot.fade(full.open());s.slot.update(!s.foreign(),SL.content('music',{},T,song,null))},500);
const base='slot 0x100 status 2: 0x10004f0 class 0 map 1\nlayer 1 video of waze-on-cluster on map, content z 0: shown\n  13 sent, 0 unchanged\nlayer 9 image of aref_eta on panel, content z 20: shown\n  4 writes, 20 KB\n';
S=base;cr.emit('ready');cr.emit('target','map','acquiring','','');run(400);cr.emit('target','map','shown','us','');cr.emit('target','panel','shown','us','');run(6000);
S=base+'slot 0x202 status 2: 0x1000351 class 9 map 1\n';run(2500);S=base;run(4000);song={title:'Gilded Lily',artist:'Cults',position:0,positionAt:T,playing:true,duration:203000};run(3000);
s.modeChanged('COMFORT');run(1000);s.modeChanged('SPORT');run(300);S=base+'layer 30 image of perea_cluster_themes on panel, content z 5: shown\n  1 writes, 9 KB\n';cr.emit('target','map','idle','','');run(5000);
S=base;s.modeChanged('COMFORT');cr.emit('target','map','acquiring','','');run(300);cr.emit('target','map','shown','us','');run(6000);on=false;run(4000);on=true;run(4000);cr.emit('target','map','idle','','');run(3000);cr.emit('target','map','shown','us','');run(3000);
fs.writeFileSync(process.argv[3],out.join('\n'));process.stdout.write(out.length+' messages, '+new Set(out.map(x=>x.split(' ')[1])).size+' kinds\n');process.exit(0);
