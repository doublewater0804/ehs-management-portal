const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)],app=$('#app'),modal=$('#modal')
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),fmt=n=>n.toLocaleString('en-US'),sum=q=>q.reduce((a,b)=>a+b,0),cats=['A','B','C','D'],areas=['麥寮','彰化','彰濱摻配廠','嘉義','新港'],keys=['area','dept','name','person','ext','cost','maint'],labels=['廠區','事業部','廠處名稱','聯絡人','分機','成本部門代號','責任區部門代號（保養部門）'],tabs=['責任區總覽','廠處與責任廠商','廠商資料與負責量','年度數量比較','支援調度','合約與備註','異動紀錄']
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10),num=n=>'<td class=num>'+fmt(n)+'</td>',tag=n=>'<span class=tag>'+esc(n)+'</span>',btn=(t,a,i='',c='')=>'<button type=button class="'+c+'" data-act="'+a+'" data-i="'+esc(i)+'">'+t+'</button>',opts=(list,val)=>list.map(x=>'<option '+(x===val?'selected':'')+' value="'+esc(x)+'">'+esc(x)+'</option>').join(''),field=(label,id,v='',type='text')=>'<label>'+label+'<input id="'+id+'" type="'+type+'" value="'+esc(v)+'"></label>',sel=(label,id,list,v)=>'<label>'+label+'<select id="'+id+'">'+opts(list,v)+'</select></label>',val=id=>$('#'+id).value.trim(),table=(head,rows,foot='')=> '<table class="'+(head[0]==='廠商'?'byVendor':'')+'"><thead><tr>'+head.map(x=>'<th class="'+([...cats,'定檢合計','合計','自檢','負責廠處數','負責總量'].includes(x)?'num':'')+'">'+heading(x)+'</th>').join('')+'</tr></thead><tbody>'+(rows||'<tr><td colspan="'+head.length+'">尚無符合資料</td></tr>')+'</tbody>'+foot+'</table>',wrap=x=>'<div class=scroll>'+x+'</div>',cells=list=>list.map(x=>'<td>'+esc(x)+'</td>').join(''),check=(b,m)=>{if(!b)throw Error(m)},copy=structuredClone
let cloud,state,rev=0,page=0,submit,filters=['','','','',''],logs=[],busy=false
const fresh=()=>({plants:[],vendors:[],support:[],snap:{},start:'2026-12-01',end:'2028-11-30',estimate:true,note:'責任廠商工作負荷已滿或無法承攬時，其他合約廠商仍須支援，不得以非責任區為由拒絕。'})
function error(e){if(modal.open)$('#error').textContent=e.message;else alert(e.message)}
function open(title,html,fn,caption='儲存'){
 submit=fn;modal.innerHTML='<h2>'+esc(title)+'</h2>'+html+(fn?notes():'')+'<p id=error role=alert></p><div class=line><span class=push></span>'+btn('關閉','close')+(fn?btn(caption,'save','','primary'):'')+'</div>';if(!modal.open)modal.showModal()
}
function validate(s){
 const names=new Set(),tax=new Set(),ids=new Set(),ok=n=>Number.isSafeInteger(n)&&n>=0
 for(const v of s.vendors){
 check(v.name&&!names.has(v.name)&&['啟用','預估','停用'].includes(v.status),'廠商名稱重複、空白或狀態錯誤')
 check(v.tax?/^\d{8}$/.test(v.tax)&&!tax.has(v.tax):v.status!=='啟用','請填寫不重複的八碼統編');names.add(v.name);tax.add(v.tax)}
 for(const p of s.plants){
 const id=p.area+'／'+p.name
 check(areas.includes(p.area)&&p.name&&!ids.has(id),id+' 廠區或廠名錯誤、重複');ids.add(id)
 check(p.q.length===4&&[...p.q,p.self].every(ok),id+' 數量須為非負整數')
 check(p.parts.length&&new Set(p.parts.map(r=>r[0])).size===p.parts.length,id+' 請選擇不重複的責任廠商')
 for(const [v,...q] of p.parts)check(s.vendors.some(x=>x.name===v&&x.status==='啟用')&&q.length===4&&q.every(ok),id+' 請確認廠商已啟用且分配量正確')
 p.q.forEach((n,i)=>check(n===sum(p.parts.map(r=>r[i+1])),id+' '+cats[i]+' 類分配量與廠處數量不符'))
 }
 check(s.start&&s.end&&s.start<=s.end,'請確認合約日期')
}
async function save(next,action,before,after,reason=''){
 validate(next)
 const data=JSON.stringify(next),detail=JSON.stringify({異動前:before,異動後:after},null,2)
 check(new Blob([data]).size<990000&&new Blob([detail]).size<990000,'資料超出單筆容量，請先匯出備份')
 await cloud.write({rev:rev+1,data},{action,detail,reason,date:today()})
 state=next;rev++;modal.close();filters=filters.map(()=>'');render()
}
const defaults=['一般重質液（每週）','一般輕質液及氣體（每季）','難以檢測及無洩漏型式輕質液及氣體（每年）','難以檢測及無洩漏型式重質液（每四年）']
const descriptions=s=>cats.map((_,i)=>s?.descriptions?.[i]||defaults[i])
function heading(code){
 const i=cats.indexOf(code)
 if(i<0)return esc(code)
 return '<b class=letter>'+code+'</b><span class=desc>'+esc(descriptions(state)[i])+'</span>'
}
function notes(){
 return '<aside class=notes><h2>檢測類別及管理備註</h2><div class=definitions>'+descriptions(state).map((t,i)=>'<div><b>'+cats[i]+'</b><span>'+esc(t)+'</span></div>').join('')+'</div><div class=policy><strong>廠商責任區管理原則</strong><div>'+esc(state.note||'尚無備註')+'</div></div></aside>'
}
function editor(){
 return '<fieldset><legend>檢測類別及管理備註</legend><div class=definitions>'+descriptions(state).map((t,i)=>field(cats[i]+' 類名稱及頻率','desc'+i,t)).join('')+'</div><label>廠商責任區管理原則<textarea id=note>'+esc(state.note)+'</textarea></label></fieldset>'
}
const contract=()=> 'RATT084　'+esc(state.start)+' ～ '+esc(state.end)+(state.estimate?'（預估）':'')
function totals(ps){return [...cats.map((_,i)=>sum(ps.map(p=>p.q[i]))),sum(ps.map(p=>sum(p.q))),sum(ps.map(p=>p.self))]}
const palette=[
 ['#dbeafe','#164582'],['#ffedd5','#893605'],['#d1fae5','#065440'],
 ['#ede9fe','#573297'],['#fce7f3','#922256'],['#fef3c7','#73450b']
]
function vendorLabel(name,index){
 const fixed=['睿科','榮讚','淇荃','汎美','華弘','高宇鑫'].indexOf(name)
 const hue=Array.from(name).reduce((a,c)=>(a*31+c.codePointAt(0))%360,0)
 const [bg,fg]=palette[fixed]||['hsl('+hue+' 65% 91%)','hsl('+hue+' 67% 24%)']
 const el=index===undefined?'span':'button'
 const attrs=index===undefined?'':' type="button" data-act="vendor" data-i="'+index+'"'
 return '<'+el+attrs+' class="vendor" style="background:'+bg+';color:'+fg+'">'+esc(name)+'</'+el+'>'
}
function grid(ps,print=false){
 return table(['項次','廠區','事業部','廠處名稱／聯絡人','成本代號','保養部門',...cats,'定檢合計','自檢','責任廠商'+(print?'／統編':'')],ps.map((p,i)=>'<tr>'+cells([i+1,p.area,p.dept])+'<td>'+(print?esc(p.name):btn(esc(p.name),'plant',state.plants.indexOf(p)))+'<br><small>'+esc(p.person+' '+p.ext)+'</small></td>'+cells([p.cost])+'<td>'+p.maint.split('、').map(x=>'<span>'+esc(x)+'</span>').join('、<wbr>')+'</td>'+[...p.q,sum(p.q),p.self].map(num).join('')+'<td>'+p.parts.map(([v,...q])=>print?esc(v+' '+state.vendors.find(x=>x.name===v).tax+' ('+q.join('/')+')'):vendorLabel(v)).join('<br>')+'</td></tr>').join(''),'<tfoot><tr><td colspan=6>合計　'+ps.length+' 處</td>'+totals(ps).map(num).join('')+'<td></td></tr></tfoot>')
}
function filter(){
 const ps=state.plants.filter(p=>[p.area,p.dept,p.name].every((x,i)=>!filters[i]||x===filters[i])&&(!filters[3]||p.parts.some(r=>r[0]===filters[3]))&&keys.map(k=>p[k]).join(' ').toLowerCase().includes(filters[4].toLowerCase()))
 $('#rows').innerHTML=grid(ps)
}
function render(){
 const {plants:ps,vendors:vs}=state
 app.innerHTML='<nav>'+tabs.map((t,i)=>btn(t,'tab',i,page===i?'on':'')).join('')+'</nav><div id=view></div>'+(page===5?'':notes())+'<small>雲端版本 '+rev+'　·　EHS 管理者</small>'
 const view=$('#view')
 if(page<2){
 view.innerHTML=(page?'':'<div class=cards><div class=card>合約廠商<strong>'+vs.filter(v=>v.status!=='停用').length+'</strong>家　<small>含預估 '+vs.filter(v=>v.status==='預估').length+' 家</small></div><div class=card>廠處責任區<strong>'+ps.length+'</strong>處　<small>涵蓋 '+new Set(ps.map(p=>p.area)).size+' 個廠區</small></div></div>')+
 '<div class=line>'+contract()+'<span class=push></span>'+(!rev?btn('首次載入 RATT084.json','seed','','primary'):'')+btn('Excel 匯入','import')+btn('Excel 匯出','export')+btn('PDF 完整總表','print')+btn('＋ 新增廠處','plant',-1,'primary')+'</div><section><div class=filters>'+[areas,[...new Set(ps.map(p=>p.dept))],ps.map(p=>p.name),vs.map(v=>v.name)].map((list,i)=>'<select aria-label="'+['廠區','事業部','廠處','責任廠商'][i]+'"><option value="">全部'+['廠區','事業部','廠處','責任廠商'][i]+'</option>'+opts(list,filters[i])+'</select>').join('')+'<input placeholder="廠名、聯絡人、部門代號" value="'+esc(filters[4])+'">'+btn('清除','clear')+'</div><div class=scroll id=rows></div><p class=tip>點選廠名編輯。表內顯示整廠數量，各廠商分配量請見「廠商資料與負責量」。</p></section>'
 $$('.filters select,.filters input').forEach((el,i)=>el.oninput=()=>{filters[i]=el.value;filter()});filter()
 }else if(page===2){
 view.innerHTML='<section><div class=line><b>各廠商責任分配</b><span class=push></span>'+btn('＋ 新增廠商','vendor',-1,'primary')+'</div>'+wrap(table(['廠商','統一編號','狀態','負責廠處數',...cats,'負責總量','廠處明細'],vs.map((v,i)=>{
 const list=ps.filter(p=>p.parts.some(r=>r[0]===v.name)),q=cats.map((_,j)=>sum(list.map(p=>p.parts.find(r=>r[0]===v.name)[j+1])))
 return '<tr><td>'+vendorLabel(v.name,i)+'</td>'+cells([v.tax||'待確認',v.status])+num(list.length)+[...q,sum(q)].map(num).join('')+'<td>'+list.map(p=>btn(esc(p.name),'plant',ps.indexOf(p))).join(' ')+'</td></tr>'}).join('')))+'<p>依各類實際分配量統計。共同負責的廠處各計一次，臨時支援不改變責任量。</p></section>'
 }else if(page===3)annual()
 else if(page===4)view.innerHTML='<section><div class=line>'+btn('＋ 登記支援','support','','primary')+'</div>'+wrap(table(['支援日期','廠處','原責任廠商','實際承攬廠商','支援原因'],state.support.map(r=>'<tr>'+cells(r.slice(0,2))+'<td>'+r[2].split('、').map(n=>vendorLabel(n)).join(' ')+'</td><td>'+vendorLabel(r[3])+'</td>'+cells(r.slice(4))+'</tr>').join('')))+'</section>'
 else if(page===5)view.innerHTML='<section><h2>中區設備元件 VOCs 檢測預約工程（RATT084）</h2><div class=grid>'+field('合約開始','start',state.start,'date')+field('合約結束','end',state.end,'date')+sel('期間狀態','estimate',['預估','確定'],state.estimate?'預估':'確定')+'</div>'+editor()+btn('儲存合約','contract','','primary')+'</section>'
 else {view.innerHTML='<section>讀取歷史版本中…</section>';cloud.history().then(rows=>{logs=rows;view.innerHTML='<section>'+wrap(table(['版本','操作時間','異動','原因','操作人',''],rows.map((r,i)=>'<tr>'+cells([r.rev,r.time?.toDate().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})||r.date,r.action,r.reason,r.user])+'<td>'+btn('查看前後資料','detail',i)+'</td></tr>').join('')))+'</section>'}).catch(error)}
}
const quantity=n=>'<input aria-label="數量" type=number min=0 step=1 value="'+esc(n)+'">',getQ=s=>$$(s+' input').map(x=>x.value===''?NaN:Number(x.value)),active=()=>state.vendors.filter(v=>v.status==='啟用').map(v=>v.name)
function plant(i){
 const old=state.plants[i],p=old||{q:[0,0,0,0],self:0,parts:[]}
 check(active().length,'請先建立啟用中的廠商')
 open(old?'編輯責任區 · '+p.name:'新增廠處','<div class=grid>'+keys.map((k,j)=>j?field(labels[j],k,p[k]):sel(labels[j],k,areas,p.area)).join('')+'</div><p>法定定檢數量　<small>自檢獨立計算</small></p>'+wrap(table([...cats,'合計','自檢'],'<tr id=base>'+p.q.map(n=>'<td>'+quantity(n)+'</td>').join('')+'<td id=total></td><td>'+quantity(p.self)+'</td></tr>'))+'<div class=line>責任廠商分配 '+btn('＋ 廠商','addpart')+btn('首家承接全部','full')+'</div><div class=scroll><table><thead><tr><th>廠商</th>'+cats.map(c=>'<th>'+heading(c)+'</th>').join('')+'<th></th></tr></thead><tbody id=parts></tbody></table></div><p id=diff></p>'+field('異動原因'+(old?'（必填）':''),'reason')+(old?btn('刪除廠處','deletePlant',i,'warn'):''),()=>{
 const next=copy(state),q=getQ('#base'),r={...Object.fromEntries(keys.map(k=>[k,val(k)])),self:q.pop(),q,parts:$$('#parts tr').map(tr=>[tr.querySelector('select').value,...[...tr.querySelectorAll('input')].map(x=>x.value===''?NaN:+x.value)])}
 check(!old||val('reason'),'請填寫異動原因');next.plants[old?i:next.plants.length]=r
 return save(next,(old?'修改':'新增')+'廠處 '+r.name,old,r,val('reason'))
 })
 if(p.parts.length)p.parts.forEach(addpart);else addpart()
 modal.oninput=diff;diff()
}
function addpart([v,...q]=['',0,0,0,0]){
 $('#parts').insertAdjacentHTML('beforeend','<tr><td><select>'+opts(active(),v||active().find(n=>!$$('#parts select').some(x=>x.value===n)))+'</select></td>'+q.map(n=>'<td>'+quantity(n)+'</td>').join('')+'<td>'+btn('移除','remove')+'</td></tr>')
 diff()
}
function diff(){
 if(!$('#base'))return
 const q=getQ('#base').slice(0,4),d=q.map((n,i)=>n-sum($$('#parts tr').map(tr=>+tr.querySelectorAll('input')[i].value)))
 $('#total').textContent=fmt(sum(q));$('#diff').textContent=d.some(x=>x!==0)?'待分配（負值表示超額）　'+d.map((n,i)=>cats[i]+' '+fmt(n)).join('　'):'各類分配量相符'
}
function vendor(i){
 const old=state.vendors[i],v=old||{}
 open(old?'編輯廠商':'新增廠商','<div class=grid>'+field('廠商名稱','vn',v.name)+field('統一編號','tax',v.tax)+sel('狀態','status',['啟用','預估','停用'],v.status)+'</div>'+(old?btn('刪除廠商','deleteVendor',i,'warn'):''),()=>{
 const next=copy(state),r={name:val('vn'),tax:val('tax'),status:val('status')}
 next.vendors[old?i:next.vendors.length]=r
 if(old)next.plants.forEach(p=>p.parts.forEach(row=>{if(row[0]===old.name)row[0]=r.name}))
 return save(next,'廠商資料 '+r.name,old,r)
 })
}
function support(){
 check(state.plants.length,'請先建立廠處')
 open('非責任區廠商支援',field('支援日期','sd',today(),'date')+sel('廠處','sp',state.plants.map(p=>p.area+'／'+p.name))+'<p id=origin></p>'+sel('實際承攬廠商','sv',[])+field('支援原因','why'),()=>{
 const next=copy(state),r=[val('sd'),val('sp'),$('#origin').textContent.slice(6),val('sv'),val('why')]
 check(r.every(Boolean),'請完整填寫支援資料');next.support.unshift(r);return save(next,'支援調度',null,r,r[4])
 })
 const update=()=>{const names=state.plants[$('#sp').selectedIndex].parts.map(r=>r[0]);$('#origin').textContent='原責任廠商　'+names.join('、');$('#sv').innerHTML=opts(active().filter(n=>!names.includes(n)))}
 $('#sp').onchange=update;update()
}
function annual(){
 const years=Object.keys(state.snap).sort(),optsY=['目前',...years.reverse()]
 $('#view').innerHTML='<section><div class=line>'+field('快照年度','year',today().slice(0,4),'number')+btn('建立年度快照','snapshot','','primary')+'<span class=push></span>'+sel('基準','from',optsY,years[0])+sel('比較','to',optsY,'目前')+'</div><div id=compare></div></section>'
 const update=()=>{
 if(!years.length){$('#compare').textContent='尚無年度快照。建立後即可比較各廠增減。';return}
 const get=id=>state.snap[val(id)]||state.plants,a=get('from'),b=get('to'),key=p=>p.area+'／'+p.name
 const row=(k,x,y)=>'<tr>'+cells([k])+x.map((n,i)=>'<td class=num>'+fmt(n)+' → '+fmt(y[i])+'<br>'+tag((y[i]>n?'+':'')+fmt(y[i]-n))+'</td>').join('')+'</tr>'
 $('#compare').innerHTML=wrap(table(['廠處',...cats,'定檢合計','自檢'],[...new Set([...a,...b].map(key))].map(k=>row(k,totals(a.filter(p=>key(p)===k)),totals(b.filter(p=>key(p)===k)))).join('')+row('總計',totals(a),totals(b))))
 };$('#from').onchange=$('#to').onchange=update;update()
}
function preview(s,source){
 validate(s)
 open('匯入預覽 · '+source,'<p>將更新廠處與廠商清單，保留歷年快照及支援紀錄。'+s.vendors.length+' 家，'+s.plants.length+' 處。定檢 '+fmt(totals(s.plants)[4])+'，自檢 '+fmt(totals(s.plants)[5])+'</p>'+wrap(table(['廠處',...cats,'自檢','責任廠商'],s.plants.map(p=>'<tr>'+cells([p.name,...p.q,p.self])+'<td>'+p.parts.map(r=>vendorLabel(r[0])).join(' ')+'</td></tr>').join(''))),()=>save(s,'匯入 '+source,{plants:state.plants,vendors:state.vendors},{plants:s.plants,vendors:s.vendors}),'確認匯入並儲存')
}
const heads=[...labels,...cats,'合計','自檢總量','廠商名稱','廠商統一編號','分配A','分配B','分配C','分配D']
async function excel(){
 const wb=new ExcelJS.Workbook()
 function sheet(name,head,rows){
 const ws=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});ws.addRows([head,...rows]);ws.columns.forEach((col,i)=>col.width=Math.max(14,Math.min(42,Math.max(...[head,...rows].map(r=>String(r[i]).length))*2+3)))
 ws.getRow(1).eachCell(c=>{c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF164955'}}});ws.autoFilter={from:{row:1,column:1},to:{row:1,column:head.length}}
 }
 sheet('責任區',heads,state.plants.flatMap(p=>p.parts.map(([v,...q])=>[...keys.map(k=>p[k]),...p.q,sum(p.q),p.self,v,state.vendors.find(x=>x.name===v).tax,...q])))
 sheet('廠商',['廠商名稱','統一編號','狀態'],state.vendors.map(v=>[v.name,v.tax,v.status]))
 sheet('年度快照',['年度',...heads.slice(0,13),'責任廠商與分配量'],Object.entries(state.snap).flatMap(([y,ps])=>ps.map(p=>[y,...keys.map(k=>p[k]),...p.q,sum(p.q),p.self,JSON.stringify(p.parts)])))
 sheet('支援調度',['日期','廠處','原責任廠商','實際承攬廠商','原因'],state.support)
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));a.download='RATT084_'+today()+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
async function loadFile(file,seed){
 if(seed){check(!rev,'僅限首次載入');const j=JSON.parse(await file.text());preview({...fresh(),plants:j.plants,vendors:j.vendors},'RATT084');return}
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await file.arrayBuffer())
 function rows(name,head){
 const ws=wb.getWorksheet(name),out=[];check(ws,'缺少工作表 '+name)
 ws.eachRow((row,i)=>{const r=head.map((_,j)=>row.getCell(j+1).text.trim());if(i===1)check(r.join()===head.join(),'請使用本系統匯出的 Excel 欄位');else if(r.some(Boolean))out.push(r)})
 return out
 }
 const s=copy(state);s.vendors=rows('廠商',['廠商名稱','統一編號','狀態']).map(([name,tax,status])=>({name,tax,status}));s.plants=[]
 const toN=x=>['','-'].includes(x)?0:Number(x.replaceAll(',',''))
 for(const r of rows('責任區',heads)){
 const p={...Object.fromEntries(keys.map((k,i)=>[k,r[i]])),q:r.slice(7,11).map(toN),self:toN(r[12])}
 check(sum(p.q)===toN(r[11])&&s.vendors.some(v=>v.name===r[13]&&v.tax===r[14]),p.name+' 合計或統編不符')
 let old=s.plants.find(x=>x.area===p.area&&x.name===p.name)
 if(!old){old={...p,parts:[]};s.plants.push(old)}
 check(JSON.stringify({...old,parts:undefined})===JSON.stringify(p),p.name+' 同廠資料不一致')
 old.parts.push([r[13],...r.slice(15).map(toN)])
 }
 check(s.plants.length,'責任區無資料');preview(s,'Excel')
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act]');if(!b||busy)return
 const a=b.dataset.act,i=+b.dataset.i
 busy=true;b.disabled=true
 try{
 if(a==='tab'){page=i;render()}
 if(a==='clear'){filters.fill('');render()}
 if(a==='close')modal.close()
 if(a==='save')await submit()
 if(a==='plant')plant(i)
 if(a==='vendor')vendor(i)
 if(a==='addpart'){check($$('#parts tr').length<active().length,'已達啟用廠商數量');addpart()}
 if(a==='remove'){b.closest('tr').remove();diff()}
 if(a==='full'){check($('#parts tr'),'請先新增廠商');$$('#parts input').forEach((x,j)=>x.value=j<4?getQ('#base')[j]:0);diff()}
 if(a==='support')support()
 if(a==='deletePlant'||a==='deleteVendor'){
 const next=copy(state),isP=a==='deletePlant',old=(isP?next.plants:next.vendors).splice(i,1)[0]
 if(isP)check(val('reason'),'請填寫刪除原因')
 if(confirm('確認刪除 '+old.name+'？'))await save(next,'刪除 '+old.name,old,null,isP?val('reason'):'')
 }
 if(a==='contract'){
 const fields=s=>({start:s.start,end:s.end,note:s.note,descriptions:descriptions(s),estimate:s.estimate}),next={...state,start:val('start'),end:val('end'),note:val('note'),descriptions:cats.map((_,i)=>val('desc'+i)),estimate:val('estimate')==='預估'}
 check(next.descriptions.every(Boolean),'請填妥四個類別的名稱及頻率')
 await save(next,'修改合約',fields(state),fields(next))
 }
 if(a==='snapshot'){
 const y=val('year');check(/^\d{4}$/.test(y)&&state.plants.length,'請輸入四位數年度並確認已有廠處');check(!state.snap[y],'此年度已有快照，保留原版本')
 if(confirm('以目前數量建立 '+y+' 年快照？'))await save({...state,snap:{...state.snap,[y]:state.plants}},'年度快照 '+y,null,state.plants)
 }
 if(a==='detail')open('第 '+logs[i].rev+' 版','<pre>'+esc(logs[i].detail)+'</pre>')
 if(a==='export')await excel()
 if(['seed','import'].includes(a)){
 const f=document.createElement('input');f.type='file';f.accept=a==='seed'?'.json':'.xlsx';f.onchange=()=>{if(f.files[0])loadFile(f.files[0],a==='seed').catch(error)};f.click()
 }
 if(a==='print'){
 $('#print').innerHTML='<h2>中區設備元件 VOCs 檢測工程廠商責任區</h2><p>'+contract()+'　廠商分配依 A／B／C／D 排列</p>'+grid(state.plants,true)+notes();window.print()
 }
 if(a==='login')await cloud.login()
 }catch(err){error(err)}finally{busy=false;b.disabled=false}
})
modal.addEventListener('close',()=>{modal.innerHTML='';modal.oninput=null;submit=null})
modal.oncancel=e=>{if(busy)e.preventDefault()}
try{
 cloud=await import('./cloud.js')
 $('#out').onclick=()=>cloud.logout().catch(error)
 cloud.watch(async user=>{
 modal.close();$('#print').innerHTML='';$('#out').hidden=user===null;state=null;rev=0;logs=[];page=0;filters.fill('')
 if(!user){app.innerHTML='<section>'+(user===false?'此帳號無管理權限，請先登出。':btn('使用 Google 管理帳號登入','login','','primary'))+'</section>';return}
 app.innerHTML='<section>正在讀取責任區資料…</section>'
 try{const doc=await cloud.read();if($('#out').hidden)return;state=doc?JSON.parse(doc.data):fresh();rev=doc?.rev||0;validate(state);render()}catch(e){app.innerHTML='<section>讀取失敗，請重新整理。'+esc(e.message)+'</section>'}
 })
}catch(e){app.innerHTML='<section>登入服務無法載入，請確認部署路徑與網路後重新整理。'+esc(e.message)+'</section>'}
