/* Pure R41 model. No cloud writes, no original PDF or image. */
const OrgModel=(()=>{
'use strict';
const D=typeof R41==='undefined'?require('./layout-data.js'):R41;
const clone=v=>JSON.parse(JSON.stringify(v)), str=v=>String(v??'').trim(), active=s=>s.status!=='inactive'&&s.status!=='deleted';
const staffStatusLabel=a=>a?.status==='deleted'?'已刪除':a?.status==='inactive'?'離職':'在職';
const normalizedName=v=>str(v).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const duplicateCandidates=(s,a)=>s.staff.filter(x=>x.id!==a.id&&normalizedName(x.name)&&normalizedName(x.name)===normalizedName(a.name));
function staffStatus(s,id,action){let next=clone(s),a=next.staff.find(x=>x.id===id);if(!a)throw Error('查無人員');if(action==='delete'&&a.status!=='deleted'){a.deletedFromStatus=active(a)?'active':'inactive';a.status='deleted';a.deletedAt=new Date().toISOString();}else if(action==='restore'&&a.status==='deleted'){a.status=a.deletedFromStatus==='inactive'?'inactive':'active';a.deletedFromStatus='';a.deletedAt='';}else if(action==='leave'&&active(a))a.status='inactive';else throw Error('此人員狀態不可執行該操作');return next;}
function matchImport(s,i){const old=i.id?s.staff.find(a=>a.id===i.id):null,dups=duplicateCandidates(s,{id:old?.id,name:i.name});if(old?.status==='deleted')throw Error('此人員已刪除，須先使用復原功能：'+i.name);if(i.status==='deleted')throw Error('已刪除資料不得透過 Excel 新增或刪除：'+i.name);if(i.id&&!old&&dups.length||!i.id&&dups.length||old&&normalizedName(old.name)!==normalizedName(i.name)&&dups.length)throw Error('疑似重複人員，請核對人員識別碼：'+i.name);return old||null;}
const displayRole=v=>str(v).replace(/副組長|組長/g,'資工師').replace(/資工師\s*(?:\/|／)\s*資工師/g,'資工師');
const managerRole=r=>['組長','副組長'].includes(str(r));
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const categories=D.categories.filter(c=>c!=='合計'), baseRaw=Object.fromEntries(D.nodes.map(n=>[n.id,n]));
const office=['20','21','22','24','25'], officeOld=new Set(['15','16','17','18','19']);
const rawMid=n=>(n.box[0]+n.box[2])/2;
const known=Object.fromEntries(D.profiles.map(p=>[p.id,p]));
const structural=['4','5','6','7','8','12','28','29','30','31','32','33'];
const baseParent={'1':null,'2':'1','3':'1','4':'2','5':'3','6':'2','7':'2','8':'2','9':'4','10':'4','11':'8','13':'6','14':'7','26':'14','34':'13','39':'14','44':'14','63':'44','42':'11','43':'11','56':'42','61':'43','28':'9','29':'9','30':'9','31':'9','32':'9','33':'9','45':'33','46':'31','47':'32','48':'10','40':'28','41':'29','72':'48','20':'5','21':'5','22':'5','24':'5','25':'5','12':'3','23':'12','38':'24','36':'25','35':'23'};
for(const p of D.profiles)for(const k of p.others||[])if(!baseParent[k])baseParent[k]=p.anchor;
const classify=s=>{let t=str(s.title),l=str(s.level),r=str(s.supervisorRole);if(t==='定期契約人員'||l==='定期契約人員')return '定期契約人員';if(t==='培訓人員'||l==='培訓人員')return '培訓人員';if(t==='事務人員'||t==='健康助理員'||l==='事務人員')return '事務人員';if(t==='助理工程師'||t.includes('管理員'))return '基層人員';if(t==='健康管理師'||t.includes('工程師'))return '基層主管';if(t.includes('長')||t.includes('資工師')||(r&&r!=='無'&&r!=='儲備主管'))return '一級主管';if(t.includes('高工師'))return '二級主管';return categories.includes(l)?l:'基層人員';};
const taipeiUnit='安衛處(台北)',isTaipei=p=>p?.id==='office-taipei-manager'||p?.id==='office-taipei-safety';
const pList=s=>[...D.profiles.map(p=>({...p,...(s.orgUnits||{})[p.id]})),...Object.entries(s.orgUnits||{}).filter(([id,p])=>!known[id]&&p.kind!=='structure').map(([id,p])=>({...p,id}))].filter(p=>!p.inactive).map(p=>({...p,targetRole:managerRole(p.supervisorRole)?'資工師':displayRole(p.targetRole),...(p.label?{label:displayRole(p.label)}:{}),...(isTaipei(p)?{unit:taipeiUnit,parentNode:p.id==='office-taipei-manager'?'12':'23',unitOptions:[...new Set([...(p.unitOptions||[]),p.unit,'處務室',taipeiUnit])]}:{})}));
const profile=(s,id)=>pList(s).find(p=>p.id===id);
const roleMatch=(p,s)=>p.supervisorRole?str(s.supervisorRole)===p.supervisorRole:str(s.supervisorRole)===''||s.supervisorRole==='無';
const dim=(p,k,s)=>Array.isArray(p[k+'Options'])?p[k+'Options'].includes(str(s[k])):str(p[k])===str(s[k]);
function findProfile(state,s){if(s.orgPending)return null;if(s.orgProfileId)return profile(state,s.orgProfileId)||null;if(s.supervisorRole==='儲備主管'&&str(s.unit)==='龍德')return profile(state,'longde-manager')||null;let ps=pList(state).filter(p=>roleMatch(p,s));if(s.supervisorRole==='儲備主管'){const p=ps.find(p=>p.id==='longde-manager');if(p&&str(s.unit)==='龍德')return p;}let matches=ps.filter(p=>dim(p,'unit',s)&&dim(p,'business',s)&&dim(p,'jurisdiction',s)&&str(p.targetRole)===displayRole(s.targetRole||s.title));if(matches.length===1)return matches[0];if(s.supervisorRole&&s.supervisorRole!=='無'){matches=ps.filter(p=>dim(p,'unit',s));if(matches.length===1)return matches[0];}return null;}
function hydrate(s){const r={...s},l=D.legacy[s.id];if(l&&Number(s.profileSchemaVersion||0)<3&&Object.keys(l.original).every(k=>!s[k]||s[k]===l.original[k])){Object.assign(r,l.normalized);r.orgProfileId=l.profile;r.orgSlotNode=l.node;r.legacyReadOnlyHydration=true;}
if(!r.orgSlotNode&&r.pdfSlotId){const match=r.pdfSlotId.match(/node_(\d+)/);if(match)r.orgSlotNode=String(Number(match[1]));}if(!r.supervisorRole)r.supervisorRole='無';if(!r.targetRole)r.targetRole=r.title||'';return r;}
// Existing snapshots remain untouched. Read-compatible configuration fields are normalized in current/draft views.
function normalizeState(s){let next=clone(s);for(const [id,parent] of Object.entries({'struct:5':'3','struct:12':'3','office-taipei-manager':'12','office-taipei-safety':'23'})){if(next.orgUnits?.[id]?.parentNode)next.orgUnits[id].parentNode=parent;}next.staff=next.staff.map(a=>{const p=findProfile(next,a);let target=managerRole(p?.supervisorRole)||managerRole(a.supervisorRole)?'資工師':displayRole(a.targetRole||a.title);return {...a,targetRole:target,...(isTaipei(p)?{unit:taipeiUnit}:{})};});return next;}
function fromCloud(raw){return normalizeState({meta:{...D.initialMeta,...(raw.meta||{})},staff:(raw.staff||[]).map(hydrate),nodes:clone(raw.nodes||[]),changes:clone(raw.changes||[]),versions:clone(raw.versions||[]),orgUnits:clone(raw.meta?.orgUnits||{}),layout:clone(raw.meta?.orgLayout||{})});}
function demo(){return normalizeState({meta:{...D.initialMeta,revisionDate:'',version:'R41 示意'},staff:clone(D.anonymousStaff),nodes:clone(D.legacyNodes),changes:[],versions:[],orgUnits:{},layout:{},demo:true});}
function snapshot(s){const n=normalizeState(s);return clone({staff:n.staff.map(({legacyReadOnlyHydration,...p})=>p),nodes:n.nodes,orgUnits:n.orgUnits||{},layout:n.layout||{},meta:{...n.meta},changes:n.changes||[]});}
function planMap(s){return {...Object.fromEntries(D.staffingFields.map(r=>[r.fieldId,r.baselinePlanned])),...(s.meta.pdfStaffingPlan||{})};}
function counts(s){let m=Object.fromEntries([...D.groups,'未配置','總計'].map(g=>[g,Object.fromEntries(categories.map(c=>[c,{planned:0,current:0}]))]));for(const f of D.bottomFields){if(m[f.group]?.[f.category]&&f.group!=='總計')m[f.group][f.category].planned=f.baselinePlanned;}
let plan=planMap(s);for(const r of D.staffingFields){if(m[r.group]?.[r.summaryClass])m[r.group][r.summaryClass].planned+=Number(plan[r.fieldId])-r.baselinePlanned;}
for(const p of pList(s).filter(p=>!known[p.id])){let g=m[p.group]||m['未配置'];g[categories.includes(p.summaryClass)?p.summaryClass:'基層人員'].planned+=Number(p.planned)||0;}
for(const a of s.staff.filter(active)){const p=findProfile(s,a);let g=p?.group||'未配置';if(!m[g])g='未配置';m[g][classify(a)].current++;}
for(const c of categories)for(const g of [...D.groups,'未配置']){m['總計'][c].planned+=m[g][c].planned;m['總計'][c].current+=m[g][c].current;}
for(const g of Object.keys(m))m[g]['合計']=categories.reduce((a,c)=>({planned:a.planned+m[g][c].planned,current:a.current+m[g][c].current}),{planned:0,current:0});return m;}
function staffingRows(s){const plan=planMap(s),ps=pList(s);return D.staffingFields.map(r=>{let p=ps.find(p=>p.staffingFieldId===r.fieldId);return {...r,label:displayRole(r.label),planned:Number(plan[r.fieldId])||0,current:p?s.staff.filter(a=>active(a)&&findProfile(s,a)?.id===p.id&&isFormal(p,a)).length:0};});}
function isFormal(p,a){return p.supervisorRole?str(a.supervisorRole)===p.supervisorRole:str(a.title)===p.targetRole||a.orgSlotNode===p.anchor;}
function setAssignment(a,p,node){if(!p){return {...a,orgPending:true,orgProfileId:'',orgSlotNode:'',pdfSlotId:'',unit:'待配置',business:'',jurisdiction:'',targetRole:'',supervisorRole:'無',profileSchemaVersion:4,layoutDirty:true};}
return {...a,orgPending:false,orgProfileId:p.id,orgSlotNode:node||'',pdfSlotId:'',unit:p.unit||p.label||'',business:p.business||'',jurisdiction:p.jurisdiction||'',targetRole:p.targetRole||p.label||a.title,supervisorRole:p.supervisorRole||'無',profileSchemaVersion:4,layoutDirty:true};}
function move(s,id,pid,node,action='insert',occupantId=null){let r=clone(s),a=r.staff.find(x=>x.id===id&&active(x));if(!a)throw Error('查無在職人員');let dst=pid?profile(r,pid):null;if(pid&&!dst)throw Error('配置目標已停用');let src=findProfile(r,a);const chart=layout(s);let srcBox=chart.boxes.find(b=>b.people.some(x=>x.id===id)),destBox=chart.boxes.find(b=>b.id===node);const dynamicTarget=node?.startsWith('extra:');if(dynamicTarget)node=destBox?.rawId||'';if(dst&&destBox?.profileId&&destBox.profileId!==dst.id)throw Error('配置目標不一致');let target=occupantId?r.staff.find(x=>x.id===occupantId&&active(x)):destBox?.people.find(x=>x.id!==id);if(target?.id===id)return r;
if(target&&dst&&action==='swap'){let other=r.staff.find(x=>x.id===target.id);Object.assign(other,setAssignment(other,src,srcBox?.rawId||''));other.orgForceOther=srcBox?.id?.startsWith('extra:')||false;other.orgOrder=a.orgOrder??0;}
else if(target&&dst&&action==='insert'){let other=r.staff.find(x=>x.id===target.id);other.orgSlotNode='';other.pdfSlotId='';other.orgOrder=Number(a.orgOrder||0)+1;other.orgForceOther=true;}
Object.assign(a,setAssignment(a,dst,dynamicTarget?'':node||dst?.anchor));a.orgForceOther=!!dst&&(dynamicTarget||(node!==dst.anchor&&!!node));a.orgOrder=target?(Number(target.orgOrder)||0)-.5:Date.now();return r;}
function validateHierarchy(nodes){const map=new Map(nodes.map(n=>[n.id,n]));if(map.size!==nodes.length)throw Error('組織識別碼重複');for(const n of nodes){let seen=new Set([n.id]),parent=n.parent;while(parent){if(seen.has(parent))throw Error('不得形成循環隸屬');if(!map.has(parent))throw Error('上層組織不存在');seen.add(parent);parent=map.get(parent).parent;}}return true;}
function hierarchy(s){let p=pList(s),all=[...new Set([...Object.keys(baseParent),...p.map(x=>x.anchor)])].filter(id=>!(s.orgUnits||{})['struct:'+id]?.inactive&&!D.profiles.some(q=>q.anchor===id&&!profile(s,q.id)));return all.map(id=>({id,parent:({'5':'3','12':'3','23':'12','35':'23'})[id]||(s.orgUnits||{})['struct:'+id]?.parentNode||p.find(q=>q.anchor===id)?.parentNode||baseParent[id]||null})).map(n=>({...n,parent:n.parent&&all.includes(n.parent)?n.parent:null}));}
function overlaps(bs){let out=[];for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){let a=bs[i],b=bs[j];if(a.x<b.x+b.w-.05&&a.x+a.w>b.x+.05&&a.y<b.y+b.h-.05&&a.y+a.h>b.y+.05)out.push([a.id,b.id]);}return out;}

const GEOM={width:140,minHeight:116,font:16,line:20,pad:10,gap:24,officeHeader:55};
const rowGroups=[['1'],['2','3'],['4','5','6','7','8','12'],['9','10','11','13','14','23',...office],['26','27','28','29','30','31','32','33'],['34','35','36','37','38','39','40','41','42','43','44','45','46','47','48'],['49','50','51','52','53','54','55','56','57','58','59'],['60','61','62','63','64','65'],['66','67','68','69'],['70','71'],['72']];
const rowMap=Object.fromEntries(rowGroups.flatMap((xs,i)=>xs.map(x=>[x,i])));
const laneGroups=[[197,'6','13','27','34'],[469,'7','14','26'],[389,'39','58'],[540,'44','59','63','68'],[782,'8','11'],[699,'42','56','62'],[860,'43','57','61','66','70'],[1041,'10','48','55','60','67','71','72'],[1201,'33','45','53','64','69'],[1361,'31','46','54'],[1492,'32'],[1602,'30'],[1544,'47','50'],[1575,'1','4','9'],[1731,'28','40','51','65'],[1888,'29','41','52'],[1168,'2'],[2351.5,'3','5'],[2819.5,'12','23','35']];
const officeWidth=156,officeLeft=1961.5;
const centerMap=Object.fromEntries([...laneGroups.flatMap(([x,...ids])=>ids.map(id=>[id,x])),...office.flatMap((id,i)=>[[id,officeLeft+(i+.5)*officeWidth]])]);
for(const [parent,...ids] of [['22','37'],['24','38','49'],['25','36']])for(const id of ids)centerMap[id]=centerMap[parent];
const sizeGroups={normal:{label:'一般人員／職務框',width:140,height:140},department:{label:'組織單位（虛線）',width:104,height:70},office:{label:'處務室五格',width:156,height:140,header:55},regional:{label:'廠區／處務室標題',width:196,height:58},executive:{label:'處長／副處長',width:196,height:112},contract:{label:'定期契約人員',width:140,height:120}};
const groupOf=b=>b.kind==='office'?'office':b.kind==='structure'?(b.baseRow===2?'regional':'department'):b.kind==='executive'?'executive':b.kind==='contract'?'contract':'normal';
const sizeConfig=s=>s.layout?.__sizes||{};
function requested(s,b){let group=groupOf(b),base={...sizeGroups[group]};if(group==='executive'&&b.id==='1')base.width=212;let cfg=sizeConfig(s),g=cfg.groups?.[group],one=group==='office'?null:cfg.boxes?.[b.id],ret={...base};for(const row of [g,one])for(const [k,lo,hi] of [['width',80,360],['height',40,400],['header',30,160]])if(Number.isFinite(row?.[k])&&row[k]>=lo&&row[k]<=hi)ret[k]=row[k];return ret;}
function resize(s,l,opt){const {scope,id,group}=opt,b=l.boxes.find(x=>x.id===id);if(!['group','single','row'].includes(scope)||scope!=='group'&&!b||scope==='group'&&!Object.hasOwn(sizeGroups,group))throw Error('請選擇有效的尺寸調整範圍');let patch={};for(const [k,lo,hi] of [['width',80,360],['height',40,400],['header',30,160]])if(opt[k]!==undefined){let n=Number(opt[k]);if(!Number.isFinite(n)||n<lo||n>hi)throw Error('尺寸超出範圍：'+k+' '+lo+'–'+hi);patch[k]=Math.round(n);}if(!Object.keys(patch).length)throw Error('沒有尺寸變更');let next=clone(s);next.layout??={};let c=clone(sizeConfig(next));c.groups??={};c.boxes??={};let target=scope==='group'?group:groupOf(b);
if(scope==='group'||target==='office'){c.groups[target]={...c.groups[target],...patch};for(const q of l.boxes.filter(q=>groupOf(q)===target)){if(c.boxes[q.id])for(const k of Object.keys(patch))delete c.boxes[q.id][k];}}
else for(const q of (scope==='row'?l.boxes.filter(q=>q.gridRow===b.gridRow&&q.kind!=='office'):[b]))c.boxes[q.id]={...c.boxes[q.id],...patch};
next.layout.__sizes=c;return next;}
function resetSizes(s){let next=clone(s);if(next.layout)delete next.layout.__sizes;return next;}
function resizeDrag(s,l,id,dx,dy,edge='both'){let b=l.boxes.find(q=>q.id===id);if(!b)throw Error('方框不存在');const clamp=(v,min,max)=>Math.min(max,Math.max(min,Math.round(v)));return resize(s,l,{scope:'single',id,...(edge!=='height'?{width:clamp(b.w+dx,80,360)}:{}),...(edge!=='width'?{height:clamp(b.h-(b.header||0)+dy,40,400)}:{})});}
function wrapText(text,width){const max=Math.max(1,Math.floor((width-2*GEOM.pad)/GEOM.font));let out=[],line='';for(const c of [...str(text)]){if(line.length>=max){out.push(line);line='';}line+=c;}if(line)out.push(line);return out;}
// Match the formal reporting appointment for supervisor profiles, and the
// actual job title for ordinary roles. Presentation is separate from headcount.
const roleKey=v=>displayRole(v).normalize('NFKC').replace(/\s+/g,'');
const supervisorProfile=p=>!!str(p?.supervisorRole)&&str(p.supervisorRole)!=='無'&&str(p.supervisorRole)!=='儲備主管';
const supervisorMatches=(p,a)=>supervisorProfile(p)&&str(a.supervisorRole)===str(p.supervisorRole);
const titleMatches=(p,a)=>!!roleKey(p?.targetRole)&&roleKey(a.title)===roleKey(p.targetRole);
function borderStyle(s,b,ps=pList(s)){
 const p=ps.find(q=>q.id===b.profileId),people=b.people||[],saved=s.layout?.__borders?.[b.id],mode=['solid','dashed'].includes(saved)?saved:'auto';
 const automatic=b.kind==='structure'?(b.rawBorder==='dashed'?'dashed':'solid'):people.length&&(supervisorProfile(p)||roleKey(p?.targetRole))?(people.every(a=>supervisorProfile(p)?supervisorMatches(p,a):titleMatches(p,a))?'solid':'dashed'):b.anchor?'solid':b.rawBorder==='dashed'?'dashed':'solid';
 return {mode,automatic,effective:mode==='auto'?automatic:mode};
}
function setBorderStyle(s,l,id,mode){
 if(!['auto','solid','dashed'].includes(mode)||!l?.boxes.some(b=>b.id===id))throw Error('請選擇有效的方框及線型。');
 const next=clone(s);next.layout??={};const borders={...(next.layout.__borders||{})};
 if(mode==='auto')delete borders[id];else borders[id]=mode;
 if(Object.keys(borders).length)next.layout.__borders=borders;else delete next.layout.__borders;
 return next;
}
function cardLabels(b,s,ps=pList(s),sr=staffingRows(s)){const p=ps.find(p=>p.id===b.profileId),roles=b.roles,people=b.people,contract=p?.id==='mailiao-contract'&&b.anchor;let a=[...new Set((b.kind==='office'?(roles.slice(1).length?roles.slice(1):[p?.targetRole]):b.anchor||b.kind==='structure'?roles.slice():people.length?[supervisorMatches(p,people[0])?p.targetRole:people[0].title||roles[0]]:roles.slice()).map(displayRole))];if(b.planned!=null){let row=sr.find(r=>r.fieldId===p?.staffingFieldId),n=row?.current??s.staff.filter(x=>active(x)&&findProfile(s,x)?.id===p?.id).length;a.push('計'+b.planned+'人('+n+')');}for(const x of people){if(!contract&&b.anchor&&!supervisorMatches(p,x)&&x.title&&displayRole(x.title)!==p?.targetRole&&!roles.includes(displayRole(x.title))&&!a.includes(displayRole(x.title)))a.push(displayRole(x.title));a.push(x.name);if(!contract){if(x.education)a.push(x.education);if(x.joinMonth)a.push(x.joinMonth);}}return a.filter(x=>str(x));}
function snapPosition(l,b,x,y){if(b.kind==='office'){const row=l.gridRows.reduce((a,q)=>Math.abs(q.y-y)<Math.abs(a.y-y)?q:a,l.gridRows[0]);const X=b.x+Math.round((x-b.x)/b.w)*b.w;return {x:X,y:row.y,gridRow:row.key,center:X+b.w/2};}const centers=[...new Set(l.boxes.filter(q=>q.kind!=='office').map(q=>q.x+q.w/2))],rows=l.gridRows.filter(r=>r.height>=b.h);let cx=centers.reduce((a,c)=>Math.abs(c-(x+b.w/2))<Math.abs(a-(x+b.w/2))?c:a,b.x+b.w/2);let row=rows.reduce((a,r)=>Math.abs(r.y-y)<Math.abs(a.y-y)?r:a,rows.find(r=>r.key===b.gridRow)||rows[0]);return {x:cx-b.w/2,y:row.y,gridRow:row.key,center:cx};}

function layout(s){
const ps=pList(s), byP=Object.fromEntries(ps.map(p=>[p.id,[]])),unassigned=[];
for(const a of s.staff.filter(active)){let p=findProfile(s,a);if(p)byP[p.id].push(a);else unassigned.push(a);}
const staffFor={},owner={},pSeq={},extras=[],assigned=new Set(), anchorMap=new Map(ps.map(p=>[p.anchor,p]));
const orders=(a,b)=>(Number(a.orgOrder||0)-Number(b.orgOrder||0))||str(a.joinMonth).localeCompare(str(b.joinMonth))||str(a.id).localeCompare(str(b.id));
for(const p of ps){let list=byP[p.id].slice().sort(orders),anchor=p.anchor||'custom:'+p.id;owner[anchor]??=p.id;let secondary=[...(p.others||[])];if(p.id==='longde-manager')secondary=['26',...secondary];let slots=[anchor,...secondary],seq=[anchor];
 const add=(id,a)=>{(staffFor[id]??=[]).push(a);owner[id]=p.id;assigned.add(a.id);if(!seq.includes(id))seq.push(id);};
 // Explicit/original slot preferences are honored; vacancy target remains a real job box.
 for(const a of list){let slot=a.orgSlotNode;if(slot&&slots.includes(slot)&&(!staffFor[slot]?.length||p.id==='mailiao-contract'))add(slot,a);}
 for(const a of list){if(assigned.has(a.id))continue;let slot=(!a.orgForceOther&&isFormal(p,a)&&(!staffFor[anchor]?.length||p.id==='mailiao-contract'))?anchor:secondary.find(x=>!staffFor[x]?.length);
 if(slot)add(slot,a);else{let id='extra:'+p.id+':'+a.id;add(id,a);extras.push({id,pid:p.id});}}
 pSeq[p.id]=[anchor,...secondary.filter(x=>staffFor[x]?.length),...seq.filter(x=>x.startsWith('extra:'))];
}
const hiddenOther=new Set(D.profiles.flatMap(p=>p.others||[]));const bs=[];
const inactiveAnchors=new Set(D.profiles.filter(p=>!profile(s,p.id)).map(p=>p.anchor)),sr=staffingRows(s);
const make=n=>{let id=n.id,struct=s.orgUnits?.['struct:'+id],people=staffFor[id]||[],p=profile(s,owner[id]||anchorMap.get(id)?.id),roles=n.roles.slice();
if((inactiveAnchors.has(id)||struct?.inactive)&&!people.length||officeOld.has(id)||hiddenOther.has(id)&&!people.length&&!anchorMap.has(id)||id==='26'&&!people.length)return null;
if(struct?.label)roles=[struct.label,...roles.slice(1)];if(p?.label&&p.label!==known[p.id]?.label)roles=[p.label,...roles.slice(1)];roles=[...new Set(roles.map(displayRole))];if(id==='23')roles=['資工師'];
const kind=office.includes(id)?'office':['1','2','3'].includes(id)?'executive':id==='72'?'contract':!p?'structure':'job';
const w=kind==='office'?officeWidth:kind==='executive'?(id==='1'?212:196):kind==='structure'?(rowMap[id]===2?196:96):kind==='contract'?140:GEOM.width;
let b={id,rawId:id,c:centerMap[id]??rawMid(n),baseRow:rowMap[id],w,kind,roles,people,profileId:p?.id||null,rawBorder:n.border,planned:p&&p.anchor===id?Number(planMap(s)[p.staffingFieldId]??p.planned??1):null,anchor:p?.anchor===id,locked:!!s.layout?.[id]?.locked};b.w=requested(s,b).width;return b;};
for(const n of D.nodes){let b=make(n);if(b)bs.push(b);}
const extRows=new Map(),newRow=(after,c,w)=>{let rows=extRows.get(after)||[];let i=rows.findIndex(items=>items.every(b=>Math.abs(b.c-c)>=(b.w+w)/2+12));if(i<0){i=rows.length;rows.push([]);}extRows.set(after,rows);return {i,items:rows[i]};};
for(const p of ps.filter(p=>!baseRaw[p.anchor])){const id=p.anchor||'custom:'+p.id,parent=bs.find(b=>b.id===p.parentNode)||bs.find(b=>b.id==='4'),c=parent?.c||1575,after=Math.max(parent?.baseRow??2,parent?.kind==='office'?4:0),r=newRow(after,c,requested(s,{id,kind:'job'}).width),b={id,rawId:id,c,baseRow:after,extraRow:r.i,w:requested(s,{id,kind:'job'}).width,kind:'job',roles:[p.label||p.targetRole],people:staffFor[id]||[],profileId:p.id,anchor:true,planned:Number(p.planned)||0,rawBorder:'solid'};bs.push(b);r.items.push(b);}
for(const p of ps){let xs=extras.filter(e=>e.pid===p.id);if(!xs.length)continue;let prev=bs.filter(b=>pSeq[p.id].includes(b.id)).sort((a,b)=>a.baseRow-b.baseRow||((a.extraRow??-1)-(b.extraRow??-1))).at(-1);if(!prev)continue;let after=Math.max(prev.baseRow,prev.kind==='office'?4:0);for(const e of xs){let r=newRow(after,prev.c,requested(s,{id:e.id,kind:'person'}).width),b={id:e.id,rawId:'',c:prev.c,baseRow:after,extraRow:r.i,w:requested(s,{id:e.id,kind:'person'}).width,kind:'person',roles:[displayRole(staffFor[e.id][0].title)],people:staffFor[e.id],profileId:p.id,rawBorder:'dashed'};bs.push(b);r.items.push(b);prev=b;}}
// Five contiguous office lanes plus the separate Taipei lane. Every dependent box uses the same lane center.
const officeCenters=office.map(id=>centerMap[id]),officeLane=c=>officeCenters.findIndex(x=>Math.abs(x-c)<.001),taipeiLane=c=>Math.abs(c-2819.5)<.001,leftBoxes=bs.filter(b=>b.kind!=='office'&&officeLane(b.c)<0&&!taipeiLane(b.c)&&b.c<officeLeft);
let stretch=1;
for(let i=0;i<leftBoxes.length;i++)for(let j=i+1;j<leftBoxes.length;j++){const a=leftBoxes[i],b=leftBoxes[j];if(a.baseRow!==b.baseRow||a.extraRow!==b.extraRow)continue;let d=Math.abs(a.c-b.c);if(d>.01)stretch=Math.max(stretch,(a.w+b.w+16)/(2*d));}
const scaleX=c=>197+(c-197)*stretch,officeW=Math.max(requested(s,{kind:'office'}).width,...bs.filter(b=>b.kind!=='office'&&!['3','5'].includes(b.id)&&officeLane(b.c)>=0).map(b=>b.w+12)),shift=Math.max(0,Number.isFinite(s.layout?.__branchShift)?s.layout.__branchShift:0),officeX=Math.max(scaleX(officeLeft),...leftBoxes.map(b=>scaleX(b.c)+b.w/2+8))+shift;
const officeMid=officeX+2.5*officeW,taipeiX=officeX+5*officeW+40+Math.max(140,...bs.filter(b=>taipeiLane(b.c)).map(b=>b.w))/2;
for(const b of bs){let lane=officeLane(b.c);if(['3','5'].includes(b.id)){b.c=officeMid;b.alignedBranch=true;}else if(b.kind==='office'){b.c=officeX+(lane+.5)*officeW;b.w=officeW;b.alignedBranch=true;}else if(lane>=0){b.c=officeX+(lane+.5)*officeW;b.alignedBranch=true;}else if(taipeiLane(b.c)){b.c=taipeiX;b.alignedBranch=true;}else b.c=scaleX(b.c);}
const needed=b=>cardLabels(b,s,ps,sr).flatMap(t=>wrapText(t,b.w)).length*GEOM.line+2*GEOM.pad;
const normals=bs.filter(b=>groupOf(b)==='normal'),cfg=sizeConfig(s),normalDefault=requested(s,{kind:'job'}).height;
const standardH=Math.max(normalDefault,...normals.filter(b=>!cfg.boxes?.[b.id]?.height).map(needed));
const officeCells=bs.filter(b=>b.kind==='office'),officeHeader=Math.max(requested(s,{kind:'office'}).header,...officeCells.map(b=>wrapText(b.roles[0],b.w).length*GEOM.line+2*GEOM.pad)),officeBody=Math.max(requested(s,{kind:'office'}).height,...officeCells.map(needed));
const executiveH=Math.max(requested(s,{kind:'executive'}).height,...bs.filter(b=>groupOf(b)==='executive'&&!cfg.boxes?.[b.id]?.height).map(needed));
const regionalH=Math.max(requested(s,{kind:'structure',baseRow:2}).height,...bs.filter(b=>groupOf(b)==='regional'&&!cfg.boxes?.[b.id]?.height).map(needed));
const departmentH=Math.max(requested(s,{kind:'structure',baseRow:4}).height,...bs.filter(b=>groupOf(b)==='department'&&!cfg.boxes?.[b.id]?.height).map(needed));
// Explicit single/row heights may differ; only the shared row origin and next row's clearance are coupled.
for(const b of bs){let g=groupOf(b),over=cfg.boxes?.[b.id]?.height,req=requested(s,b).height;b.h=g==='office'?officeHeader+officeBody:Math.max(needed(b),over?req:g==='normal'?standardH:g==='department'?departmentH:g==='regional'?regionalH:g==='executive'?executiveH:req);if(g==='office')b.header=officeHeader;}
// Compact the established office/Taipei lanes independently. A new person between
// an office header and its next existing position occupies the common next row,
// instead of inserting a full-width blank row across every other site.
const lanePacks=new Map();
for(const b of bs.filter(b=>b.alignedBranch&&b.baseRow>=4)){let list=lanePacks.get(b.c)||[];list.push(b);lanePacks.set(b.c,list);}
for(const list of lanePacks.values()){
 // Preserve the original scheduler for explicitly customized reporting chains.
 if(list.some(b=>!known[b.profileId]||s.orgUnits?.[b.profileId]?.parentNode&&s.orgUnits[b.profileId].parentNode!==known[b.profileId]?.parentNode&&!isTaipei(known[b.profileId])))continue;
 let previous=4;
 for(const b of list.sort((a,b)=>(a.baseRow-b.baseRow)||((a.extraRow??-1)-(b.extraRow??-1)))){
  b.packRow=Math.max(5,b.baseRow+(b.extraRow==null?0:1),previous+1);previous=b.packRow;
 }
}
let gridRows=[],y=112,finalRow=Math.max(rowGroups.length-1,...bs.map(b=>b.packRow??b.baseRow));
for(let i=0;i<=finalRow;i++){
 const members=bs.filter(b=>b.kind!=='office'&&(b.packRow===i||(b.packRow==null&&b.baseRow===i&&b.extraRow==null)));
 let h=Math.max(35,...members.map(b=>b.h));
 if(i===4&&officeCells.length){const start=gridRows.find(r=>r.key==='3');h=Math.max(h,start.y+officeHeader+officeBody-y);}
 gridRows.push({key:String(i),y,height:h});y+=h+GEOM.gap;
 for(let j=0;j<(extRows.get(i)||[]).length;j++){
  let items=extRows.get(i)[j].filter(b=>b.packRow==null);
  if(!items.length)continue;
  let height=Math.max(35,...items.map(b=>b.h));gridRows.push({key:i+':'+j,y,height});y+=height+GEOM.gap;
 }
}
const getRow=b=>gridRows.find(r=>r.key===String(b.packRow??b.baseRow)+(b.packRow!=null||b.extraRow==null?'':':'+b.extraRow));
for(const b of bs){let r=getRow(b);b.gridRow=r.key;b.x=b.c-b.w/2;b.y=r.y;}
const layoutWarnings=[];
// Old absolute positions on the rebuilt right branch cannot break its shared axes.
// Other saved coordinates, locks, and size settings remain available.
for(const b of bs){let v=s.layout?.[b.id];if(!v||b.alignedBranch||!Number.isFinite(v.x)||!Number.isFinite(v.y))continue;let snapped=Number.isFinite(v.center)&&gridRows.some(r=>r.key===v.gridRow)?{x:v.center-b.w/2,y:gridRows.find(r=>r.key===v.gridRow).y,gridRow:v.gridRow}:snapPosition({boxes:bs,gridRows},b,v.x,v.y);const old={x:b.x,y:b.y,gridRow:b.gridRow};Object.assign(b,snapped);if(overlaps(bs).length){Object.assign(b,old);if(v.gridRow!==undefined)layoutWarnings.push('格線位置衝突：'+b.roles.join('／'));}else b.manual=true;}
let height=Math.max(D.page.height,Math.max(...bs.map(b=>b.y+b.h),1400)+365);let width=Math.max(D.page.width,...bs.map(b=>b.x+b.w+24));let byId=Object.fromEntries(bs.map(b=>[b.id,b]));
 // Use a graph of exact original relationships; no inert segments from the PDF.
 const seg=[],seen=new Set(),warnings=[...layoutWarnings],edgeDetails=[];
 const add=(x1,y1,x2,y2)=>{if(Math.abs(x1-x2)+Math.abs(y1-y2)<.1)return;let a=[x1,y1],b=[x2,y2],key=[a,b].sort().flat().map(v=>v.toFixed(3)).join(',');if(seen.has(key))return;seen.add(key);seg.push([x1,y1,x2,y2]);};
 const cx=b=>b.manual?b.x+b.w/2:b.c,cy=b=>b.y+b.h/2;
 const crosses=(a,b,exclude=[])=>bs.some(q=>!exclude.includes(q.id)&&(Math.abs(a[0]-b[0])<.01?(a[0]>q.x+.1&&a[0]<q.x+q.w-.1&&Math.max(Math.min(a[1],b[1]),q.y+.1)<Math.min(Math.max(a[1],b[1]),q.y+q.h-.1)):(Math.abs(a[1]-b[1])<.01&&a[1]>q.y+.1&&a[1]<q.y+q.h-.1&&Math.max(Math.min(a[0],b[0]),q.x+.1)<Math.min(Math.max(a[0],b[0]),q.x+q.w-.1))));
 const route=(pts,exclude=[])=>{for(let i=1;i<pts.length;i++)if(crosses(pts[i-1],pts[i],exclude))return false;for(let i=1;i<pts.length;i++)add(...pts[i-1],...pts[i]);return true;};
 const parentOverride=Object.fromEntries([...ps.filter(p=>p.parentNode).map(p=>[p.anchor,p.parentNode]),...structural.filter(id=>s.orgUnits?.['struct:'+id]?.parentNode).map(id=>[id,s.orgUnits['struct:'+id].parentNode])]);for(const id of ['5','12','23','35'])parentOverride[id]=baseParent[id];
 const edge=(i,j,side=false)=>{let a=byId[i],b=byId[j];if(!a||!b||i===j)return;if(parentOverride[j]&&parentOverride[j]!==i)return;if(side&&parentOverride[i])return;let start=side?[a.x+a.w,cy(a)]:[cx(a),a.y+a.h],end=side?[b.x,cy(b)]:[cx(b),b.y];let av=side?(start[0]+end[0])/2:(start[1]+end[1])/2,ex=[i,j];if(start[0]===end[0]||start[1]===end[1]){if(route([start,end],ex)){edgeDetails.push({i,j,straight:true,start,end});return;}warnings.push(i+' → '+j+'（直線受阻）');return;}let pts=side?[start,[av,start[1]],[av,end[1]],end]:[start,[start[0],av],[end[0],av],end];if(route(pts,ex))return;
 if(!side){let ys=[start[1]+6,end[1]-6,...bs.flatMap(q=>[q.y-6,q.y+q.h+6])].filter(y=>y>=start[1]&&y<=end[1]);for(const y of ys)if(route([start,[start[0],y],[end[0],y],end],ex))return;let xx=[...new Set(bs.flatMap(q=>[q.x-8,q.x+q.w+8]))].sort((x,y)=>Math.abs(x-start[0])-Math.abs(y-start[0]));for(const x of xx)if(route([start,[start[0],start[1]+6],[x,start[1]+6],[x,end[1]-6],[end[0],end[1]-6],end],ex))return;}
 warnings.push(i+' → '+j);};
 const chain=(...ids)=>{ids=ids.flat().filter(id=>byId[id]);for(let k=1;k<ids.length;k++)edge(ids[k-1],ids[k]);};
 const branch=(id,children)=>{let a=byId[id],cs=children.filter(i=>!parentOverride[i]||parentOverride[i]===id).map(i=>byId[i]).filter(Boolean);if(!a||!cs.length)return;if(cs.length===1){edge(id,cs[0].id);return;}let my=(a.y+a.h+Math.min(...cs.map(b=>b.y)))/2;let x=[cx(a),...cs.map(cx)],pieces=[[[cx(a),a.y+a.h],[cx(a),my]],[[Math.min(...x),my],[Math.max(...x),my]],...cs.map(b=>[[cx(b),my],[cx(b),b.y]])];if(pieces.every(p=>!crosses(p[0],p[1],[id,...cs.map(b=>b.id)]))){for(let p of pieces)add(...p[0],...p[1]);}else cs.forEach(b=>edge(id,b.id));};
 const seq=id=>(pSeq[id]||[]).filter(x=>byId[x]);const last=id=>seq(id).at(-1);const first=id=>seq(id)[0];const pchain=(...ids)=>chain(...ids.flatMap(seq));
 // root geometry: one horizontal deputy line crosses president's vertical line, not a 3-branch tree.
 if(!parentOverride['2']&&!parentOverride['3'])edge('2','3',true);else {if(!parentOverride['2'])edge('1','2');if(!parentOverride['3'])edge('1','3');}edge('1','4');branch('3',['5','12']);for(let ids=['6','7','8','4'].filter(id=>byId[id]&&!parentOverride[id]),i=1;i<ids.length;i++)edge(ids[i-1],ids[i],true);pchain('exec-president');pchain('exec-safety-vp');pchain('exec-env-vp');pchain('longde-lead-support');
 chain('6',seq('changhua-safety'),seq('changhua-health'));
 chain('7',seq('longde-manager'));if(!seq('longde-manager').includes('26')&&byId['26'])chain(last('longde-manager'),'26');
 branch(byId['26']?'26':last('longde-manager'),[first('longde-environment'),first('longde-safety')]);
 pchain('longde-environment');pchain('longde-safety','longde-health');
 chain('8',seq('xingang-manager'));branch(last('xingang-manager'),[first('xingang-env-high'),first('xingang-safety')]);pchain('xingang-env-high','xingang-env-engineer');pchain('xingang-safety','xingang-health');
 branch('4',[first('mailiao-env-manager'),first('mailiao-safety-manager')]);pchain('mailiao-env-manager','mailiao-environment','mailiao-contract');pchain('mailiao-safety-manager');
 branch(last('mailiao-safety-manager'),['33','31','32','30','28','29']);
 chain('33',seq('mailiao-health'));chain('31',seq('mailiao-plastic'));chain('32',seq('mailiao-direct-chem3'));edge('30',first('mailiao-direct-chem3'));chain('28',seq('mailiao-chem2'));chain('29',seq('mailiao-chem1'));
 branch('5',office);edge('12',first('office-taipei-manager'));for(const id of ['office-environment','office-health','office-psm','office-fire-engineer','office-fire-high','office-performance-safety','office-performance-clerical','office-taipei-manager','office-taipei-safety'])pchain(id);
 pchain('office-fire-engineer','office-fire-high');pchain('office-performance-safety','office-performance-clerical');pchain('office-taipei-manager','office-taipei-safety');
 for(const p of ps.filter(p=>p.parentNode||!known[p.id])){let parent=byId[p.parentNode]?p.parentNode:first(p.parentProfileId)||'4';chain(parent,seq(p.id));}
 for(const id of structural)if(parentOverride[id])edge(parentOverride[id],id);
 for(const q of bs){let touching=seg.some(([x,y,X,Y])=>[[x,y],[X,Y]].some(([i,j])=>((Math.abs(i-q.x)<.1||Math.abs(i-q.x-q.w)<.1)&&j>=q.y-.1&&j<=q.y+q.h+.1)||((Math.abs(j-q.y)<.1||Math.abs(j-q.y-q.h)<.1)&&i>=q.x-.1&&i<=q.x+q.w+.1)));if(!touching)warnings.push('方框未連接：'+q.roles.join('／'));}
 // If a user changed the reporting parent, drop the former incoming segment and recompute using an explicit per-profile override in future layouts.
 return {boxes:bs,segments:seg,warnings,unassigned,width,height,counts:counts(s),profiles:ps,gridRows,edgeDetails,standardH};
}
function migrationPlan(s,file){if(file?.schema!=='ehs-org-private-r41-migration-v2'||!Array.isArray(file.staff)||file.meta?.version!=='R41'||!Array.isArray(file.nodes)||!Array.isArray(file.versions))throw Error('不是 R41 完整私用移轉檔。');const validId=x=>typeof x==='string'&&x.length>0&&!x.includes('/');if(!file.staff.length||file.staff.length>400||file.staff.some(a=>!validId(a.id)||!str(a.name)||!['active','inactive'].includes(a.status))||new Set(file.staff.map(a=>a.id)).size!==file.staff.length||new Set(file.staff.map(a=>str(a.name))).size!==file.staff.length||file.nodes.some(a=>!validId(a.id))||new Set(file.nodes.map(a=>a.id)).size!==file.nodes.length||file.versions.some(a=>!validId(a.id))||new Set(file.versions.map(a=>a.id)).size!==file.versions.length)throw Error('移轉檔含重複或無效識別碼／姓名／狀態。');
const rows=file.staff.map(a=>{const idMatches=s.staff.filter(x=>x.id===a.id),nameMatches=s.staff.filter(x=>str(x.name)===str(a.name)),old=idMatches[0];if(idMatches.length>1||nameMatches.length>1||old&&str(old.name)!==str(a.name)||!old&&nameMatches.length)return {id:a.id,name:a.name,action:'conflict',reason:'ID／姓名衝突，略過'};
if(old&&!active(old))return {id:a.id,name:a.name,action:'skip',reason:'既有離職／已刪除，保留原狀'};
if(old){let fields={};for(const k of ['education','joinMonth'])if(!str(old[k])&&str(a[k]))fields[k]=a[k];if(!old.orgPending&&!old.orgSlotNode&&!old.orgProfileId&&!old.pdfSlotId&&a.pdfSlotId&&['unit','title','business','jurisdiction','targetRole','supervisorRole'].every(k=>!str(old[k])||str(old[k])===str(a[k])))fields.pdfSlotId=a.pdfSlotId;return {id:a.id,name:a.name,action:Object.keys(fields).length?'fill':'skip',fields,reason:Object.keys(fields).length?'僅補空白：'+Object.keys(fields).map(k=>({education:'學歷',joinMonth:'到職年月',pdfSlotId:'原圖欄位'})[k]).join('、'):'已有資料，完全保留'};}
if(!active(a)||(s.versions||[]).some(v=>Array.isArray(v.snapshot)&&v.snapshot.some(x=>(x.id===a.id||str(x.name)===str(a.name))&&!active(x))))return {id:a.id,name:a.name,action:'skip',reason:'歷史有離職或刪除紀錄，不新增'};
return {id:a.id,name:a.name,action:'add',item:clone(a),reason:'R41 歷史人員，須確認仍在職後勾選'};});return rows;}
function applyMigration(s,file,selected){let next=clone(s),rows=migrationPlan(s,file),added=0,filled=0;for(const r of rows){if(!selected.includes(r.id))continue;if(r.action==='add'){next.staff.push(hydrate(r.item));added++;}else if(r.action==='fill'){Object.assign(next.staff.find(x=>x.id===r.id),r.fields);filled++;}}return {state:normalizeState(next),added,filled};}
return {normalizeState,displayRole,managerRole,borderStyle,setBorderStyle,staffStatusLabel,staffStatus,duplicateCandidates,matchImport,sizeGroups,groupOf,requested,resize,resizeDrag,resetSizes,migrationPlan,applyMigration,clone,uid,active,classify,pList,profile,findProfile,hydrate,fromCloud,demo,snapshot,planMap,counts,staffingRows,move,layout,overlaps,validateHierarchy,hierarchy,structural,GEOM,wrapText,cardLabels,snapPosition};
})();
if(typeof module!=='undefined')module.exports=OrgModel;
