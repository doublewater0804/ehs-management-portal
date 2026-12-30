import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signInWithRedirect,getRedirectResult,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {getFirestore,query,where,collection,doc,addDoc,setDoc,updateDoc,deleteDoc,getDocs,getDocFromServer,getDocsFromServer,onSnapshot,serverTimestamp,writeBatch,runTransaction} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';
import {firebaseConfig,allowedEmail} from './config.js';
import {pad,validISO,localDate,parseSmart,monthOccurrences,visibleEndDate} from './logic.js?v=R0.4';
import {icsExport,icsImport} from './ics.js?v=R0.4';
import {officeDay,officeYearSupported} from './holidays.js?v=R0.1';
import {categoryColor,categoryTint,eventTimeText,sortDayEvents,orderedCategories} from './display.js?v=R0.6';
import {assertNoteSize,collectLegacyNotes,noteMigrationPlan,monthLabel} from './shared-notes.js?v=R0.5';
const $=id=>document.getElementById(id), now=localDate(), today=now, initialCategories=[{id:'meeting',name:'會議',color:'#2563eb',active:true},{id:'audit',name:'稽核',color:'#16a34a',active:true},{id:'training',name:'教育訓練',color:'#ea580c',active:true},{id:'other',name:'其他',color:'#9333ea',active:true}];
let auth,db,user,events=[],categories=[...initialCategories],month=Number(now.slice(5,7))-1,year=Number(now.slice(0,4)),selected=now,filter=new Set(),unsubs=[],pendingImport=[],smartRows=[],notificationSettings={enabled:true,defaultReminder:'off'},expandedDate=null,eventDetailCurrent=null,editorOriginalEvent=null,isSavingEvent=false,calendarLoading=true;
const root='ehs_smart_calendar_r0', eventsPath=`${root}/data/events`, categoriesPath=`${root}/data/categories`,settingsPath=`${root}/data/settings`,monthlyNotesPath=`${root}/data/monthly_notes`,sharedNotesPath=`${root}/data/shared_notes`;
let noteUnsub=null,noteOriginal='',noteDirty=false,notePending=false,noteLoaded=false,noteConflict=false,legacyPreview=null; 
const dateKey=(y,m,d)=>`${y}-${pad(m+1)}-${pad(d)}`;
function tell(message,error=false){$('notice').hidden=false;$('notice').textContent=message;$('notice').style.borderColor=error?'#e19494':'#e8bb82'}
function safe(fn){return async(...args)=>{try{await fn(...args)}catch(e){console.error(e);tell('操作失敗：'+(e?.message||e),true)}}}
function clean(s){return String(s??'')}
function txt(node,s){node.textContent=clean(s);return node}
function el(tag,cls,text){let n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
const validTime=s=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(s||''));
function normalizeTimeValue(raw){
 const value=String(raw??'').trim();
 if(!value)return '';
 if(/^\d{4}$/.test(value)){
  const normalized=`${value.slice(0,2)}:${value.slice(2)}`;
  return validTime(normalized)?normalized:null;
 }
 const match=value.match(/^(\d{1,2}):([0-5]\d)$/);
 if(!match)return null;
 const normalized=`${pad(Number(match[1]))}:${match[2]}`;
 return validTime(normalized)?normalized:null;
}
function setTimeError(id,message=''){
 const input=$(id),error=$(id+'Error');
 if(!input||!error)return;
 error.textContent=message;error.hidden=!message;
 input.setAttribute('aria-invalid',message?'true':'false');
}
function validateTimeInput(id){
 const input=$(id),normalized=normalizeTimeValue(input.value);
 if(normalized===null){setTimeError(id,'請輸入有效的 24 小時制時間，例如 14:30 或 1430。');return false;}
 input.value=normalized;setTimeError(id,'');return true;
}
function validEvent(e){
 if(!e.title?.trim())throw Error('請輸入活動名稱');
 if(!validISO(e.startDate))throw Error('開始日期不正確');
 if(e.endDate&&!validISO(e.endDate))throw Error('結束日期不正確');
 if(e.startTime&&!validTime(e.startTime))throw Error('開始時間格式不正確，請使用 24 小時制 HH:mm');
 if(e.endTime&&!validTime(e.endTime))throw Error('結束時間格式不正確，請使用 24 小時制 HH:mm');
 if(e.endTime&&!e.endDate)throw Error('填入結束時間時，需明確填寫結束日期');
 if(e.endTime&&!e.startTime)throw Error('填入結束時間時，需填開始時間');
 if(e.endDate&&e.endDate<e.startDate)throw Error('結束日期不得早於開始日期');
 if(e.endDate&&e.endTime&&`${e.endDate}T${e.endTime}`<=`${e.startDate}T${e.startTime}`)throw Error('結束時間必須晚於開始時間；跨日行程請確認結束日期');
 if(e.repeatUntil&&(!validISO(e.repeatUntil)||e.repeatUntil<e.startDate))throw Error('重複截止日期不正確');
 if(e.allDay&&(e.startTime||e.endTime))throw Error('全天行程不可設定開始或結束時間');
 if(!['none','daily','weekly','monthly'].includes(e.repeat||'none'))throw Error('重複規則不正確');
 if(e.reminder==='custom' && (!Number.isInteger(Number(e.reminderMinutes))||Number(e.reminderMinutes)<0||Number(e.reminderMinutes)>10080))throw Error('自訂提醒限 0～10080 分鐘');
 return e;
}
function assertOnline(){if(!db||!user)throw Error('請先完成 Google 登入');}
function snapshot(obj){if(!obj)return null;return Object.fromEntries(Object.entries(obj).filter(([k])=>!['createdAt','updatedAt'].includes(k)));}
function sourceEventSnapshot(event){if(!event)return null;const copy={...event};for(const key of ['occurrenceDate','isOccurrence','occurrenceStart'])delete copy[key];return copy;}
function comparableEvent(obj){
 if(!obj)return null;
 const ignored=new Set(['id','createdAt','occurrenceDate','isOccurrence','occurrenceStart']);
 const result=Object.fromEntries(Object.entries(obj).filter(([k])=>!ignored.has(k)).sort(([a],[b])=>a.localeCompare(b)));
 const updated=obj.updatedAt;
 if(updated&&typeof updated.toMillis==='function')result.updatedAt=`${updated.seconds??0}.${updated.nanoseconds??0}`;
 else if(updated instanceof Date)result.updatedAt=updated.toISOString();
 return result;
}
function eventFingerprint(obj){return JSON.stringify(comparableEvent(obj));}
// 新增仍沿用原 batch；修改／刪除以 transaction 比對版本，避免多人同時編輯時無聲覆蓋。
async function saveEvent(ev,id,expectedOld=null,smartTx=null){
 assertOnline();const normalized=validEvent({...ev});
 for(const key of ['id','createdAt','updatedAt','occurrenceDate','isOccurrence','occurrenceStart'])delete normalized[key];
 const old=id?(expectedOld||events.find(x=>x.id===id)):null;
 // R0.6.2：狀態不再由介面管理；編輯不寫入狀態，歷史欄位原樣保留。
 // 新增仍保留相容的預設值，ICS 與既有提醒程式無須變更。
 if(id)delete normalized.status;
 else if(!Object.prototype.hasOwnProperty.call(normalized,'status'))normalized.status='pending';
 if(id&&!old)throw Error('行程已不存在，請重新整理');
 const chosen=categories.find(c=>c.id===normalized.categoryId);
 if(!chosen||(!chosen.active&&(!id||old.categoryId!==chosen.id)))throw Error('請選擇目前啟用中的活動分類');
 const ref=id?doc(db,eventsPath,id):doc(collection(db,eventsPath));
 const record=doc(collection(db,`${root}/data/history`));
 const payload={...normalized,updatedAt:serverTimestamp(),updatedBy:user.email};
 if(!id){
  const batch=smartTx||writeBatch(db);payload.createdAt=serverTimestamp();
  batch.set(ref,payload);batch.set(record,{eventId:ref.id,action:'create',before:null,after:normalized,actor:user.email,at:serverTimestamp()});
  if(!smartTx)await batch.commit();return;
 }
 await runTransaction(db,async tx=>{
  const live=await tx.get(ref);
  if(!live.exists())throw Error('行程已不存在，請重新整理');
  if(eventFingerprint(live.data())!==eventFingerprint(old))throw Error('這筆行程已被其他使用者修改，為避免覆蓋資料，請關閉視窗並重新載入後再編輯。');
  tx.set(ref,payload,{merge:true});
  const after={...normalized};
  if(Object.prototype.hasOwnProperty.call(old,'status'))after.status=old.status;
  tx.set(record,{eventId:ref.id,action:'update',before:snapshot(old),after,actor:user.email,at:serverTimestamp()});
 });
}
async function removeEvent(id,expectedOld=null){
 assertOnline();const old=expectedOld||events.find(x=>x.id===id);
 if(!old)throw Error('找不到活動，請重新整理');
 const ref=doc(db,eventsPath,id),record=doc(collection(db,`${root}/data/history`));
 await runTransaction(db,async tx=>{
  const live=await tx.get(ref);
  if(!live.exists())throw Error('行程已不存在，可能已被其他使用者刪除');
  if(eventFingerprint(live.data())!==eventFingerprint(old))throw Error('這筆行程已被其他使用者修改，已停止刪除。請重新載入確認最新資料。');
  tx.delete(ref);
  tx.set(record,{eventId:id,action:'delete',before:snapshot(old),after:null,actor:user.email,at:serverTimestamp()});
 });
}
function activeCats(){return categories.filter(c=>c.active)}
function category(e){return categories.find(c=>c.id===e.categoryId)||{name:'未分類',color:'#9ca3af'}}
function dayNumber(iso){return Date.parse(`${iso}T00:00:00Z`)/86400000}
function dateAt(number){return new Date(number*86400000).toISOString().slice(0,10)}
function shiftDate(iso,days){return dateAt(dayNumber(iso)+days)}
function occurrenceEndDate(ev){
 const occurrenceStart=ev.occurrenceStart||ev.startDate;
 const originalEnd=visibleEndDate(ev);
 if(!originalEnd)return occurrenceStart;
 return shiftDate(occurrenceStart,dayNumber(originalEnd)-dayNumber(ev.startDate));
}
function crossDayLabel(ev){
 const start=ev.occurrenceStart||ev.startDate,end=occurrenceEndDate(ev);
 if(!end||end<=start)return '';
 return ev.occurrenceDate===start?'跨日開始':'跨日延續';
}
function matchesSearch(ev,q){
 if(!q)return true;
 const cat=category(ev);
 return [ev.title,ev.location,ev.owner,ev.description,cat.name].some(v=>String(v||'').toLowerCase().includes(q));
}
function updateSearchStatus(){const q=$('search').value.trim();$('clearSearch').hidden=!q;const count=q?shownEvents().length:0;$('searchStatus').hidden=!q;$('searchStatus').textContent=q?(count?`找到 ${count} 筆符合行程`:'查無符合行程'):'';}
function render(){renderCategories();renderCalendar();renderDay();updateSearchStatus();}
function renderCategories(){
 const area=$('categories');area.replaceChildren();
 orderedCategories(categories).forEach(c=>{
  let label=el('label','catToggle');let input=document.createElement('input');input.type='checkbox';input.checked=!filter.has(c.id);
  input.addEventListener('change',()=>{if(input.checked)filter.delete(c.id);else filter.add(c.id);expandedDate=null;renderCalendar();renderDay();updateSearchStatus();});
  label.append(input);const dot=el('i','dot');dot.style.background=categoryColor(c.color);
  label.append(dot,txt(el('span'),c.name+(c.active?'':'（停用）')));area.append(label);
 });
}
function shownEvents(){
 const q=$('search').value.trim().toLowerCase();
 return monthOccurrences(events,year,month).filter(e=>!filter.has(e.categoryId)&&matchesSearch(e,q));
}
function renderCalendar(){
 const cal=$('calendar');cal.replaceChildren();
 $('monthLabel').textContent=`${year} 年 ${month+1} 月`;
 $('calendarHeading').textContent=`${year} 年 ${month+1} 月｜月份行事曆`;
 $('holidayStatus').textContent=officeYearSupported(year)?'依行政院人事行政總處政府行政機關辦公日曆（核定年度）標示；非民間企業個別休假規定。':`${year} 年尚未提供已核對的政府辦公日曆資料，暫不標示上班／休假底色。`;
 $('calendarLoading').hidden=!calendarLoading;cal.hidden=calendarLoading;
 if(calendarLoading)return;
 const day0=new Date(Date.UTC(year,month,1)).getUTCDay();
 const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
 const count=Math.ceil((day0+last)/7)*7;
 const view=shownEvents(),byDate=new Map();
 for(const ev of view){if(!byDate.has(ev.occurrenceDate))byDate.set(ev.occurrenceDate,[]);byDate.get(ev.occurrenceDate).push(ev);}
 const q=$('search').value.trim();
 for(let idx=0;idx<count;idx++){
  const d=idx-day0+1,cell=el('div','day');
  if(d<1||d>last){cell.classList.add('other');cal.append(cell);continue;}
  const iso=dateKey(year,month,d),office=officeDay(iso),same=sortDayEvents(byDate.get(iso)||[]);
  cell.classList.add(`office-${office.kind}`);
  const weekday=new Date(Date.UTC(year,month,d)).getUTCDay();if(weekday===0||weekday===6)cell.classList.add('weekend');
  if(iso===today)cell.classList.add('today');if(iso===selected)cell.classList.add('selected');
  const isExpanded=expandedDate===iso;if(isExpanded)cell.classList.add('expanded');
  if(q&&same.length)cell.classList.add('search-hit');
  cell.tabIndex=0;cell.setAttribute('role','button');cell.setAttribute('aria-label',`${iso}${office.label?' '+office.label:''}，${same.length} 筆行程`);
  const head=el('div','dayHead');head.append(el('span','dayNum',String(d)));
  if(same.length)head.append(el('span','dayCount',`${same.length} 件`));
  cell.append(head);
  if(office.label)cell.append(el('small','holidayName',office.label));
  cell.addEventListener('click',()=>{selected=iso;if(expandedDate&&expandedDate!==iso)expandedDate=null;renderCalendar();renderDay()});
  cell.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selected=iso;if(expandedDate&&expandedDate!==iso)expandedDate=null;renderCalendar();renderDay()}});
  const visible=isExpanded?same:same.slice(0,4);
  visible.forEach(ev=>{
   const cat=category(ev),color=categoryColor(cat.color),time=eventTimeText(ev);
   const pill=el('button','eventPill');pill.type='button';
   pill.style.backgroundColor=categoryTint(color,0.88);pill.style.borderLeftColor=color;
   const meta=el('span','eventMeta');meta.append(el('span','eventCategoryLabel',cat.name),el('span','eventTime',time));
   const cross=crossDayLabel(ev);if(cross){const marker=el('span','eventCrossTag',cross==='跨日開始'?'起':'續');marker.title=cross;meta.append(marker);}
   if(ev.repeat&&ev.repeat!=='none'){const repeat=el('span','eventRepeatMark','↻');repeat.title=`重複：${ev.repeat==='daily'?'每天':ev.repeat==='weekly'?'每週':'每月'}`;meta.append(repeat);}
   const title=el('span','eventTitle',ev.title);pill.append(meta,title);
   pill.title=[cat.name,time,ev.title,cross].filter(Boolean).join('｜');
   pill.addEventListener('click',e=>{e.stopPropagation();openEventDetails(ev)});cell.append(pill);
  });
  if(same.length>4){
   const more=el('button','showMore',isExpanded?'收合行程':`另有 ${same.length-4} 件`);more.type='button';
   more.addEventListener('click',e=>{e.stopPropagation();selected=iso;expandedDate=isExpanded?null:iso;renderCalendar();renderDay()});cell.append(more);
  }
  cal.append(cell);
 }
}
function renderDay(){
 const area=$('detail');area.replaceChildren();
 const same=sortDayEvents(shownEvents().filter(e=>e.occurrenceDate===selected));
 $('detailTitle').textContent=`${selected}｜當日行程（${same.length} 件）`;
 if(!same.length)area.append(el('p','emptyDetail','當日尚無符合條件的行程，可使用上方「當日行程新增」建立。'));
 for(const ev of same){
  const cat=category(ev),color=categoryColor(cat.color),row=el('div','detailItem'),button=el('button','detailEvent');button.type='button';
  button.style.backgroundColor=categoryTint(color);button.style.borderLeftColor=color;
  const tag=el('span','detailCategory',cat.name);tag.style.borderColor=color;tag.style.backgroundColor=categoryTint(color,0.70);button.append(tag);
  button.append(el('span','detailTime',eventTimeText(ev)));
  const cross=crossDayLabel(ev);if(cross)button.append(el('span','detailCrossTag',cross));
  button.append(el('span','detailEventTitle',ev.title));
  if(ev.location)button.append(el('span','detailLocation',ev.location));
  button.addEventListener('click',()=>openEventDetails(ev));row.append(button);area.append(row);
 }
 $('addToday').disabled=!user;
}
function setView(y,m,dateToSelect=null){
 year=y;month=m;selected=dateToSelect||dateKey(year,month,1);expandedDate=null;render();
}
function occurrenceDateText(ev){
 const start=ev.occurrenceStart||ev.startDate,end=occurrenceEndDate(ev);
 return end&&end!==start?`${start} ～ ${end}`:start;
}
function occurrenceTimeText(ev){
 if(ev.allDay)return '全天';
 const start=ev.startTime||'未設定時間';
 return ev.endTime?`${start} ～ ${ev.endTime}`:start;
}
function appendDetailField(area,label,value,extraClass=''){
 const row=el('div','eventDetailField'+(extraClass?' '+extraClass:''));row.append(el('div','eventDetailLabel',label),el('div','eventDetailValue',value||'未設定'));area.append(row);
}
function openEventDetails(ev){
 eventDetailCurrent=ev?{...ev}:null;const body=$('eventDetailBody');body.replaceChildren();
 $('eventDetailTitle').textContent=ev.title||'行程詳細資料';
 appendDetailField(body,'日期',occurrenceDateText(ev));
 appendDetailField(body,'時間',occurrenceTimeText(ev));
 appendDetailField(body,'分類',category(ev).name);
 appendDetailField(body,'地點',ev.location);
 appendDetailField(body,'負責人',ev.owner);
 appendDetailField(body,'備註',ev.description,'multiline');
 const repeat=ev.repeat&&ev.repeat!=='none'?`${ev.repeat==='daily'?'每天':ev.repeat==='weekly'?'每週':'每月'}${ev.repeatUntil?'，至 '+ev.repeatUntil:'，未設定截止日期'}`:'不重複';
 appendDetailField(body,'重複設定',repeat);
 $('eventDetailDialog').showModal();
}
function updateAllDayFields(){
 const allDay=$('editorForm').elements.allDay.checked;
 document.querySelectorAll('[data-time-field]').forEach(field=>field.hidden=allDay);
 if(allDay){$('startTime').value='';$('endTime').value='';setTimeError('startTime','');setTimeError('endTime','');document.querySelectorAll('.timePickerPanel').forEach(panel=>panel.hidden=true);}
}
function syncTimePicker(id){
 const input=$(id),field=input.closest('.timeField'),hour=field?.querySelector('[data-time-part="hour"]'),minute=field?.querySelector('[data-time-part="minute"]');
 if(!hour||!minute)return;
 const normalized=normalizeTimeValue(input.value)||'00:00';hour.value=normalized.slice(0,2);minute.value=normalized.slice(3,5);
}
function setupTimePickers(){
 for(const id of ['startTime','endTime']){
  const input=$(id),field=input.closest('.timeField'),panel=field.querySelector('.timePickerPanel'),hour=panel.querySelector('[data-time-part="hour"]'),minute=panel.querySelector('[data-time-part="minute"]');
  for(let h=0;h<24;h++)hour.add(new Option(pad(h),pad(h)));
  for(let m=0;m<60;m++)minute.add(new Option(pad(m),pad(m)));
  field.querySelector('.timePickerToggle').addEventListener('click',()=>{
   document.querySelectorAll('.timePickerPanel').forEach(p=>{if(p!==panel)p.hidden=true;});syncTimePicker(id);panel.hidden=!panel.hidden;
  });
  input.addEventListener('input',()=>{setTimeError(id,'');input.setAttribute('aria-invalid','false');const v=normalizeTimeValue(input.value);if(v)syncTimePicker(id);});
  input.addEventListener('blur',()=>{if(input.value.trim())validateTimeInput(id);});
  panel.querySelector('[data-time-cancel]').addEventListener('click',()=>{panel.hidden=true;});
  panel.querySelector('[data-time-apply]').addEventListener('click',()=>{
   input.value=`${hour.value}:${minute.value}`;panel.hidden=true;setTimeError(id,'');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.focus();
  });
 }
 document.addEventListener('click',e=>{if(!e.target.closest('.timeField'))document.querySelectorAll('.timePickerPanel').forEach(p=>p.hidden=true);});
}
function openEditor(ev=null,date=selected){
 if(!user)return tell('請先登入',true);
 editorOriginalEvent=sourceEventSnapshot(ev);
 const form=$('editorForm');form.reset();form.elements.id.value=ev?.id||'';
 form.elements.title.value=ev?.title||'';form.elements.startDate.value=ev?.startDate||date;
 form.elements.startTime.value=ev?.startTime||'';form.elements.endDate.value=ev?.endDate||'';form.elements.endTime.value=ev?.endTime||'';
 form.elements.location.value=ev?.location||'';form.elements.owner.value=ev?.owner||'';form.elements.description.value=ev?.description||'';
 form.elements.reminder.value=ev?.reminder||notificationSettings.defaultReminder||'off';
 form.elements.reminderMinutes.value=ev?.reminderMinutes??60;form.elements.repeat.value=ev?.repeat||'none';form.elements.repeatUntil.value=ev?.repeatUntil||'';form.elements.allDay.checked=!!ev?.allDay;
 let sel=form.elements.categoryId;sel.replaceChildren();const choices=categories.filter(c=>c.active||c.id===ev?.categoryId);
 for(let c of choices)sel.add(new Option(c.name+(c.active?'':'（停用）'),c.id));
 sel.value=ev?.categoryId||(choices.find(c=>c.id==='other')?.id||choices[0]?.id||'');
 $('editorTitle').textContent=ev?(ev.repeat&&ev.repeat!=='none'?'編輯重複行程（整個系列）':'編輯行程'):'新增行程';
 $('deleteEvent').hidden=!ev;setTimeError('startTime','');setTimeError('endTime','');syncTimePicker('startTime');syncTimePicker('endTime');updateAllDayFields();
 $('editorDialog').showModal();
}
function editorPayload(){
 const f=$('editorForm').elements;
 return Object.fromEntries(['title','startDate','startTime','endDate','endTime','location','owner','description','reminder','reminderMinutes','categoryId','repeat','repeatUntil'].map(k=>[k,k==='startTime'||k==='endTime'?(normalizeTimeValue(f[k].value)??f[k].value):f[k].value.trim()]).concat([['allDay',f.allDay.checked]]));
}
$('editorForm').addEventListener('submit',async e=>{
 e.preventDefault();if(isSavingEvent)return;
 if(!$('editorForm').elements.allDay.checked){
  if(!validateTimeInput('startTime')||!validateTimeInput('endTime'))return;
  const f=$('editorForm').elements,start=f.startTime.value,end=f.endTime.value,endDate=f.endDate.value;
  if(end&&!endDate){setTimeError('endTime','填寫結束時間時，請先設定結束日期。');return;}
  if(end&&!start){setTimeError('startTime','已填寫結束時間，請補上開始時間。');return;}
  if(end&&endDate===f.startDate.value&&end<=start){setTimeError('endTime','結束時間必須晚於開始時間；跨日行程請設定正確的結束日期。');return;}
 }
 const saveButton=$('editorForm').querySelector('button[type="submit"]');isSavingEvent=true;saveButton.disabled=true;saveButton.textContent='儲存中…';
 try{
  const id=$('editorForm').elements.id.value;await saveEvent(editorPayload(),id||null,editorOriginalEvent);
  $('editorDialog').close();editorOriginalEvent=null;tell('行程已儲存');
 }catch(err){console.error(err);tell('儲存失敗：'+(err?.message||err),true);}
 finally{isSavingEvent=false;saveButton.disabled=false;saveButton.textContent='儲存';}
});
$('deleteEvent').addEventListener('click',safe(async()=>{
 assertOnline();let id=$('editorForm').elements.id.value,old=events.find(e=>e.id===id);
 if(!id||!confirm(`確定刪除「${old?.title}」${old?.repeat&&old.repeat!=='none'?'的整個重複系列':''}？將保留變更歷史。`))return;
 await removeEvent(id,editorOriginalEvent);$('editorDialog').close();editorOriginalEvent=null;tell('行程已刪除，操作紀錄已保留');
}));
$('detailEdit').addEventListener('click',()=>{const ev=eventDetailCurrent;if(!ev)return;$('eventDetailDialog').close();openEditor(ev);});
$('detailDelete').addEventListener('click',safe(async()=>{
 const ev=eventDetailCurrent;if(!ev)return;
 if(!confirm(`確定刪除「${ev.title}」${ev.repeat&&ev.repeat!=='none'?'的整個重複系列':''}？將保留變更歷史。`))return;
 await removeEvent(ev.id,sourceEventSnapshot(ev));$('eventDetailDialog').close();eventDetailCurrent=null;tell('行程已刪除，操作紀錄已保留');
}));
$('detailClose').addEventListener('click',()=>{$('eventDetailDialog').close();eventDetailCurrent=null;});
$('allDayToggle').addEventListener('change',updateAllDayFields);
setupTimePickers();
for(let m=1;m<=12;m++)$('monthValue').add(new Option(`${m} 月`,String(m).padStart(2,'0')));

