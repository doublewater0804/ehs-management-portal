export const COLLECTIONS={memos:'morningMeetingMemos',history:'morningMeetingHistory',categories:'morningMeetingCategories',settings:'morningMeetingSettings',feedback:'morningMeetingFeedback',tracking:'morningMeetingTrackingHistory'};
export const defaults=[['safety','工安管理','#dc2626'],['environment','環保管理','#16804b'],['fire','消防管理','#ea580c'],['supervisor','主管交辦','#9333ea'],['admin','行政事項','#2563eb'],['other','其他事項','#64748b']].map(([id,name,color],order)=>({id,name,color,order,active:true,revision:0}));
export const today=()=>(()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`})();
export const uid=()=>crypto.randomUUID();
export const addDays=(date,n)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
export const isFeedback=m=>m.type==='feedback'||m.type==='review';
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
export const rawTrackingStatus=m=>m.trackStatus||(isFeedback(m)?'waiting':'none');
export const previouslyTracking=m=>!m.workflowState&&['waiting','working','tracking'].includes(rawTrackingStatus(m));
export const STATES=['pending','tracking','closed','cancelled'];
export function state(m){if(STATES.includes(m.workflowState))return m.workflowState;const t=rawTrackingStatus(m);if(m.status==='cancelled'||t==='cancelled')return 'cancelled';if(isFeedback(m))return t==='closed'?'closed':'tracking';if(m.status==='pending')return 'pending';if(m.status==='repeat'||['waiting','working','tracking'].includes(t))return 'tracking';if(t==='closed'||m.status==='done')return 'closed';return 'pending';}
export const status=m=>m.deleted?'deleted':state(m);
export const autoClosed=m=>!isFeedback(m)&&!m.workflowState&&m.status==='done'&&rawTrackingStatus(m)==='none';
export const trackingStatus=m=>state(m);
export const pending=m=>!m.deleted&&!isFeedback(m)&&state(m)==='pending';
export const isTracking=m=>!m.deleted&&state(m)==='tracking';
export const isClosed=m=>!m.deleted&&state(m)==='closed';
function legacyDates(m){const a=!isFeedback(m)&&['pending','repeat'].includes(m.status)&&validDate(m.due)?m.due:'';const b=['waiting','working','tracking'].includes(rawTrackingStatus(m))&&validDate(m.trackDue)?m.trackDue:'';return [a,b].filter(Boolean);}
export const legacyConflict=m=>m.legacyReviewPending===true||!m.workflowState&&((new Set(legacyDates(m))).size>1||(!isFeedback(m)&&(['pending','repeat'].includes(m.status)&&rawTrackingStatus(m)==='closed'||m.status==='cancelled'&&['waiting','working','tracking'].includes(rawTrackingStatus(m))))||isFeedback(m)&&rawTrackingStatus(m)==='none');
export function controlDate(m){if(m.workflowState)return validDate(m.controlDate)?m.controlDate:'';return ['pending','tracking'].includes(state(m))?legacyDates(m).sort()[0]||'':'';}
export const legacyMeeting=m=>!m.legacyMeetingConsumed&&!!m.nextMeeting&&['pending','tracking'].includes(state(m));
export const due=(m,d)=>pending(m)&&(!controlDate(m)||controlDate(m)<=d||legacyMeeting(m));
export const overdue=(m,d)=>pending(m)&&!!controlDate(m)&&controlDate(m)<d;
export const trackingDue=(m,d)=>isTracking(m)&&(!controlDate(m)||controlDate(m)<=d||legacyMeeting(m));
export const trackingOverdue=(m,d)=>isTracking(m)&&!!controlDate(m)&&controlDate(m)<d;
export const allOverdue=(m,d)=>overdue(m,d)||trackingOverdue(m,d);
export const hasAnnounced=(m,history=[])=>!isFeedback(m)&&(Number(m.count)>0||!!m.lastDate||(!m.workflowState&&m.status==='done')||m.legacyR021?.status==='done'||history.some(h=>h.memoId===m.id));
export const AUTO_RESULT='已完成宣導，無須後續追蹤';
export function closureDate(m,history=[]){if(state(m)!=='closed')return '';return m.closedDate||(autoClosed(m)?[m.lastDate,...history.filter(h=>h.memoId===m.id).map(h=>h.date)].filter(Boolean).sort().at(-1)||'':'');}
export const displayResult=m=>m.result||(autoClosed(m)?AUTO_RESULT:'');
export function legacySnapshot(m){if(!m||m.legacyR021)return m?.legacyR021||{};return Object.fromEntries(['status','trackStatus','due','trackDue','repeat','finishDue','nextMeeting','closedDate'].filter(k=>m[k]!==undefined).map(k=>[k,m[k]]));}
export function workflowPatch(m,s,date=''){if(!STATES.includes(s))throw Error('事項狀態無效');if(date&&!validDate(date))throw Error('日期無效');const control=['pending','tracking'].includes(s)?date:'';return {workflowState:s,controlDate:control,legacyR021:legacySnapshot(m),legacyReviewPending:!!m&&legacyConflict(m),...(!m||!isFeedback(m)?{status:{pending:'pending',tracking:'repeat',closed:'done',cancelled:'cancelled'}[s],due:control}:{})};}
const priority={urgent:0,important:1,normal:2};
export const sortMemos=ms=>[...ms].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(priority[a.priority]??2)-(priority[b.priority]??2)||controlDate(a).localeCompare(controlDate(b))||(b.createdDate||'').localeCompare(a.createdDate||'')||a.id.localeCompare(b.id));
export function completion(m,day,notes={}){if(!due(m,day))throw Error('此事項未到宣導日期或已完成');const s=notes.track?'tracking':'closed';if(notes.trackDue&&notes.trackDue<day)throw Error('下次追蹤日期不可早於本次日期');return {...workflowPatch(m,s,notes.track?notes.trackDue||'':''),legacyMeetingConsumed:true,lastDate:day,count:(Number(m.count)||0)+1,closedDate:s==='closed'?day:'',result:notes.result?.trim()?notes.result:m.result|| (s==='closed'?AUTO_RESULT:'')};}
export function validate(m){if(!m.title?.trim()||m.title.length>160)throw Error('標題必填，最多160字');if((m.content||'').length>30000)throw Error('內容最多30000字');if(m.workflowState&&!STATES.includes(m.workflowState))throw Error('狀態無效');if(m.controlDate&&!validDate(m.controlDate))throw Error('日期無效');if(m.link){let u;try{u=new URL(m.link)}catch{throw Error('請輸入完整網址');}if(!['https:','http:'].includes(u.protocol))throw Error('僅支援 HTTP / HTTPS 網址');}return m;}
export function validateFeedback(m){if(!isFeedback(m)||!validDate(m.createdDate))throw Error('請填寫類型與日期');if(state(m)==='pending')throw Error('反映及檢討直接列入追蹤');return validate(m);}
export function trackingPatch(m,{action='update',date,result,trackDue='',owner}){if(m.deleted||state(m)==='cancelled')throw Error('此事項不可追蹤');if(!validDate(date)||date>today())throw Error('請輸入有效且非未來的紀錄日期');if(!result?.trim())throw Error('請填寫處理結果');if(action==='reopen'?state(m)!=='closed':state(m)==='closed')throw Error('事項狀態已變更');if(state(m)==='pending')throw Error('請先完成首次宣導');if(action!=='close'&&trackDue&&trackDue<date)throw Error('下次追蹤日期不可早於本次日期');return {...workflowPatch(m,action==='close'?'closed':'tracking',action==='close'?'':trackDue),legacyMeetingConsumed:true,result,closedDate:action==='close'?date:'',...(owner!==undefined?{owner}: {})};}
export const meetingGroups=(m,d)=>{if(m.deleted)return [];const g=[];if(due(m,d))g.push('announce');if(isTracking(m)){g.push(trackingDue(m,d)?'due':'other');if(isFeedback(m))g.push('feedback');}return g;};
export const makeMeetingEntry=(m,d)=>({id:m.id,groups:meetingGroups(m,d),scheduled:controlDate(m),count:Number(m.count)||0});
export const groupNeedsTrack=g=>g.some(x=>x!=='announce');

export function mergeMeetingEntries(entries,items,d,done=new Set()){const out=entries.map(x=>({...x,groups:[...x.groups]}));for(const m of items){const groups=meetingGroups(m,d);if(!groups.length)continue;const e=out.find(x=>x.id===m.id);if(!e)out.push(makeMeetingEntry(m,d));else {if(e.groups.includes('announce')&&(done.has('announce:'+m.id)||Number(m.count||0)>e.count))continue;if(!done.has('track:'+m.id)){if(groups.includes('due'))e.groups=e.groups.filter(g=>g!=='other');else if(groups.includes('other'))e.groups=e.groups.filter(g=>g!=='due');}for(const g of groups)if(!e.groups.includes(g)&&!(g==='announce'&&done.has('announce:'+m.id)))e.groups.push(g);}}return out;}
export const meetingFinished=(e,done)=>(!e.groups.includes('announce')||done.has('announce:'+e.id))&&(!groupNeedsTrack(e.groups)||done.has('track:'+e.id));

// A matter newly tracked after its first announcement is not automatically a second task in this session.

// R0.2.3: read-only, event-based history projection. Never infer meeting dates from creation/closure timestamps.
export function historyGroups(items, announcements, tracking, filters={}) {
  const map=new Map(items.map(m=>[(isFeedback(m)?'feedback':'memos')+':'+m.id,m]));
  const buckets=new Map(), seen=new Set(), keyOf=(kind,id)=>kind+':'+id;
  const add=(kind,id,record,source,date,label)=>{
    if(!id)return;
    const key=keyOf(kind,id),d=validDate(date)?date:'',rk=key+'|'+d;
    const eid=source+':'+(record.id||label+':'+id+':'+d);
    if(seen.has(eid))return;seen.add(eid);
    if(!map.has(key))map.set(key,{id,type:kind==='feedback'?(record.itemType||'feedback'):'memo',title:record.title||'未命名事項',category:record.categoryId||'',priority:record.priority||'normal',historicalOnly:true});
    if(!buckets.has(rk))buckets.set(rk,{key:rk,itemKey:key,date:d,records:[]});
    buckets.get(rk).records.push({source,label,record});
  };
  for(const h of announcements)add('memos',h.memoId,h,'history',h.date,'實際宣導');
  for(const t of tracking){
    if(!['memos','feedback'].includes(t.itemKind)||!t.itemId)continue;
    // Administrative edits and reopenings remain in the full timeline, not in meeting-date groups.
    if(['edit','reopen'].includes(t.action))continue;
    add(t.itemKind,t.itemId,t,'tracking',t.date,({update:'追蹤／檢討',close:'結案紀錄',meeting:'晨會紀錄',createdFeedback:'首次反映／檢討'})[t.action]||'追蹤紀錄');
  }
  for(const [key,m] of map){
    if(m.historicalOnly)continue;
    const kind=isFeedback(m)?'feedback':'memos';
    if(isFeedback(m)&&!tracking.some(t=>t.itemKind===kind&&t.itemId===m.id&&t.action==='createdFeedback'))add(kind,m.id,{},'legacyFeedback',m.createdDate,'原反映／檢討日期');
    if(!isFeedback(m)&&hasAnnounced(m,announcements)&&!announcements.some(h=>h.memoId===m.id&&validDate(h.date)&&h.date===m.lastDate)){
      if(validDate(m.lastDate))add(kind,m.id,{},'legacyAnnounce',m.lastDate,'原最近宣導日期');
      else if(!announcements.some(h=>h.memoId===m.id))add(kind,m.id,{},'legacyAnnounce','','宣導日期待確認');
    }
    if((isClosed(m)||tracking.some(t=>t.itemKind===kind&&t.itemId===m.id&&(t.action==='close'||t.previousClosure)))&&![...buckets.values()].some(b=>b.itemKey===key))add(kind,m.id,{},'legacyClosed','','日期待確認');
  }
  const closed=m=>!m.historicalOnly&&(state(m)==='closed'||tracking.some(t=>t.itemKind===(isFeedback(m)?'feedback':'memos')&&t.itemId===m.id&&(t.action==='close'||t.previousClosure)));
  const rows=[];
  for(const b of buckets.values()){
    const m=map.get(b.itemKey),rs=b.records, h=rs.find(x=>x.source==='history'), snap=h?.record||rs.find(x=>x.record.snapshot)?.record.snapshot;
    const title=snap?.title||rs.find(x=>x.record.title)?.record.title||m.title||'未命名事項';
    const category=snap?.categoryId??m.category??'',priority=snap?.priority??m.priority??'normal';
    const type=m.type||'memo',announced=rs.some(x=>['history','legacyAnnounce'].includes(x.source));
    if(filters.mode==='done'&&!announced)continue;
    if(filters.mode==='closed'&&!(filters.currentClosed?isClosed(m):closed(m)))continue;
    if(filters.category&&(category||'__none')!==filters.category||filters.priority&&priority!==filters.priority||filters.type&&type!==filters.type)continue;
    if(filters.year&&(!b.date||!b.date.startsWith(filters.year))||filters.from&&(!b.date||b.date<filters.from)||filters.to&&(!b.date||b.date>filters.to))continue;
    const q=(filters.q||'').trim().toLowerCase();
    if(q&&![title,m.title,m.content,m.result,m.decision,m.owner,m.reporter,filters.categoryName?.(category),...rs.flatMap(x=>[x.record.title,x.record.content,x.record.result,x.record.decision,x.record.snapshot?.content])].join(' ').toLowerCase().includes(q))continue;
    rows.push({...b,item:m,title,category,categoryName:snap?.categoryName||filters.categoryName?.(category)||'未分類',priority,type,announced});
  }
  return rows.sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title,'zh-Hant')||a.key.localeCompare(b.key));
}
