/* All displays and exports use this same generated SVG geometry. */
const OrgChart=(()=>{
const M=OrgModel, NS='http://www.w3.org/2000/svg';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const round=n=>Math.round(n*100)/100;
const f=n=>round(n);
const R=(x,y,w,h,extra='')=>'<rect x="'+f(x)+'" y="'+f(y)+'" width="'+f(w)+'" height="'+f(h)+'" fill="white" stroke="#17202a" stroke-width="1.6" '+extra+'/>';
const T=(x,y,t,size=18,extra='')=>'<text x="'+f(x)+'" y="'+f(y)+'" text-anchor="middle" font-size="'+size+'" dominant-baseline="central" '+extra+'>'+esc(t)+'</text>';
const L=(x1,y1,x2,y2,extra='')=>'<line x1="'+f(x1)+'" y1="'+f(y1)+'" x2="'+f(x2)+'" y2="'+f(y2)+'" stroke="#263238" stroke-width="1.7" '+extra+'/>';
function wrap(text,max){let a=[...String(text||'')],out=[];for(let i=0;i<a.length;i+=max)out.push(a.slice(i,i+max).join(''));return out;}
function textLines(box,lines,top=0,area=box.h){lines=lines.filter(x=>x!==''&&x!=null);if(!lines.length)return '';let font=box.w>175?18:16.5,max=Math.max(6,Math.floor((box.w-10)/font));
 let wrapped=lines.flatMap(x=>wrap(x,max));let size=Math.min(font,(area-10)/Math.max(1,wrapped.length)/1.18),step=size*1.19;size=Math.max(7,size);step=(area-8)/Math.max(1,wrapped.length);let y=box.y+top+4+step/2;return wrapped.map((v,i)=>T(box.x+box.w/2,y+i*step,v,round(size))).join('');}
function card(b,s,l,opts){let p=l.profiles.find(p=>p.id===b.profileId), roles=b.roles.slice(), people=b.people, title=roles.join(' / '),labels=[];let contract=p?.id==='mailiao-contract'&&b.anchor;
 if(b.kind==='office'){labels=roles.slice(1);if(!labels.length&&p)labels=[p.targetRole];}
 else if(b.anchor||b.kind==='structure')labels=roles.slice();else if(people.length)labels=[people[0].title||roles[0]];else labels=roles.slice();
 if(b.planned!=null){let row=M.staffingRows(s).find(r=>r.fieldId===p?.staffingFieldId);let current=row?.current??s.staff.filter(a=>M.active(a)&&M.findProfile(s,a)?.id===p?.id).length;labels.push('計'+b.planned+'人('+current+')');}
 for(let a of people){if(!contract&&b.anchor&&a.title&&a.title!==p?.targetRole&&!roles.includes(a.title)&&!labels.includes(a.title))labels.push(a.title);labels.push(a.name);if(!contract){if(a.education)labels.push(a.education);if(a.joinMonth)labels.push(a.joinMonth);}}
 if(!labels.length)labels=[title];
 const dashed=b.rawBorder==='dashed'||people.some(p=>p.supervisorRole==='儲備主管')&&!b.anchor;let extra=dashed?'stroke-dasharray="6 4"':'';
 let id=esc(b.id), pid=esc(b.profileId||''), selected=opts.selected===b.id||opts.staffId&&people.some(a=>a.id===opts.staffId);
 let out='<g class="chart-box'+(opts.editable?' editable':'')+'" data-box="'+id+'" data-profile="'+pid+'" tabindex="'+(opts.editable?'0':'-1')+'" role="group" aria-label="'+esc((roles.join(' ')||p?.targetRole||'職務')+' '+people.map(a=>a.name).join(' '))+'">';
 out+=R(b.x,b.y,b.w,b.h,extra);
 if(b.kind==='office'){let header=57;out+=T(b.x+b.w/2,b.y+header/2,roles[0],17)+L(b.x,b.y+header,b.x+b.w,b.y+header);out+=textLines(b,labels,header,b.h-header);}
 else out+=textLines(b,labels);
 if(selected)out+='<rect x="'+f(b.x+2)+'" y="'+f(b.y+2)+'" width="'+f(b.w-4)+'" height="'+f(b.h-4)+'" fill="none" stroke="#07838d" stroke-width="4" pointer-events="none"/>';
 if(opts.editable&&b.locked)out+=T(b.x+b.w-13,b.y+12,'▣',12,'fill="#087c89"');
 // Transparent member-specific hit rectangles allow exact selection of stacked contract staff.
 if(opts.editable&&people.length){let top=b.kind==='office'?57:0,portion=(b.h-top)/people.length;for(let i=0;i<people.length;i++)out+='<rect data-person="'+esc(people[i].id)+'" x="'+f(b.x)+'" y="'+f(b.y+top+i*portion)+'" width="'+f(b.w)+'" height="'+f(portion)+'" fill="transparent" stroke="none" aria-label="'+esc(people[i].name)+'"/>';}
 return out+'</g>';}
function topTable(s){const t=s.meta.pdfTopSummary||{},male=Number(t.male)||0,female=Number(t.female)||0,out=Number(t.outsource)||0,x=66.5,y=28.3,cw=53,h=28;
 let a=R(x,y,cw*6,h*5);for(let i=1;i<5;i++)a+=L(x,y+i*h,x+cw*6,y+i*h);
 for(let i=1;i<6;i++)a+=L(x+i*cw,y+h*2,x+i*cw,y+h*4);
 a+=T(x+cw*3,y+h/2,'編制簽准日：'+(s.meta.approvalDate||'　年　月　日'),15)+T(x+cw*2,y+h*1.5,'正式',16)+T(x+cw*4.5,y+h*1.5,'外包',15)+T(x+cw*5.5,y+h*1.5,'合計',15);
 ['編制','男','女','小計','人數','合計'].forEach((v,i)=>a+=T(x+cw*(i+.5),y+h*2.5,v,15));
 ['人數',male,female,male+female,out,male+female+out].forEach((v,i)=>a+=T(x+cw*(i+.5),y+h*3.5,v,15));
 return a+T(x+cw*3,y+h*4.5,'（ ）內係現有人數',15);}
function bottomTable(l){let dy=l.height-R41.page.height, out='';
 // Recreate the original bottom table's geometry and all 62 data fields using drawing primitives.
 for(const a of R41.bottomGrid||[]){let x1=a.x1,x2=a.x2,y1=a.y1+dy,y2=a.y2+dy;if(Math.abs(x1-x2)<3)x1=x2=(x1+x2)/2;if(Math.abs(y1-y2)<3)y1=y2=(y1+y2)/2;out+=L(x1,y1,x2,y2);}
 for(const r of R41.bottomFields){let q=l.counts[r.group]?.[r.category]||{planned:0,current:0};out+=T(r.x,r.y+dy,q.planned+'('+q.current+')',18);}
 const labels=R41.categories;let ys=[1663,1697.51,1726.493,1753.65,1782.07,1813.85,1843.035,1871.399,1901.508];labels.forEach((v,i)=>out+=T(2872,ys[i]+dy,v,18));
 const headers=[['總計',58],['彰化',128],['龍德',326],['新港',652],['麥寮',974],['台北',2698]];
 headers.forEach(([v,x])=>{out+=R(x-32,1618+dy,64,30);out+=T(x,1633+dy,v,16);});
 if(l.unassigned.length)out+=T(1450,1610+dy,'待配置人員 '+l.unassigned.length+' 人（計入總計）',16);
 return out;
}
function svg(s,opts={}){let l=M.layout(s),a='<svg xmlns="'+NS+'" role="img" aria-label="安全衛生處職務分類組織編制表" viewBox="0 0 '+l.width+' '+l.height+'" width="'+l.width+'" height="'+l.height+'" style="font-family:DFKai-SB,BiauKai,\'Noto Serif CJK TC\',\'Microsoft JhengHei\',serif;font-weight:400;color:#17202a" >';
 a+='<rect width="100%" height="100%" fill="white"/>'+T(l.width/2,37,'安全永續　安全衛生處職務分類組織編制表',32,'font-weight="bold"')+T(l.width-170,50,'修訂日期：'+(s.meta.revisionDate||'—'),16)+topTable(s);
 if(opts.draft||s.demo)a+=T(l.width/2,79,s.demo?'匿名示意資料（非正式編制）':'配置草稿（未發布）',19,'fill="#9a6000"');
 a+='<g class="connector-layer">'+l.segments.map(s=>L(...s)).join('')+'</g>';
 a+=l.boxes.map(b=>card(b,s,l,opts)).join('')+bottomTable(l);
 a+=T(l.width-105,l.height-6,s.demo?'示意':s.meta.version||'',13);
 return {html:a+'</svg>',layout:l};}
async function canvas(s,opts={},dpi=105){let r=svg(s,{draft:opts.draft}),scale=Math.min(dpi/72,7500/Math.max(r.layout.width,r.layout.height));let c=document.createElement('canvas');c.width=Math.ceil(r.layout.width*scale);c.height=Math.ceil(r.layout.height*scale);const img=new Image(),url=URL.createObjectURL(new Blob([r.html],{type:'image/svg+xml;charset=utf-8'}));try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('無法產生圖面影像'));img.src=url;});const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return c;}finally{URL.revokeObjectURL(url);}}
function download(blob,name){let u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
async function pdf(s,opts={}){let paper=opts.paper||'original',mm=paper==='a3'?[420,297]:paper==='a4'?[297,210]:[R41.page.width*25.4/72,R41.page.height*25.4/72];let c=await canvas(s,opts,150),jpg=new Uint8Array(await(await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.97))).arrayBuffer());let W=mm[0]*72/25.4,H=mm[1]*72/25.4,k=Math.min(W/c.width,H/c.height),w=c.width*k,h=c.height*k,cmd='q '+w.toFixed(3)+' 0 0 '+h.toFixed(3)+' '+((W-w)/2).toFixed(3)+' '+((H-h)/2).toFixed(3)+' cm /Im0 Do Q';
 let E=new TextEncoder(),parts=[],len=0,offset=[0];const add=x=>{const b=typeof x==='string'?E.encode(x):x;parts.push(b);len+=b.length;};const obj=(n,content)=>{offset[n]=len;add(n+' 0 obj\n');for(let x of content)add(x);add('\nendobj\n');};
 add('%PDF-1.4\n%PDF generated from on-screen SVG\n');obj(1,['<< /Type /Catalog /Pages 2 0 R >>']);obj(2,['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);obj(3,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+W.toFixed(3)+' '+H.toFixed(3)+'] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>']);obj(4,['<< /Type /XObject /Subtype /Image /Width '+c.width+' /Height '+c.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>\nstream\n',jpg,'\nendstream']);obj(5,['<< /Length '+E.encode(cmd).length+' >>\nstream\n'+cmd+'\nendstream']);let xref=len;add('xref\n0 6\n0000000000 65535 f \n'+offset.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');download(new Blob(parts,{type:'application/pdf'}),'安全衛生處組織編制表_'+(opts.draft?'配置草稿':s.meta.version)+'.pdf');return 'download';}
function print(s,opts={}){let mm=opts.paper==='a3'?'A3 landscape':opts.paper==='a4'?'A4 landscape':'1049.94mm 684.88mm';let div=document.createElement('div');div.id='print-chart';div.innerHTML=svg(s,{draft:opts.draft}).html;let style=document.createElement('style');style.textContent='@page{size:'+mm+';margin:4mm}@media print{body>*:not(#print-chart){display:none!important}#print-chart{display:block!important;}#print-chart svg{display:block;width:100%;height:auto;max-height:98vh;}body{margin:0!important;}}@media screen{#print-chart{display:none}}';document.head.append(style);document.body.append(div);window.print();div.remove();style.remove();}
return {svg,canvas,pdf,print,download};
})();