// R0.6.4：只依原始開始日期和名稱判斷，不展開週期行程。
const smartKey=e=>JSON.stringify([e.startDate,clean(e.title).trim()]);
let smartBusy=false,feedbackTimer;
function feedback(message,kind='success',host=document.body){
 const box=$('saveFeedback');
 clearTimeout(feedbackTimer);
 host.append(box);box.className=kind;box.textContent=message;box.hidden=false;
 feedbackTimer=setTimeout(()=>{box.hidden=true},3000);
}
function blockDialog(dialog,locked){
 dialog.querySelectorAll('button,input,textarea,select').forEach(n=>{
  if(locked&&!n.disabled){n.disabled=true;n.dataset.waiting='1'}
  else if(!locked&&n.dataset.waiting){n.disabled=false;delete n.dataset.waiting}
 });
}
function smartCount(){
 const n=smartRows.filter(Boolean).length,b=$('saveSmart');
 if(b){b.textContent=`確認儲存 ${n} 筆`;b.disabled=!n}
}
function onlineCheck(){
 assertOnline();if(navigator.onLine===false)throw Error('目前離線，請恢復網路連線後重試。');
}
// 兩個視窗同時送出時，後寫入者須重新讀取日期清單再比對。
async function commitSmart(rows){
 const gate=doc(db,settingsPath,'smartSaveRevision');
 const dates=[...new Set(rows.map(e=>e.startDate))];
 for(let attempt=0;attempt<4;attempt++){
  const revision=(await getDocFromServer(gate)).data()?.revision||0;
  const keys=new Set();
  for(let i=0;i<dates.length;i+=30){
   const snap=await getDocsFromServer(query(collection(db,eventsPath),where('startDate','in',dates.slice(i,i+30))));
   snap.docs.forEach(s=>keys.add(smartKey(s.data())));
  }
  const fresh=rows.filter(r=>{
   const k=smartKey(r);if(keys.has(k))return false;keys.add(k);return true;
  });
  if(!fresh.length)return 0;
  if(fresh.length>240)throw Error('一次最多新增 240 筆，請分批儲存。');
  const saved=await runTransaction(db,async tx=>{
   const latest=await tx.get(gate);
   if((latest.data()?.revision||0)!==revision)return false;
   for(const r of fresh)await saveEvent(r,null,null,tx);
   tx.set(gate,{revision:revision+1});
   return true;
  });
  if(saved)return fresh.length;
 }
 throw Error('其他視窗正在新增行程，請稍後再試。');
}
$('quickDialog').oncancel=e=>{if(smartBusy)e.preventDefault()};
$('quickForm').onsubmit=e=>e.preventDefault();
$('smartText').oninput=()=>{smartRows=[];$('smartPreview').replaceChildren()};
async function submitSmart(){
 if(smartBusy)return;
 smartBusy=true;
 const dialog=$('quickDialog'),btn=$('saveSmart');
 blockDialog(dialog,true);btn.textContent='儲存中…';
 $('smartError')?.remove();$('saveFeedback').hidden=true;
 try{
  onlineCheck();
  const rows=smartRows.filter(Boolean).map(v=>{
   const startTime=normalizeTimeValue(v.startTime);
   if(startTime===null)throw Error(`「${v.title}」時間格式不正確，請使用 HH:mm 或 HHmm`);
   return validEvent({...v,startTime,title:v.title.trim()});
  });
  if(!rows.length)throw Error('請先加入行程');
  const n=await commitSmart(rows),skip=rows.length-n;
  if(!n){
   feedback(`已有相同行程，重複略過 ${skip} 筆`,'warning',dialog);
   return;
  }
  dialog.close();
  feedback(skip?`✓ 成功 ${n} 筆，重複略過 ${skip} 筆`:`✓ 已成功儲存 ${n} 筆行程`);
 }catch(e){
  const error=el('p','smartError','儲存失敗：'+e.message);error.id='smartError';error.setAttribute('role','alert');
  btn.before(error);error.scrollIntoView({block:'nearest'});
 }finally{
  smartBusy=false;blockDialog(dialog,false);smartCount();
 }
}
const review=$('duplicateReview'),list=$('duplicateList'),removeSelected=$('removeSelected');
let duplicateBusy=false;
review.oncancel=e=>{if(duplicateBusy)e.preventDefault()};
function selection(){
 const chosen=[...list.querySelectorAll('input:checked')];
 removeSelected.disabled=!chosen.length||duplicateBusy;
 removeSelected.textContent=`刪除勾選的 ${chosen.length} 筆`;
 return chosen;
}
function showDuplicates(docs){
 const byKey=new Map();
 for(const s of docs){
  const r={...s.data(),id:s.id};
  if(!validISO(r.startDate)||!clean(r.title).trim())continue;
  const k=smartKey(r);if(!byKey.has(k))byKey.set(k,[]);
  byKey.get(k).push(r);
 }
 const groups=[...byKey.values()].filter(a=>a.length>1).sort((a,b)=>b[0].startDate.localeCompare(a[0].startDate));
 list.replaceChildren();
 $('dupStatus').textContent=groups.length?`共 ${groups.length} 組。時間不同也會列出，請只勾選不要的行程，每組至少保留一筆。`:'查無日期及名稱相同的行程。';
 for(const group of groups){
  group.sort((a,b)=>(a.createdAt?.seconds||0)-(b.createdAt?.seconds||0));
  const field=el('fieldset');field.append(el('legend','',group[0].startDate+'　'+group[0].title));
  for(const r of group){
   const label=el('label'),box=el('input');box.type='checkbox';box.row=r;
   const repeat={daily:'每日',weekly:'每週',monthly:'每月'}[r.repeat];
   const created=r.createdAt?.toDate?.().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'});
   label.append(box,el('span','',[
    r.allDay?'全天':r.startTime||'未設定時間',r.endDate||r.endTime?`至 ${r.endDate||''} ${r.endTime||''}`:'',
    categories.find(c=>c.id===r.categoryId)?.name||r.categoryId,r.location,r.owner,r.description,
    repeat?`⚠ ${repeat}重複${r.repeatUntil?'至 '+r.repeatUntil:''}，刪除將移除整個系列`:'',
    created?'建立於 '+created:'',`編號 ${r.id.slice(-6)}`
   ].filter(Boolean).join('　')));
   field.append(label);
   box.onchange=()=>{
    if(!field.querySelector('input:not(:checked)')){box.checked=false;feedback('每組至少保留一筆行程','warning',review)}
    selection();
   };
  }
  list.append(field);
 }
}
async function scanDuplicates(){
 if(duplicateBusy)return;
 duplicateBusy=true;list.replaceChildren();selection();
 $('dupStatus').textContent='正在檢查全部月份…';
 if(!review.open)review.showModal();
 try{
  onlineCheck();const snap=await getDocsFromServer(collection(db,eventsPath));
  if(review.open&&user)showDuplicates(snap.docs);
 }catch(e){$('dupStatus').textContent='檢查失敗：'+e.message}
 finally{duplicateBusy=false;selection()}
}
$('checkDuplicates').onclick=scanDuplicates;
removeSelected.onclick=async()=>{
 if(duplicateBusy)return;
 const chosen=selection();
 if(!chosen.length)return;
 const groups=[...new Set(chosen.map(b=>b.closest('fieldset')))];
 const checks=groups.flatMap(f=>[...f.querySelectorAll('input')]);
 if(chosen.length>240)return alert('請分批刪除，每次最多 240 筆。');
 const details=chosen.map(({row:r})=>`${r.startDate} ${r.startTime||''} ${r.title}${r.repeat&&r.repeat!=='none'?'（整個重複系列）':''}`).join('\n');
 if(!confirm(`確定刪除以下 ${chosen.length} 筆行程？將保留操作紀錄。\n${details}`))return;
 duplicateBusy=true;blockDialog(review,true);removeSelected.textContent='刪除中…';
 try{
  onlineCheck();
  await runTransaction(db,async tx=>{
   for(const {row} of checks){
    const live=await tx.get(doc(db,eventsPath,row.id));
    if(!live.exists()||eventFingerprint(live.data())!==eventFingerprint(row))throw Error('資料已變動，請關閉後重新檢查。');
   }
   for(const {row} of chosen){
    tx.delete(doc(db,eventsPath,row.id));
    tx.set(doc(collection(db,`${root}/data/history`)),{eventId:row.id,action:'delete',before:snapshot(row),after:null,actor:user.email,at:serverTimestamp()});
   }
  });
  review.close();feedback(`✓ 已刪除 ${chosen.length} 筆重複行程`);
 }catch(e){$('dupStatus').textContent='刪除失敗：'+e.message;review.scrollTop=0}
 finally{duplicateBusy=false;blockDialog(review,false);selection()}
};
review.onclose=()=>list.replaceChildren();


