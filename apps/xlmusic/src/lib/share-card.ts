import { shareStoryPng, storyArtwork, toast, type ShareCardData } from './platform';

export type { ShareCardData };

/**
 * VINYL NOIR / LISTENING EDITIONS
 * A single 1080×1920 canvas is the source of truth for the preview AND shared PNG.
 * All artwork framing, type, ornaments and data are drawn locally. Native supplies
 * only cover images (to avoid CORS) and receives the finished PNG in bounded chunks.
 */
export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;
const W = STORY_WIDTH;
const H = STORY_HEIGHT;
const P = 86;
const CW = W - P * 2;
const FONT = '"Roboto", "Segoe UI", system-ui, -apple-system, sans-serif';
const INK = '#F6F5F1';
const SUB = '#C7C9D3';
const DIM = '#969DAC';
const BRAND = '#E8AD68';
type Locale = 'ru' | 'en';
type ThemeKey = NonNullable<ShareCardData['period']>;
interface Palette { accent: string; light: string; dark: string; glow: string; code: string; }

const PALETTES: Record<ThemeKey, Palette> = {
  day: { accent: '#E9B778', light: '#FBE4BA', dark: '#28201B', glow: '#A66536', code: '01 / DAY' },
  week: { accent: '#B7A9D7', light: '#ECE1F7', dark: '#25212F', glow: '#72558E', code: '02 / WEEK' },
  month: { accent: '#94C8BD', light: '#D6EFE6', dark: '#1D292A', glow: '#467B76', code: '03 / MONTH' },
  year: { accent: '#E5AD83', light: '#F9DDB3', dark: '#291E20', glow: '#A66A45', code: '04 / YEAR' },
  artists: { accent: '#C5ADDE', light: '#EBDCFA', dark: '#25202E', glow: '#775D93', code: '05 / TOP 3' },
  totals: { accent: '#E6BE84', light: '#FBE7C1', dark: '#2B241D', glow: '#92703E', code: '06 / RECAP' },
};

export function storyTheme(card: ShareCardData): ThemeKey {
  if (card.period && card.period in PALETTES) return card.period;
  if (card.kind === 'artists' || card.kind === 'totals') return card.kind;
  const label = card.label.toLowerCase();
  if (/недел|week/.test(label)) return 'week';
  if (/месяц|month/.test(label)) return 'month';
  if (/год|year/.test(label)) return 'year';
  return 'day';
}
function localeOf(card: ShareCardData): Locale { return card.locale === 'en' ? 'en' : 'ru'; }
const tr = (lang: Locale, ru: string, en: string) => lang === 'en' ? en : ru;
function integer(value: number | undefined): number {
  return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value!))) : 0;
}
function num(value: number | undefined, lang: Locale): string {
  return new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'en-US').format(integer(value));
}
function playsLabel(value: number, lang: Locale): string {
  if (lang === 'en') return value === 1 ? 'play' : 'plays';
  const last = value % 10, teen = value % 100 >= 11 && value % 100 <= 14;
  return !teen && last === 1 ? 'прослушивание' : !teen && last >= 2 && last <= 4 ? 'прослушивания' : 'прослушиваний';
}
export function humanSeconds(seconds: number, lang: Locale = 'ru'): string {
  const total = integer(seconds);
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  const h = tr(lang, 'ч', 'h'), m = tr(lang, 'мин', 'min'), s = tr(lang, 'с', 's');
  return hours ? `${num(hours, lang)} ${h} ${minutes} ${m}` : minutes ? `${minutes} ${m} ${rest} ${s}` : `${rest} ${s}`;
}
function tidy(text: string | undefined, fallback = ''): string {
  const value = (text || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(value || fallback).slice(0, 420).join('');
}
function hash(seed: string): number {
  let n = 0;
  for (const ch of seed) n = (n * 31 + (ch.codePointAt(0) || 0)) >>> 0;
  return n;
}
function rgba(hex: string, opacity: number): string {
  const color = parseInt(hex.slice(1), 16);
  return `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${opacity})`;
}
function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, edge = 'rgba(235,240,255,.12)') {
  rounded(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.stroke();
}
function font(ctx: CanvasRenderingContext2D, size: number, weight = 700, family = FONT) {
  ctx.font = `${weight} ${size}px ${family}`;
}
function ellipsize(ctx: CanvasRenderingContext2D, value: string, width: number): string {
  const text = tidy(value);
  if (ctx.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= width) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('') + '…';
}
function line(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, color: string | CanvasGradient, min = 22, weight = 700, align: CanvasTextAlign = 'left') {
  text = tidy(text);
  font(ctx, size, weight);
  while (size > min && ctx.measureText(text).width > width) font(ctx, --size, weight);
  ctx.textAlign = align; ctx.fillStyle = color;
  ctx.fillText(ellipsize(ctx, text, width), x, y);
  ctx.textAlign = 'left';
}
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, width = CW, size = 29) {
  line(ctx, text.toUpperCase(), x, y, width, size, color, 20, 700);
}

