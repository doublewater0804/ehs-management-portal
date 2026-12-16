import {registeredRows} from './builtins.js?v=20261214-turnaround-r01';
import {categories,validateRows,sorted} from './model.js?v=20261126-esg-r01';
import {CLOUD_ENABLED,ADMIN_EMAIL} from './config.js';
const $=id=>document.getElementById(id);
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let morningStop=null,morningData=null,morningGeneration=0;
let rows=[],version=0,cloud,ready=false,authorized=false,editingVersion=0,editingRows=[],adminOpen=false;
let savedLayout=null,layoutDraft=null,layoutVersion=0,layoutMeta={updatedAt:null,updatedByEmail:''},layoutReady=false,layoutLoadError='',layoutEditorOpen=false,layoutMode='view',layoutDragSource=null,currentUserEmail='';
const cat=id=>categories.find(c=>c.id===id);
const clone=value=>JSON.parse(JSON.stringify(value));
function makeDefaultLayout(sourceRows=rows){
 const visible=sorted(sourceRows.filter(r=>r.visible));
 return {categoryOrder:categories.map(c=>c.id),favoriteOrder:visible.filter(r=>r.favorite).map(r=>r.id),systemsByCategory:Object.fromEntries(categories.map(c=>[c.id,visible.filter(r=>r.category===c.id).map(r=>r.id)]))};
}
function normalizeLayout(candidate,sourceRows=rows){
 const visible=sorted(sourceRows.filter(r=>r.visible));
 const validIds=new Set(visible.map(r=>r.id));
 const uniqueValid=(items,allowed)=>{const seen=new Set();return (Array.isArray(items)?items:[]).filter(id=>typeof id==='string'&&allowed.has(id)&&!seen.has(id)&&seen.add(id));};
 const categoryIds=new Set(categories.map(c=>c.id));
 const categoryOrder=uniqueValid(candidate?.categoryOrder,categoryIds);
 for(const c of categories)if(!categoryOrder.includes(c.id))categoryOrder.push(c.id);
 const favoriteIds=new Set(visible.filter(r=>r.favorite).map(r=>r.id));
 const favoriteOrder=uniqueValid(candidate?.favoriteOrder,favoriteIds);
 for(const r of visible.filter(r=>r.favorite))if(!favoriteOrder.includes(r.id))favoriteOrder.push(r.id);
 const systemsByCategory={};
 for(const c of categories){
  const members=visible.filter(r=>r.category===c.id),memberIds=new Set(members.map(r=>r.id));
  const order=uniqueValid(candidate?.systemsByCategory?.[c.id],memberIds);
  for(const r of members)if(!order.includes(r.id))order.push(r.id);
  systemsByCategory[c.id]=order;
 }
 return {categoryOrder,favoriteOrder,systemsByCategory};
}
function layoutRows(ids,sourceRows=rows){const map=new Map(sourceRows.map(r=>[r.id,r]));return (ids||[]).map(id=>map.get(id)).filter(Boolean);}
function orderedCategories(layoutData=savedLayout){const order=normalizeLayout(layoutData||makeDefaultLayout(),rows).categoryOrder;return order.map(id=>cat(id)).filter(Boolean);}
function orderedVisibleRows(layoutData=savedLayout){const l=normalizeLayout(layoutData||makeDefaultLayout(),rows);return l.categoryOrder.flatMap(id=>layoutRows(l.systemsByCategory[id],rows));}
function orderedFavorites(layoutData=savedLayout){const l=normalizeLayout(layoutData||makeDefaultLayout(),rows);return layoutRows(l.favoriteOrder,rows).filter(r=>r.visible&&r.favorite);}
function formatLayoutDate(value){const date=value?.toDate?value.toDate():(value instanceof Date?value:null);return date?new Intl.DateTimeFormat('zh-TW',{dateStyle:'medium',timeStyle:'short'}).format(date):'尚未儲存過版面設定';}
function layoutChangedCount(before,after){let changed=0;for(const key of ['categoryOrder','favoriteOrder']){const a=before?.[key]||[],b=after?.[key]||[];const max=Math.max(a.length,b.length);for(let i=0;i<max;i++)if(a[i]!==b[i])changed++;}for(const c of categories){const a=before?.systemsByCategory?.[c.id]||[],b=after?.systemsByCategory?.[c.id]||[];const max=Math.max(a.length,b.length);for(let i=0;i<max;i++)if(a[i]!==b[i])changed++;}return changed;}
function layoutDiffText(before,after){
 const count=(a,b)=>{let n=0;for(let i=0;i<Math.max(a.length,b.length);i++)if(a[i]!==b[i])n++;return n;};
 const favorites=count(before.favoriteOrder,after.favoriteOrder),cats=count(before.categoryOrder,after.categoryOrder);
 const systems=categories.reduce((sum,c)=>sum+count(before.systemsByCategory[c.id]||[],after.systemsByCategory[c.id]||[]),0);
 return `常用系統：${favorites} 個位置異動；功能分類：${cats} 個位置異動；分類內系統：${systems} 個位置異動。`;
}
function layoutCardAttrs(id,group,draggable){return draggable?`draggable="true" data-layout-id="${esc(id)}" data-layout-group="${esc(group)}"`:'';}
function renderLayoutSurface(layoutData,draggable=false){
 const l=normalizeLayout(layoutData,rows),visible=rows.filter(r=>r.visible);
 const favs=layoutRows(l.favoriteOrder,rows).filter(r=>r.visible&&r.favorite);
 const favMarkup=favs.map(r=>draggable?`<div class="shortcut layout-draggable-card" ${layoutCardAttrs(r.id,'favorites',true)}>${icon(cat(r.category))}<span>${esc(r.title)}</span><span class="arrow">↕</span></div>`:link(r)).join('');
 const categoryMarkup=l.categoryOrder.map(id=>{const c=cat(id),count=visible.filter(r=>r.category===c.id).length,style=`style="--accent:${c.color};--tint:${c.tint}"`,body=`${icon(c)}<span><strong>${esc(c.title)}</strong><small>${count} 個系統</small><em>${draggable?'拖曳調整分類':'查看系統 →'}</em></span>`;return draggable?`<div class="category layout-draggable-card" ${style} ${layoutCardAttrs(id,'categories',true)}>${body}</div>`:`<a class="category" ${style} href="#${c.id}">${body}</a>`;}).join('');
 const favoritesPanel=favMarkup?`<section class="panel"><div class="section-heading"><h2>常用系統</h2><span>快速進入日常工作</span></div><div id="layout-preview-favorites" class="grid">${favMarkup}</div></section>`:'';
 const homePreview=`<div class="layout-home-preview">${favoritesPanel}<section class="panel"><div class="section-heading"><h2>功能分類</h2><span>請選擇類別，查看相關系統</span></div><div id="layout-preview-categories" class="grid">${categoryMarkup}</div></section></div>`;
 const groups=l.categoryOrder.map(id=>{const c=cat(id),items=layoutRows(l.systemsByCategory[id],rows).filter(r=>r.visible&&r.category===id);const cards=items.map(r=>draggable?`<article class="system layout-draggable-card" ${layoutCardAttrs(r.id,`systems:${id}`,true)}>${icon(c)}<h3>${esc(r.title)}</h3><p>${esc(r.description)}</p><span class="layout-card-hint">↕ 拖曳調整順序</span></article>`:`<article class="system">${icon(c)}<h3>${esc(r.title)}</h3><p>${esc(r.description)}</p><span class="layout-card-hint">${esc(r.href)}</span></article>`).join('');return `<section class="layout-category-group"><div class="section-heading"><h3>${esc(c.title)}</h3><span>${items.length} 個系統｜僅可在本分類內排序</span></div><div class="grid">${cards||'<p class="empty">目前沒有系統。</p>'}</div></section>`;}).join('');
 return `<div class="layout-preview-heading"><strong>${draggable?'首頁版面編排｜拖曳調整區':'首頁實際排列預覽'}</strong><span>${draggable?'只能在相同區域或相同分類內調整順序。':'此畫面依照目前排列顯示，不會改變正式首頁。'}</span></div>${homePreview}<section class="layout-order-groups"><div class="section-heading"><h2>分類內系統順序</h2><span>${draggable?'拖曳各分類內卡片調整順序':'檢視各分類的系統排列'}</span></div>${groups}</section>`;
}
function renderLayoutEditor(){
 if(!layoutEditorOpen)return;
 const isEditing=layoutMode==='editing',isPreview=layoutMode==='preview',active=layoutDraft||savedLayout||makeDefaultLayout();
 $('start-layout-edit').hidden=layoutMode!=='view';
 $('start-layout-edit').disabled=!layoutReady||!!layoutLoadError;
 $('preview-layout').hidden=!isEditing;
 $('cancel-layout').hidden=layoutMode==='view';
 $('restore-layout').hidden=layoutMode==='view';
 $('layout-summary').hidden=!isPreview;
 $('layout-status').textContent=layoutLoadError?`排序設定讀取失敗，暫時無法編排：${layoutLoadError}`:isEditing?'編排模式已啟動：拖曳卡片調整順序，完成後請先預覽。':isPreview?'請檢查預覽及異動摘要，確認後才會正式套用。':'目前顯示已儲存的首頁排列。';
 $('layout-last-modified').textContent=`最後修改：${layoutMeta.updatedByEmail||'尚無紀錄'}｜${formatLayoutDate(layoutMeta.updatedAt)}`;
 $('layout-preview-surface').classList.toggle('is-preview',isPreview);
 $('layout-preview-surface').innerHTML=renderLayoutSurface(active,isEditing);
 if(isPreview){const changed=layoutChangedCount(savedLayout||makeDefaultLayout(),layoutDraft);$('layout-summary-text').textContent=changed?layoutDiffText(savedLayout||makeDefaultLayout(),layoutDraft):'目前排列與已儲存設定相同，無需儲存。';$('confirm-layout-save').disabled=changed===0;}
}
function openLayoutEditor(){
 if(!authorized||!ready){notice('請先登入管理者帳號並載入首頁清單。');return;}
 layoutEditorOpen=true;layoutMode='view';layoutDraft=null;
 $('admin-toolbar').hidden=true;$('admin-list').hidden=true;$('system-form').hidden=true;$('layout-editor').hidden=false;
 renderLayoutEditor();
}
function closeLayoutEditor(){layoutEditorOpen=false;layoutMode='view';layoutDraft=null;$('layout-editor').hidden=true;$('admin-toolbar').hidden=false;$('admin-list').hidden=false;renderAdmin();}
function startLayoutEdit(){if(!layoutReady||layoutLoadError){$('layout-status').textContent='目前無法讀取排序設定，請先重新整理首頁。';return;}if(!window.matchMedia('(min-width:1024px) and (hover: hover) and (pointer: fine)').matches){$('layout-status').textContent='首頁拖曳編排請使用電腦版操作；手機及平板會自動套用相同排列。';return;}layoutDraft=clone(savedLayout||makeDefaultLayout());layoutMode='editing';renderLayoutEditor();}
function cancelLayoutEdit(){layoutDraft=null;layoutMode='view';renderLayoutEditor();}
function previewLayout(){if(!layoutDraft)return;layoutDraft=normalizeLayout(layoutDraft,rows);layoutMode='preview';renderLayoutEditor();}
function restoreLayoutDefault(){if(!confirm('確定恢復常用系統、功能分類及各分類內系統的原始排列？此操作尚未儲存。'))return;layoutDraft=makeDefaultLayout(rows);layoutMode='editing';renderLayoutEditor();}
async function saveLayoutDraft(){if(!layoutDraft||layoutMode!=='preview'||!authorized||layoutChangedCount(savedLayout||makeDefaultLayout(),layoutDraft)===0)return;const button=$('confirm-layout-save');button.disabled=true;try{const normalized=normalizeLayout(layoutDraft,rows);const result=await cloud.saveLayout(normalized,layoutVersion);savedLayout=normalized;layoutDraft=null;layoutVersion=result.version;layoutMeta={updatedAt:new Date(),updatedByEmail:currentUserEmail};layoutMode='view';layoutLoadError='';renderLayoutEditor();notice('首頁版面排列已儲存。其他使用者重新進入或重新整理首頁後會套用新排列。');}catch(error){$('layout-status').textContent=`儲存未完成：${error.message}`;}finally{button.disabled=false;}}
function handleLayoutDragStart(event){if(layoutMode!=='editing')return;const card=event.target.closest('[data-layout-id]');if(!card)return;layoutDragSource={id:card.dataset.layoutId,group:card.dataset.layoutGroup};event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',layoutDragSource.id);card.classList.add('is-dragging');}
function handleLayoutDragOver(event){if(layoutMode!=='editing'||!layoutDragSource)return;const target=event.target.closest('[data-layout-id]');if(!target||target.dataset.layoutGroup!==layoutDragSource.group)return;event.preventDefault();event.dataTransfer.dropEffect='move';document.querySelectorAll('.layout-drop-target').forEach(node=>node.classList.remove('layout-drop-target'));if(target.dataset.layoutId!==layoutDragSource.id)target.classList.add('layout-drop-target');}
function handleLayoutDrop(event){if(layoutMode!=='editing'||!layoutDragSource)return;const target=event.target.closest('[data-layout-id]');if(!target||target.dataset.layoutGroup!==layoutDragSource.group||target.dataset.layoutId===layoutDragSource.id)return;event.preventDefault();document.querySelectorAll('.layout-drop-target').forEach(node=>node.classList.remove('layout-drop-target'));const group=layoutDragSource.group;let list;if(group==='favorites')list=layoutDraft.favoriteOrder;else if(group==='categories')list=layoutDraft.categoryOrder;else if(group.startsWith('systems:'))list=layoutDraft.systemsByCategory[group.slice(8)];else return;const from=list.indexOf(layoutDragSource.id),to=list.indexOf(target.dataset.layoutId);if(from<0||to<0)return;list.splice(to,0,list.splice(from,1)[0]);layoutDragSource=null;renderLayoutEditor();}
function handleLayoutDragEnd(event){event.target.closest('[data-layout-id]')?.classList.remove('is-dragging');document.querySelectorAll('.layout-drop-target').forEach(node=>node.classList.remove('layout-drop-target'));layoutDragSource=null;}
const icon=c=>`<span class="icon" style="--accent:${c.color};--tint:${c.tint}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${c.path}"/></svg></span>`;
const link=r=>`<a class="shortcut" href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">${icon(cat(r.category))}<span>${esc(r.title)}</span><span class="arrow" aria-hidden="true">↗</span></a>`;
function notice(text){$('notice').textContent=text;$('notice').hidden=!text;}
function renderMorning(){
 const panel=$('morning-reminder'),row=rows.find(r=>r.visible&&(r.id==='morning-meeting-r01'||new URL(r.href,location.href).pathname===new URL('morning-meeting/index.html',location.href).pathname));
 const show=authorized&&ready&&!adminOpen&&!$('search').value.trim()&&(!location.hash||location.hash==='#'||location.hash==='#general')&&row&&morningData;
 panel.hidden=!show;if(!show)return;
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const pending=morningData.filter(m=>!m.deleted&&['pending','repeat'].includes(m.status));
 const due=pending.filter(m=>!m.due||m.due<=day).length,late=pending.filter(m=>m.due&&m.due<day).length;
 $('morning-reminder-count').textContent=`待宣導 ${pending.length} 項｜今日應宣導 ${due} 項｜逾期 ${late} 項`;
 $('morning-reminder-link').href=row.href;
}
function stopMorning(){++morningGeneration;if(morningStop)morningStop();morningStop=null;morningData=null;renderMorning();}
function startMorning(){const g=++morningGeneration;import('./morning-reminder.js?v=r01').then(m=>{if(g!==morningGeneration||!authorized)return;morningStop=m.watchMorning(data=>{if(g!==morningGeneration)return;morningData=data;renderMorning();},()=>{if(g!==morningGeneration)return;morningData=null;renderMorning();});}).catch(()=>{if(g===morningGeneration){morningData=null;renderMorning();}});}
setInterval(renderMorning,60000);
function render(){
 renderMorning();
 $('search').disabled=!authorized||!ready;
 $('manage').hidden=!authorized;
 $('close-admin').hidden=!authorized||!ready;
 $('total').hidden=!authorized||!ready;
 if(!authorized||!ready){
  $('home').hidden=true;$('listing').hidden=true;$('admin-panel').hidden=false;
  $('page-title').textContent='登入入口平台';
  $('editor').hidden=true;
  for(const id of ['favorites','categories','systems','admin-list'])$(id).replaceChildren();
  return;
 }
 $('editor').hidden=false;
 const visible=orderedVisibleRows();
 const query=$('search').value.trim().toLocaleLowerCase();
 const categoryOrder=orderedCategories();
 const selected=cat(location.hash.slice(1));
 $('total').textContent=`${rows.filter(r=>r.visible).length} 個系統`;
 $('home').hidden=adminOpen||!!query||!!selected;
 $('listing').hidden=adminOpen||(!query&&!selected);
 $('admin-panel').hidden=!adminOpen;
 $('page-title').textContent=adminOpen?'管理者後台':query?'搜尋系統':selected?selected.title:'工作首頁';
 $('favorites').innerHTML=orderedFavorites().map(link).join('');
 $('favorites-panel').hidden=!orderedFavorites().length;
 $('categories').innerHTML=categoryOrder.map(c=>`<a class="category" style="--accent:${c.color};--tint:${c.tint}" href="#${c.id}">${icon(c)}<span><strong>${esc(c.title)}</strong><small>${rows.filter(r=>r.visible&&r.category===c.id).length} 個系統</small><em>查看系統 →</em></span></a>`).join('');
 $('category-nav').innerHTML=`<a href="#">工作首頁</a>`+categoryOrder.map(c=>`<a href="#${c.id}" ${selected?.id===c.id&&!query?'aria-current="page"':''}>${c.title}</a>`).join('');
 const results=visible.filter(r=>query?`${r.title} ${r.description} ${cat(r.category).title}`.toLocaleLowerCase().includes(query):r.category===selected?.id);
 $('list-title').textContent=query?`「${$('search').value.trim()}」的搜尋結果`:selected?.title||'';
 $('list-count').textContent=`${results.length} 個系統`;
 $('systems').innerHTML=results.length?results.map(r=>`<article class="system">${icon(cat(r.category))}<h3>${esc(r.title)}</h3><p>${esc(r.description)}</p><a class="open-link" href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">進入系統 ↗</a></article>`).join(''):`<p class="empty">${query?'找不到符合的系統，請換個關鍵字。':'此分類目前尚無系統。'}</p>`;
 if(authorized)renderAdmin();
 if(layoutEditorOpen)renderLayoutEditor();
}
function renderAdmin(){
 $('admin-toolbar').hidden=layoutEditorOpen;$('admin-list').hidden=layoutEditorOpen;$('layout-editor').hidden=!layoutEditorOpen;
 if(layoutEditorOpen)$('system-form').hidden=true;
 $('admin-list').innerHTML=sorted(rows).map(r=>`<div class="admin-row"><div><strong>${esc(r.title)}</strong><small>${cat(r.category).title} · 順序 ${r.order} · ${r.visible?'顯示':'隱藏'}${r.favorite?' · 常用':''}</small></div><button class="quiet" data-edit="${esc(r.id)}">編輯</button></div>`).join('');
}
function edit(id){
 if(!authorized||!ready)return;
 editingVersion=version;editingRows=structuredClone(rows);
 const nextOrder=rows.reduce((max,row)=>Math.max(max,Number(row.order)||0),0)+10;
 const r=rows.find(r=>r.id===id)||{id:crypto.randomUUID(),title:'',category:'safety',href:'',description:'',order:nextOrder,visible:true,favorite:false};
 const f=$('system-form');
 for(const key of ['id','title','category','href','description','order'])f.elements[key].value=r[key];
 for(const key of ['visible','favorite'])f.elements[key].checked=r[key];
 $('form-title').textContent=id?'編輯系統':'新增系統';f.hidden=false;f.elements.title.focus();
}
$('system-form').elements.category.innerHTML=categories.map(c=>`<option value="${c.id}">${c.title}</option>`).join('');
$('search').addEventListener('input',()=>{adminOpen=false;layoutEditorOpen=false;render();});
window.addEventListener('hashchange',()=>{adminOpen=false;layoutEditorOpen=false;$('search').value='';render();});
$('category-nav').addEventListener('click',e=>{if(e.target.closest('a')){$('search').value='';adminOpen=false;setTimeout(render,0);}});
$('manage').onclick=()=>{adminOpen=true;layoutEditorOpen=false;render();};
$('close-admin').onclick=()=>{adminOpen=false;layoutEditorOpen=false;render();};
$('open-layout-editor').onclick=openLayoutEditor;
$('back-layout-admin').onclick=closeLayoutEditor;
$('start-layout-edit').onclick=startLayoutEdit;
$('preview-layout').onclick=previewLayout;
$('cancel-layout').onclick=cancelLayoutEdit;
$('restore-layout').onclick=restoreLayoutDefault;
$('back-layout-edit').onclick=()=>{layoutMode='editing';renderLayoutEditor();};
$('confirm-layout-save').onclick=saveLayoutDraft;
$('layout-preview-surface').addEventListener('dragstart',handleLayoutDragStart);
$('layout-preview-surface').addEventListener('dragover',handleLayoutDragOver);
$('layout-preview-surface').addEventListener('drop',handleLayoutDrop);
$('layout-preview-surface').addEventListener('dragend',handleLayoutDragEnd);
$('add').onclick=()=>edit();
$('admin-list').onclick=e=>{const b=e.target.closest('[data-edit]');if(b)edit(b.dataset.edit);};
$('cancel-edit').onclick=()=>{$('system-form').hidden=true;};
$('login').onclick=async()=>{try{await cloud.login();}catch(e){$('auth-status').textContent=`登入未完成：${e.message}`;}};
$('logout').onclick=async()=>{try{await cloud.logout();}catch(e){$('auth-status').textContent=e.message;}};
$('system-form').onsubmit=async e=>{
 e.preventDefault();if(!authorized||!ready)return;
 const f=e.target;const r={};for(const k of ['id','title','category','href','description'])r[k]=f.elements[k].value.trim();
 r.order=Number(f.elements.order.value);r.visible=f.elements.visible.checked;r.favorite=f.elements.favorite.checked;
 const next=editingRows.filter(x=>x.id!==r.id).concat(r);const button=f.querySelector('[type=submit]');
 try{validateRows(next);button.disabled=true;await cloud.save(next,editingVersion);f.hidden=true;notice('已儲存至雲端。');}
 catch(error){notice(`儲存未完成：${error.message}`);}finally{button.disabled=false;}
};
let unsubscribe,authGeneration=0,snapshotGeneration=0;
async function start(){
 render();$('login').hidden=true;
 $('auth-status').textContent='正在連接登入服務…';
 if(!CLOUD_ENABLED||!ADMIN_EMAIL){$('auth-status').textContent='入口登入尚未設定完成。';return;}
 try{
  cloud=await import('./cloud.js?v=20261216-r16');$('login').hidden=false;
  cloud.observeAuth(async user=>{
   const generation=++authGeneration;++snapshotGeneration;
   if(unsubscribe){unsubscribe();unsubscribe=null;}
   authorized=false;ready=false;rows=[];version=0;editingRows=[];adminOpen=false;currentUserEmail=user?.email||'';layoutEditorOpen=false;savedLayout=null;layoutDraft=null;layoutVersion=0;layoutMeta={updatedAt:null,updatedByEmail:''};layoutReady=false;layoutLoadError='';stopMorning();
   $('system-form').reset();$('system-form').hidden=true;
   $('logout').hidden=!user;$('login').hidden=!!user;notice('');render();
   if(!user){$('auth-status').textContent='請登入 Google 帳號以查看入口。目前僅開放 doublewater0804@gmail.com。';return;}
   try{
    await cloud.verifyAdmin();if(generation!==authGeneration)return;
    authorized=true;startMorning();$('auth-status').textContent='登入成功，正在讀取系統清單…';
    unsubscribe=cloud.watch(async data=>{
     const snapshot=++snapshotGeneration;
     if(generation!==authGeneration)return;
     try{
      let next;
      if(data){next=validateRows(data.modules);if(!Number.isInteger(data.version)||data.version<1)throw Error('版本無效');}
      else{
       const response=await fetch('portal/defaults.json');
       if(!response.ok)throw Error('預設清單載入失敗');
       next=validateRows(await response.json());
      }
      if(generation!==authGeneration||snapshot!==snapshotGeneration)return;
      rows=validateRows(registeredRows(next));version=data?.version||0;
      try{
       const layoutData=await cloud.loadLayout();
       if(generation!==authGeneration||snapshot!==snapshotGeneration)return;
       layoutVersion=layoutData?.version||0;layoutMeta={updatedAt:layoutData?.updatedAt||null,updatedByEmail:layoutData?.updatedByEmail||''};
       const normalized=normalizeLayout(layoutData?.layout||null,rows);
       savedLayout=normalized;layoutReady=true;layoutLoadError='';
       if(layoutData?.layout&&JSON.stringify(normalized)!==JSON.stringify(layoutData.layout)){
        try{const updated=await cloud.saveLayout(normalized,layoutVersion);layoutVersion=updated.version;layoutMeta={updatedAt:new Date(),updatedByEmail:user.email||''};}
        catch(syncError){layoutLoadError=syncError.message;}
       }
      }catch(layoutError){savedLayout=makeDefaultLayout(rows);layoutReady=false;layoutLoadError=layoutError.message;}
      if(generation!==authGeneration||snapshot!==snapshotGeneration)return;
      ready=true;$('auth-status').textContent=`已登入：${user.email}`;notice('');render();
     }catch(e){if(generation!==authGeneration||snapshot!==snapshotGeneration)return;ready=false;rows=[];render();$('auth-status').textContent=`清單載入失敗，請重新整理：${e.message}`;}
    },()=>{
     ++snapshotGeneration;
     if(generation!==authGeneration)return;
     ready=false;rows=[];render();$('auth-status').textContent='無法讀取雲端清單，請確認網路後重新整理。';
    });
   }catch(e){if(generation!==authGeneration)return;$('auth-status').textContent=`${e.message}\n目前帳號：${user.email||''}\n請登出後切換帳號。`;render();}
  });
 }catch(e){$('auth-status').textContent='無法連接登入服務，請確認網路後重新整理。';$('login').hidden=true;render();}
}
start();
