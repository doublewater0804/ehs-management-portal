/* Pure R41 model. No cloud writes, no original PDF or image. */
const OrgModel=(()=>{
'use strict';
const D=typeof R41==='undefined'?require('./layout-data.js'):R41;
const clone=v=>JSON.parse(JSON.stringify(v)), str=v=>String(v??'').trim(), active=s=>s.status!=='inactive';
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const categories=D.categories.filter(c=>c!=='合計'), baseRaw=Object.fromEntries(D.nodes.map(n=>[n.id,n]));
const office=['20','21','22','24','25','23'], officeOld=new Set(['12','15','16','17','18','19']);
const rawMid=n=>(n.box[0]+n.box[2])/2;
const known=Object.fromEntries(D.profiles.map(p=>[p.id,p]));
const structural=['4','5','6','7','8','28','29','30','31','32','33'];
const baseParent={'1':null,'2':'1','3':'1','4':'2','5':'3','6':'2','7':'2','8':'2','9':'4','10':'4','11':'8','13':'6','14':'7','26':'14','34':'13','39':'14','44':'14','63':'44','42':'11','43':'11','56':'42','61':'43','28':'9','29':'9','30':'9','31':'9','32':'9','33':'9','45':'33','46':'31','47':'32','48':'10','40':'28','41':'29','72':'48','20':'5','21':'5','22':'5','24':'5','25':'5','23':'5','38':'24','36':'25','35':'23'};
for(const p of D.profiles)for(const k of p.others||[])if(!baseParent[k])baseParent[k]=p.anchor;
const classify=s=>{let t=str(s.title),l=str(s.level),r=str(s.supervisorRole);if(t==='定期契約人員'||l==='定期契約人員')return '定期契約人員';if(t==='培訓人員'||l==='培訓人員')return '培訓人員';if(t==='事務人員'||t==='健康助理員'||l==='事務人員')return '事務人員';if(t==='助理工程師'||t.includes('管理員'))return '基層人員';if(t==='健康管理師'||t.includes('工程師'))return '基層主管';if(t.includes('長')||t.includes('資工師')||(r&&r!=='無'&&r!=='儲備主管'))return '一級主管';if(t.includes('高工師'))return '二級主管';return categories.includes(l)?l:'基層人員';};
const pList=s=>[...D.profiles.map(p=>({...p,...(s.orgUnits||{})[p.id]})),...Object.entries(s.orgUnits||{}).filter(([id,p])=>!known[id]&&p.kind!=='structure').map(([id,p])=>({...p,id}))].filter(p=>!p.inactive);
const profile=(s,id)=>pList(s).find(p=>p.id===id);
const roleMatch=(p,s)=>p.supervisorRole?str(s.supervisorRole)===p.supervisorRole:str(s.supervisorRole)===''||s.supervisorRole==='無';
const dim=(p,k,s)=>Array.isArray(p[k+'Options'])?p[k+'Options'].includes(str(s[k])):str(p[k])===str(s[k]);
function findProfile(state,s){if(s.orgPending)return null;if(s.orgProfileId)return profile(state,s.orgProfileId)||null;if(s.supervisorRole==='儲備主管'&&str(s.unit)==='龍德')return profile(state,'longde-manager')||null;let ps=pList(state).filter(p=>roleMatch(p,s));if(s.supervisorRole==='儲備主管'){const p=ps.find(p=>p.id==='longde-manager');if(p&&str(s.unit)==='龍德')return p;}let matches=ps.filter(p=>dim(p,'unit',s)&&dim(p,'business',s)&&dim(p,'jurisdiction',s)&&str(p.targetRole)===str(s.targetRole||s.title));if(matches.length===1)return matches[0];if(s.supervisorRole&&s.supervisorRole!=='無'){matches=ps.filter(p=>dim(p,'unit',s));if(matches.length===1)return matches[0];}return null;}
function hydrate(s){const r={...s},l=D.legacy[s.id];if(l&&Number(s.profileSchemaVersion||0)<3&&Object.keys(l.original).every(k=>!s[k]||s[k]===l.original[k])){Object.assign(r,l.normalized);r.orgProfileId=l.profile;r.orgSlotNode=l.node;r.legacyReadOnlyHydration=true;}
if(!r.orgSlotNode&&r.pdfSlotId){const match=r.pdfSlotId.match(/node_(\d+)/);if(match)r.orgSlotNode=String(Number(match[1]));}if(!r.supervisorRole)r.supervisorRole='無';if(!r.targetRole)r.targetRole=r.title||'';return r;}
function fromCloud(raw){return {meta:{...D.initialMeta,...(raw.meta||{})},staff:(raw.staff||[]).map(hydrate),nodes:clone(raw.nodes||[]),changes:clone(raw.changes||[]),versions:clone(raw.versions||[]),orgUnits:clone(raw.meta?.orgUnits||{}),layout:clone(raw.meta?.orgLayout||{})};}
function demo(){return {meta:{...D.initialMeta,revisionDate:'',version:'R41 示意'},staff:clone(D.anonymousStaff),nodes:clone(D.legacyNodes),changes:[],versions:[],orgUnits:{},layout:{},demo:true};}
function snapshot(s){return clone({staff:s.staff.map(({legacyReadOnlyHydration,...p})=>p),nodes:s.nodes,orgUnits:s.orgUnits||{},layout:s.layout||{},meta:{...s.meta},changes:s.changes||[]});}
function planMap(s){return {...Object.fromEntries(D.staffingFields.map(r=>[r.fieldId,r.baselinePlanned])),...(s.meta.pdfStaffingPlan||{})};}
function counts(s){let m=Object.fromEntries([...D.groups,'未配置','總計'].map(g=>[g,Object.fromEntries(categories.map(c=>[c,{planned:0,current:0}]))]));for(const f of D.bottomFields){if(m[f.group]?.[f.category]&&f.group!=='總計')m[f.group][f.category].planned=f.baselinePlanned;}
let plan=planMap(s);for(const r of D.staffingFields){if(m[r.group]?.[r.summaryClass])m[r.group][r.summaryClass].planned+=Number(plan[r.fieldId])-r.baselinePlanned;}
for(const p of pList(s).filter(p=>!known[p.id])){let g=m[p.group]||m['未配置'];g[categories.includes(p.summaryClass)?p.summaryClass:'基層人員'].planned+=Number(p.planned)||0;}
for(const a of s.staff.filter(active)){const p=findProfile(s,a);let g=p?.group||'未配置';if(!m[g])g='未配置';m[g][classify(a)].current++;}
for(const c of categories)for(const g of [...D.groups,'未配置']){m['總計'][c].planned+=m[g][c].planned;m['總計'][c].current+=m[g][c].current;}
for(const g of Object.keys(m))m[g]['合計']=categories.reduce((a,c)=>({planned:a.planned+m[g][c].planned,current:a.current+m[g][c].current}),{planned:0,current:0});return m;}
function staffingRows(s){const plan=planMap(s),ps=pList(s);return D.staffingFields.map(r=>{let p=ps.find(p=>p.staffingFieldId===r.fieldId);return {...r,planned:Number(plan[r.fieldId])||0,current:p?s.staff.filter(a=>active(a)&&findProfile(s,a)?.id===p.id&&isFormal(p,a)).length:0};});}
function isFormal(p,a){return p.supervisorRole?str(a.supervisorRole)===p.supervisorRole:str(a.title)===p.targetRole||a.orgSlotNode===p.anchor;}
function setAssignment(a,p,node){if(!p){return {...a,orgPending:true,orgProfileId:'',orgSlotNode:'',pdfSlotId:'',unit:'待配置',business:'',jurisdiction:'',targetRole:'',supervisorRole:'無',profileSchemaVersion:4,layoutDirty:true};}
return {...a,orgPending:false,orgProfileId:p.id,orgSlotNode:node||'',pdfSlotId:'',unit:p.unit||p.label||'',business:p.business||'',jurisdiction:p.jurisdiction||'',targetRole:p.targetRole||p.label||a.title,supervisorRole:p.supervisorRole||'無',profileSchemaVersion:4,layoutDirty:true};}
function move(s,id,pid,node,action='insert',occupantId=null){let r=clone(s),a=r.staff.find(x=>x.id===id&&active(x));if(!a)throw Error('查無在職人員');let dst=pid?profile(r,pid):null;if(pid&&!dst)throw Error('配置目標已停用');let src=findProfile(r,a);const chart=layout(s);let srcBox=chart.boxes.find(b=>b.people.some(x=>x.id===id)),destBox=chart.boxes.find(b=>b.id===node);const dynamicTarget=node?.startsWith('extra:');if(dynamicTarget)node=destBox?.rawId||'';if(dst&&destBox?.profileId&&destBox.profileId!==dst.id)throw Error('配置目標不一致');let target=occupantId?r.staff.find(x=>x.id===occupantId&&active(x)):destBox?.people.find(x=>x.id!==id);if(target?.id===id)return r;
if(target&&dst&&action==='swap'){let other=r.staff.find(x=>x.id===target.id);Object.assign(other,setAssignment(other,src,srcBox?.rawId||''));other.orgForceOther=srcBox?.id?.startsWith('extra:')||false;other.orgOrder=a.orgOrder??0;}
else if(target&&dst&&action==='insert'){let other=r.staff.find(x=>x.id===target.id);other.orgSlotNode='';other.pdfSlotId='';other.orgOrder=Number(a.orgOrder||0)+1;other.orgForceOther=true;}
Object.assign(a,setAssignment(a,dst,dynamicTarget?'':node||dst?.anchor));a.orgForceOther=!!dst&&(dynamicTarget||(node!==dst.anchor&&!!node));a.orgOrder=target?(Number(target.orgOrder)||0)-.5:Date.now();return r;}
function validateHierarchy(nodes){const map=new Map(nodes.map(n=>[n.id,n]));if(map.size!==nodes.length)throw Error('組織識別碼重複');for(const n of nodes){let seen=new Set([n.id]),parent=n.parent;while(parent){if(seen.has(parent))throw Error('不得形成循環隸屬');if(!map.has(parent))throw Error('上層組織不存在');seen.add(parent);parent=map.get(parent).parent;}}return true;}
function hierarchy(s){let p=pList(s),all=[...new Set([...Object.keys(baseParent),...p.map(x=>x.anchor)])].filter(id=>!(s.orgUnits||{})['struct:'+id]?.inactive&&!D.profiles.some(q=>q.anchor===id&&!profile(s,q.id)));return all.map(id=>({id,parent:(s.orgUnits||{})['struct:'+id]?.parentNode||p.find(q=>q.anchor===id)?.parentNode||baseParent[id]||null})).map(n=>({...n,parent:n.parent&&all.includes(n.parent)?n.parent:null}));}
function overlaps(bs){let out=[];for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){let a=bs[i],b=bs[j];if(a.x<b.x+b.w-.05&&a.x+a.w>b.x+.05&&a.y<b.y+b.h-.05&&a.y+a.h>b.y+.05)out.push([a.id,b.id]);}return out;}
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
const fixRows={'3':212.59,'4':360.3,'5':360.3,'6':360.3,'7':360.3,'8':360.3,'9':472,'11':472,'13':478.75,'14':478.75,'20':479.1,'21':479.1,'22':479.1,'23':479.1,'24':479.1,'25':479.1,'28':642,'29':642,'30':642,'31':642,'32':642,'33':642,'35':770,'36':770,'37':770,'38':770,'39':770,'40':770,'41':770,'42':770,'43':770,'44':770,'45':770,'46':770,'47':770,'48':770,'50':926,'51':926,'52':926,'53':926,'54':926,'55':926,'56':926,'57':926,'58':926,'59':926};
const topCenters={'1':rawMid(baseRaw['4'])};
const inactiveAnchors=new Set(D.profiles.filter(p=>!profile(s,p.id)).map(p=>p.anchor));
const make=(n)=>{
let id=n.id,struct=s.orgUnits?.['struct:'+id],people=staffFor[id]||[],p=profile(s,owner[id]||anchorMap.get(id)?.id),r=n.box,x=r[0],y=fixRows[id]??r[1],w=r[2]-r[0],h=r[3]-r[1],roles=n.roles.slice(),kind=p?'job':'structure';
if((inactiveAnchors.has(id)||struct?.inactive)&&!people.length)return null;if(struct?.label)roles=[struct.label,...roles.slice(1)];
if(officeOld.has(id))return null;
if(hiddenOther.has(id)&&!people.length&&!anchorMap.has(id))return null;
if(id==='26'&&!people.length)return null;
if(topCenters[id])x=topCenters[id]-w/2;
if(office.includes(id)){let k=office.indexOf(id);x=1961.5+k*(859/6);w=859/6;y=479.1;h=263;kind='office';}
else if(p&&Number(id)>=9&&id!=='72'&&!['9','10','11'].includes(id)){if(w<180&&w>120){x+=w/2-69;w=138;} h=people.length?Math.max(110,Math.min(132,h)):Math.max(74,Math.min(126,h));}
if(id==='72'){h=Math.max(h,65+people.length*28);}
if(p?.label&&p.label!==known[p.id]?.label)roles=[p.label,...roles.slice(1)];
return {id,rawId:id,x,y,w,h,kind,roles,people,profileId:p?.id||null,rawBorder:n.border,planned:p&&p.anchor===id?Number(planMap(s)[p.staffingFieldId]??p.planned??1):null,anchor:p?.anchor===id,locked:!!s.layout?.[id]?.locked};
};
for(const n of D.nodes){let b=make(n);if(b)bs.push(b);}
for(const p of ps.filter(p=>!baseRaw[p.anchor])){let id=p.anchor||'custom:'+p.id, parent=bs.find(b=>b.id===p.parentNode)||bs.find(b=>b.id==='4');let x=parent?.x||1500,y=(parent?.y||700)+(parent?.h||100)+40;bs.push({id,rawId:id,x,y,w:168,h:126,kind:'job',roles:[p.label||p.targetRole],people:staffFor[id]||[],profileId:p.id,anchor:true,planned:Number(p.planned)||0,rawBorder:'solid'});}
for(const p of ps){let xs=extras.filter(e=>e.pid===p.id);if(!xs.length)continue;let prev=bs.filter(b=>pSeq[p.id].includes(b.id)).sort((a,b)=>a.y-b.y).at(-1);if(!prev)continue;for(const e of xs){let b={id:e.id,rawId:'',x:prev.x+prev.w/2-69,y:prev.y+prev.h+26,w:138,h:110,kind:'person',roles:[staffFor[e.id][0].title],people:staffFor[e.id],profileId:p.id,rawBorder:'dashed'};bs.push(b);prev=b;}}
for(const b of bs){let v=s.layout?.[b.id];if(v&&Number.isFinite(v.x)&&Number.isFinite(v.y)){b.x=Math.max(12,v.x);b.y=Math.max(105,v.y);b.manual=true;b.locked=!!v.locked;}}
 // Local downward sweep. Locked/manual objects take precedence; preserve baseline coordinates whenever possible.
const placed=[];let priority=bs.slice().sort((a,b)=>Number(b.locked)-Number(a.locked)||a.y-b.y||a.x-b.x);
for(const b of priority){let n=0;while(n++<200){let hit=placed.filter(a=>a.x<b.x+b.w-.08&&a.x+a.w>b.x+.08&&a.y<b.y+b.h-.08&&a.y+a.h>b.y+.08);if(!hit.length)break;b.y=Math.max(...hit.map(a=>a.y+a.h+18));}placed.push(b);}
let height=Math.max(D.page.height,Math.max(...bs.map(b=>b.y+b.h),1400)+330);let width=Math.max(D.page.width,...bs.map(b=>b.x+b.w+24));let byId=Object.fromEntries(bs.map(b=>[b.id,b]));
 // Use a graph of exact original relationships; no inert segments from the PDF.
 const seg=[],seen=new Set(),warnings=[];
 const add=(x1,y1,x2,y2)=>{if(Math.abs(x1-x2)+Math.abs(y1-y2)<.1)return;let a=[x1,y1],b=[x2,y2],key=[a,b].sort().flat().map(v=>v.toFixed(3)).join(',');if(seen.has(key))return;seen.add(key);seg.push([x1,y1,x2,y2]);};
 const cx=b=>b.x+b.w/2,cy=b=>b.y+b.h/2;
 const crosses=(a,b,exclude=[])=>bs.some(q=>!exclude.includes(q.id)&&(Math.abs(a[0]-b[0])<.01?(a[0]>q.x+.1&&a[0]<q.x+q.w-.1&&Math.max(Math.min(a[1],b[1]),q.y+.1)<Math.min(Math.max(a[1],b[1]),q.y+q.h-.1)):(Math.abs(a[1]-b[1])<.01&&a[1]>q.y+.1&&a[1]<q.y+q.h-.1&&Math.max(Math.min(a[0],b[0]),q.x+.1)<Math.min(Math.max(a[0],b[0]),q.x+q.w-.1))));
 const route=(pts,exclude=[])=>{for(let i=1;i<pts.length;i++)if(crosses(pts[i-1],pts[i],exclude))return false;for(let i=1;i<pts.length;i++)add(...pts[i-1],...pts[i]);return true;};
 const parentOverride=Object.fromEntries([...ps.filter(p=>p.parentNode).map(p=>[p.anchor,p.parentNode]),...structural.filter(id=>s.orgUnits?.['struct:'+id]?.parentNode).map(id=>[id,s.orgUnits['struct:'+id].parentNode])]);
 const edge=(i,j,side=false)=>{let a=byId[i],b=byId[j];if(!a||!b||i===j)return;if(parentOverride[j]&&parentOverride[j]!==i)return;if(side&&parentOverride[i])return;let start=side?[a.x+a.w,cy(a)]:[cx(a),a.y+a.h],end=side?[b.x,cy(b)]:[cx(b),b.y];let av=side?(start[0]+end[0])/2:(start[1]+end[1])/2,ex=[i,j];let pts=side?[start,[av,start[1]],[av,end[1]],end]:[start,[start[0],av],[end[0],av],end];if(route(pts,ex))return;
 if(!side){let ys=[start[1]+6,end[1]-6,...bs.flatMap(q=>[q.y-6,q.y+q.h+6])].filter(y=>y>=start[1]&&y<=end[1]);for(const y of ys)if(route([start,[start[0],y],[end[0],y],end],ex))return;let xx=[...new Set(bs.flatMap(q=>[q.x-8,q.x+q.w+8]))].sort((x,y)=>Math.abs(x-start[0])-Math.abs(y-start[0]));for(const x of xx)if(route([start,[start[0],start[1]+6],[x,start[1]+6],[x,end[1]-6],[end[0],end[1]-6],end],ex))return;}
 warnings.push(i+' → '+j);};
 const chain=(...ids)=>{ids=ids.flat().filter(id=>byId[id]);for(let k=1;k<ids.length;k++)edge(ids[k-1],ids[k]);};
 const branch=(id,children)=>{let a=byId[id],cs=children.filter(i=>!parentOverride[i]||parentOverride[i]===id).map(i=>byId[i]).filter(Boolean);if(!a||!cs.length)return;if(cs.length===1){edge(id,cs[0].id);return;}let my=(a.y+a.h+Math.min(...cs.map(b=>b.y)))/2;let x=[cx(a),...cs.map(cx)],pieces=[[[cx(a),a.y+a.h],[cx(a),my]],[[Math.min(...x),my],[Math.max(...x),my]],...cs.map(b=>[[cx(b),my],[cx(b),b.y]])];if(pieces.every(p=>!crosses(p[0],p[1],[id,...cs.map(b=>b.id)]))){for(let p of pieces)add(...p[0],...p[1]);}else cs.forEach(b=>edge(id,b.id));};
 const seq=id=>(pSeq[id]||[]).filter(x=>byId[x]);const last=id=>seq(id).at(-1);const first=id=>seq(id)[0];const pchain=(...ids)=>chain(...ids.flatMap(seq));
 // root geometry: one horizontal deputy line crosses president's vertical line, not a 3-branch tree.
 if(!parentOverride['2']&&!parentOverride['3'])edge('2','3',true);else {if(!parentOverride['2'])edge('1','2');if(!parentOverride['3'])edge('1','3');}edge('1','4');edge('3','5');for(let ids=['6','7','8','4'].filter(id=>byId[id]&&!parentOverride[id]),i=1;i<ids.length;i++)edge(ids[i-1],ids[i],true);pchain('exec-president');pchain('exec-safety-vp');pchain('exec-env-vp');pchain('longde-lead-support');
 chain('6',seq('changhua-safety'),seq('changhua-health'));
 chain('7',seq('longde-manager'));if(!seq('longde-manager').includes('26')&&byId['26'])chain(last('longde-manager'),'26');
 branch(byId['26']?'26':last('longde-manager'),[first('longde-environment'),first('longde-safety')]);
 pchain('longde-environment');pchain('longde-safety','longde-health');
 chain('8',seq('xingang-manager'));branch(last('xingang-manager'),[first('xingang-env-high'),first('xingang-safety')]);pchain('xingang-env-high','xingang-env-engineer');pchain('xingang-safety','xingang-health');
 branch('4',[first('mailiao-env-manager'),first('mailiao-safety-manager')]);pchain('mailiao-env-manager','mailiao-environment','mailiao-contract');pchain('mailiao-safety-manager');
 branch(last('mailiao-safety-manager'),['33','31','32','30','28','29']);
 chain('33',seq('mailiao-health'));chain('31',seq('mailiao-plastic'));chain('32',seq('mailiao-direct-chem3'));edge('30',first('mailiao-direct-chem3'));chain('28',seq('mailiao-chem2'));chain('29',seq('mailiao-chem1'));
 branch('5',office);for(const id of ['office-environment','office-health','office-psm','office-fire-engineer','office-fire-high','office-performance-safety','office-performance-clerical','office-taipei-manager','office-taipei-safety'])pchain(id);
 pchain('office-fire-engineer','office-fire-high');pchain('office-performance-safety','office-performance-clerical');pchain('office-taipei-manager','office-taipei-safety');
 for(const p of ps.filter(p=>p.parentNode||!known[p.id])){let parent=byId[p.parentNode]?p.parentNode:first(p.parentProfileId)||'4';chain(parent,seq(p.id));}
 for(const id of structural)if(parentOverride[id])edge(parentOverride[id],id);
 for(const q of bs){let touching=seg.some(([x,y,X,Y])=>[[x,y],[X,Y]].some(([i,j])=>((Math.abs(i-q.x)<.1||Math.abs(i-q.x-q.w)<.1)&&j>=q.y-.1&&j<=q.y+q.h+.1)||((Math.abs(j-q.y)<.1||Math.abs(j-q.y-q.h)<.1)&&i>=q.x-.1&&i<=q.x+q.w+.1)));if(!touching)warnings.push('方框未連接：'+q.roles.join('／'));}
 // If a user changed the reporting parent, drop the former incoming segment and recompute using an explicit per-profile override in future layouts.
 return {boxes:bs,segments:seg,warnings,unassigned,width,height,counts:counts(s),profiles:ps};
}
return {clone,uid,active,classify,pList,profile,findProfile,hydrate,fromCloud,demo,snapshot,planMap,counts,staffingRows,move,layout,overlaps,validateHierarchy,hierarchy,structural};
})();
if(typeof module!=='undefined')module.exports=OrgModel;