/** Word-aware layout, with bounded grapheme-safe character splitting for long names. */
export function wrapStoryText(ctx: CanvasRenderingContext2D, value: string, width: number, limit: number): string[] {
  const out: string[] = [];
  let current = '';
  const words = tidy(value).split(' ').filter(Boolean);
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= width) { current = candidate; continue; }
    if (current) out.push(current);
    current = '';
    if (ctx.measureText(word).width <= width) current = word;
    else {
      // Split only if a single word cannot fit. Surrogate pairs remain intact.
      for (const char of Array.from(word)) {
        if (current && ctx.measureText(current + char).width > width) { out.push(current); current = ''; }
        current += char;
      }
    }
  }
  if (current) out.push(current);
  if (out.length > limit) {
    const rows = out.slice(0, limit);
    rows[limit - 1] = ellipsize(ctx, rows[limit - 1] + ' ' + out.slice(limit).join(' '), width);
    return rows;
  }
  return out.length ? out : ['—'];
}
function heading(ctx: CanvasRenderingContext2D, value: string, x: number, top: number, width: number, maxSize: number, minSize: number, rows: number, color = INK): number {
  let size = maxSize, strings: string[] = [];
  // Measure the untruncated word layout before falling back to an ellipsis.
  for (;;) {
    font(ctx, size, 800);
    strings = wrapStoryText(ctx, value, width, rows + 1);
    if (strings.length <= rows || size <= minSize) break;
    size -= 2;
  }
  strings = wrapStoryText(ctx, value, width, rows);
  ctx.fillStyle = color;
  const lh = size * 1.10;
  strings.forEach((text, index) => ctx.fillText(text, x, top + size + lh * index));
  ctx.textAlign = 'left';
  return top + size + lh * (strings.length - 1);
}

