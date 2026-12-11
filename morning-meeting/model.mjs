export const COLLECTIONS={memos:'morningMeetingMemos',history:'morningMeetingHistory',categories:'morningMeetingCategories',settings:'morningMeetingSettings'};
export const defaults=[['safety','工安管理','#dc2626'],['environment','環保管理','#16804b'],['fire','消防管理','#ea580c'],['supervisor','主管交辦','#9333ea'],['admin','行政事項','#2563eb'],['other','其他事項','#64748b']].map(([id,name,color],order)=>({id,name,color,order,active:true,revision:0}));
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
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
export const pending=m=>!m.deleted&&['pending','repeat'].includes(m.status);
export const due=(m,d)=>pending(m)&&(!m.due||m.due<=d);
export const overdue=(m,d)=>pending(m)&&!!m.due&&m.due<d;
export const stats=(ms,d)=>({pending:ms.filter(pending).length,today:ms.filter(m=>due(m,d)).length,done:ms.filter(m=>!m.deleted&&m.status==='done').length,repeat:ms.filter(m=>!m.deleted&&m.status==='repeat').length,overdue:ms.filter(m=>overdue(m,d)).length});
const priority={urgent:0,important:1,normal:2};
export const sortMemos=(ms)=>[...ms].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(priority[a.priority]??2)-(priority[b.priority]??2)||(a.due||'').localeCompare(b.due||'')||(b.createdDate||'').localeCompare(a.createdDate||'')||a.id.localeCompare(b.id));
export function completion(m,day){if(!due(m,day))throw Error('此事項未到宣導日期或已完成');const next=nextDate(m,day);return {status:next?'repeat':'done',due:next||m.due||'',lastDate:day,count:(m.count||0)+1};}
export function validate(m){if(!m.title?.trim()||m.title.length>160)throw Error('標題必填，最多160字');if((m.content||'').length>30000)throw Error('內容最多30000字');if(!['pending','repeat','done','cancelled'].includes(m.status))throw Error('狀態無效');if(m.status==='repeat'&&(!m.repeat?.kind||m.repeat.kind==='none'))throw Error('持續宣導須設定週期');if(m.repeat?.until&&m.due&&m.repeat.until<m.due&&pending(m))throw Error('截止日不可早於預定宣導日期');if(m.link){let u;try{u=new URL(m.link)}catch{throw Error('請輸入完整網址');}if(!['https:','http:'].includes(u.protocol))throw Error('僅支援 HTTP / HTTPS 網址');}return m;}