$('quickAdd').onclick=()=>{$('saveFeedback').hidden=true;if(!user)return tell('請先登入',true);$('smartText').value='';$('smartPreview').replaceChildren();$('quickDialog').showModal()};
$('parseSmart').onclick=()=>{const {items,errors}=parseSmart($('smartText').value);smartRows=items;$('smartPreview').replaceChildren();if(errors.length)$('smartPreview').append(el('p','muted',`需修正：${errors.join('；')}`));items.forEach((v,i)=>{const r=el('div','previewRow');const active=activeCats();if(!active.some(c=>c.id===v.categoryId))v.categoryId=active.find(c=>c.id==='other')?.id||active[0]?.id||'';for(const [type,key] of [['date','startDate'],['time','startTime'],['text','title']]){let inp=el('input');inp.type=type==='time'?'text':type;if(type==='time'){inp.inputMode='numeric';inp.maxLength=5;inp.placeholder='HH:mm（或 HHmm）';}inp.value=v[key]||'';inp.setAttribute('aria-label',key);inp.oninput=()=>{smartRows[i][key]=inp.value};inp.onblur=()=>{if(type==='time'){const normalized=normalizeTimeValue(inp.value);if(normalized===null)inp.setCustomValidity('請輸入 24 小時制 HH:mm');else{inp.setCustomValidity('');inp.value=normalized;smartRows[i][key]=normalized;}}};r.append(inp)}let del=el('button','','移除');del.type='button';del.onclick=()=>{smartRows[i]=null;r.remove();smartCount()};const csel=el('select');for(const c of active)csel.add(new Option(c.name,c.id));csel.value=v.categoryId;csel.onchange=()=>smartRows[i].categoryId=csel.value;r.append(csel,del);if(v.repeat&&v.repeat!=='none')r.append(el('small','muted',`重複：${v.repeat==='monthly'?'每月':v.repeat==='weekly'?'每週':'每天'}（編輯時可調整）`));$('smartPreview').append(r)});if(items.length){let btn=el('button','primary',`確認儲存 ${items.length} 筆`);btn.type='button';btn.id='saveSmart';btn.onclick=submitSmart;$('smartPreview').append(btn)}};
function renderCategoryRows(){const area=$('categoryRows');area.replaceChildren();for(const c of categories){let row=el('div','catRow'),name=el('input'),color=el('input');name.type='text';name.value=c.name;color.type='color';color.value=c.color;let used=events.some(e=>e.categoryId===c.id);let save=el('button','','儲存'),toggle=el('button','',c.active?'停用':'啟用');save.onclick=safe(async()=>{assertOnline();if(!name.value.trim())throw Error('分類名稱不可空白');if(categories.some(x=>x.id!==c.id&&x.name===name.value.trim()))throw Error('分類名稱重複');await setDoc(doc(db,categoriesPath,c.id),{name:name.value.trim(),color:color.value,active:c.active});tell('分類已修改')});toggle.onclick=safe(async()=>{assertOnline();await setDoc(doc(db,categoriesPath,c.id),{name:c.name,color:c.color,active:!c.active});tell('分類已更新')});row.append(name,color,save,toggle);if(!used&&!initialCategories.some(x=>x.id===c.id)){let del=el('button','danger','刪除');del.onclick=safe(async()=>{assertOnline();if(!confirm('刪除此未使用分類？'))return;await deleteDoc(doc(db,categoriesPath,c.id))});row.append(del)}else if(used)row.append(el('small','muted','已使用：不可刪除'));area.append(row)}}
$('manageCategories').onclick=()=>{if(!user)return tell('請先登入',true);renderCategoryRows();$('categoryDialog').showModal()};
$('categoryForm').addEventListener('submit',safe(async e=>{e.preventDefault();assertOnline();let form=e.target, name=form.elements.name.value.trim(),color=form.elements.color.value;if(!name||categories.some(c=>c.name===name))throw Error('名稱不可空白或重複');await setDoc(doc(collection(db,categoriesPath)),{name,color,active:true});form.reset()}));
function renderNotificationSettings(){
 const f=$('notificationForm');if(!f)return;
 f.elements.enabled.checked=notificationSettings.enabled!==false;
 f.elements.defaultReminder.value=notificationSettings.defaultReminder||'off';
}
$('manageNotifications').onclick=()=>{if(!user)return tell('請先登入',true);renderNotificationSettings();$('notificationDialog').showModal()};
$('notificationForm').addEventListener('submit',safe(async e=>{
 e.preventDefault();assertOnline();const f=e.target;
 await setDoc(doc(db,settingsPath,'reminders'),{enabled:f.elements.enabled.checked,defaultReminder:f.elements.defaultReminder.value,updatedAt:serverTimestamp(),updatedBy:user.email});
 $('notificationDialog').close();tell('已儲存提醒設定');
}));
$('showHistory').onclick=safe(async()=>{
 assertOnline();const id=$('editorForm').elements.id.value;if(!id)return;
 const s=await getDocs(collection(db,`${root}/data/history`));
 const list=s.docs.map(x=>x.data()).filter(x=>x.eventId===id).sort((a,b)=>(b.at?.toMillis()||0)-(a.at?.toMillis()||0)).slice(0,30);
 const area=$('historyRows');area.replaceChildren();
 for(const e of list){let d=e.at?.toDate()?.toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hourCycle:'h23'})||'未記錄時間';area.append(el('div','detailItem',`${d}｜${e.action==='create'?'新增':e.action==='update'?'修改':'刪除'}｜${e.actor||''}`));}
 if(!list.length)area.append(el('p','muted','尚無操作紀錄'));
 $('historyDialog').showModal();
});
document.querySelectorAll('.closeDialog').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
$('prevMonth').onclick=()=>setView(month===0?year-1:year,(month+11)%12);
$('nextMonth').onclick=()=>setView(month===11?year+1:year,(month+1)%12);
$('thisMonth').onclick=()=>setView(Number(now.slice(0,4)),Number(now.slice(5,7))-1,today);
$('monthLabel').onclick=()=>{
 $('monthYear').value=year;$('monthValue').value=String(month+1).padStart(2,'0');$('monthPickerDialog').showModal();
};
$('monthPickerForm').addEventListener('submit',e=>{
 e.preventDefault();const y=Number($('monthYear').value),m=Number($('monthValue').value);
 if(!Number.isInteger(y)||y<1900||y>2100||!Number.isInteger(m)||m<1||m>12){tell('請輸入有效的年份及月份',true);return;}
 setView(y,m-1);$('monthPickerDialog').close();
});
$('jumpToDate').onclick=()=>{
 const date=$('jumpDate').value;if(!validISO(date)){tell('請先選擇有效日期',true);return;}
 setView(Number(date.slice(0,4)),Number(date.slice(5,7))-1,date);$('jumpDate').value='';
};
$('search').oninput=()=>render();
$('clearSearch').onclick=()=>{$('search').value='';render();$('search').focus();};
$('icsImport').onclick=()=>{if(!user)return tell('請先登入',true);$('icsFile').click()};
$('icsFile').onchange=safe(async e=>{let file=e.target.files?.[0];if(!file)return;try{if(file.size>5*1024*1024)throw Error('ICS 檔案不可超過 5 MB');if(!/\.ics$/i.test(file.name))throw Error('請選擇 .ics 檔案');let content=await file.text();const {events:rows,errors}=icsImport(content);if(!rows.length)throw Error('ICS 沒有可安全匯入的活動。'+errors.slice(0,3).join('；'));const active=activeCats();const defaultCategory=active.find(c=>c.id==='other')?.id||active[0]?.id||'';rows.forEach(x=>{if(!active.some(c=>c.id===x.categoryId))x.categoryId=defaultCategory;});let existing=new Set(events.map(e=>[e.title,e.startDate,e.startTime].join('|')));let inFile=new Set();pendingImport=rows.map(x=>{const fingerprint=[x.title,x.startDate,x.startTime].join('|');const duplicateWithin=inFile.has(fingerprint);inFile.add(fingerprint);return {...x,duplicate:duplicateWithin||existing.has([x.title,x.startDate,x.startTime].join('|'))||events.some(e=>e.repeat&&e.repeat!=='none'&&e.title===x.title&&e.startTime===x.startTime&&monthOccurrences([e],Number(x.startDate.slice(0,4)),Number(x.startDate.slice(5,7))-1).some(v=>v.occurrenceDate===x.startDate))};});$('importSummary').textContent=`可匯入 ${rows.length} 筆；跳過 ${errors.length} 筆不支援或格式錯誤的行程。${errors.slice(0,5).join('；')}`;$('importRows').replaceChildren();pendingImport.forEach((ev,i)=>{let line=el('div','importRow'),check=el('input');check.type='checkbox';check.checked=!ev.duplicate;check.addEventListener('change',()=>ev.selected=check.checked);ev.selected=check.checked;line.append(check,el('label','',`${ev.startDate} ${ev.startTime||(ev.allDay?'全天':'未設定時間')}｜${ev.title}${ev.duplicate?'（可能重複，預設不匯入）':''}`));$('importRows').append(line)});$('importDialog').showModal();}finally{e.target.value='';}});
$('saveImported').onclick=safe(async()=>{assertOnline();let rows=pendingImport.filter(e=>e.selected);for(const obj of rows){const {duplicate,selected,...event}=obj;await saveEvent(event)}$('importDialog').close();tell(`成功匯入 ${rows.length} 筆行程`)});
$('icsExport').onclick=()=>{
 if(!user)return tell('請先登入',true);
 $('exportFrom').value=dateKey(year,month,1);
 $('exportTo').value=dateKey(year,month,new Date(Date.UTC(year,month+1,0)).getUTCDate());
 $('exportDialog').showModal();
};
$('confirmExport').onclick=safe(async()=>{
 assertOnline();const from=$('exportFrom').value,to=$('exportTo').value;
 if(!validISO(from)||!validISO(to)||to<from)throw Error('匯出日期區間不正確');
 const diff=(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000;
 if(diff>366)throw Error('日期區間最多一年');
 const mStart=Number(from.slice(0,4))*12+Number(from.slice(5,7))-1;
 const mEnd=Number(to.slice(0,4))*12+Number(to.slice(5,7))-1;
 const q=$('search').value.trim().toLowerCase();let view=[];
 for(let n=mStart;n<=mEnd;n++){
  const y=Math.floor(n/12),m=n%12;
  view.push(...monthOccurrences(events,y,m).filter(e=>e.occurrenceDate>=from&&e.occurrenceDate<=to&&!filter.has(e.categoryId)&&matchesSearch(e,q)));
 }
 const {ics,skipped,validCount,componentCount}=icsExport(view);
 if(skipped.length){const details=skipped.slice(0,8).map(e=>`${e.occurrenceStart||e.startDate} ${e.title||'（未命名）'}`).join('\n');if(!confirm(`${skipped.length} 筆缺少完整起迄時間或資料不正確，無法匯出：\n${details}${skipped.length>8?'\n…':''}\n確定只匯出 ${validCount} 次活動嗎？`))return;}
 if(!validCount)return tell('日期區間內沒有符合 ICS 格式的完整行程',true);
 const url=URL.createObjectURL(new Blob([ics],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');
 a.href=url;a.download=`EHS_GoogleCalendar_${from.replaceAll('-','')}_${to.replaceAll('-','')}.ics`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 $('exportDialog').close();tell(`已匯出 ${validCount} 次活動（${componentCount} 個日曆項目），略過 ${skipped.length} 筆`);
});
// R0.5: one shared note for all years and months. The legacy monthly collection is read-only.
const sharedRef=()=>doc(db,sharedNotesPath,'general');
function setNoteState(message){$('noteStatus').textContent=message;}
function setNoteControls(){
 const enabled=!!user&&noteLoaded&&!notePending;
 $('sharedNote').disabled=!enabled;
 $('saveSharedNote').disabled=!enabled;
 $('mergeLegacyNotes').disabled=!enabled||noteDirty;
}
function resetSharedNoteSubscription(){
 if(noteUnsub){noteUnsub();noteUnsub=null;}
 noteOriginal='';noteDirty=false;notePending=false;noteLoaded=false;noteConflict=false;legacyPreview=null;
 $('sharedNote').value='';$('notesTitle').textContent='備註';
 setNoteState(user?'共用備註讀取中…':'登入後可編輯及儲存');
 setNoteControls();
}
function loadSharedNote(){
 resetSharedNoteSubscription();if(!db||!user)return;
 noteUnsub=onSnapshot(sharedRef(),snap=>{
  const latest=snap.exists()?String(snap.data().text??''):'';
  noteLoaded=true;
  if(noteDirty){
   if(latest!==noteOriginal&&latest!==$('sharedNote').value){
    noteConflict=true;setNoteState('雲端備註已有其他更新，請備份目前輸入後重新整理，避免覆蓋');
   }
   setNoteControls();return;
  }
  noteOriginal=latest;noteConflict=false;$('sharedNote').value=latest;
  setNoteState(latest?'共用備註已同步':'尚無共用備註，可編輯或整合舊月份備註');
  setNoteControls();
 },err=>{noteLoaded=false;setNoteState('共用備註讀取失敗');setNoteControls();tell('共用備註讀取失敗：'+err.message,true)});
}
$('sharedNote').addEventListener('input',()=>{
 if(!user)return;
 noteDirty=$('sharedNote').value!==noteOriginal;
 if(noteDirty&&!noteConflict)setNoteState('尚未儲存');
 else if(!noteDirty){noteConflict=false;setNoteState(noteLoaded?'共用備註已同步':'雲端讀取中…');}
 setNoteControls();
});
$('saveSharedNote').addEventListener('click',safe(async()=>{
 assertOnline();if(!noteLoaded)throw Error('備註尚未完成載入，請確認網路後再儲存');
 if(notePending)return;
 if(noteConflict)throw Error('雲端備註已被其他裝置更新。請先複製未儲存文字備份，重新整理並整合內容後再存。');
 const content=$('sharedNote').value,expected=noteOriginal;
 assertNoteSize(content);
 notePending=true;setNoteControls();setNoteState('共用備註儲存中…');
 try{
  await runTransaction(db,async tx=>{
   const snap=await tx.get(sharedRef());
   const latest=snap.exists()?String(snap.data().text??''):'';
   if(latest!==expected)throw Error('雲端共用備註已更新，已停止覆蓋；請備份目前輸入後重新整理');
   // merge:true preserves migratedMonthIds and the legacy migration audit fields.
   tx.set(sharedRef(),{text:content,updatedAt:serverTimestamp(),updatedBy:user.email},{merge:true});
  });
  noteOriginal=content;noteDirty=$('sharedNote').value!==content;noteConflict=false;
  setNoteState(noteDirty?'已儲存先前內容，但有新的未儲存修改':'已儲存至 Firebase（所有年月共用）');
 }catch(err){
  setNoteState('儲存失敗，文字未清除；請檢查並重試');throw err;
 }finally{notePending=false;setNoteControls();}
}));
function listLegacySource(records){return JSON.stringify(collectLegacyNotes(records));}
$('mergeLegacyNotes').addEventListener('click',safe(async()=>{
 assertOnline();if(!noteLoaded||notePending)throw Error('請先等待共用備註完成載入');
 if(noteDirty)throw Error('請先儲存或備份正在編輯的共用備註，再執行整合');
 setNoteState('檢查 Firebase 舊月份備註中…');
 const [legacySnap,sharedSnap]=await Promise.all([
  getDocsFromServer(collection(db,monthlyNotesPath)), getDocFromServer(sharedRef())
 ]);
 const legacy=legacySnap.docs.map(d=>({id:d.id,text:d.data().text??''}));
 const current=sharedSnap.exists()?sharedSnap.data():{};
 const plan=noteMigrationPlan(current,legacy);
 legacyPreview={sourceSignature:listLegacySource(legacy),sharedText:String(current.text??''),
   importedIds:JSON.stringify(current.migratedMonthIds??[]),plan};
 const rows=$('legacyNotesRows');rows.replaceChildren();
 $('legacyNotesSummary').textContent=`找到 ${plan.nonemptyCount} 個非空白月份備註；本次新增 ${plan.toAdd.length} 個，已整合／內容相同 ${plan.already.length} 個。舊資料不會刪除。`;
 for(const item of plan.toAdd){const row=el('div','legacyNoteRow');
  row.append(el('strong','',`【${monthLabel(item.id)}】`),el('small','',item.text.slice(0,150)+(item.text.length>150?'…':'')));
  rows.append(row);
 }
 if(!plan.toAdd.length)rows.append(el('p','muted','沒有新的非空白月份備註需要整合。'));
 $('confirmLegacyMerge').disabled=!(plan.toAdd.length||plan.idsToMark.length);
 $('legacyNotesDialog').showModal();
 setNoteState('舊月份備註已讀取，請先查看預覽再確認是否整合');
}));
$('confirmLegacyMerge').addEventListener('click',safe(async()=>{
 assertOnline();if(!legacyPreview||!noteLoaded||noteDirty||notePending)throw Error('請重新開啟整合預覽，確認共用備註沒有未儲存修改');
 const preview=legacyPreview;
 notePending=true;setNoteControls();$('confirmLegacyMerge').disabled=true;setNoteState('正在檢查並整合舊月份備註…');
 try{
  // Re-read server collection to ensure previewed sources are still authoritative.
  const live=await getDocsFromServer(collection(db,monthlyNotesPath));
  const legacy=live.docs.map(d=>({id:d.id,text:d.data().text??''}));
  if(listLegacySource(legacy)!==preview.sourceSignature)throw Error('舊月份備註已有變更，請重新預覽後再整合');
  if(legacy.length>300)throw Error('舊月份備註文件過多，已停止操作以避免交易限制；舊資料未變動');
  const ids=legacy.map(x=>x.id);
  const result=await runTransaction(db,async tx=>{
   const cloud=await tx.get(sharedRef());
   const actual=cloud.exists()?cloud.data():{};
   if(String(actual.text??'')!==preview.sharedText ||
      JSON.stringify(actual.migratedMonthIds??[])!==preview.importedIds){
     throw Error('共用備註在預覽後被更新，請重新預覽，避免覆蓋');
   }
   const monthly=await Promise.all(ids.map(async id=>{
    const monthSnap=await tx.get(doc(db,monthlyNotesPath,id));
    if(!monthSnap.exists())throw Error(`舊月份 ${id} 已變更，請重新預覽`);
    return {id,text:monthSnap.data().text??''};
   }));
   if(listLegacySource(monthly)!==preview.sourceSignature)throw Error('舊月份內容已變更，請重新預覽');
   const plan=noteMigrationPlan(actual,monthly);
   if(!plan.toAdd.length&&!plan.idsToMark.length)return {imported:0,skipped:plan.already.length};
   tx.set(sharedRef(),{
    text:plan.combined,migratedMonthIds:plan.importedMonthIds,migrationVersion:1,
    migratedAt:serverTimestamp(),migratedBy:user.email,
    updatedAt:serverTimestamp(),updatedBy:user.email
   },{merge:true});
   return {imported:plan.toAdd.length,skipped:plan.already.length};
  });
  legacyPreview=null;$('legacyNotesDialog').close();
  setNoteState(`舊月份備註整合成功：新增 ${result.imported} 個，已整合 ${result.skipped} 個；舊文件保留`);
  tell(`共用備註已整合 ${result.imported} 個舊月份，原 Firebase 月份文件完整保留`);
 }catch(err){setNoteState('整合失敗，沒有變更舊月份備註；請查看錯誤並重試');throw err;
 }finally{notePending=false;setNoteControls();}
}));
window.addEventListener('beforeunload',e=>{if(noteDirty||notePending){e.preventDefault();e.returnValue='';}});
$('addToday').onclick=()=>openEditor(null,selected);
function stopListeners(){unsubs.forEach(x=>x());unsubs=[];if(noteUnsub){noteUnsub();noteUnsub=null;}}
async function init(){if(!firebaseConfig.apiKey||!firebaseConfig.appId||firebaseConfig.projectId!=='esh-v85'){calendarLoading=false;tell('入口網站 Firebase 設定不完整，請確認 portal/config.js。',true);$('cloudStatus').textContent='設定異常';render();return}
 const app=initializeApp(firebaseConfig,'ehs-portal');auth=getAuth(app);db=getFirestore(app);await setPersistence(auth,browserLocalPersistence);getRedirectResult(auth).catch(e=>tell('Google 登入返回失敗：'+e.message,true));$('signIn').onclick=safe(async()=>{let provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});try{await signInWithPopup(auth,provider)}catch(e){if(['auth/popup-blocked','auth/operation-not-supported-in-this-environment'].includes(e.code))await signInWithRedirect(auth,provider);else throw e}});$('signOut').onclick=safe(async()=>{if(notePending)throw Error('備註正在儲存或整合，請完成後再登出');if(noteDirty&&!confirm('共用備註尚未儲存，確定登出並放棄修改嗎？'))return;await signOut(auth)});
 onAuthStateChanged(auth,async current=>{stopListeners();review.close();$('quickDialog').close();user=null;calendarLoading=!!current;events=[];categories=[...initialCategories];notificationSettings={enabled:true,defaultReminder:'off'};$('signIn').hidden=!!current;$('signOut').hidden=!current;render();if(!current){calendarLoading=false;$('cloudStatus').textContent='尚未登入';resetSharedNoteSubscription();render();return}if(current.email?.toLowerCase()!==allowedEmail.toLowerCase()){calendarLoading=false;$('cloudStatus').textContent='未授權帳號';tell('此帳號沒有此行事曆的存取權限',true);resetSharedNoteSubscription();render();return}user=current;$('cloudStatus').textContent='雲端連線中';loadSharedNote();unsubs.push(onSnapshot(collection(db,eventsPath),snap=>{events=snap.docs.map(d=>({id:d.id,...d.data()}));calendarLoading=false;render();$('cloudStatus').textContent='● 雲端已同步'},e=>{calendarLoading=false;render();tell('行程讀取失敗：'+e.message,true)}));unsubs.push(onSnapshot(doc(db,settingsPath,'reminders'),snap=>{notificationSettings={enabled:true,defaultReminder:'off',...(snap.exists()?snap.data():{})};renderNotificationSettings()},e=>tell('提醒設定讀取失敗：'+e.message,true)));unsubs.push(onSnapshot(collection(db,categoriesPath),snap=>{let custom=snap.docs.map(d=>({id:d.id,...d.data()}));let ids=new Set(custom.map(x=>x.id));categories=[...initialCategories.map(c=>custom.find(x=>x.id===c.id)||c),...custom.filter(c=>!initialCategories.some(d=>d.id===c.id))];render();if($('categoryDialog').open)renderCategoryRows()},e=>tell('分類讀取失敗：'+e.message,true)));});}
render();resetSharedNoteSubscription();init().catch(e=>{calendarLoading=false;render();tell('Firebase 初始化失敗：'+e.message,true)});