function rule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, color = 'rgba(235,240,255,.13)') {
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.stroke();
}
function wave(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.strokeStyle = color;
  ctx.lineWidth = 4.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(0, 16); ctx.bezierCurveTo(6, 16, 5, 4, 12, 4);
  ctx.bezierCurveTo(18, 4, 17, 27, 24, 27); ctx.bezierCurveTo(30, 27, 29, 9, 36, 9);
  ctx.bezierCurveTo(42, 9, 40, 20, 48, 20); ctx.stroke(); ctx.restore();
}
function lightPool(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, opacity: number) {
  const g=ctx.createRadialGradient(x,y,0,x,y,radius);
  g.addColorStop(0,rgba(color,opacity));g.addColorStop(.48,rgba(color,opacity*.37));g.addColorStop(1,rgba(color,0));
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
}
function backdrop(ctx: CanvasRenderingContext2D, palette: Palette, seed: string) {
  // Cinematic, lightly smoked glass: diffuse warm key light and cool fill.
  ctx.fillStyle='#0B0B12';ctx.fillRect(0,0,W,H);
  ctx.save();rounded(ctx,5,5,W-10,H-10,94);ctx.clip();
  const base=ctx.createLinearGradient(0,0,W,H);
  base.addColorStop(0,'#15141D');base.addColorStop(.48,'#17131D');base.addColorStop(1,'#0D1019');
  ctx.fillStyle=base;ctx.fillRect(0,0,W,H);
  lightPool(ctx,805,325,675,palette.glow,.52);
  lightPool(ctx,270,1010,600,'#574263',.26);
  lightPool(ctx,175,1660,705,palette.glow,.36);
  lightPool(ctx,980,1160,530,'#2F3C5A',.23);
  const streak=ctx.createLinearGradient(0,0,W,0);
  streak.addColorStop(0,'rgba(255,255,255,.012)');streak.addColorStop(.5,'rgba(210,173,144,.026)');streak.addColorStop(1,'rgba(0,0,0,.10)');
  ctx.fillStyle=streak;ctx.fillRect(0,0,W,H);
  let r=hash(seed)||42;
  // Subtle randomized paper grain; no spectral or track data is synthesized.
  for(let i=0;i<19000;i++){
    r=(Math.imul(r,1664525)+1013904223)>>>0;const x=r/4294967296*W;
    r=(Math.imul(r,1664525)+1013904223)>>>0;const y=r/4294967296*H;
    ctx.fillStyle=i%3===0?'rgba(255,255,255,.033)':'rgba(0,0,0,.035)';
    ctx.fillRect(x,y,1.1,1.1);
  }
  ctx.restore();
  const edge=ctx.createLinearGradient(0,0,W,H);
  edge.addColorStop(0,'rgba(201,207,224,.27)');edge.addColorStop(.42,'rgba(210,180,151,.15)');edge.addColorStop(1,'rgba(158,170,206,.30)');
  ctx.strokeStyle=edge;ctx.lineWidth=3.5;rounded(ctx,6,6,W-12,H-12,94);ctx.stroke();
}
function glass(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number,palette:Palette,alpha=.13) {
  ctx.save();
  const g=ctx.createLinearGradient(x,y,x+w,y+h);
  g.addColorStop(0,rgba(palette.light,alpha));g.addColorStop(.46,'rgba(255,255,255,.055)');g.addColorStop(1,'rgba(123,134,160,.11)');
  ctx.shadowColor='rgba(0,0,0,.28)';ctx.shadowBlur=22;ctx.shadowOffsetY=8;
  rounded(ctx,x,y,w,h,r);ctx.fillStyle=g;ctx.fill();ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  const edge=ctx.createLinearGradient(x,y,x+w,y+h);
  edge.addColorStop(0,'rgba(255,249,234,.40)');edge.addColorStop(.5,'rgba(237,230,219,.16)');edge.addColorStop(1,'rgba(204,213,235,.24)');
  ctx.strokeStyle=edge;ctx.lineWidth=2.4;ctx.stroke();
  ctx.restore();
}
function pill(ctx:CanvasRenderingContext2D,text:string,x:number,y:number,w:number,h:number,palette:Palette) {
  glass(ctx,x,y,w,h,h/2,palette,.14);
  line(ctx,text,x+w/2,y+h*.66,w-26,29,palette.light,19,720,'center');
}
function header(ctx: CanvasRenderingContext2D, card: ShareCardData, palette: Palette) {
  const lang=localeOf(card), y=136;
  const brand=ctx.createLinearGradient(P,y,P+80,y+80);
  brand.addColorStop(0,'#FFF0CF');brand.addColorStop(.48,'#EEC18D');brand.addColorStop(1,BRAND);
  ctx.save();ctx.shadowBlur=30;ctx.shadowColor=rgba(palette.glow,.5);panel(ctx,P,y,80,80,24,brand,'#F5DBAE');ctx.restore();
  wave(ctx,P+15,y+24,1.04,'#302218');
  line(ctx,'XLMusic',P+101,y+46,330,51,palette.light,37,800);
  label(ctx,tr(lang,'Музыкальный дневник','Listening diary'),P+103,y+76,'#A8A2AC',350,20);
  pill(ctx,palette.code,W-P-222,y+4,222,67,palette);
  rule(ctx,P,250,CW,'rgba(239,217,184,.13)');
}
function footer(ctx: CanvasRenderingContext2D, card: ShareCardData, palette: Palette) {
  const lang=localeOf(card);
  rule(ctx,P,1690,CW,rgba(palette.accent,.24));
  wave(ctx,P,1721,.73,palette.accent);
  line(ctx,tr(lang,'Слушаю в XLMusic','Listening on XLMusic'),P+50,1750,570,31,INK,23,700);
  line(ctx,new Date().toLocaleDateString(lang==='en'?'en-GB':'ru-RU',{day:'numeric',month:'short',year:'numeric'}),W-P,1750,300,28,SUB,22,500,'right');
  label(ctx,tr(lang,'Моя музыка. Мои цифры.','My music. My numbers.'),P,1786,'#A8A2AC',CW,20);
}
function coverInitials(seed: string): string {
  const words=tidy(seed,'XL').split(' ').filter(Boolean);
  const letters=words.slice(0,2).map(w=>Array.from(w)[0]?.toUpperCase()||'').join('');
  return Array.from(letters || 'XL').slice(0,2).join('');
}
const images = new Map<string, Promise<HTMLImageElement | null>>();
function imageFrom(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img=new Image();
    img.crossOrigin='anonymous';
    let done=false;
    const finish=(result: HTMLImageElement | null)=>{if(done)return;done=true;window.clearTimeout(timer);resolve(result);};
    const timer=window.setTimeout(()=>finish(null),4500);
    img.onload=()=>finish(img.naturalWidth&&img.naturalHeight?img:null);
    img.onerror=()=>finish(null);
    img.src=url;
  });
}
function loadImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const cached=images.get(url);
  if(cached)return cached;
  const task=(async()=>{
    const native = url.startsWith('data:image/') ? null : await storyArtwork(url);
    return imageFrom(native || url);
  })().catch(()=>null);
  images.set(url,task);
  if(images.size>6) images.delete(images.keys().next().value!);
  void task.then(image=>{if(!image && images.get(url)===task) images.delete(url);});
  return task;
}
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, size: number, radius: number, seed: string, palette: Palette) {
  ctx.save();ctx.shadowColor='rgba(0,0,0,.65)';ctx.shadowBlur=35;ctx.shadowOffsetY=18;
  rounded(ctx,x,y,size,size,radius);ctx.fillStyle='#0B0D13';ctx.fill();ctx.restore();
  ctx.save();rounded(ctx,x,y,size,size,radius);ctx.clip();
  if (img) {
    const scale=Math.max(size/img.naturalWidth,size/img.naturalHeight);
    const iw=img.naturalWidth*scale, ih=img.naturalHeight*scale;
    ctx.drawImage(img,x+(size-iw)/2,y+(size-ih)/2,iw,ih);
  } else {
    const g=ctx.createLinearGradient(x,y,x+size,y+size);
    g.addColorStop(0,'#36373A');g.addColorStop(.48,'#202125');g.addColorStop(1,'#17191E');
    ctx.fillStyle=g;ctx.fillRect(x,y,size,size);
    const shine=ctx.createRadialGradient(x+size*.08,y+size*.04,0,x+size*.08,y+size*.04,size);
    shine.addColorStop(0,'rgba(210,214,221,.105)');shine.addColorStop(1,'transparent');
    ctx.fillStyle=shine;ctx.fillRect(x,y,size,size);
    // Embossed concentric grooves in the matte fallback sleeve.
    const cx=x+size*.5,cy=y+size*.5;
    for(let i=1;i<=17;i++){
      ctx.beginPath();ctx.arc(cx,cy,size*i/27,0,Math.PI*2);
      ctx.strokeStyle=i%3===0?'rgba(221,221,226,.16)':'rgba(219,219,226,.095)';ctx.lineWidth=Math.max(1,size/440);ctx.stroke();
    }
    const foil=ctx.createLinearGradient(0,y+size*.36,0,y+size*.65);
    foil.addColorStop(0,'#FCE9BF');foil.addColorStop(.52,palette.light);foil.addColorStop(1,palette.accent);
    ctx.textAlign='center';font(ctx,size*.255,850);ctx.fillStyle=foil;
    ctx.shadowColor='rgba(0,0,0,.6)';ctx.shadowBlur=size*.018;ctx.shadowOffsetY=size*.009;
    ctx.fillText(coverInitials(seed),cx,y+size*.58);ctx.textAlign='left';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  }
  ctx.restore();
  const edge=ctx.createLinearGradient(x,y,x+size,y+size);
  edge.addColorStop(0,'rgba(255,255,255,.40)');edge.addColorStop(.53,'rgba(255,255,255,.085)');edge.addColorStop(1,rgba(palette.light,.26));
  ctx.lineWidth=2.7;ctx.strokeStyle=edge;rounded(ctx,x,y,size,size,radius);ctx.stroke();
}
function vinyl(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, palette: Palette) {
  ctx.save();ctx.translate(cx,cy);
  // Dark pressed vinyl, with narrow reflected light instead of a brightly colored disc.
  ctx.shadowColor='rgba(0,0,0,.72)';ctx.shadowBlur=46;ctx.shadowOffsetY=22;
  ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fillStyle='#080A0E';ctx.fill();
  ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  const metal=typeof ctx.createConicGradient==='function'?ctx.createConicGradient(-.72,0,0):ctx.createLinearGradient(-radius,-radius,radius,radius);
  const stops:[number,string][]=[[0,'#141820'],[.055,'#454E5A'],[.11,'#1D232C'],[.19,'#080B10'],[.39,'#10141B'],[.51,'#39404B'],[.58,'#141921'],[.68,'#080A0E'],[.89,'#0F131A'],[1,'#141820']];
  stops.forEach(([p,c])=>metal.addColorStop(p,c));
  ctx.beginPath();ctx.arc(0,0,radius-3,0,Math.PI*2);ctx.fillStyle=metal;ctx.fill();
  ctx.strokeStyle='rgba(157,170,190,.22)';ctx.lineWidth=2;ctx.stroke();
  for(let i=0;i<116;i++){
    const rr=radius*(.27+.72*i/116);
    ctx.beginPath();ctx.arc(0,0,rr,0,Math.PI*2);
    ctx.strokeStyle=i%9===0?'rgba(170,183,203,.20)':i%3===0?'rgba(0,0,0,.26)':'rgba(180,199,222,.065)';
    ctx.lineWidth=i%9===0?1.6:1;ctx.stroke();
  }
  const label=ctx.createLinearGradient(-radius*.24,-radius*.22,radius*.24,radius*.22);
  label.addColorStop(0,'#765044');label.addColorStop(.35,palette.light);label.addColorStop(.6,palette.accent);label.addColorStop(1,'#473238');
  ctx.beginPath();ctx.arc(0,0,radius*.36,0,Math.PI*2);ctx.fillStyle=label;ctx.fill();
  ctx.strokeStyle=rgba(palette.light,.65);ctx.lineWidth=2.4;ctx.stroke();
  for(const fraction of [.31,.26]){ctx.beginPath();ctx.arc(0,0,radius*fraction,0,Math.PI*2);ctx.strokeStyle='rgba(32,20,18,.20)';ctx.lineWidth=1.4;ctx.stroke();}
  ctx.beginPath();ctx.arc(0,0,5,0,Math.PI*2);ctx.fillStyle='#101013';ctx.fill();ctx.restore();
}
export function storyDuration(ms: number|undefined): string {
  const total=Math.floor(integer(ms)/1000);
  if(total<=0)return '';
  const min=Math.floor(total/60);
  return `${min}:${String(total%60).padStart(2,'0')}`;
}
function soundOrnament(ctx:CanvasRenderingContext2D, y:number, seed:string, palette:Palette, lang:Locale, duration:string) {
  // Decorative equalizer art, NOT an analysis of or reconstruction of audio.
  const count=90, step=CW/count, pivot=39;
  let random=hash(seed)||17;
  for(let i=0;i<count;i++){
    random=(Math.imul(random,1664525)+1013904223)>>>0;
    const envelope=.36+.64*Math.abs(Math.sin(i*.19+.7)*Math.cos(i*.087));
    const h=10+envelope*(18+(random/4294967296)*56)+(i===pivot?18:0);
    const x=P+i*step;
    ctx.fillStyle=i<=pivot?rgba(palette.accent,.5+(i%3)*.12):'rgba(178,181,200,.25)';
    rounded(ctx,x,y-h/2,Math.max(2.5,step*.47),h,2.5);ctx.fill();
  }
  const x=P+pivot*step;
  ctx.save();ctx.shadowBlur=26;ctx.shadowColor=palette.accent;ctx.strokeStyle=rgba(palette.light,.65);ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y-57);ctx.lineTo(x,y+57);ctx.stroke();
  ctx.fillStyle=palette.light;ctx.beginPath();ctx.arc(x,y,11,0,Math.PI*2);ctx.fill();ctx.restore();
  line(ctx,duration?'0:00':tr(lang,'В моём ритме','In my rhythm'),P,y+75,270,25,DIM,20,500);
  if(duration){
    line(ctx,tr(lang,'ДЛИТЕЛЬНОСТЬ ТРЕКА','TRACK DURATION'),W/2,y+75,390,19,DIM,16,600,'center');
    line(ctx,duration,W-P,y+75,230,25,DIM,20,500,'right');
  }
}
function trackPoster(ctx: CanvasRenderingContext2D, card: ShareCardData, palette: Palette, image: HTMLImageElement | null) {
  const lang=localeOf(card);
  const title=tidy(card.title,tr(lang,'Без названия','Untitled')),artist=tidy(card.artist,tr(lang,'Неизвестный исполнитель','Unknown artist'));
  label(ctx,card.label,P,326,palette.accent,620,39);
  pill(ctx,tr(lang,'ЛИЧНЫЙ ТОП','PERSONAL TOP'),W-P-235,285,235,55,palette);
  // Layered sleeve and realistically pressed disc. The sleeve overlaps the label.
  vinyl(ctx,733,698,272,palette);
  cover(ctx,image,P+14,370,643,38,artist,palette);
  glass(ctx,W-P-173,879,173,114,46,palette,.19);
  line(ctx,'#01',W-P-86.5,934,145,44,palette.light,31,850,'center');
  line(ctx,'TOP TRACK',W-P-86.5,965,145,20,SUB,16,700,'center');

  label(ctx,tr(lang,'Мой трек','My track'),P,1081,palette.accent,CW,27);
  font(ctx,84,800);
  const titleSize=ctx.measureText(title).width<=CW?84:62;
  const bottom=heading(ctx,title,P,1096,CW,titleSize,44,2);
  const artistY=bottom+49;
  font(ctx,41,500);
  const artistLines=wrapStoryText(ctx,artist,CW,artistY<1240?2:1);
  let artistSize=41;
  if(artistLines.length===2&&artistY>1190)artistSize=34;
  artistLines.forEach((text,i)=>line(ctx,text,P,artistY+i*(artistSize+7),CW,artistSize,SUB,27,500));
  const artistBottom=artistY+(artistLines.length-1)*(artistSize+7);
  const waveY=Math.max(1360,artistBottom+65);
  // Actual duration is displayed when known; ornamental bars never encode the track.
  soundOrnament(ctx,Math.min(waveY,1372),title+'|'+artist,palette,lang,storyDuration(card.durationMs));
  const y=1476,h=173;
  glass(ctx,P,y,CW,h,30,palette,.14);
  const plays=integer(card.plays);
  const leftWidth=plays?535:CW-62;
  label(ctx,tr(lang,'Прослушано','Time listened'),P+33,y+53,'#B3ADB1',leftWidth,26);
  const foil=ctx.createLinearGradient(0,y+54,0,y+h);
  foil.addColorStop(0,INK);foil.addColorStop(1,palette.light);
  line(ctx,humanSeconds(card.seconds??0,lang),P+32,y+129,leftWidth,74,foil,37,840);
  if(plays){
    ctx.strokeStyle='rgba(241,233,219,.14)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(P+590,y+23);ctx.lineTo(P+590,y+h-23);ctx.stroke();
    line(ctx,num(plays,lang),W-P-33,y+87,260,68,INK,32,820,'right');
    line(ctx,card.playsScope==='lifetime'?tr(lang,'запусков всего','total plays'):playsLabel(plays,lang),W-P-33,y+132,265,25,SUB,18,600,'right');
  }
}

