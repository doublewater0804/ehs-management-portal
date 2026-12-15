/* R0.4: high-resolution glyph matching + selective OCR. Local browser processing. */
(() => {
'use strict';
const PDF_LIB='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs';
const PDF_WORKER='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';
const OCR_LIB='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const UNKNOWN='【待辨識】';
const dash=s=>/^[-－—–−﹣]+$/.test(s);
const norm=s=>String(s??'').normalize('NFKC').trim();
const compact=s=>norm(s).replace(/\s+/g,'');
const groups=(scores,min)=>{let a=[];for(let i=0;i<scores.length;){if(scores[i]<min){i++;continue;}let l=i,m=i;while(i<scores.length&&scores[i]>=min){if(scores[i]>scores[m])m=i;i++;}a.push({l,r:i-1,c:Math.round((l+i-1)/2)});}return a;};
function grid(canvas){
  const {width:w,height:h}=canvas, d=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data;
  const ink=(x,y)=>{const i=(y*w+x)*4;return (d[i]+d[i+1]+d[i+2])/3<205;};
  const horizontal=new Float32Array(h); let best=0,bestY=0;
  for(let y=0;y<h;y++){let n=0;for(let x=0;x<w;x+=2)if(ink(x,y))n++;horizontal[y]=n;if(n>best){best=n;bestY=y;}}
  if(best<w*.25)throw Error('找不到橫跨頁面的表格框線（請使用原表同格式、清晰且未歪斜的 PDF）');
  let l=w,r=0;for(let x=0;x<w;x++)if(ink(x,bestY)){l=Math.min(l,x);r=Math.max(r,x);}
  if(r-l<w*.5)throw Error('表格寬度辨識失敗');
  const hs=new Float32Array(h);for(let y=0;y<h;y++){let n=0;for(let x=Math.round(l+(r-l)*.40);x<=r;x+=2)if(ink(x,y))n++;hs[y]=n/((r-l)*.6/2);}
  const hy=groups(hs,.74).filter(g=>g.r-g.l<Math.max(10,w*.009));
  // Choose longest consecutive cluster of horizontal rules with realistic row distances.
  let runs=[],run=[];for(const a of hy){if(run.length&&a.c-run.at(-1).c>h*.10){runs.push(run);run=[];}run.push(a);}if(run.length)runs.push(run);run=runs.sort((a,b)=>b.length-a.length)[0]||[];
  if(run.length<3)throw Error('未辨識到完整表頭及資料列');
  let top=run[0].c,bottom=run.at(-1).c;const vs=new Float32Array(w);
  for(let x=Math.max(0,l-6);x<=Math.min(w-1,r+6);x++){let n=0;for(let y=top;y<=bottom;y+=2)if(ink(x,y))n++;vs[x]=n/((bottom-top)/2);}
  let xs=groups(vs,.60).filter(g=>g.r-g.l<Math.max(10,w*.009));
  if(xs.length!==20)throw Error(`偵測到 ${xs.length-1} 欄，需為原表 19 欄；請確認清晰度及格式`);
  // First horizontal rule is top of header, second is full-width bottom of header.
  const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
  const steps=run.slice(1).map((a,i)=>a.c-run[i].c);const step=median([...steps]);
  if(steps[0]<step*1.3&&run.length>4)throw Error('無法辨認兩層表頭，請使用含完整表頭之原表格式');
  const ys=run.slice(1);if(ys.length<2)throw Error('表格沒有資料列');
  if(ys.slice(1).some((a,i)=>a.c-ys[i].c>step*2.5||a.c-ys[i].c<step*.4))throw Error('列高異常，可能漏辨識橫線；停止自動判讀');
  let cells=[], rowCount=ys.length-1;
  function hasBorder(j,k){let a=xs[j].r+3,b=xs[j+1].l-3;const line=ys[k];for(let y=line.l-1;y<=line.r+1;y++){let n=0;for(let x=a;x<=b;x++)if(ink(x,y))n++;if(n/Math.max(1,b-a+1)>.85)return true;}return false;}
  for(let j=0;j<19;j++){let i=0;while(i<rowCount){let end=i+1;if(j<4)while(end<rowCount&&!hasBorder(j,end))end++;
    const x0=xs[j].r+2,x1=xs[j+1].l-1,y0=ys[i].r+2,y1=ys[end].l-1;
    let a=x1,b=y1,c=x0,e=y0,num=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(ink(x,y)){a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);e=Math.max(e,y);num++;}
    const box=num?{x:a,y:b,w:c-a+1,h:e-b+1}:null;
    const isDash=j>=6&&box&&box.h<=Math.max(4,step*.17)&&box.w>=box.h*1.6&&box.w<step*.8;
    cells.push({i,end,j,x0,x1,y0,y1,box,isDash,blank:!box||num<4,text:'',score:null});i=end;
  }}
  return {w,h,top,bottom,xs,ys,step,rowCount,cells,l:xs[0].c,r:xs.at(-1).c};
}
function canvasOf(w,h){let c=document.createElement('canvas');c.width=Math.ceil(w);c.height=Math.ceil(h);c.getContext('2d').fillStyle='#fff';c.getContext('2d').fillRect(0,0,c.width,c.height);return c;}
// Repack cells with generous whitespace; merged labels are OCR'd once, then propagated by actual line geometry.
function mosaic(canvas,g){
 // One cell per OCR line. This prevents adjacent columns from joining into one word.
 // Separate dates from Chinese names; use the same unmodified raster crop for each.
 const groups=[g.cells.filter(c=>c.j<6&&!c.blank&&!c.isDash),g.cells.filter(c=>c.j>=6&&!c.blank&&!c.isDash)];
 const parts=groups.map((cells,k)=>{const width=k?300:600,rh=64,cv=canvasOf(width,Math.max(64,cells.length*rh+20)),ctx=cv.getContext('2d');
  cells.forEach((c,i)=>{const b=c.box,s=Math.min(2.2,(width-40)/b.w,(rh-18)/b.h),dw=b.w*s,dh=b.h*s,y=10+i*rh;ctx.drawImage(canvas,b.x,b.y,b.w,b.h,20,y+(rh-dh)/2,dw,dh);c.target={x0:0,x1:width,y0:y,y1:y+rh,part:k};});return {canvas:cv,part:k};});
 const titleY=Math.max(0,g.top-Math.round(g.step*3)),titleH=g.top-titleY-3;
 // Trim white lower margin, keep title and notes at original resolution.
 const src=canvas.getContext('2d').getImageData(0,0,g.w,g.h).data;let last=g.bottom+2;
 for(let y=g.bottom+2;y<g.h;y++){let n=0;for(let x=0;x<g.w;x+=3){let q=(y*g.w+x)*4;if((src[q]+src[q+1]+src[q+2])/3<170)n++;}if(n>4)last=y;}
 const footerSrcY=g.bottom+3,footerH=Math.max(1,last-footerSrcY+12),footerY=titleH+35;
 const extra=canvasOf(g.w,footerY+footerH+12),ctx=extra.getContext('2d');if(titleH>0)ctx.drawImage(canvas,0,titleY,g.w,titleH,0,0,g.w,titleH);if(footerH>0)ctx.drawImage(canvas,0,footerSrcY,g.w,Math.min(footerH,g.h-footerSrcY),0,footerY,g.w,Math.min(footerH,g.h-footerSrcY));
 return {parts,extra,headH:titleH,footerY};
}
function joinWords(words,sep=''){return words.sort((a,b)=>a.x-b.x||a.y-b.y).map(w=>w.text).join(sep);}
function cellValues(g,words,mapped=false){
 const rows=Array.from({length:g.rowCount},()=>Array(19).fill(''));const warnings=Array.from({length:g.rowCount},()=>[]);
 for(const c of g.cells){let b=mapped?c.target:c;let ws=b?words.filter(w=>(!mapped||w.part===b.part)&&w.x>=b.x0&&w.x<b.x1&&w.y>=b.y0&&w.y<b.y1):[];let t=compact(joinWords(ws));
   if(c.isDash)t='－';else if(!t&&!c.blank)t=UNKNOWN;else if(dash(t))t='－';
   const low=ws.some(w=>w.confidence!==undefined&&w.confidence<65);
   for(let i=c.i;i<c.end;i++){rows[i][c.j]=t;if(t===UNKNOWN||low)warnings[i].push(HEAD[c.j]+(t===UNKNOWN?'：待辨識':'：辨識信心偏低'));}
 }
 return {rows,warnings};
}
function wordLines(words){let lines=[];for(const w of [...words].sort((a,b)=>a.y-b.y||a.x-b.x)){let last=lines.at(-1);if(!last||Math.abs(last.y-w.y)>Math.max(8,(w.h||16)*.55)){last={y:w.y,words:[]};lines.push(last);}last.words.push(w);}return lines.map(l=>l.words.sort((a,b)=>a.x-b.x).map(w=>w.text).join('')).join('\n');}
function pageResult(g,words,{mapped=false,headH,footerY}={}){const data=cellValues(g,words,mapped);const title=wordLines(words.filter(w=>(!mapped||w.part===2)&&w.y<(mapped?headH:g.top)));let notes=wordLines(words.filter(w=>(!mapped||w.part===2)&&w.y>(mapped?footerY:g.bottom)));return {...data,title,notes};}
let ocrPromise=null;
function getOCR(){if(window.Tesseract)return Promise.resolve(window.Tesseract);if(!ocrPromise)ocrPromise=new Promise((res,rej)=>{const s=document.createElement('script');s.src=OCR_LIB;s.onload=()=>window.Tesseract?res(window.Tesseract):rej(Error('OCR 元件無法啟動'));s.onerror=()=>rej(Error('OCR 元件下載失敗，請檢查網路及 CDN 存取權限'));document.head.append(s);}).catch(e=>{ocrPromise=null;throw e;});return ocrPromise;}
// R0.4: source-specific visual glyph prototypes, not source row-order lookup.
// Each candidate must be recognized from the uploaded cell's pixels.
const glyphs=window.TURNAROUND_GLYPHS||{names:{},digits:[]};
for(const a of [...Object.values(glyphs.names),glyphs.digits])for(const p of a)p[2]=Uint8Array.from(atob(p[2]),c=>c.charCodeAt(0));
for(const a of Object.values(glyphs.lines||{}))for(const p of a)p[3]=Uint8Array.from(atob(p[3]),c=>c.charCodeAt(0));
function grayCrop(cv,b){const d=cv.getContext('2d',{willReadFrequently:true}).getImageData(b.x,b.y,b.w,b.h).data,a=new Uint8Array(b.w*b.h);for(let i=0;i<a.length;i++)a[i]=Math.round((d[i*4]+d[i*4+1]+d[i*4+2])/3);return {a,w:b.w,h:b.h};}
function trimGray(src){let {a,w,h}=src,x0=w,y0=h,x1=-1,y1=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(a[y*w+x]<205){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}if(x1<0)return null;let ww=x1-x0+1,hh=y1-y0+1,b=new Uint8Array(ww*hh);for(let y=0;y<hh;y++)b.set(a.subarray((y+y0)*w+x0,(y+y0)*w+x0+ww),y*ww);return {a:b,w:ww,h:hh};}
function shape(src,W,H){const t=trimGray(src);if(!t)return null;const {a,w,h}=t,p=new Uint8Array(W*H);for(let y=0;y<H;y++){const y0=Math.floor(y*h/H),y1=Math.max(y0+1,Math.ceil((y+1)*h/H));for(let x=0;x<W;x++){const x0=Math.floor(x*w/W),x1=Math.max(x0+1,Math.ceil((x+1)*w/W));let s=0;for(let yy=y0;yy<y1;yy++)for(let xx=x0;xx<x1;xx++)s+=255-a[yy*w+xx];p[y*W+x]=Math.round(s/((y1-y0)*(x1-x0)));}}return [w/h,p];}
function closest(f,templates){if(!f)return null;const scores=new Map();for(const [t,ratio,p] of templates){let s=0;for(let i=0;i<p.length;i++)s+=Math.abs(f[1][i]-p[i]);s=s/(p.length*255)+.16*Math.abs(Math.log(f[0]/ratio));scores.set(t,Math.min(scores.get(t)??Infinity,s));}const q=[...scores].sort((a,b)=>a[1]-b[1]);return q.length?{text:q[0][0],distance:q[0][1],margin:(q[1]?.[1]??1)-q[0][1]}:null;}
function splitGlyphs(src){const {a,w,h}=src,columns=new Uint8Array(w);for(let x=0;x<w;x++)for(let y=0;y<h;y++)if(a[y*w+x]<180){columns[x]=1;break;}return groups(columns,1).map(g=>{const ww=g.r-g.l+1,b=new Uint8Array(ww*h);for(let y=0;y<h;y++)b.set(a.subarray(y*w+g.l,y*w+g.r+1),y*ww);return {a:b,w:ww,h};});}
function glyphCell(cv,c){if(c.blank)return {text:'',method:'空白'};if(c.isDash)return {text:'－',method:'符號'};const src=grayCrop(cv,c.box);
 if(c.j<6){const q=closest(shape(src,64,24),glyphs.names[String(c.j)]||[]);if(q&&q.distance<=.105&&q.margin>=.022)return {...q,method:'字形樣本'};return {text:UNKNOWN,method:'待OCR',candidate:q?.text,distance:q?.distance,margin:q?.margin};}
 const chars=splitGlyphs(src);if(chars.length<3||chars.length>12)return {text:UNKNOWN,method:'待OCR'};const hits=chars.map(b=>closest(shape(b,16,24),glyphs.digits));if(hits.some(x=>!x))return {text:UNKNOWN,method:'待OCR'};const text=hits.map(x=>x.text).join(''),distance=Math.max(...hits.map(x=>x.distance)),margin=Math.min(...hits.map(x=>x.margin));let validDate=false;try{validDate=!!parseDate(text,'2027').date;}catch{}if(validDate&&distance<=.15&&margin>=.018)return {text,distance,margin,method:'日期字形'};return {text:UNKNOWN,method:'待OCR',candidate:text,distance,margin};
}
function fromRecognized(g){const rows=Array.from({length:g.rowCount},()=>Array(19).fill('')),warnings=Array.from({length:g.rowCount},()=>[]),meta=Array.from({length:g.rowCount},()=>Array(19).fill(null));for(const c of g.cells)for(let i=c.i;i<c.end;i++){rows[i][c.j]=c.result.text;meta[i][c.j]={method:c.result.method,score:c.result.score??null,candidate:c.result.candidate||'',box:[c.x0/g.w,c.y0/g.h,c.x1/g.w,c.y1/g.h]};if(c.result.warning)warnings[i].push(HEAD[c.j]+'：'+c.result.warning);if(c.result.text===UNKNOWN)warnings[i].push(HEAD[c.j]+'：待辨識');}return {rows,warnings,meta};}
function cropForOCR(cv,c,second=false){const b=c.box,src=grayCrop(cv,b),s=Math.min(4,Math.max(1,56/b.h)),dw=Math.round(b.w*s),dh=Math.round(b.h*s),out=canvasOf(dw+36,dh+28),ctx=out.getContext('2d');const p=canvasOf(b.w,b.h),pc=p.getContext('2d'),id=pc.createImageData(b.w,b.h);for(let i=0;i<src.a.length;i++){let v=src.a[i];if(second)v=v<170?0:255;else v=v<220?Math.max(0,Math.min(255,(v-35)*1.3)):255;id.data.set([v,v,v,255],i*4);}pc.putImageData(id,0,0);ctx.imageSmoothingEnabled=!second;ctx.drawImage(p,18,14,dw,dh);p.width=1;return out;}
function editDistance(a,b){const d=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=d[0];d[0]=i;for(let j=1;j<=b.length;j++){let old=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}return d[b.length];}
function dictionaryHint(t,j){if(j>=6||!t||t===UNKNOWN)return '';const list=[...new Set((state.master[j]||[]).map(x=>compact(x.name)).concat(Object.values(state.years).flatMap(y=>y.rows.map(r=>compact(r.fields[j])))))].filter(Boolean);if(list.includes(t))return '';const ranked=list.map(x=>[x,editDistance(t,x)]).sort((a,b)=>a[1]-b[1]);return ranked[0]?.[1]===1&&ranked[1]?.[1]!==1?ranked[0][0]:'';}
async function fallbackCells(cv,g,ensureWorker,report,cancelled){const pending=g.cells.filter(c=>c.result.text===UNKNOWN);if(!pending.length)return;let worker;try{worker=await ensureWorker();}catch(e){for(const c of pending)c.result.warning='OCR 元件載入失敗，請對照原圖修正';return;}
 for(let k=0;k<pending.length;k++){if(cancelled())throw Error('已取消');const c=pending[k];report(`低信心欄位二次辨識 ${k+1}/${pending.length}`);const attempts=[];for(let pass=0;pass<2;pass++){if(cancelled())throw Error('已取消');const img=cropForOCR(cv,c,!!pass);try{await worker.setParameters({tessedit_pageseg_mode:c.j>=6?'7':c.j===0?'6':'7',tessedit_char_whitelist:c.j>=6?'0123456789/()-－（）':''});const {data}=await worker.recognize(img);let t=compact(data.text);if(dash(t))t='－';let valid=!!t;if(c.j>=6){try{valid=!!parseDate(t,'2027').date;}catch{valid=false;}}if(valid)attempts.push({text:t,score:data.confidence??0});}catch(e){if(cancelled())throw e;}finally{img.width=1;}}
 const a=attempts.sort((x,y)=>y.score-x.score)[0];if(a){const hint=dictionaryHint(a.text,c.j);c.result={...a,method:'欄位OCR',candidate:hint||c.result.candidate||'',warning:'OCR 結果需核對'+(attempts.length===2&&attempts[0].text!==attempts[1].text?'（兩次辨識不一致）':'')+(hint?'；字典候選：'+hint:'')};}else c.result.warning='無法可靠辨識，請對照原圖';
 }
}
// A known note line is accepted only by strict whole-line AND local-patch comparison.
// A changed character must not be silently replaced with the old reference text.
function textLines(cv,g,kind){const y0=kind==='title'?0:g.bottom+8,y1=kind==='title'?g.top-8:g.h;if(y1<=y0)return [];const src=grayCrop(cv,{x:g.l,y:y0,w:g.r-g.l+1,h:y1-y0}),hits=new Uint32Array(src.h);for(let y=0;y<src.h;y++)for(let x=0;x<src.w;x++)if(src.a[y*src.w+x]<180)hits[y]++;return groups(hits,3).map(b=>{const a=src.a.slice(b.l*src.w,(b.r+1)*src.w);return {a,w:src.w,h:b.r-b.l+1};}).filter(b=>b.h>4);}
function lineMatch(src,kind){let best=null;for(const [text,W,ratio,p] of glyphs.lines?.[kind]||[]){const f=shape(src,W,24);if(!f||Math.abs(Math.log(f[0]/ratio))>.018)continue;let sum=0,worst=0;for(let x=0;x<W;x+=12){let s=0,n=0;for(let y=0;y<24;y++)for(let xx=x;xx<Math.min(W,x+12);xx++){s+=Math.abs(f[1][y*W+xx]-p[y*W+xx]);n++;}sum+=s;worst=Math.max(worst,s/(n*255));}const mean=sum/(p.length*255);if(mean<=.035&&worst<=.105&&(!best||mean<best.mean))best={text,mean};}return best?.text||'';}
function lineCanvas(src){const t=trimGray(src);if(!t)return canvasOf(10,10);const p=canvasOf(t.w+24,t.h+24),ctx=p.getContext('2d'),id=ctx.createImageData(t.w,t.h);for(let i=0;i<t.a.length;i++){const v=t.a[i];id.data[i*4]=id.data[i*4+1]=id.data[i*4+2]=v;id.data[i*4+3]=255;}ctx.putImageData(id,12,12);return p;}
async function readTitleNotes(cv,g,ensureWorker,report,cancelled){let result={title:'',notes:''};for(const kind of ['title','notes']){const out=[],lines=textLines(cv,g,kind);for(let i=0;i<lines.length;i++){if(cancelled())throw Error('已取消');const src=lines[i],known=lineMatch(src,kind);if(known){out.push(known);continue;}let text='';try{report(`${kind==='title'?'年度標題':'年度備註'}第 ${i+1}/${lines.length} 行 OCR…`);const worker=await ensureWorker();await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});const img=lineCanvas(src);try{const {data}=await worker.recognize(img);text=data.text.trim();}finally{img.width=1;}}catch(e){if(cancelled())throw e;}out.push(text||UNKNOWN);}result[kind]=out.join('\n');}return result;}
async function readPDF(file,report,cancelled){
 if(file.size>35*1024*1024)throw Error('PDF 超過 35 MB，請分割後匯入');
 report('載入 PDF 解析元件…');const pdfjs=await import(PDF_LIB);pdfjs.GlobalWorkerOptions.workerSrc=PDF_WORKER;
 const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,cMapUrl:'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/',cMapPacked:true,standardFontDataUrl:'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/standard_fonts/'}).promise;
 let worker=null,workerError=null,pages=[];const ensureWorker=async()=>{if(worker)return worker;if(workerError)throw workerError;try{report('載入繁中 OCR 模型（只用於未辨識欄位及備註）…');const lib=await getOCR();worker=await lib.createWorker('chi_tra+eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',langPath:'https://tessdata.projectnaptha.com/4.0.0_best'});return worker;}catch(e){workerError=e;throw e;}};
 try{if(doc.numPages>30)throw Error('一次最多處理 30 頁，請分割檔案');for(let n=1;n<=doc.numPages;n++){
 if(cancelled())throw Error('已取消');report(`第 ${n}/${doc.numPages} 頁：高解析度定位表格…`);const page=await doc.getPage(n),v0=page.getViewport({scale:1});const mobileCanvas=/iPad|iPhone|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);const scale=Math.min(600/72,(mobileCanvas?4200:7200)/Math.max(v0.width,v0.height),Math.sqrt((mobileCanvas?12000000:38000000)/(v0.width*v0.height)));const v=page.getViewport({scale}),cv=canvasOf(v.width,v.height);await page.render({canvasContext:cv.getContext('2d'),viewport:v}).promise;
 const g=grid(cv),text=await page.getTextContent(),words=[];
 for(const t of text.items){if(!t.str?.trim())continue;let p=pdfjs.Util.transform(v.transform,t.transform),h=Math.hypot(p[2],p[3]),w=t.width*v.scale;words.push({text:t.str,x:p[4]+w/2,y:p[5]-h*.45,h});}
 const useful=words.filter(w=>w.y>g.ys[0].c&&w.y<g.bottom&&w.x>g.l&&w.x<g.r).length;
 let result,mode;const textResult=useful>=Math.max(4,g.rowCount*2)?pageResult(g,words):null;
 if(textResult&&!textResult.rows.flat().includes(UNKNOWN)){result=textResult;mode='文字層';result.meta=Array.from({length:g.rowCount},()=>Array(19));for(const c of g.cells)for(let i=c.i;i<c.end;i++)result.meta[i][c.j]={method:'文字層',box:[c.x0/g.w,c.y0/g.h,c.x1/g.w,c.y1/g.h]};}
 else {let vector=false;try{const op=await page.getOperatorList();const ops=pdfjs.OPS;const paths=op.fnArray.filter(x=>x===ops.constructPath).length,images=op.fnArray.filter(x=>[ops.paintImageXObject,ops.paintInlineImageXObject,ops.paintImageMaskXObject].includes(x)).length;vector=paths>100&&!images;}catch{}mode=vector?'向量渲染＋字形辨識':'高解析字形＋OCR';report(`第 ${n} 頁：${g.rowCount} 筆，逐格字形比對…`);for(const c of g.cells)c.result=glyphCell(cv,c);await fallbackCells(cv,g,ensureWorker,report,cancelled);const extra=await readTitleNotes(cv,g,ensureWorker,report,cancelled);result={...fromRecognized(g),...extra};}
 const thumb=canvasOf(Math.min(4200,cv.width),cv.height*Math.min(4200,cv.width)/cv.width);thumb.getContext('2d').drawImage(cv,0,0,thumb.width,thumb.height);pages.push({...result,mode,page:n,image:thumb.toDataURL('image/png')});thumb.width=1;cv.width=1;page.cleanup();}
 return pages;
 }finally{if(worker)await worker.terminate();await doc.destroy();}
}
function parseDate(s,y){let t=compact(s);if(!t)return {kind:'blank'};if(dash(t))return {kind:'dash'};if(t===UNKNOWN)throw Error('待辨識');let p=t.startsWith('(')&&t.endsWith(')');if(/[()]/.test(t)&&!p)throw Error('括號不完整');if(p)t=t.slice(1,-1);let explicit=/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(t),m=t.match(/^(?:(\d{4})[-/])?(\d{1,2})[-/](\d{1,2})$/);if(!m)throw Error('日期格式錯誤');let date=`${m[1]||y}-${pad(m[2])}-${pad(m[3])}`;if(!valid(date)||!date)throw Error('日期不存在');return {kind:p?'p':'a',date,explicit};}
const key=f=>JSON.stringify(f.slice(0,5).map(compact));
function evaluate(cells,y,existing){
 let fields=cells.slice(0,6).map(compact);let errors=[];
 for(let j=0;j<6;j++)if(fields[j]===UNKNOWN||(!fields[j]&&j!==1)||/[【】“”#<>]/.test(fields[j]))errors.push(HEAD[j]+' 未確認');
 let matches=existing.filter(r=>key(r.fields)===key(fields));if(matches.length>1)errors.push('既有案件識別條件重複，請先修正既有資料');let old=matches.length===1?matches[0]:null;if(old)fields=fields.map((f,j)=>compact(old.fields[j])===f?old.fields[j]:f);
 let parsed=cells.slice(6).map((v,j)=>{try{return parseDate(v,y)}catch(e){errors.push(HEAD[j+6]+'：'+e.message);return {kind:'invalid'};}});
 // For dates spanning New Year or crossing out of the source year, force explicit calendar years.
 const start=parsed[0],end=parsed[1];if(start?.date&&end?.date){if(start.date>end.date)errors.push('停俥起訖逆序，跨年度請輸入完整 YYYY/MM/DD');if((start.date.slice(0,4)!==end.date.slice(0,4))&&(!start.explicit||!end.explicit))errors.push('跨年度起訖均需明確輸入年份');}
 if(start?.date&&end?.date){for(let j=2;j<13;j++){const p=parsed[j];if(!p?.date||p.explicit)continue;const distance=Math.min(Math.abs(new Date(p.date)-new Date(start.date)),Math.abs(new Date(p.date)-new Date(end.date)))/86400000;if(distance>180)errors.push(HEAD[j+6]+' 可能跨年，請輸入完整年份');}}
 const dates=parsed.map((p,j)=>{let d=old?clone(old.dates[j]):emptyDate();if(p.kind==='invalid')return d;if(p.kind==='blank'||p.kind==='dash'){if(!old){d.sourceMark=p.kind==='dash'?'－':'';}return d;}if(p.kind==='p'&&d.a){ // preserve actual when updating a plan
  if(d.p!==p.date){d.p=p.date;d.manual=true;}return d;
 }if(d[p.kind]===p.date&&!d.raw)return d;d[p.kind]=p.date;d.app='yes';d.manual=true;d.raw='';delete d.sourceMark;return d;});
 for(const k of ['p','a'])if(dates[0][k]&&dates[1][k]&&dates[0][k]>dates[1][k])errors.push('合併後'+(k==='p'?'預計':'實際')+'停俥起訖逆序');
 const r=old?{...clone(old),fields,dates}:{id:uid(),fields,dates,memo:'',history:[]};const diffs=[];
 if(old){fields.forEach((v,j)=>{if(v!==old.fields[j])diffs.push([HEAD[j],old.fields[j],v]);});dates.forEach((v,j)=>{let d=old.dates[j];for(const k of ['p','a'])if(v[k]!==d[k])diffs.push([HEAD[j+6]+(k==='p'?'（預計）':'（實際）'),d[k]||d.raw||'－',v[k]||'－']);});}else {fields.forEach((v,j)=>diffs.push([HEAD[j],'－',v]));dates.forEach((v,j)=>{if(v.p||v.a)diffs.push([HEAD[j+6],'－',v.p?'('+v.p+')':v.a]);});}
 return {r,old,errors,diffs,kind:errors.length?'異常':old?diffs.length?'修改':'未異動':'新增'};
}
let session=0;
function startPreview(file,pages,d,token){
 const snapshot=state;const titleYears=[...new Set(pages.flatMap(p=>[...p.title.matchAll(/(20\d{2})\s*年/g)].map(m=>m[1])))];
 const detected=titleYears.length===1?titleYears[0]:'';
 const records=pages.flatMap(p=>p.rows.map((cells,i)=>({cells:[...cells],source:[...cells],page:p.page,row:i+1,warnings:p.warnings[i],mode:p.mode,meta:p.meta?.[i]||[],selected:false,result:null})));
 const newNotes=pages.map(p=>p.notes.trim()).filter((s,i,a)=>s&&a.indexOf(s)===i).join('\n');
 let target=detected||year, yearConfirmed=false;
 d.style.width='95vw';d.style.maxWidth='1600px';
 d.innerHTML=`<div class="tools"><h3>PDF 匯入預覽｜${esc(file.name)}</h3><span class="spacer"></span><button data-close>取消匯入</button></div>
 <div class="notice">辨識結果不是正式資料。字形樣本僅輔助辨識，不代表正式值；請逐列對照原 PDF，特別注意 OCR 日期括號、公司及單元名稱、跨年度年份。空白或「－」不會清除既有日期。新增案件請逐筆確認，避免 OCR 廠名錯誤造成重複。<br>讀取 ${pages.length} 頁、${records.length} 筆；${pages.map(p=>`第${p.page}頁 ${p.mode}`).join('；')}。${detected?'辨識年度：'+detected:'未能唯一辨識年度，須人工指定。'}</div>
 <div class="tools"><label>匯入年度（可建立新年度） <input id="pdfYear" type="number" min="2000" max="2099" value="${esc(target)}"></label><label style="display:inline-flex;flex-direction:row;align-items:center"><input id="pdfYearConfirm" type="checkbox"> 已核對年度及原表格式</label><span id="pdfYearState"></span></div>
 <details><summary>原始 PDF 頁面（點開核對）</summary><div id="pdfSources">${pages.map(p=>`<details><summary>第 ${p.page} 頁｜${p.mode}｜${esc(p.title)}</summary><img alt="第 ${p.page} 頁原始 PDF" src="${p.image}" style="width:100%;height:auto"></details>`).join('')}</div></details>
 <div class="tools"><label>識別欄位參考年度 <select id="pdfRefYear">${Object.keys(snapshot.years).sort().map(y=>`<option value="${esc(y)}" ${y===(snapshot.years[target]?target:year)?'selected':''}>${esc(y)}</option>`).join('')}</select></label><small>可逐筆選擇既有案件輔助校正；不依整份清單順序套用，避免新版增刪列造成錯配。</small></div>
 <div class="tools"><button id="pdfAll">批次勾選無警示的既有修改</button><button id="pdfNone">全部取消勾選</button><span id="pdfCounts" role="status"></span><label>檢視 <select id="pdfFilter"><option value="all">全部資料</option><option value="diff">僅新增／異動</option><option value="warn">僅辨識異常</option></select></label></div>
 <div class="panel" id="pdfCellInspect" style="display:none;position:sticky;top:0;z-index:5;background:#fff;border:1px solid #b9cadd;padding:8px"><div class="tools"><strong id="pdfCellLabel">原圖對照</strong><span class="spacer"></span><button id="pdfHideCell">收合</button></div><div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap"><canvas id="pdfCrop" style="max-width:100%;max-height:150px;border:1px solid #c5ced9"></canvas><div id="pdfCellInfo" style="white-space:pre-wrap;font-size:12px"></div></div></div>
 ${HEAD.slice(0,6).map((h,j)=>`<datalist id="pdfList${j}">${[...new Set(snapshot.master[j].map(x=>x.name).concat(Object.values(snapshot.years).flatMap(z=>z.rows.map(r=>r.fields[j]))))].filter(Boolean).map(v=>`<option value="${esc(v)}">`).join('')}</datalist>`).join('')}
 <div style="max-height:49vh;overflow:auto;border:1px solid #c5ced9"><table class="pdf-preview-table"><thead><tr><th>匯入</th><th>來源／狀態</th><th>參考案件（選填）</th>${HEAD.map(h=>`<th>${esc(h)}</th>`).join('')}<th>差異／異常</th></tr></thead><tbody>${records.map((r,i)=>`<tr data-pdf-row="${i}"><td><input type="checkbox" data-pick="${i}" aria-label="勾選第${i+1}筆"></td><td id="pdfKind${i}"></td><td><select data-refrow="${i}" style="width:100%;font-size:11px" aria-label="第${i+1}筆參考案件"></select></td>${r.cells.map((v,j)=>`<td><input data-cell="${i},${j}" ${j<6?`list="pdfList${j}"`:""} value="${esc(v)}" aria-label="第${i+1}筆 ${esc(HEAD[j])}"></td>`).join('')}<td id="pdfDiff${i}"></td></tr>`).join('')}</tbody></table></div>
 <p class="muted">日期可輸入 (6/7)、6/7、(2027/6/7) 或 2027/6/7；跨年度請明確輸入年份。辨識信心偏低不代表一定錯誤，勾選前務必核對。點選任一欄位可放大原始儲存格。</p>
 <section class="panel"><strong>年度備註差異</strong><div class="formgrid"><label>原年度備註<textarea id="pdfOldNotes" rows="5" readonly></textarea></label><label>辨識結果／人工合併（若空白或不完整請保留原備註）<textarea id="pdfNewNotes" rows="5">${esc(newNotes)}</textarea></label></div><div class="tools"><label style="display:inline-flex;flex-direction:row;align-items:center"><input id="pdfApplyNotes" type="checkbox"> 已核對，更新上述年度備註（不勾選則保留原文）</label></div></section>
 <div class="tools"><button data-close>取消匯入</button><span class="spacer"></span><button class="primary" id="pdfCommit" disabled>確認匯入勾選資料</button></div>`;
 const el=id=>d.querySelector('#'+id);const picks=[...d.querySelectorAll('[data-pick]')];const refSelects=[...d.querySelectorAll('[data-refrow]')];
 function refRows(){return snapshot.years[el('pdfRefYear').value]?.rows||[];}
 function resetRefOptions(){const rows=refRows();const options='<option value="">選擇原有案件</option>'+rows.map((r,i)=>`<option value="${i}">${esc(r.fields[2]+' '+r.fields[3]+' '+r.fields[4])}</option>`).join('');refSelects.forEach(s=>s.innerHTML=options);}
 function setIdentity(i,ref){const r=records[i];for(let j=0;j<5;j++){r.cells[j]=ref.fields[j];d.querySelector(`[data-cell="${i},${j}"]`).value=ref.fields[j];}r.selected=false;picks[i].checked=false;}
 refSelects.forEach((s,i)=>s.onchange=()=>{if(s.value!==''){setIdentity(i,refRows()[+s.value]);refresh();}});
 el('pdfRefYear').onchange=resetRefOptions;resetRefOptions();
 let cropTicket=0;
 el('pdfHideCell').onclick=()=>{cropTicket++;el('pdfCellInspect').style.display='none';};
 async function showCell(i,j){const r=records[i],m=r.meta[j],p=pages.find(p=>p.page===r.page);if(!m?.box||!p)return;const ticket=++cropTicket;el('pdfCellInspect').style.display='block';el('pdfCellLabel').textContent=`第 ${r.page} 頁／第 ${r.row} 列｜${HEAD[j]}`;el('pdfCellInfo').textContent=`辨識：${r.source[j]||'（空白）'}\n目前值：${r.cells[j]||'（空白）'}\n方式：${m.method||'未知'}${m.candidate?'\n候選：'+m.candidate:''}`;const im=new Image();im.src=p.image;try{await im.decode();if(ticket!==cropTicket)return;const [x0,y0,x1,y1]=m.box,sx=Math.floor(x0*im.width),sy=Math.floor(y0*im.height),sw=Math.max(1,Math.ceil((x1-x0)*im.width)),sh=Math.max(1,Math.ceil((y1-y0)*im.height)),cv=el('pdfCrop'),scale=Math.min(4,750/sw,140/sh);cv.width=Math.max(1,Math.round(sw*scale));cv.height=Math.max(1,Math.round(sh*scale));cv.getContext('2d').drawImage(im,sx,sy,sw,sh,0,0,cv.width,cv.height);}catch{if(ticket===cropTicket)el('pdfCellInfo').textContent+='\n原圖載入失敗，請展開原始頁面。';}}
 el('pdfFilter').onchange=()=>refresh();
 function refresh(){
  target=el('pdfYear').value;const goodYear=/^20\d{2}$/.test(target),z=goodYear?snapshot.years[target]:null;yearConfirmed=el('pdfYearConfirm').checked;
  el('pdfYearState').textContent=!goodYear?'年度無效':z?.archived?'已封存，不可匯入':z?'既有年度':'將建立新年度';el('pdfOldNotes').value=z?.notes||'';
  const keyCounts=new Map();records.forEach(r=>{let k=key(r.cells);keyCounts.set(k,(keyCounts.get(k)||0)+1);});
  records.forEach((r,i)=>{let x=evaluate(r.cells,goodYear?target:'2000',z?.rows||[]);const knownTypes=snapshot.master[5].map(v=>compact(v.name));if(!knownTypes.includes(compact(r.cells[5]))&&compact(r.cells[5])===compact(r.source[5]))x.errors.push('未識別的定檢類型，請人工修正或先在基本資料新增該類型');if(keyCounts.get(key(r.cells))>1)x.errors.push('本次 PDF 內有重複案件識別條件');if(!goodYear)x.errors.push('年度無效');if(x.errors.length)x.kind='異常';r.result=x;
    const disabled=x.kind==='異常'||x.kind==='未異動'||!goodYear||!!z?.archived;picks[i].disabled=disabled;if(disabled){picks[i].checked=false;r.selected=false;}
    el('pdfKind'+i).textContent=`P${r.page} #${r.row}｜${x.kind}`;const filter=el('pdfFilter').value;d.querySelector(`[data-pdf-row="${i}"]`).hidden=filter==='diff'?!['新增','修改'].includes(x.kind):filter==='warn'?!(x.kind==='異常'||r.warnings.length):false;
    let details=(r.mode==='掃描 OCR'?`<details><summary>原始 OCR 識別欄</summary>${esc(r.source.slice(0,6).join('／'))}</details>`:'')+x.errors.map(v=>`<div class="pdf-error">${esc(v)}</div>`).join('')+r.warnings.map(v=>`<div class="pdf-warn">${esc(v)}</div>`).join('')+(x.diffs.length?`<details><summary>${x.diffs.length} 項異動</summary>${x.diffs.map(v=>`<div>${esc(v[0])}：${esc(v[1])} → ${esc(v[2])}</div>`).join('')}</details>`:'');
    if(x.old&&r.cells.slice(6).some((v,j)=>(!compact(v)||dash(compact(v)))&&(x.old.dates[j].p||x.old.dates[j].a||x.old.dates[j].raw)))details+='<small>PDF 空白／－：保留既有日期</small>';
    el('pdfDiff'+i).innerHTML=details||'—';
  });
  const count=k=>records.filter(r=>r.result.kind===k).length;const selected=records.filter(r=>r.selected).length;
  el('pdfCounts').textContent=`新增 ${count('新增')}｜修改 ${count('修改')}｜未異動 ${count('未異動')}｜異常 ${count('異常')}｜已勾選 ${selected}`;
  el('pdfCommit').disabled=!goodYear||!yearConfirmed||!!z?.archived||(!selected&&!el('pdfApplyNotes').checked);
 }
 d.querySelectorAll('[data-cell]').forEach(e=>{const [i,j]=e.dataset.cell.split(',').map(Number);e.addEventListener('focus',()=>showCell(i,j));e.addEventListener('change',()=>{records[i].cells[j]=e.value;records[i].selected=false;picks[i].checked=false;refresh();showCell(i,j);});});
 picks.forEach((e,i)=>e.onchange=()=>{records[i].selected=e.checked;refresh();});
 el('pdfYear').onchange=()=>{el('pdfYearConfirm').checked=false;el('pdfApplyNotes').checked=false;records.forEach((r,i)=>{r.selected=false;picks[i].checked=false;});refresh();};
 el('pdfYearConfirm').onchange=refresh;el('pdfApplyNotes').onchange=()=>{if(el('pdfApplyNotes').checked&&(!el('pdfNewNotes').value.trim()||el('pdfNewNotes').value.includes(UNKNOWN))){el('pdfApplyNotes').checked=false;alert('備註為空白或仍有待辨識內容，請先核對修正，不能覆蓋原備註。');}refresh();};el('pdfNewNotes').oninput=()=>{el('pdfApplyNotes').checked=false;refresh();};
 el('pdfAll').onclick=()=>{if(!confirm('已逐列核對來源及辨識結果？僅批次勾選無警示的既有修改；新增案件及低信心辨識須逐筆勾選。'))return;records.forEach((r,i)=>{if(!picks[i].disabled&&r.result.kind==='修改'&&!r.warnings.length){r.selected=true;picks[i].checked=true;}});refresh();};
 el('pdfNone').onclick=()=>{records.forEach((r,i)=>{r.selected=false;picks[i].checked=false;});refresh();};
 d.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>d.close());
 el('pdfCommit').onclick=async()=>{
  refresh();if(el('pdfCommit').disabled)return;if(state!==snapshot||!cloudMode||token!==session)return alert('資料或登入狀態已變更，請關閉後重新匯入');
  if(dirtyNotes)return alert('主畫面的備註尚未儲存，請先取消匯入並儲存或還原備註。');
  const chosen=records.filter(r=>r.selected&&!r.result.errors.length&&['新增','修改'].includes(r.result.kind));const replaceNotes=el('pdfApplyNotes').checked;const notes=el('pdfNewNotes').value;
  if(!chosen.length&&!replaceNotes)return;if(!confirm(`確認匯入 ${target} 年度 ${chosen.length} 筆案件${replaceNotes?'及年度備註':''}？未選取及 PDF 缺少的資料均保留。`))return;
  const commit=el('pdfCommit');commit.disabled=true;const closeButtons=[...d.querySelectorAll('[data-close]')];closeButtons.forEach(b=>b.disabled=true);d.oncancel=e=>e.preventDefault();
  try{const ok=await change(s=>{let z=s.years[target]??={rows:[],notes:'',archived:false};if(z.archived)throw Error('年度已封存');const at=new Date().toISOString();for(const row of chosen){const x=row.result,r=clone(x.r);r.history.push({at,summary:`PDF 匯入：${file.name}｜第 ${row.page} 頁第 ${row.row} 列\n`+x.diffs.map(v=>`${v[0]}：${v[1]} → ${v[2]}`).join('\n')});const i=z.rows.findIndex(v=>v.id===r.id);if(i<0)z.rows.push(r);else z.rows[i]=r;r.fields.forEach((f,j)=>{if(f&&!s.master[j].some(v=>v.name===f))s.master[j].push({name:f,active:true});});}let notesChanged=replaceNotes&&notes!==z.notes;const oldNotes=notesChanged?z.notes:undefined;if(notesChanged)z.notes=notes;(z.pdfImports??=[]).push({at,file:file.name,rows:chosen.map(r=>({id:r.result.r.id,kind:r.result.kind,page:r.page,row:r.row})),notesChanged,...(notesChanged?{oldNotes,newNotes:notes}:{})});});if(ok){year=target;all=false;render();msg(`PDF 匯入完成：${chosen.length} 筆${replaceNotes?'，備註已確認':''}`);d.close();}}
  finally{d.oncancel=null;closeButtons.forEach(b=>b.disabled=false);if(d.open)refresh();}
 };
 refresh();
}
async function onPDF(e){const file=e.target.files?.[0];e.target.value='';if(!file||!writable())return;if(!cloudMode)return alert('請先登入 EHS 並載入雲端資料');if(dirtyNotes)return alert('請先儲存或還原主畫面備註');
 const d=$('importer'),token=++session;let stopped=false;const initialState=state;d.style.width='850px';d.innerHTML='<h3>PDF 解析中</h3><p id="pdfProgress" role="status">準備讀取檔案…</p><p class="muted">優先字形比對；低信心欄位才下載繁體中文 OCR 模型。PDF 內容在瀏覽器內處理；尚未寫入 Firebase。</p><button id="pdfStop">取消</button>';const stop=()=>{stopped=true;session++;d.oncancel=null;if(d.open)d.close();};d.querySelector('#pdfStop').onclick=stop;d.oncancel=e=>{e.preventDefault();stop();};d.showModal();
 const cancelled=()=>stopped||token!==session||!cloudMode||state!==initialState||!d.open;const report=t=>{if(!cancelled())d.querySelector('#pdfProgress').textContent=t;};
 try{const pages=await readPDF(file,report,cancelled);if(cancelled())return;d.oncancel=null;startPreview(file,pages,d,token);}
 catch(err){if(cancelled())return;d.oncancel=null;d.innerHTML=`<h3>PDF 匯入中止</h3><p>${esc(err.message)}</p><p>未修改任何正式資料。請確認 PDF 格式、清晰度與網路連線，或使用原有 Excel 匯入功能。</p><button id="pdfClose">關閉</button>`;d.querySelector('#pdfClose').onclick=()=>d.close();}
}
$('pdffile').onchange=onPDF;
// Test-only helpers are pure recognition/validation functions, no persistence.
window.turnaroundPDF={grid,mosaic,pageResult,parseDate,evaluate,glyphCell,fromRecognized,readTitleNotes,startPreview};
})();
