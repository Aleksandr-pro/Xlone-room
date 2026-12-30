import { nativeAsync, storyArtwork } from './platform';
import type { Track } from './types';

export const VIDEO_W=720, VIDEO_H=1280, VIDEO_FPS=24;
export const VIDEO_THEMES=['noir','aurora','dusk','blue'] as const;
export type VideoTheme=typeof VIDEO_THEMES[number];
export const VIDEO_LENGTHS=[10,15,30,60,120,180,240] as const;
export type VideoLength=typeof VIDEO_LENGTHS[number];
export function videoLengthLabel(value:VideoLength,locale:'ru'|'en') {return value>=60?`${value/60} ${locale==='ru'?'мин':'min'}`:`${value} ${locale==='ru'?'с':'s'}`;}
export type VideoTrack={title:string;artist:string;artworkUrl?:string};
export type VideoRequest={track:VideoTrack;autoRecord:boolean;id:number};
export const videoTheme=(v:unknown):VideoTheme=>VIDEO_THEMES.includes(v as VideoTheme)?v as VideoTheme:'noir';
export const videoLength=(v:unknown):VideoLength=>VIDEO_LENGTHS.includes(v as VideoLength)?v as VideoLength:15;
export function visualTrack(track:Pick<Track,'title'|'artist'|'artworkUrl'>):VideoTrack {
  // Deliberately exclude every stream URL, source ID and audio field.
  return {title:String(track.title||'').slice(0,240),artist:String(track.artist||'').slice(0,240),artworkUrl:track.artworkUrl||''};
}
export function requestSocialVideo(track:Pick<Track,'title'|'artist'|'artworkUrl'>,autoRecord=true) {
  window.dispatchEvent(new CustomEvent<VideoRequest>('xl:social-video',{detail:{track:visualTrack(track),autoRecord,id:Date.now()}}));
}
interface Theme { name:string; code:string; colors:[string,string,string];accent:string;light:string; tagline:string }
export const SOCIAL_PALETTES:Record<VideoTheme,Theme>={
  noir:{name:'Vinyl Noir',code:'01 / NOIR',colors:['#111018','#2D2026','#10131E'],accent:'#E6AE76',light:'#FCE5BE',tagline:'THE VINYL SESSIONS'},
  aurora:{name:'Aurora',code:'02 / AURORA',colors:['#14152B','#26345D','#100D23'],accent:'#A6E4DE',light:'#E3F4FD',tagline:'AFTER HOURS'},
  dusk:{name:'Golden Hour',code:'03 / DUSK',colors:['#21141C','#692E39','#231B28'],accent:'#FFBA83',light:'#FFF1D2',tagline:'GOLDEN HOUR'},
  blue:{name:'Deep Blue',code:'04 / BLUE',colors:['#071923','#103547','#090C1D'],accent:'#6CC9EE',light:'#D9F6FF',tagline:'MIDNIGHT SIGNAL'},
};
const W=VIDEO_W,H=VIDEO_H,FONT='"Roboto", "Segoe UI", system-ui, sans-serif';
function rgba(hex:string,a:number){const n=parseInt(hex.slice(1),16);return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`;}
function pathRound(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
function shape(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number,fill:string|CanvasGradient,stroke?:string){pathRound(c,x,y,w,h,r);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=1.6;c.stroke();}}
function pool(c:CanvasRenderingContext2D,x:number,y:number,r:number,color:string,a:number){const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,rgba(color,a));g.addColorStop(.5,rgba(color,a*.33));g.addColorStop(1,rgba(color,0));c.fillStyle=g;c.fillRect(0,0,W,H);}
function text(c:CanvasRenderingContext2D,s:string,x:number,y:number,size:number,color:string,weight=600,align:CanvasTextAlign='left'){c.font=`${weight} ${size}px ${FONT}`;c.fillStyle=color;c.textAlign=align;c.fillText(s,x,y);c.textAlign='left';}
function tidy(v:string|undefined,fallback:string){return Array.from((v||'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim()||fallback).slice(0,240).join('');}
function ellipsis(c:CanvasRenderingContext2D,s:string,width:number){const chars=Array.from(s);while(chars.length&&c.measureText(chars.join('')+'…').width>width)chars.pop();return chars.join('')+'…';}
function lines(c:CanvasRenderingContext2D,s:string,width:number,size:number,min:number,weight:number,maxLines:number){
  for(let sz=size;sz>=min;sz-=1){
    c.font=`${weight} ${sz}px ${FONT}`;
    if(c.measureText(s).width<=width)return {rows:[s],size:sz};
    const words=s.split(' '),out:string[]=[];let current='';
    for(const word of words){if(current&&c.measureText(current+' '+word).width>width){out.push(current);current=word;}else current+=(current?' ':'')+word;}
    if(current)out.push(current);
    if(out.length<=maxLines&&out.every(r=>c.measureText(r).width<=width))return {rows:out,size:sz};
  }
  c.font=`${weight} ${min}px ${FONT}`;
  const chars=Array.from(s);const rows:string[]=[];let current='';
  for(const ch of chars){if(current&&c.measureText(current+ch).width>width){rows.push(current);current=ch;}else current+=ch;}
  if(current)rows.push(current);
  if(rows.length>maxLines){rows[maxLines-1]=ellipsis(c,rows.slice(maxLines-1).join(''),width);rows.length=maxLines;}
  return {rows,size:min};
}
function waveformLogo(c:CanvasRenderingContext2D,x:number,y:number,scale:number,color:string){c.save();c.translate(x,y);c.scale(scale,scale);c.strokeStyle=color;c.lineWidth=3.4;c.lineCap='round';c.beginPath();c.moveTo(0,12);c.bezierCurveTo(5,12,4,3,10,3);c.bezierCurveTo(16,3,14,22,20,22);c.bezierCurveTo(26,22,24,7,30,7);c.bezierCurveTo(36,7,34,15,40,15);c.stroke();c.restore();}
function background(c:CanvasRenderingContext2D,key:VideoTheme){
  const p=SOCIAL_PALETTES[key];const g=c.createLinearGradient(0,0,W,H);g.addColorStop(0,p.colors[0]);g.addColorStop(.54,p.colors[1]);g.addColorStop(1,p.colors[2]);c.fillStyle=g;c.fillRect(0,0,W,H);
  pool(c,W*.85,H*.22,530,p.accent,.27);pool(c,W*.13,H*.8,500,key==='aurora'?'#795DDE':key==='dusk'?'#DC694F':'#4D548A',.27);
  if(key==='aurora'){
    c.save();c.globalAlpha=.10;c.lineWidth=38;for(let i=0;i<12;i++){c.strokeStyle=i%2===0?p.accent:'#A7A0FF';c.beginPath();c.moveTo(-100,220+i*25);c.bezierCurveTo(250,130+i*23,520,700+i*14,840,300+i*25);c.stroke();}c.restore();
  }else if(key==='dusk'){
    const sun=c.createLinearGradient(0,120,0,820);sun.addColorStop(0,'#F6B68A');sun.addColorStop(1,'#945060');c.fillStyle=sun;c.globalAlpha=.24;c.beginPath();c.arc(530,340,300,0,Math.PI*2);c.fill();c.globalAlpha=1;
    c.strokeStyle='rgba(255,208,168,.12)';c.lineWidth=1.5;for(let i=0;i<17;i++){c.beginPath();c.moveTo(0,760+i*20);c.lineTo(W,760+i*20);c.stroke();}
  }else if(key==='blue'){
    c.strokeStyle='rgba(130,211,255,.08)';c.lineWidth=1.5;for(let i=0;i<14;i++){c.beginPath();c.ellipse(W*.53,H*.42,110+i*40,180+i*50,-.33,0,Math.PI*2);c.stroke();}
  }else{
    c.strokeStyle='rgba(235,206,181,.075)';c.lineWidth=1.2;for(let i=0;i<17;i++){c.beginPath();c.arc(365,510,125+i*28,0,Math.PI*2);c.stroke();}
  }
  let r=9182;for(let i=0;i<7500;i++){r=(Math.imul(r,1664525)+1013904223)>>>0;const x=r/4294967296*W;r=(Math.imul(r,1664525)+1013904223)>>>0;const y=r/4294967296*H;c.fillStyle=i%2?'rgba(255,255,255,.033)':'rgba(0,0,0,.038)';c.fillRect(x,y,1,1);}
  const vign=c.createRadialGradient(W/2,H*.45,260,W/2,H*.45,800);vign.addColorStop(0,'transparent');vign.addColorStop(1,'rgba(0,0,0,.40)');c.fillStyle=vign;c.fillRect(0,0,W,H);
}
function art(c:CanvasRenderingContext2D,img:HTMLImageElement|null,x:number,y:number,size:number,p:Theme,seed:string){
  c.save();c.shadowColor='rgba(0,0,0,.65)';c.shadowBlur=32;c.shadowOffsetY=14;shape(c,x,y,size,size,29,'#18191F');c.restore();
  c.save();pathRound(c,x,y,size,size,29);c.clip();
  if(img&&img.naturalWidth&&img.naturalHeight){const z=Math.max(size/img.naturalWidth,size/img.naturalHeight);c.drawImage(img,x+(size-img.naturalWidth*z)/2,y+(size-img.naturalHeight*z)/2,img.naturalWidth*z,img.naturalHeight*z);}
  else{
    const cg=c.createLinearGradient(x,y,x+size,y+size);cg.addColorStop(0,'#3A3B43');cg.addColorStop(1,'#161922');c.fillStyle=cg;c.fillRect(x,y,size,size);
    c.strokeStyle='rgba(220,224,238,.13)';c.lineWidth=1.2;for(let i=1;i<18;i++){c.beginPath();c.arc(x+size/2,y+size/2,size*i/27,0,Math.PI*2);c.stroke();}
    const letters=tidy(seed,'XL').split(' ').slice(0,2).map(s=>Array.from(s)[0]?.toUpperCase()||'').join('')||'XL';
    const foil=c.createLinearGradient(0,y+size*.4,0,y+size*.64);foil.addColorStop(0,p.light);foil.addColorStop(1,p.accent);c.font=`800 ${size*.25}px ${FONT}`;c.textAlign='center';c.fillStyle=foil;c.fillText(letters,x+size/2,y+size*.58);c.textAlign='left';
  }
  c.restore();pathRound(c,x,y,size,size,29);c.strokeStyle='rgba(248,237,215,.25)';c.lineWidth=2;c.stroke();
}
function record(c:CanvasRenderingContext2D,x:number,y:number,r:number,p:Theme){
  c.save();c.translate(x,y);const g=typeof c.createConicGradient==='function'?c.createConicGradient(-.5,0,0):c.createLinearGradient(-r,-r,r,r);
  [[0,'#141923'],[.08,'#4A5360'],[.2,'#0B0E15'],[.47,'#11151D'],[.6,'#404853'],[.78,'#090B10'],[1,'#141923']].forEach(([a,b])=>g.addColorStop(a as number,b as string));
  c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fillStyle=g;c.fill();
  for(let i=0;i<92;i++){c.beginPath();c.arc(0,0,r*(.3+.68*i/92),0,Math.PI*2);c.strokeStyle=i%6===0?'rgba(170,182,202,.17)':'rgba(149,164,191,.065)';c.lineWidth=.9;c.stroke();}
  c.beginPath();c.arc(0,0,r*.34,0,Math.PI*2);const fo=c.createLinearGradient(-r*.3,-r*.3,r*.3,r*.3);fo.addColorStop(0,p.accent);fo.addColorStop(1,p.light);c.fillStyle=fo;c.fill();c.beginPath();c.arc(0,0,4,0,Math.PI*2);c.fillStyle='#1B1419';c.fill();c.restore();
}
function monitor(c:CanvasRenderingContext2D,t:VideoTrack,key:VideoTheme,img:HTMLImageElement|null,locale:'ru'|'en'){
  const p=SOCIAL_PALETTES[key];const title=tidy(t.title,locale==='ru'?'Без названия':'Untitled'),artist=tidy(t.artist,locale==='ru'?'Неизвестный артист':'Unknown artist');
  const edge=c.createLinearGradient(40,40,W-40,H-40);edge.addColorStop(0,'rgba(255,255,255,.18)');edge.addColorStop(.5,'rgba(255,255,255,.045)');edge.addColorStop(1,rgba(p.light,.23));
  pathRound(c,22,26,W-44,H-52,48);c.strokeStyle=edge;c.lineWidth=1.8;c.stroke();
  const brand=c.createLinearGradient(60,90,112,142);brand.addColorStop(0,p.light);brand.addColorStop(1,p.accent);shape(c,58,68,53,53,17,brand);waveformLogo(c,64,84,1,'#21191F');
  text(c,'XLMusic',124,93,32,p.light,800);text(c,'SOCIAL STUDIO',125,119,15,'#D2C4CF',600);
  shape(c,W-252,75,194,38,19,rgba(p.accent,.12),rgba(p.accent,.38));text(c,p.code,W-155,101,18,p.light,700,'center');
  c.strokeStyle='rgba(255,255,255,.13)';c.lineWidth=1;c.beginPath();c.moveTo(58,152);c.lineTo(W-58,152);c.stroke();
  text(c,p.tagline,58,196,20,p.accent,750);
  if(key==='noir'){
    record(c,469,446,206,p);art(c,img,68,238,415,p,artist);
  }else if(key==='aurora'){
    shape(c,99,227,522,487,45,'rgba(255,255,255,.055)','rgba(227,247,255,.16)');art(c,img,138,250,444,p,artist);
    c.strokeStyle=rgba(p.accent,.38);c.lineWidth=1.8;c.beginPath();c.ellipse(360,475,273,222,-.32,0,Math.PI*2);c.stroke();
  }else if(key==='dusk'){
    shape(c,57,236,606,442,33,'rgba(255,216,183,.08)',rgba(p.light,.22));record(c,554,452,99,p);
    // sleeve above the gold edge, as an editorial analogue to a record jacket
    art(c,img,94,246,410,p,artist);
  }else{
    c.strokeStyle=rgba(p.accent,.24);c.lineWidth=2;c.beginPath();c.arc(360,460,249,0,Math.PI*2);c.stroke();art(c,img,151,251,418,p,artist);
    shape(c,538,616,119,48,24,rgba(p.accent,.17),rgba(p.light,.3));text(c,'SIGNAL',597,647,17,p.light,700,'center');
  }
  // Smoked foreground plate ensures song metadata remains legible on every moving background.
  const panel=c.createLinearGradient(49,718,671,1100);panel.addColorStop(0,'rgba(255,255,255,.10)');panel.addColorStop(1,'rgba(12,13,23,.58)');
  shape(c,49,715,622,348,33,panel,'rgba(240,235,240,.20)');
  text(c,locale==='ru'?'МОЙ ТРЕК':'MY TRACK',76,756,18,p.accent,750);
  c.font=`800 61px ${FONT}`;const ti=lines(c,title,568,c.measureText(title).width<=568?61:46,32,800,2);const top=775;ti.rows.forEach((r,i)=>text(c,r,76,top+ti.size+i*ti.size*1.03,ti.size,'#FAF5F2',800));
  const bottom=top+ti.size+(ti.rows.length-1)*ti.size*1.03;
  const ar=lines(c,artist,568,30,22,500,2);ar.rows.forEach((r,i)=>text(c,r,76,bottom+38+i*ar.size*1.13,ar.size,'#DBD3DA',500));
  c.strokeStyle='rgba(255,255,255,.14)';c.lineWidth=1;c.beginPath();c.moveTo(76,1007);c.lineTo(644,1007);c.stroke();
  waveformLogo(c,77,1025,.9,p.accent);text(c,locale==='ru'?'В МОЁМ РИТМЕ':'IN MY RHYTHM',125,1045,17,p.light,700);
  text(c,'✦',630,1046,23,p.accent,600,'center');
  text(c,locale==='ru'?'МУЗЫКА, КОТОРАЯ ОСТАЁТСЯ':'MUSIC THAT STAYS',W/2,1115,18,'#DACDD9',600,'center');
  shape(c,W/2-85,1140,170,42,21,'rgba(255,255,255,.06)','rgba(255,255,255,.13)');text(c,'XLMUSIC',W/2,1168,20,p.light,750,'center');
}
async function image(url:string|undefined):Promise<HTMLImageElement|null>{
  if(!url)return null;
  const native=url.startsWith('data:image/')?null:await Promise.race([storyArtwork(url),new Promise<null>(r=>setTimeout(()=>r(null),3500))]);
  return new Promise(resolve=>{const i=new Image();let done=false;const finish=(v:HTMLImageElement|null)=>{if(done)return;done=true;clearTimeout(timer);resolve(v);};const timer=window.setTimeout(()=>finish(null),3500);i.crossOrigin='anonymous';i.onload=()=>finish(i.naturalWidth?i:null);i.onerror=()=>finish(null);i.src=native||url;});
}
/** One shared atlas: background and transparent typography/art. Export uses these exact pixels. */
export async function buildVideoAtlas(track:VideoTrack,theme:VideoTheme,locale:'ru'|'en'):Promise<HTMLCanvasElement>{
  const atlas=document.createElement('canvas');atlas.width=W;atlas.height=H*2;
  const c=atlas.getContext('2d');if(!c)throw new Error('Canvas unavailable');
  c.save();background(c,theme);c.restore();
  let cover=await image(track.artworkUrl);
  // A remote cover without CORS permission must not taint the export. Navy sleeve is a safe fallback.
  if(cover){try{const check=document.createElement('canvas');check.width=check.height=2;const cc=check.getContext('2d')!;cc.drawImage(cover,0,0,2,2);cc.getImageData(0,0,1,1);}catch{cover=null;}}
  c.save();c.translate(0,H);monitor(c,track,theme,cover,locale);c.restore();
  return atlas;
}
/** Decorative light motion only, not track samples, waveform analysis, or audio reconstruction. */
export function motion(c:CanvasRenderingContext2D,t:number,theme:VideoTheme){
  const p=SOCIAL_PALETTES[theme],q=t*.7;
  pool(c,360+Math.sin(q*.58)*280,260+Math.cos(q*.43)*145,390,p.accent,.13);
  pool(c,100+Math.cos(q*.57)*90,930+Math.sin(q*.35)*120,360,theme==='dusk'?'#E87568':theme==='aurora'?'#8E73FF':'#5279BE',.15);
  c.save();c.lineWidth=1.8;c.strokeStyle=rgba(p.accent,.12);
  for(let i=0;i<5;i++){const angle=q*.18+i*.16;c.beginPath();c.ellipse(360,455,260+i*21,184+i*28,angle,0,Math.PI*2);c.stroke();}
  for(let i=0;i<38;i++){const x=((i*173.17+31+12*t*(1+i%3))%W+W)%W;const y=((i*97.71+Math.sin(t*.35+i)*28-16*t)%H+H)%H;
    const a=.10+.25*(.5+.5*Math.sin(t*.8+i*1.7));c.fillStyle=rgba(i%5===0?p.light:p.accent,a);c.beginPath();c.arc(x,y,1+(i%4)*.68,0,Math.PI*2);c.fill();}
  // Kinetic equalizer motif. This is generated geometry, not an audio waveform.
  for(let i=0;i<54;i++){
    const envelope=.28+.72*Math.abs(Math.sin(i*.19+.8)*Math.cos(i*.071));
    const amp=.35+.65*Math.abs(Math.sin(t*2.7+i*.51)*Math.cos(t*1.4-i*.22));
    const h=6+envelope*amp*38;
    const x=77+i*10.5;
    shape(c,x,976-h/2,4.5,h,2.2,rgba(i<27?p.accent:p.light,i<27?.65:.29));
  }
  c.restore();
}
export function drawVideoFrame(c:CanvasRenderingContext2D, atlas:HTMLCanvasElement,t:number,theme:VideoTheme){
  c.clearRect(0,0,W,H);c.drawImage(atlas,0,0,W,H,0,0,W,H);motion(c,t,theme);c.drawImage(atlas,0,H,W,H,0,0,W,H);
}
export async function atlasBlob(atlas:HTMLCanvasElement):Promise<Blob>{return new Promise((resolve,reject)=>atlas.toBlob(b=>b?resolve(b):reject(new Error('PNG unavailable')),'image/png'));}
export interface SocialJob {ok:boolean;token?:string;phase?:'uploading'|'encoding'|'saving'|'ready'|'cancelled'|'error';progress?:number;error?:string;savedToGallery?:boolean;fileName?:string}
export function canExportSocialVideo(){return typeof window.AndroidBridge?.callAsync==='function';}
async function call(method:string,payload:object):Promise<SocialJob>{return JSON.parse(await nativeAsync(method,JSON.stringify(payload),25_000)) as SocialJob;}
export async function startSocialExport(blob:Blob,theme:VideoTheme,duration:VideoLength,onToken:(s:string)=>void,signal:AbortSignal):Promise<string>{
  if(!canExportSocialVideo())throw new Error('MP4 export requires Android');
  if(blob.type!=='image/png'||blob.size<100||blob.size>12_000_000)throw new Error('Invalid visual atlas');
  let token='';
  try{
    const start=await call('socialVideoStart',{size:blob.size,theme,duration});
    if(!start.ok||!start.token)throw new Error(start.error||'Unable to start');token=start.token;onToken(token);
    const chunk=96*1024;
    for(let offset=0,index=0;offset<blob.size;offset+=chunk,index++){
      if(signal.aborted)throw new Error('cancelled');
      const part=blob.slice(offset,offset+chunk);const buffer=typeof part.arrayBuffer==='function'?await part.arrayBuffer():await new Promise<ArrayBuffer>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result as ArrayBuffer);reader.onerror=()=>reject(new Error('PNG read failed'));reader.readAsArrayBuffer(part);});const bytes=new Uint8Array(buffer);let bin='';for(let j=0;j<bytes.length;j+=8192)bin+=String.fromCharCode(...bytes.subarray(j,j+8192));
      const ack=await call('socialVideoChunk',{token,index,data:btoa(bin)});if(!ack.ok)throw new Error(ack.error||'Visual transfer failed');
    }
    if(signal.aborted)throw new Error('cancelled');
    const committed=await call('socialVideoCommit',{token});if(!committed.ok)throw new Error(committed.error||'Unable to encode');
    return token;
  }catch(e){if(token)void cancelSocialExport(token);throw e;}
}
export const socialVideoStatus=(token:string)=>call('socialVideoStatus',{token});
export const cancelSocialExport=(token:string)=>call('socialVideoCancel',{token}).catch(()=>({ok:false}));
export const shareSocialVideo=(token:string)=>call('socialVideoShare',{token});