function rankRow(ctx:CanvasRenderingContext2D, item:NonNullable<ShareCardData['artists']>[number], index:number, image:HTMLImageElement|null, x:number, y:number, w:number, h:number, total:number, palette:Palette, lang:Locale, hero=false) {
  const artSize=hero?264:132, inset=hero?25:23;
  glass(ctx,x,y,w,h,hero?34:26,palette,hero?.16:.085);
  const rank=`0${index+1}`;
  cover(ctx,image,x+inset,y+(h-artSize)/2,artSize,hero?27:18,item.name,palette);
  const left=x+inset+artSize+(hero?35:26), available=w-(left-x)-29;
  label(ctx,rank+' / '+tr(lang,'Артист','Artist'),left,y+(hero?60:42),palette.accent,available,hero?26:22);
  const titleBottom=heading(ctx,tidy(item.name,'—'),left,y+(hero?78:52),available,hero?64:45,hero?40:32,hero?2:1);
  line(ctx,humanSeconds(item.seconds,lang),left,hero?Math.min(titleBottom+68,y+h-90):y+148,available,hero?50:38,palette.light,26,750);
  if(total>0){
    const fraction=Math.min(1,integer(item.seconds)/total), barWidth=available-3, by=y+h-(hero?55:23);
    panel(ctx,left,by,barWidth,hero?11:7,5,'rgba(255,255,255,.08)','transparent');
    if(fraction>0) panel(ctx,left,by,Math.max(4,barWidth*fraction),hero?11:7,5,palette.accent,'transparent');
  }
}
function artistsPoster(ctx:CanvasRenderingContext2D,card:ShareCardData,palette:Palette,covers:(HTMLImageElement|null)[]) {
  const lang=localeOf(card);
  label(ctx,tr(lang,'Те, кого я слушаю','Artists on repeat'),P,320,palette.accent,CW,29);
  heading(ctx,tr(lang,'Мой топ артистов','My top artists'),P,340,CW,98,70,2);
  const artists=(card.artists??[]).slice(0,3);
  const total=integer(card.seconds);
  if(artists[0])rankRow(ctx,artists[0],0,covers[0],P,505,CW,382,total,palette,lang,true);
  else {
    panel(ctx,P,505,CW,382,34,rgba(palette.accent,.08));
    line(ctx,tr(lang,'Пока нет прослушиваний','No listening data yet'),P+32,706,CW-64,52,INK,28);
  }
  artists.slice(1).forEach((item,i)=>rankRow(ctx,item,i+1,covers[i+1],P,917+i*226,CW,205,total,palette,lang));
  const y=1402;
  glass(ctx,P,y,CW,221,35,palette,.13);
  label(ctx,tr(lang,'Всего за период','Total listening'),P+30,y+56,palette.accent,CW-60,27);
  line(ctx,humanSeconds(total,lang),P+30,y+153,CW-60,111,palette.light,45,820);
}
function totalTile(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,labelText:string,value:string,palette:Palette) {
  glass(ctx,x,y,w,h,29,palette,.10);
  ctx.fillStyle=palette.accent;ctx.beginPath();ctx.arc(x+26,y+35,5,0,Math.PI*2);ctx.fill();
  label(ctx,labelText,x+43,y+44,palette.light,w-63,23);
  line(ctx,value,x+25,y+131,w-50,64,INK,32,800);
}
function totalsPoster(ctx:CanvasRenderingContext2D,card:ShareCardData,palette:Palette) {
  const lang=localeOf(card);
  label(ctx,tr(lang,'Личная статистика','Personal recap'),P,322,palette.accent,CW,29);
  heading(ctx,tr(lang,'Моя музыка. Мои итоги.','My music. My recap.'),P,341,CW,92,65,2);
  const boxY=575, boxH=406;
  glass(ctx,P,boxY,CW,boxH,39,palette,.19);
  // Decorative sound-spectrum silhouette, not a chart of measured listening.
  ctx.save(); rounded(ctx,P,boxY,CW,boxH,39);ctx.clip();
  const bars=[24,41,29,76,108,64,153,220,160,259,181,110,208,272,191,122,168,205,110,73,129,58,35,44,21];
  bars.forEach((v,i)=>{
    const x=P+25+i*35, h=v*.95;ctx.fillStyle=rgba(palette.accent,.06+(i%4)*.015);
    rounded(ctx,x,boxY+boxH-12-h,20,h,9);ctx.fill();
  });ctx.restore();
  label(ctx,tr(lang,'Всего прослушано','Total listening time'),P+33,boxY+73,palette.light,CW-66,31);
  const timeGradient=ctx.createLinearGradient(0,boxY+120,0,boxY+310);timeGradient.addColorStop(0,INK);timeGradient.addColorStop(1,palette.light);
  line(ctx,humanSeconds(card.seconds??0,lang),P+32,boxY+245,CW-64,155,timeGradient,46,850);
  line(ctx,tr(lang,'Реальное время звучания','Actual audio played'),P+33,boxY+320,CW-66,32,SUB,23,500);
  const tw=(CW-20)/2;
  totalTile(ctx,P,1020,tw,205,tr(lang,'Сегодня','Today'),humanSeconds(card.today??0,lang),palette);
  totalTile(ctx,P+tw+20,1020,tw,205,tr(lang,'За неделю','This week'),humanSeconds(card.week??0,lang),palette);
  totalTile(ctx,P,1245,tw,205,tr(lang,'За месяц','This month'),humanSeconds(card.month??0,lang),palette);
  totalTile(ctx,P+tw+20,1245,tw,205,tr(lang,'Треков','Tracks'),num(card.tracks,lang),palette);
  line(ctx,tr(lang,'Каждая секунда в ритме.','Every second in rhythm.'),P,1574,CW,46,palette.light,26,700);
}

