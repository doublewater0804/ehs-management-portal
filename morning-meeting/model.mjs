export const COLLECTIONS={memos:'morningMeetingMemos',history:'morningMeetingHistory',categories:'morningMeetingCategories',settings:'morningMeetingSettings',feedback:'morningMeetingFeedback',tracking:'morningMeetingTrackingHistory'};
export const defaults=[['safety','工安管理','#dc2626'],['environment','環保管理','#16804b'],['fire','消防管理','#ea580c'],['supervisor','主管交辦','#9333ea'],['admin','行政事項','#2563eb'],['other','其他事項','#64748b']].map(([id,name,color],order)=>({id,name,color,order,active:true,revision:0}));
export const today=()=>(()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`})();
export const uid=()=>crypto.randomUUID();
export const addDays=(date,n)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
export function nextDate(m,day){
 const r=m.repeat||{};let next='';const after=day>m.due?day:m.due;
 if(r.kind==='daily')next=addDays(after,1);
 if(r.kind==='weekly'){const w=Number(r.weekday);let delta=(w-new Date(after+'T00:00:00Z').getUTCDay()+7)%7;next=addDays(after,delta||7);}
 if(r.kind==='interval'){let base=m.due||day;const n=Math.max(1,Number(r.interval)||1);const diff=Math.floor((Date.parse(after)-Date.parse(base))/86400000);next=addDays(base,(Math.floor(diff/n)+1)*n);}
 if(r.kind==='monthly'){let [y,mo]=after.split('-').map(Number);for(let i=0;i<2;i++){const t=new Date(Date.UTC(y,mo-1+i,1));const last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();const d=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),Math.min(Number(r.monthday)||1,last))).toISOString().slice(0,10);if(d>after){next=d;break;}}}
 return next&&(!r.until||next<=r.until)?next:'';
}
export const status=m=>m.deleted?'deleted':m.status;
export const manualRepeat=m=>m.status==='repeat'&&['specified','manual','none',undefined].includes(m.repeat?.kind);
export const pending=m=>!m.deleted&&['pending','repeat'].includes(m.status);
export const due=(m,d)=>pending(m)&&(m.due?m.due<=d:!manualRepeat(m));
export const overdue=(m,d)=>pending(m)&&!!m.due&&m.due<d;
export const stats=(ms,d)=>({pending:ms.filter(pending).length,today:ms.filter(m=>due(m,d)).length,done:ms.filter(m=>!m.deleted&&m.status==='done').length,repeat:ms.filter(m=>!m.deleted&&m.status==='repeat').length,overdue:ms.filter(m=>overdue(m,d)).length});
const priority={urgent:0,important:1,normal:2};
export const sortMemos=(ms)=>[...ms].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(priority[a.priority]??2)-(priority[b.priority]??2)||(a.due||'').localeCompare(b.due||'')||(b.createdDate||'').localeCompare(a.createdDate||'')||a.id.localeCompare(b.id));
export function completion(m,day){if(!due(m,day))throw Error('此事項未到宣導日期或已完成');const next=nextDate(m,day),manual=manualRepeat(m);return {status:manual||next?'repeat':'done',due:manual?'':next||m.due||'',lastDate:day,count:(Number(m.count)||0)+1};}
export function validate(m){if(!m.title?.trim()||m.title.length>160)throw Error('標題必填，最多160字');if((m.content||'').length>30000)throw Error('內容最多30000字');if(!['pending','repeat','done','cancelled'].includes(m.status))throw Error('狀態無效');if(m.status==='repeat'&&!['daily','weekly','monthly','interval','specified','manual','none',undefined].includes(m.repeat?.kind))throw Error('無效宣導方式');if(m.repeat?.until&&m.due&&m.repeat.until<m.due&&pending(m))throw Error('截止日不可早於預定宣導日期');if(m.link){let u;try{u=new URL(m.link)}catch{throw Error('請輸入完整網址');}if(!['https:','http:'].includes(u.protocol))throw Error('僅支援 HTTP / HTTPS 網址');}return m;}
export const rawTrackingStatus=m=>m.trackStatus||(isFeedback(m)?'waiting':'none');
export const autoClosed=m=>!isFeedback(m)&&m.status==='done'&&rawTrackingStatus(m)==='none';
export const trackingStatus=m=>autoClosed(m)?'closed':rawTrackingStatus(m);
export const AUTO_RESULT='已完成宣導，無須後續追蹤';
export function closureDate(m,history=[]){return m.closedDate||(autoClosed(m)?[m.lastDate,...history.filter(h=>h.memoId===m.id).map(h=>h.date)].filter(Boolean).sort().at(-1)||'':'');}
export const displayResult=m=>m.result||(autoClosed(m)?AUTO_RESULT:'');
export function autoClosePatch(m,date){return autoClosed(m)?{trackStatus:'closed',closedDate:date||'',result:m.result||AUTO_RESULT,trackDue:'',nextMeeting:false}:{};}
// One outstanding date only; a completed date remains in immutable announcement history.
export const meetingGroups=(m,d)=>{if(m.deleted)return [];const g=[];if(!isFeedback(m)&&due(m,d))g.push('announce');if(isTracking(m)){g.push(trackingDue(m,d)?'due':'other');if(isFeedback(m))g.push('feedback');}return g;};
export const groupNeedsTrack=g=>g.some(x=>x!=='announce');
export function makeMeetingEntry(m,d){return {id:m.id,groups:meetingGroups(m,d),scheduled:m.due||'',count:Number(m.count)||0};}
export function mergeMeetingEntries(entries,items,d,done=new Set()){const out=entries.map(x=>({...x,groups:[...x.groups]}));for(const m of items){const groups=meetingGroups(m,d);if(!groups.length)continue;const e=out.find(x=>x.id===m.id);if(!e)out.push(makeMeetingEntry(m,d));else {if(!done.has('track:'+m.id)){if(groups.includes('due'))e.groups=e.groups.filter(g=>g!=='other');else if(groups.includes('other'))e.groups=e.groups.filter(g=>g!=='due');}for(const g of groups)if(!e.groups.includes(g)&&!(g==='announce'&&done.has('announce:'+m.id)))e.groups.push(g);}}return out;}
export const meetingFinished=(e,done)=>(!e.groups.includes('announce')||done.has('announce:'+e.id))&&(!groupNeedsTrack(e.groups)||done.has('track:'+e.id));

export const isTracking=m=>!m.deleted&&['waiting','working','tracking'].includes(trackingStatus(m));
export const isClosed=m=>!m.deleted&&trackingStatus(m)==='closed';
export const trackingDue=(m,d)=>isTracking(m)&&((!!m.trackDue&&m.trackDue<=d)||(!!m.finishDue&&m.finishDue<=d)||m.nextMeeting===true);
export const trackingOverdue=(m,d)=>isTracking(m)&&((!!m.trackDue&&m.trackDue<d)||(!!m.finishDue&&m.finishDue<d));
export const isFeedback=m=>m.type==='feedback'||m.type==='review';
export const allOverdue=(m,d)=>(!isFeedback(m)&&overdue(m,d))||trackingOverdue(m,d);
export const hasAnnounced=(m,history=[])=>!isFeedback(m)&&(Number(m.count)>0||m.status==='done'||history.some(h=>h.memoId===m.id));
export function trackingPatch(m,{action='update',date,result,decision='',trackDue='',nextMeeting=false}){
 if(m.deleted)throw Error('已刪除事項不可追蹤');if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today())throw Error('請輸入有效且非未來的紀錄日期');if(!result?.trim())throw Error('請填寫處理結果');if(action==='close'&&trackingStatus(m)==='closed')throw Error('已結案');if(action==='reopen'&&trackingStatus(m)!=='closed')throw Error('只有已結案事項可以重新開啟');if(action==='update'&&trackingStatus(m)==='closed')throw Error('請先重新開啟追蹤');return {result,trackStatus:action==='close'?'closed':'tracking',closedDate:action==='close'?date:'',trackDue:action==='close'?'':trackDue,nextMeeting:action==='close'?false:nextMeeting};
}
export function validateFeedback(m){if(!isFeedback(m)||!m.title?.trim()||m.title.length>160||!m.createdDate)throw Error('請填寫類型、標題與日期');if(!['waiting','working','tracking','closed','none'].includes(trackingStatus(m)))throw Error('處理狀態無效');validate({...m,status:'pending',repeat:{kind:'none'}});return m;}
