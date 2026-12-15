/* R0.3: PDF.js + Tesseract.js. Local browser processing; no PDF sent to Firebase. */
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
async function readPDF(file,report,cancelled){
 if(file.size>35*1024*1024)throw Error('PDF 超過 35 MB，請分割後匯入');
 report('載入 PDF 解析元件…');const pdfjs=await import(PDF_LIB);pdfjs.GlobalWorkerOptions.workerSrc=PDF_WORKER;
 const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,cMapUrl:'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/',cMapPacked:true,standardFontDataUrl:'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/standard_fonts/'}).promise;
 let worker=null,pages=[],ocrPage=0;try{if(doc.numPages>30)throw Error('一次最多處理 30 頁，請分割檔案');for(let n=1;n<=doc.numPages;n++){
 if(cancelled())throw Error('已取消');report(`第 ${n}/${doc.numPages} 頁：定位表格…`);let page=await doc.getPage(n),v0=page.getViewport({scale:1}),v=page.getViewport({scale:3600/Math.max(v0.width,v0.height)});const cv=canvasOf(v.width,v.height);await page.render({canvasContext:cv.getContext('2d'),viewport:v}).promise;
 const g=grid(cv), text=await page.getTextContent();let words=[];
 for(const t of text.items){if(!t.str?.trim())continue;let p=pdfjs.Util.transform(v.transform,t.transform),h=Math.hypot(p[2],p[3]),w=t.width*v.scale;words.push({text:t.str,x:p[4]+w/2,y:p[5]-h*.45,h});}
 const useful=words.filter(w=>w.y>g.ys[0].c&&w.y<g.bottom&&w.x>g.l&&w.x<g.r).length;
 let result,mode;
 const textResult=useful>=Math.max(4,g.rowCount*2)?pageResult(g,words):null;const visible=g.cells.filter(c=>!c.blank&&!c.isDash).length;const unresolved=textResult?textResult.rows.flat().filter(v=>v===UNKNOWN).length:Infinity;
 if(textResult&&unresolved<=Math.max(1,visible*.05)){result=textResult;mode='文字層';}
 else {ocrPage=n;report(`第 ${n}/${doc.numPages} 頁：掃描型 PDF，載入 OCR（首次需下載繁中模型）…`);if(!worker){const lib=await getOCR();worker=await lib.createWorker('chi_tra+eng',1,{logger:m=>{if(!cancelled()&&m.status==='recognizing text')report(`OCR 第 ${ocrPage}/${doc.numPages} 頁：${Math.round(m.progress*100)}%`);},workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',langPath:'https://tessdata.projectnaptha.com/4.0.0_best'});await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});}
 const m=mosaic(cv,g);words=[];for(const part of [...m.parts,{canvas:m.extra,part:2}]){if(cancelled())throw Error('已取消');report(`第 ${n}/${doc.numPages} 頁 OCR：${['基本資料','日期','標題及備註'][part.part]}`);await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:part.part===1?'0123456789/()-－（）.':''});const {data}=await worker.recognize(part.canvas);if(!data.words?.length&&part.part===0)throw Error('OCR 未回傳文字座標，請檢查辨識元件');for(const w of data.words||[])words.push({text:w.text,x:(w.bbox.x0+w.bbox.x1)/2,y:(w.bbox.y0+w.bbox.y1)/2,h:w.bbox.y1-w.bbox.y0,confidence:w.confidence,part:part.part});part.canvas.width=1;}result=pageResult(g,words,{mapped:true,headH:m.headH,footerY:m.footerY});mode='掃描 OCR';}
 const thumb=canvasOf(Math.min(1800,cv.width),cv.height*Math.min(1800,cv.width)/cv.width);thumb.getContext('2d').drawImage(cv,0,0,thumb.width,thumb.height);pages.push({...result,mode,page:n,image:thumb.toDataURL('image/jpeg',.88)});cv.width=1;page.cleanup();}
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
 const records=pages.flatMap(p=>p.rows.map((cells,i)=>({cells:[...cells],source:[...cells],page:p.page,row:i+1,warnings:p.warnings[i],mode:p.mode,selected:false,result:null})));
 const newNotes=pages.map(p=>p.notes.trim()).filter((s,i,a)=>s&&a.indexOf(s)===i).join('\n');
 let target=detected||year, yearConfirmed=false;
 d.style.width='95vw';d.style.maxWidth='1600px';
 d.innerHTML=`<div class="tools"><h3>PDF 匯入預覽｜${esc(file.name)}</h3><span class="spacer"></span><button data-close>取消匯入</button></div>
 <div class="notice">辨識結果不是正式資料。請逐列對照原 PDF，特別注意 OCR 日期括號、公司及單元名稱、跨年度年份。空白或「－」不會清除既有日期。新增案件請逐筆確認，避免 OCR 廠名錯誤造成重複。<br>讀取 ${pages.length} 頁、${records.length} 筆；${pages.map(p=>`第${p.page}頁 ${p.mode}`).join('；')}。${detected?'辨識年度：'+detected:'未能唯一辨識年度，須人工指定。'}</div>
 <div class="tools"><label>匯入年度（可建立新年度） <input id="pdfYear" type="number" min="2000" max="2099" value="${esc(target)}"></label><label style="display:inline-flex;flex-direction:row;align-items:center"><input id="pdfYearConfirm" type="checkbox"> 已核對年度及原表格式</label><span id="pdfYearState"></span></div>
 <details><summary>原始 PDF 頁面（點開核對，可另開原始檔）</summary><div id="pdfSources">${pages.map(p=>`<details><summary>第 ${p.page} 頁｜${p.mode}｜${esc(p.title)}</summary><img alt="第 ${p.page} 頁原始 PDF" src="${p.image}" style="width:100%;height:auto"></details>`).join('')}</div></details>
 <div class="tools"><label>識別欄位參考年度 <select id="pdfRefYear">${Object.keys(snapshot.years).sort().map(y=>`<option value="${esc(y)}" ${y===(snapshot.years[target]?target:year)?'selected':''}>${esc(y)}</option>`).join('')}</select></label><button id="pdfAlign" title="僅預填前5個識別欄位，不修改來源日期、類型或 Firebase">依參考年度順序預填識別欄位</button><small>掃描廠名不清楚時，可使用參考年度清單輔助校正（須核對順序，不會自動儲存）。</small></div>
 <div class="tools"><button id="pdfAll">批次勾選無警示的既有修改</button><button id="pdfNone">全部取消勾選</button><span id="pdfCounts" role="status"></span></div>
 ${HEAD.slice(0,6).map((h,j)=>`<datalist id="pdfList${j}">${[...new Set(snapshot.master[j].map(x=>x.name).concat(Object.values(snapshot.years).flatMap(z=>z.rows.map(r=>r.fields[j]))))].filter(Boolean).map(v=>`<option value="${esc(v)}">`).join('')}</datalist>`).join('')}
 <div style="max-height:49vh;overflow:auto;border:1px solid #c5ced9"><table class="pdf-preview-table"><thead><tr><th>匯入</th><th>來源／狀態</th><th>參考案件（選填）</th>${HEAD.map(h=>`<th>${esc(h)}</th>`).join('')}<th>差異／異常</th></tr></thead><tbody>${records.map((r,i)=>`<tr><td><input type="checkbox" data-pick="${i}" aria-label="勾選第${i+1}筆"></td><td id="pdfKind${i}"></td><td><select data-refrow="${i}" style="width:100%;font-size:11px" aria-label="第${i+1}筆參考案件"></select></td>${r.cells.map((v,j)=>`<td><input data-cell="${i},${j}" ${j<6?`list="pdfList${j}"`:""} value="${esc(v)}" aria-label="第${i+1}筆 ${esc(HEAD[j])}"></td>`).join('')}<td id="pdfDiff${i}"></td></tr>`).join('')}</tbody></table></div>
 <p class="muted">日期可輸入 (6/7)、6/7、(2027/6/7) 或 2027/6/7；跨年度請明確輸入年份。辨識信心偏低不代表一定錯誤，勾選前務必核對。</p>
 <section class="panel"><strong>年度備註差異</strong><div class="formgrid"><label>原年度備註<textarea id="pdfOldNotes" rows="5" readonly></textarea></label><label>辨識結果／人工合併<textarea id="pdfNewNotes" rows="5">${esc(newNotes)}</textarea></label></div><div class="tools"><label style="display:inline-flex;flex-direction:row;align-items:center"><input id="pdfApplyNotes" type="checkbox"> 已核對，更新上述年度備註（不勾選則保留原文）</label></div></section>
 <div class="tools"><button data-close>取消匯入</button><span class="spacer"></span><button class="primary" id="pdfCommit" disabled>確認匯入勾選資料</button></div>`;
 const el=id=>d.querySelector('#'+id);const picks=[...d.querySelectorAll('[data-pick]')];const refSelects=[...d.querySelectorAll('[data-refrow]')];
 function refRows(){return snapshot.years[el('pdfRefYear').value]?.rows||[];}
 function resetRefOptions(){const rows=refRows();const options='<option value="">選擇原有案件</option>'+rows.map((r,i)=>`<option value="${i}">${esc(r.fields[2]+' '+r.fields[3]+' '+r.fields[4])}</option>`).join('');refSelects.forEach(s=>s.innerHTML=options);el('pdfAlign').disabled=rows.length!==records.length;}
 function setIdentity(i,ref){const r=records[i];for(let j=0;j<5;j++){r.cells[j]=ref.fields[j];d.querySelector(`[data-cell="${i},${j}"]`).value=ref.fields[j];}r.selected=false;picks[i].checked=false;}
 refSelects.forEach((s,i)=>s.onchange=()=>{if(s.value!==''){setIdentity(i,refRows()[+s.value]);refresh();}});
 el('pdfRefYear').onchange=resetRefOptions;el('pdfAlign').onclick=()=>{const rows=refRows();if(rows.length!==records.length)return;if(!confirm('僅適用於已核對原 PDF 與參考清單案件順序完全一致的報表。依順序預填公司、事業部、廠區、廠處、單元名稱；保留原 OCR 類型、日期和備註，不會寫入 Firebase。是否繼續？'))return;rows.forEach((r,i)=>{setIdentity(i,r);refSelects[i].value=String(i);});refresh();};resetRefOptions();
 function refresh(){
  target=el('pdfYear').value;const goodYear=/^20\d{2}$/.test(target),z=goodYear?snapshot.years[target]:null;yearConfirmed=el('pdfYearConfirm').checked;
  el('pdfYearState').textContent=!goodYear?'年度無效':z?.archived?'已封存，不可匯入':z?'既有年度':'將建立新年度';el('pdfOldNotes').value=z?.notes||'';
  const keyCounts=new Map();records.forEach(r=>{let k=key(r.cells);keyCounts.set(k,(keyCounts.get(k)||0)+1);});
  records.forEach((r,i)=>{let x=evaluate(r.cells,goodYear?target:'2000',z?.rows||[]);const knownTypes=snapshot.master[5].map(v=>compact(v.name));if(!knownTypes.includes(compact(r.cells[5]))&&compact(r.cells[5])===compact(r.source[5]))x.errors.push('未識別的定檢類型，請人工修正或先在基本資料新增該類型');if(keyCounts.get(key(r.cells))>1)x.errors.push('本次 PDF 內有重複案件識別條件');if(!goodYear)x.errors.push('年度無效');if(x.errors.length)x.kind='異常';r.result=x;
    const disabled=x.kind==='異常'||x.kind==='未異動'||!goodYear||!!z?.archived;picks[i].disabled=disabled;if(disabled){picks[i].checked=false;r.selected=false;}
    el('pdfKind'+i).textContent=`P${r.page} #${r.row}｜${x.kind}`;
    let details=(r.mode==='掃描 OCR'?`<details><summary>原始 OCR 識別欄</summary>${esc(r.source.slice(0,6).join('／'))}</details>`:'')+x.errors.map(v=>`<div class="pdf-error">${esc(v)}</div>`).join('')+r.warnings.map(v=>`<div class="pdf-warn">${esc(v)}</div>`).join('')+(x.diffs.length?`<details><summary>${x.diffs.length} 項異動</summary>${x.diffs.map(v=>`<div>${esc(v[0])}：${esc(v[1])} → ${esc(v[2])}</div>`).join('')}</details>`:'');
    if(x.old&&r.cells.slice(6).some((v,j)=>(!compact(v)||dash(compact(v)))&&(x.old.dates[j].p||x.old.dates[j].a||x.old.dates[j].raw)))details+='<small>PDF 空白／－：保留既有日期</small>';
    el('pdfDiff'+i).innerHTML=details||'—';
  });
  const count=k=>records.filter(r=>r.result.kind===k).length;const selected=records.filter(r=>r.selected).length;
  el('pdfCounts').textContent=`新增 ${count('新增')}｜修改 ${count('修改')}｜未異動 ${count('未異動')}｜異常 ${count('異常')}｜已勾選 ${selected}`;
  el('pdfCommit').disabled=!goodYear||!yearConfirmed||!!z?.archived||(!selected&&!el('pdfApplyNotes').checked);
 }
 d.querySelectorAll('[data-cell]').forEach(e=>e.addEventListener('change',()=>{const [i,j]=e.dataset.cell.split(',').map(Number);records[i].cells[j]=e.value;records[i].selected=false;picks[i].checked=false;refresh();}));
 picks.forEach((e,i)=>e.onchange=()=>{records[i].selected=e.checked;refresh();});
 el('pdfYear').onchange=()=>{el('pdfYearConfirm').checked=false;el('pdfApplyNotes').checked=false;records.forEach((r,i)=>{r.selected=false;picks[i].checked=false;});refresh();};
 el('pdfYearConfirm').onchange=refresh;el('pdfApplyNotes').onchange=refresh;el('pdfNewNotes').oninput=()=>{el('pdfApplyNotes').checked=false;refresh();};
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
 const d=$('importer'),token=++session;let stopped=false;const initialState=state;d.style.width='850px';d.innerHTML='<h3>PDF 解析中</h3><p id="pdfProgress" role="status">準備讀取檔案…</p><p class="muted">掃描檔首次需下載繁體中文 OCR 模型；尚未寫入 Firebase。</p><button id="pdfStop">取消</button>';const stop=()=>{stopped=true;session++;d.oncancel=null;if(d.open)d.close();};d.querySelector('#pdfStop').onclick=stop;d.oncancel=e=>{e.preventDefault();stop();};d.showModal();
 const cancelled=()=>stopped||token!==session||!cloudMode||state!==initialState||!d.open;const report=t=>{if(!cancelled())d.querySelector('#pdfProgress').textContent=t;};
 try{const pages=await readPDF(file,report,cancelled);if(cancelled())return;d.oncancel=null;startPreview(file,pages,d,token);}
 catch(err){if(cancelled())return;d.oncancel=null;d.innerHTML=`<h3>PDF 匯入中止</h3><p>${esc(err.message)}</p><p>未修改任何正式資料。請確認 PDF 格式、清晰度與網路連線，或使用原有 Excel 匯入功能。</p><button id="pdfClose">關閉</button>`;d.querySelector('#pdfClose').onclick=()=>d.close();}
}
$('pdffile').onchange=onPDF;
// Test-only helpers are pure recognition/validation functions, no persistence.
window.turnaroundPDF={grid,mosaic,pageResult,parseDate,evaluate};
})();