export async function renderStoryCanvas(card: ShareCardData): Promise<HTMLCanvasElement> {
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('canvas unavailable');
  const palette=PALETTES[storyTheme(card)];
  backdrop(ctx,palette,card.kind+(card.title||card.label));
  header(ctx,card,palette);
  if(card.kind==='artists'){
    const covers=await Promise.all((card.artists??[]).slice(0,3).map(a=>loadImage(a.art)));
    artistsPoster(ctx,card,palette,covers);
  }else if(card.kind==='totals') totalsPoster(ctx,card,palette);
  else trackPoster(ctx,card,palette,await loadImage(card.art));
  footer(ctx,card,palette);
  return canvas;
}
export async function shareCardBlob(card:ShareCardData):Promise<Blob> {
  const canvas=await renderStoryCanvas(card);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG render failed')),'image/png'));
}
function download(blob:Blob,name:string) {
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;
  document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),4000);
}
export type ShareOutcome={ok:boolean;mode:'native'|'web';error?:string};
export async function shareCard(card:ShareCardData, prepared?:Blob):Promise<ShareOutcome> {
  try{
    const blob=prepared??await shareCardBlob(card);
    const native=await shareStoryPng(blob,card);
    if(native.ok||native.error!=='native-only'){
      if(!native.ok)toast(tr(localeOf(card),'Не получилось поделиться карточкой','Could not share the card'));
      return {ok:native.ok,mode:'native',error:native.error};
    }
    const slug=(card.title||card.label||'xlmusic').toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'-').slice(0,48);
    download(blob,`xlmusic-${storyTheme(card)}-${slug}.png`);
    return {ok:true,mode:'web'};
  }catch(error){
    toast(tr(localeOf(card),'Карточка не собралась','Could not build the card'));
    return {ok:false,mode:'web',error:error instanceof Error?error.message:'render'};
  }
}
