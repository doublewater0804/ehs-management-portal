/* FLARE R0.8.0 – date+area submission/approval, safe manual exclusions, factory/pipe catalog and cloud-diff reviewed batch input; preserves earlier R0.7 functionality.
   Shared Firestore document remains flare_control/global_state; this script never changes FLARE day counters. */
(() => {
  'use strict';
  const KEY='flare_r07_records_v1', MARK_KEY='flare_r07_migration_marks_v1';
  const BACKUP_PREFIX='flare_r07_raw_backup_';
  const AREA_FACTORIES={
    '麥寮廠':['ARO1廠','SM廠麥寮','PABS廠(麥寮)','PC廠'],
    '海豐廠':['ARO2廠','ARO3廠','SM廠海豐','合成酚廠','PP廠'],
    '醋酸廠':['HAC廠']
  };
  const CORE_AREA_FACTORIES=Object.fromEntries(Object.entries(AREA_FACTORIES).map(([area,rows])=>[area,[...rows]]));
  // Verified from the supplied monitoring-table example; never infer unknown pipe mappings.
  const PIPE_FACTORY={'AL01':'SM廠麥寮','AE01':'ARO1廠','AT06':'PABS廠(麥寮)','AU01':'PC廠'};
  const normalizePipe=v=>String(v??'').trim().toUpperCase().replace(/\s+/g,'').replace(/[＿_]/g,'-');
  const validPipe=v=>/^[A-Z0-9-]{2,24}$/.test(normalizePipe(v));
  const factoryForPipe=pipe=>pipeCatalog[normalizePipe(pipe)]||'';
  const pipeHint=factory=>Object.entries(pipeCatalog).filter(([,value])=>value===factory).map(([key])=>key).sort();
  const AREAS=Object.keys(AREA_FACTORIES);
  const FACTORIES=Object.values(AREA_FACTORIES).flat();
  const aliases={
    'ARO1廠':['ARO1','ARO-1'], 'ARO2廠':['ARO2','ARO-2'],'ARO3廠':['ARO3','ARO-3'],
    'SM廠麥寮':['SM麥寮','SM廠(麥寮)'], 'SM廠海豐':['SM海豐','SM廠(海豐)'],
    'PABS廠(麥寮)':['PABS','PABS廠'], 'PC廠':['PC'],
    'HAC廠':['HAC','醋酸廠'], 'PP廠':['PP'], '合成酚廠':['PHL','PHL廠','合成酚']
  };
  const CORE_ALIAS_NAMES=new Set(Object.keys(aliases));
  const clean=v=>String(v??'').replace(/[\s　()（）\-_/]/g,'').toUpperCase();
  const html=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const stamp=()=>new Date().toISOString();
  const id=()=>typeof crypto!=='undefined' && crypto.randomUUID ? crypto.randomUUID() : `r07-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
  const areaOf=f=>AREAS.find(a=>AREA_FACTORIES[a].includes(f))||'';
  const refreshCustomFactories=()=>{
    for(const name of Object.keys(aliases))if(!CORE_ALIAS_NAMES.has(name))delete aliases[name];
    for(const area of AREAS)AREA_FACTORIES[area]=[...CORE_AREA_FACTORIES[area]];
    for(const [name,area] of Object.entries(customFactories)){
      if(!AREAS.includes(area)||!String(name).trim())continue;
      if(!AREA_FACTORIES[area].includes(name))AREA_FACTORIES[area].push(name);
      aliases[name]=[];
    }
    FACTORIES.splice(0,FACTORIES.length,...Object.values(AREA_FACTORIES).flat());
  };
  const normalizeFactory=v=>{
    const key=clean(v); if (!key) return '';
    for (const [factory,items] of Object.entries(aliases)) if ([factory,...items].some(x=>clean(x)===key)) return factory;
    return '';
  };
  const findFactoryInText=text=>{
    // Longest match first; prevent ARO1 accidentally matching ARO11.
    const items=Object.entries(aliases).flatMap(([canonical,alts])=>[canonical,...alts].map(alias=>({canonical,alias})));
    items.sort((a,b)=>b.alias.length-a.alias.length);
    for (const item of items) {
      const escaped=item.alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const suffix=/\d$/.test(item.alias)?'(?!\\d)':'';
      if (new RegExp(escaped+suffix,'i').test(String(text))) return item.canonical;
    }
    return '';
  };
  const isoDate=(v,yearHint)=>{
    if (v instanceof Date && Number.isFinite(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;
    const s=String(v??'').trim();
    const m=s.match(/(?:(\d{4})\s*[\/.-]\s*)?(\d{1,2})\s*(?:[\/.-]|月)\s*(\d{1,2})\s*日?/);
    if (!m) return '';
    const y=Number(m[1]||yearHint),mo=Number(m[2]),d=Number(m[3]);
    if (!(y>=2000 && y<=2100 && mo>=1 && mo<=12 && d>=1 && d<=31)) return '';
    const z=new Date(Date.UTC(y,mo-1,d));
    return z.getUTCFullYear()===y && z.getUTCMonth()+1===mo && z.getUTCDate()===d ? `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`:'';
  };
  const optionalApprovalDate=(raw,yearHint)=>{
    const text=String(raw??'').trim();
    if(!text)return '';
    const date=isoDate(text,yearHint);
    if(!date)throw new Error('核備日期格式不正確，請使用有效日期。');
    return date;
  };
  // One approval set belongs to each date + area; empty CSV/OCR/batch fields
  // are unspecified, not requests to erase existing cloud metadata.
  const harmonizeAreaApprovals=(items)=>{
    const grouped=new Map();
    for(const row of items){
      const key=`${row.date}|${areaOf(row.factory)}`;
      let pair=grouped.get(key);
      if(!pair){pair={approvalDate:'',approvalDoc:''};grouped.set(key,pair);}
      for(const field of ['approvalDate','approvalDoc']){
        const value=String(row[field]||'').trim();
        if(!value)continue;
        if(pair[field]&&pair[field]!==value)throw new Error(`${row.date} ${areaOf(row.factory)}：同一日期同一廠區的${field==='approvalDate'?'核備日期':'公文'}不一致。`);
        pair[field]=value;
      }
    }
    return items.map(row=>({...row,...grouped.get(`${row.date}|${areaOf(row.factory)}`)}));
  };
  const displayDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')?s.replace(/-/g,'/'):'待確認';
  const toAmount=v=>{
    if (v===null || v===undefined || String(v).trim()==='') return null;
    const n=Number(String(v).replace(/,/g,'').trim());
    return Number.isFinite(n) && n>=0 ? n : null;
  };
  const legacyAmount=text=>{
    const str=String(text||'');
    // Require an explicit volume unit to prevent reading days, dates and year as NM³.
    const m=str.match(/(?:干擾流量[：:\s]*)?([\d,]+(?:\.\d+)?)\s*(?:NM³|NM3|Nm3|立方公尺|m³|M3)/i);
    return m?toAmount(m[1]):null;
  };
  const fromStore=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}};
  let records=fromStore(KEY,[]), marks=fromStore(MARK_KEY,{}), pipeCatalog={...PIPE_FACTORY}, customFactories={}, areaMeta={}, exclusionAudit=[], activeArea='', pendingImport=null, batchDrafts=[], activeDate=null;
  let r080Preview=null, r080MetaBusy=false, r080ExclusionBusy=false, r083BatchBusy=false;
  if (!Array.isArray(records)) records=[];
  if (!marks || typeof marks!=='object'||Array.isArray(marks)) marks={};
  let cloudReady=false, needsSave=false, initialized=false;
  let inlineEdit=null, inlineBusy=false;
  let selectedDiffs=new Set(),inspectedDiffs=new Set(),importBusy=false,historyRows=[],historyVisible=false;
  let ocrDraft=null,ocrBusy=false;
  const selectedYear=()=>Number(document.getElementById('view-year')?.value||new Date().getFullYear());
  const saved=()=>{localStorage.setItem(KEY,JSON.stringify(records));localStorage.setItem(MARK_KEY,JSON.stringify(marks));};
  const push=()=>{
    saved();
    // A linked event reason may have been edited together with its R0.7 note.
    // Preserve that original event edit locally before cloud acknowledgement.
    const currentState = typeof window.__getFlareCloudState === 'function' ? window.__getFlareCloudState() : null;
    if(Array.isArray(currentState?.events)) localStorage.setItem('flare_events_final',JSON.stringify(currentState.events));
    if (cloudReady && typeof window.queueFlareCloudSave==='function') window.queueFlareCloudSave();
    else if (cloudReady && typeof queueFlareCloudSave==='function') queueFlareCloudSave();
    render(); updateAreaCounters(selectedYear());
  };
  // Fingerprints support migration idempotence and exact duplicate detection.
  const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return(h>>>0).toString(16);};
  const signature=r=>[r.kind,r.date,r.factory,normalizePipe(r.pipe),r.amount===null?'':r.amount,String(r.content||'').replace(/\s+/g,' ').trim()].join('|');
  const normalizeRecord=r=>({
    id:String(r.id||id()), kind:r.kind==='interference'?'interference':'event',
    date:isoDate(r.date,Number(String(r.date||'').slice(0,4))||selectedYear())||'',
    factory:normalizeFactory(r.factory)||'',pipe:r.kind==='interference'?normalizePipe(r.pipe):'', amount:r.kind==='interference'?toAmount(r.amount):null,
    content:String(r.content||''), approvalDate:isoDate(r.approvalDate,Number(String(r.approvalDate||'').slice(0,4))||selectedYear())||'', approvalDoc:String(r.approvalDoc||''), source:String(r.source||'manual'),
    linkedEventId:String(r.linkedEventId||''), fingerprint:String(r.fingerprint||''),
    createdAt:String(r.createdAt||stamp()), year:Number(r.year)||(String(r.date||'').match(/^(\d{4})/)?.[1] ? Number(String(r.date).slice(0,4)):selectedYear()), needsReview:Boolean(r.needsReview)
  });
  records=records.map(normalizeRecord);
  const getState=()=>({records:records.map(r=>({...r})), migrationMarks:{...marks},pipeCatalog:{...pipeCatalog},customFactories:{...customFactories},areaMeta:{...areaMeta},exclusionAudit:[...exclusionAudit],version:2});
  const migrateLegacy=(legacyManual={},legacyInterference={})=>{
    let changed=false;
    const sourceGroups=[['event',legacyManual||{}],['interference',legacyInterference||{}]];
    sourceGroups.forEach(([kind,section])=>Object.entries(section).forEach(([y,raw])=>{
      const year=Number(y),text=String(raw||'').trim();if(!text||!Number.isInteger(year))return;
      const markKey=`${kind}:${year}`,fingerprint=hash(text);
      if (marks[markKey]===fingerprint)return;
      const backupKey=`${BACKUP_PREFIX}${year}_${kind}`;
      if(localStorage.getItem(backupKey)===null)localStorage.setItem(backupKey,text);
      const lines=text.replace(/\r/g,'').split('\n');
      // Each numbered or date-prefixed line starts a new item; continuation lines are retained.
      const blocks=[];let current=[];
      const startPattern=/^\s*(?:[（(]?\d{1,3}[）).、．\s]+)?(?:\d{4}[\/.-])?\d{1,2}\s*(?:[\/.-]|月)\s*\d{1,2}(?:\s*日)?(?:\b|[，,：:\s]|$)/;
      const numericPattern=/^\s*(?:\d{1,3})[.、．)）]\s*\S/;
      for(const line of lines){
        const beginning=startPattern.test(line)||numericPattern.test(line);
        if(beginning&&current.length){blocks.push(current.join('\n').trim());current=[];}
        current.push(line);
      }
      if(current.length)blocks.push(current.join('\n').trim());
      const meaningful=blocks.filter(x=>x&& !/^[\s=—─\-]+$/.test(x));
      const prior=new Set(records.filter(r=>r.source==='legacy'&&r.kind===kind).map(r=>r.fingerprint));
      meaningful.forEach((block,index)=>{
        const sig=`${kind}|${year}|${fingerprint}|${index}`;
        if(prior.has(sig))return;
        const date=isoDate(block,year),factory=findFactoryInText(block);
        const amount=kind==='interference'?legacyAmount(block):null;
        records.push(normalizeRecord({id:`legacy-${hash(sig)}`,kind,year,date,factory,amount,content:block,source:'legacy',fingerprint:sig,needsReview:!date||(kind==='interference'&&(!factory||amount===null))}));
        changed=true;
      });
      marks[markKey]=fingerprint;changed=true;
    }));
    if(changed){saved();needsSave=true;}
    return changed;
  };
  const applyCloud=(r07,legacyManual={},legacyInterference={})=>{
    // Firestore snapshots can arrive while a local inline form is open.
    // Capture the unsaved draft before the list is reconstructed.
    captureInlineDraft();
    cloudReady=false;
    // Cloud is authoritative; never copy stale local R0.7 rows over a new cloud snapshot.
    customFactories=r07?.customFactories&&typeof r07.customFactories==='object'&&!Array.isArray(r07.customFactories)?{...r07.customFactories}:{};
    refreshCustomFactories();
    records=Array.isArray(r07?.records)?r07.records.map(normalizeRecord):[];
    marks=(r07?.migrationMarks&&typeof r07.migrationMarks==='object')?{...r07.migrationMarks}:{};
    pipeCatalog=r07?.pipeCatalog&&typeof r07.pipeCatalog==='object'&&!Array.isArray(r07.pipeCatalog)?{...r07.pipeCatalog}:{...PIPE_FACTORY};
    areaMeta=r07?.areaMeta&&typeof r07.areaMeta==='object'&&!Array.isArray(r07.areaMeta)?{...r07.areaMeta}:{};
    exclusionAudit=Array.isArray(r07?.exclusionAudit)?[...r07.exclusionAudit]:[];
    needsSave=false;
    migrateLegacy(legacyManual,legacyInterference);
    saved();
    render();updateAreaCounters(selectedYear());
  };
  const onCloudReady=()=>{
    cloudReady=true;
    if(!needsSave)return;
    const migrateWriteWhenReady=(attempt=0)=>setTimeout(()=>{
      if(!needsSave)return;
      if(window.__flareCloudHydrated===true){
        needsSave=false;
        if(typeof queueFlareCloudSave==='function')queueFlareCloudSave();
      }else if(attempt<20) migrateWriteWhenReady(attempt+1);
      else console.warn('R0.7 歷史備註已在本機保留，但雲端未就緒；重新登入後再同步。');
    },500);
    migrateWriteWhenReady();
  };
  const clearAll=()=>{records=[];marks={};saved();render();updateAreaCounters(selectedYear());};
  const upsertLinkedEvent=ev=>{
    const eventId=String(ev.id||''),text=String(ev.reason||'').trim();
    if(!eventId||!text)return;
    const found=records.find(r=>r.kind==='event'&&r.linkedEventId===eventId);
    if(found){Object.assign(found,{date:ev.date,factory:ev.factory,content:`${ev.factory}｜${text}`});}
    else records.push(normalizeRecord({kind:'event',date:ev.date,factory:ev.factory,content:`${ev.factory}｜${text}`,source:'event',linkedEventId:eventId}));
  };
  const addLinkedEvent=ev=>{upsertLinkedEvent(ev);saved();};
  const syncLinkedChanges=(beforeEvents,afterEvents)=>{
    const afterMap=new Map(afterEvents.filter(e=>e.source==='manual').map(e=>[String(e.id),e]));
    const priorIds=new Set(beforeEvents.filter(e=>e.source==='manual').map(e=>String(e.id)));
    const deleted=[...priorIds].filter(k=>!afterMap.has(k));
    for(const key of deleted){
      const idx=records.findIndex(r=>r.kind==='event'&&r.linkedEventId===key);
      if(idx>=0){
        if(confirm('此排放紀錄有關聯的使用原因備註。是否一併刪除？\n「取消」將保留備註，僅解除關聯。')) records.splice(idx,1);
        else records[idx]={...records[idx],linkedEventId:'',source:'manual'};
      }
    }
    for(const ev of afterMap.values()) if(priorIds.has(String(ev.id)) && ev.reason) upsertLinkedEvent(ev);
    saved();return getState();
  };
  const yearRows=(year,kind)=>records.filter(r=>r.kind===kind&&Number(r.year)===Number(year));
  const newestFirst=(a,b)=>(b.date||'').localeCompare(a.date||'')||(b.createdAt||'').localeCompare(a.createdAt||'');
  // Unknown dates remain under the original year stored as a field on legacy rows.
  const groupRows=(year,areaFilter='')=>{
    const map=new Map();
    yearRows(year,'interference').filter(r=>!areaFilter||areaOf(r.factory)===areaFilter).forEach(r=>{
      const key=`${r.date}|${r.factory||'?'}|${normalizePipe(r.pipe)||'未指定管道'}`;
      if(!map.has(key))map.set(key,{date:r.date,factory:r.factory,pipe:normalizePipe(r.pipe),area:areaOf(r.factory),entries:[],amount:0});
      const row=map.get(key);row.entries.push(r);if(r.amount!==null)row.amount+=r.amount;
    });
    return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date)||(AREAS.indexOf(a.area)-AREAS.indexOf(b.area))||a.factory.localeCompare(b.factory,'zh-TW'));
  };
  const countAreaDays=(year)=>{
    const sets=Object.fromEntries(AREAS.map(a=>[a,new Set()]));
    const daily=new Map();
    yearRows(year,'interference').forEach(r=>{
      if(!r.date||!r.factory||r.amount===null)return;
      const area=areaOf(r.factory);if(!area)return;
      const key=`${area}|${r.date}`;daily.set(key,(daily.get(key)||0)+r.amount);
    });
    daily.forEach((amount,key)=>{if(amount>0){const [area,date]=key.split('|');sets[area].add(date);}});
    return Object.fromEntries(AREAS.map(a=>[a,sets[a].size]));
  };
  const updateAreaCounters=(year)=>{
    const days=countAreaDays(year);
    Object.entries({'麥寮廠':'mai-liao','海豐廠':'hai-feng','醋酸廠':'hac'}).forEach(([area,suffix])=>{
      const el=document.getElementById(`r07-interference-days-${suffix}`);
      if(el)el.textContent=String(days[area]);
    });
  };
  const validateMutation=()=>{
    if(!cloudReady || window.__flareCloudHydrated!==true){alert('尚未完成 Firebase 雲端同步，為避免資料覆蓋，請等顯示已同步雲端再操作。');return false;}
    return true;
  };
  const csvCell=v=>`"${String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')}"`;
  const exportCSV=(kind)=>{
    const year=selectedYear(),headers=kind==='interference'?['項目','日期','廠區','工廠','管道編號','干擾流量(NM³)','內容','核備日期','公文']:['項目','日期','核備日期','公文','內容'];
    const rows=kind==='interference'?
      groupRows(year,activeArea).map((g,i)=>[i+1,displayDate(g.date),g.area,g.factory,g.pipe||'',g.entries.every(r=>r.amount===null)?'':g.amount,g.entries.map(r=>r.content).filter(Boolean).join('；'),g.entries.find(r=>r.approvalDate||r.approvalDoc)?.approvalDate||'',g.entries.find(r=>r.approvalDate||r.approvalDoc)?.approvalDoc||'']):
      yearRows(year,'event').sort(newestFirst).map((r,i)=>[i+1,displayDate(r.date),r.approvalDate||'',r.approvalDoc||'',r.content]);
    const csv='\uFEFF'+[headers,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`FLARE_R0.8.0_${kind==='event'?'使用事件及原因':'干擾流量'}_${year}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
  };
  const rowButton=(action,row,label)=>`<button type="button" class="r07-action" data-r07-action="${action}" data-r07-id="${html(row.id)}">${label}</button>`;
  const inlineForm=()=>document.getElementById('r075-inline-form');
  const captureInlineDraft=()=>{
    if(!inlineEdit)return;
    const el=inlineForm();if(!el||el.dataset.r075Id!==inlineEdit.id)return;
    inlineEdit.draft={
      date:el.querySelector('[name="r075-date"]')?.value??inlineEdit.draft.date,
      factory:el.querySelector('[name="r075-factory"]')?.value??inlineEdit.draft.factory,
      amount:el.querySelector('[name="r075-amount"]')?.value??inlineEdit.draft.amount,
      pipe:el.querySelector('[name="r075-pipe"]')?.value??inlineEdit.draft.pipe,
      content:el.querySelector('[name="r075-content"]')?.value??inlineEdit.draft.content
    };
  };
  const draftChanged=()=>{
    if(!inlineEdit)return false;
    captureInlineDraft();
    const d=inlineEdit.draft,old=inlineEdit.original;
    return d.date!==old.date||d.factory!==old.factory||normalizePipe(d.pipe)!==normalizePipe(old.pipe)||String(d.amount)!==String(old.amount??'')||d.content!==old.content;
  };
  const leaveInline=()=>{
    if(!inlineEdit)return true;
    if(inlineBusy){alert('這筆紀錄正在儲存雲端，請等待交易完成。');return false;}
    if(draftChanged()&&!confirm('這筆紀錄尚未儲存，確定放棄目前修改？'))return false;
    inlineEdit=null;
    return true;
  };
  const factoryOptions=chosen=>`<option value="">請選擇工廠…</option>${AREAS.map(area=>`<optgroup label="${html(area)}">${AREA_FACTORIES[area].map(f=>`<option value="${html(f)}" ${chosen===f?'selected':''}>${html(f)}</option>`).join('')}</optgroup>`).join('')}`;
  const inlineMarkup=(r,index)=>{
    const d=inlineEdit.draft;
    return `<tr class="r075-row-editing" data-r075-editing="${html(r.id)}"><td colspan="8"><form id="r075-inline-form" data-r075-id="${html(r.id)}" class="r075-inline-form"><div class="r075-inline-heading"><strong>項目 ${index+1}－原位編輯</strong><span class="r075-chip">編輯中</span></div><div class="r075-inline-fields"><label>日期（必填）<input name="r075-date" type="date" value="${html(d.date)}" required ${inlineBusy?'disabled':''}></label><label>工廠（必選）<select name="r075-factory" required ${inlineBusy?'disabled':''}>${factoryOptions(d.factory)}</select><small>廠區自動帶入：<strong data-r075-area>${html(areaOf(d.factory)||'請選擇工廠')}</strong></small></label><label>管道編號（可修改）<input name="r075-pipe" list="r076-pipe-list" maxlength="24" value="${html(d.pipe||'')}" ${inlineBusy?'disabled':''} placeholder="例如 AL01"></label><label>干擾流量 (NM³)<input name="r075-amount" type="number" min="0" step="any" value="${html(d.amount)}" required ${inlineBusy?'disabled':''}></label><label class="r075-content-field">內容（必填）<textarea name="r075-content" rows="3" maxlength="6000" required ${inlineBusy?'disabled':''}>${html(d.content)}</textarea></label></div><div class="r075-inline-actions"><button type="button" class="r07-btn" data-r075-cancel ${inlineBusy?'disabled':''}>取消</button><button type="submit" class="r07-btn primary" ${inlineBusy?'disabled':''}>${inlineBusy?'儲存中…':'儲存修改'}</button></div></form></td></tr>`;
  };
  const startInlineEdit=row=>{
    if(!row||row.kind!=='interference'||!validateMutation()||!leaveInline())return;
    batchForm()?.classList.add('hidden');form()?.classList.add('hidden');
    activeDate=row.date;
    inlineEdit={id:row.id,url:location.href,original:{...row},draft:{date:row.date,factory:row.factory,pipe:row.pipe||'',amount:row.amount??'',content:row.content},year:selectedYear()};
    render();
    document.getElementById('r075-inline-form')?.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  const cancelInline=()=>{if(inlineBusy)return;inlineEdit=null;render();};
  const saveInline=async ev=>{
    ev.preventDefault();
    if(!inlineEdit||inlineBusy||!validateMutation())return;
    captureInlineDraft();
    const current=inlineEdit;
    const d=current.draft,date=isoDate(d.date,selectedYear()),factory=normalizeFactory(d.factory),pipe=normalizePipe(d.pipe),amount=toAmount(d.amount),content=String(d.content||'').trim();
    if(!date||Number(date.slice(0,4))!==current.year||current.year!==selectedYear())return alert('日期必須符合目前選取年度。');
    if(!factory)return alert('請選擇有效工廠。');
    if(pipe && !validPipe(pipe))return alert('管道編號只能輸入英文字母、數字及連字號。');
    if(amount===null)return alert('干擾流量必須是 0 或正數。');
    if(!content)return alert('內容不可空白。');

    if(factoryForPipe(pipe)&&factoryForPipe(pipe)!==factory&&!confirm(`管道 ${pipe} 的已知對應為 ${factoryForPipe(pipe)}，目前選擇 ${factory}。是否確定？`))return;
    if(typeof window.__flareR075Update!=='function')return alert('Firebase 交易更新元件尚未就緒，未修改資料。');
    // Only update the selected record ID, and never queue a full-document overwrite.
    // Cloud transaction compares original record fields before changing anything.
    inlineBusy=true;render();showMessage('正在檢查 Firebase 最新版本並儲存此筆紀錄…');
    try{
      const updated=await window.__flareR075Update(current.id,current.original,{date,factory,pipe,amount,content,year:current.year,needsReview:false});
      const local=records.find(r=>r.id===current.id);
      if(local)Object.assign(local,updated);
      saved();
      inlineEdit=null;activeDate=date;
      render();updateAreaCounters(selectedYear());
      showMessage(`Firebase 已確認儲存成功：${displayDate(date)} ${factory}。`);
      document.querySelector(`#r07-results [data-r07-date="${date}"]`)?.scrollIntoView({behavior:'smooth',block:'nearest'});
    }catch(error){
      showMessage(`原位編輯未確認成功：${error.message}。請先檢查雲端狀態，勿重複儲存。`);
      alert(`儲存未完成或發生版本衝突：${error.message}\n請確認雲端現況後再操作。`);
    }finally{inlineBusy=false;render();}
  };
  const areaMetaKey=(date,area)=>`${date}|${area}`;
  const currentMeta=(date,area)=>{
    const item=areaMeta[areaMetaKey(date,area)]||{};
    const legacy=yearRows(selectedYear(),'interference').filter(r=>r.date===date&&areaOf(r.factory)===area);
    const saved=legacy.find(r=>r.approvalDate||r.approvalDoc)||{};
    return {submitDate:item.submitDate||'',approvalDate:item.approvalDate??saved.approvalDate??'',approvalDoc:item.approvalDoc??saved.approvalDoc??''};
  };
  const effectiveExclusions=()=>window.__getFlareCloudState?.()?.excludedDays||{};
  const dayExcludeKey=(factory,date)=>`${date.slice(0,4)}|${factory}|${date}`;
  const approvalModal=()=>document.getElementById('r078-approval-modal');
  const openApprovalEditor=date=>{
    if(!validateMutation()||!leaveInline())return;
    const host=approvalModal();if(!host)return;
    const areas=[...new Set(yearRows(selectedYear(),'interference').filter(r=>r.date===date&&areaOf(r.factory)).map(r=>areaOf(r.factory)))].sort((a,b)=>AREAS.indexOf(a)-AREAS.indexOf(b));
    if(!areas.length)return alert('此日期沒有可對應廠區的干擾流量紀錄。');
    host.dataset.date=date;
    host.dataset.expected=JSON.stringify(Object.fromEntries(areas.map(area=>[area,currentMeta(date,area)])));
    host.innerHTML=`<div class="r078-modal-card"><div class="r078-modal-head"><strong>${displayDate(date)}｜各廠區提送與核備公文</strong><button type="button" data-r078-close>關閉</button></div><p>提送公文日期只填年月日；三欄均可選填，不會自動剔除使用日數。</p>${areas.map(area=>{const meta=currentMeta(date,area);return `<section class="r078-area-form" data-r078-area="${html(area)}"><h4>${html(area)}</h4><label>提送公文日期（選填）<input type="date" name="submitDate" value="${html(meta.submitDate)}"></label><label>核備日期（選填）<input type="date" name="approvalDate" value="${html(meta.approvalDate)}"></label><label>公文（選填）<input type="text" name="approvalDoc" value="${html(meta.approvalDoc)}" maxlength="120" placeholder="請輸入公文文號"></label></section>`;}).join('')}<div class="r07-tools"><button type="button" class="r07-btn primary" data-r078-save>儲存提送／核備資訊</button><button type="button" class="r07-btn" data-r078-close>取消</button></div></div>`;
    host.classList.remove('hidden');
  };
  const saveApprovalEditor=async()=>{
    if(r080MetaBusy||!validateMutation())return;
    const host=approvalModal(),date=host?.dataset.date;if(!host||!date)return;
    const updates=[];
    for(const section of host.querySelectorAll('[data-r078-area]')){
      const area=section.dataset.r078Area;
      const rawSubmit=section.querySelector('[name="submitDate"]').value.trim();
      const rawApproval=section.querySelector('[name="approvalDate"]').value.trim();
      const submitDate=rawSubmit?isoDate(rawSubmit,selectedYear()):'';
      const approvalDate=rawApproval?isoDate(rawApproval,selectedYear()):'';
      const approvalDoc=section.querySelector('[name="approvalDoc"]').value.trim();
      if((rawSubmit&&!submitDate)||(rawApproval&&!approvalDate))return alert(`${area}：日期格式不正確。`);
      updates.push({area,submitDate,approvalDate,approvalDoc});
    }
    if(typeof window.__flareR080UpdateAreaMeta!=='function')return alert('Firebase 安全更新尚未初始化，請重新整理。');
    r080MetaBusy=true;showMessage('正在以 Firebase 交易儲存提送及核備資訊…');
    try{
      await window.__flareR080UpdateAreaMeta(date,updates,JSON.parse(host.dataset.expected||'{}'));
      host.classList.add('hidden');showMessage('提送與核備資料已成功寫入 Firebase，正在重新整理。');
    }catch(error){alert(`未能儲存核備資訊：${error.message}`);showMessage('核備資料未儲存；原資料保持不變。');}
    finally{r080MetaBusy=false;}
  };
  const showPipeCatalog=()=>{
    if(!validateMutation())return;
    const host=document.getElementById('r080-catalog-modal');if(!host)return;
    host.classList.remove('hidden');host.innerHTML=`<div class="r078-modal-card"><div class="r078-modal-head"><strong>工廠／管道對應管理</strong><button type="button" data-r080-catalog-close>關閉</button></div><p>只改變未來輸入的管道清單；不會自動修改舊紀錄的工廠或管道編號。</p><div class="r080-catalog-list">${AREAS.map(area=>`<section class="r080-catalog-area"><h4>${html(area)} <button type="button" class="r07-action" data-r080-add-factory="${html(area)}">＋ 新增工廠</button></h4>${AREA_FACTORIES[area].map(factory=>`<div class="r080-catalog-factory"><strong>${html(factory)} ${customFactories[factory]?`<button type="button" class="r07-action" data-r080-rename-factory="${html(factory)}">修改</button>`:""}</strong><div>${pipeHint(factory).map(pipe=>`<button type="button" class="r07-action" data-r080-rename="${html(pipe)}" data-r080-factory="${html(factory)}" title="修改此對應的管道編號">${html(pipe)}（修改）</button>`).join(' ')||'<span class="r07-warn">尚無管道</span>'} <button type="button" class="r07-action" data-r080-add="${html(factory)}">＋ 新增管道</button></div></div>`).join('')}</section>`).join('')}</div></div>`;
  };
  const refreshR080Catalog=async()=>{
    if(typeof window.__flareR074Read==='function'){
      const latest=await window.__flareR074Read();
      applyCloud(latest);onCloudReady();
    }
  };
  const modifyFactory=async(area,oldName='')=>{
    if(!validateMutation()||!AREAS.includes(area))return;
    const answer=prompt(oldName?`修改自訂工廠「${oldName}」名稱；已有歷史紀錄時會拒絕更名以保護資料：`:`請輸入${area}新增工廠名稱：`,oldName);
    if(answer===null)return;
    const name=answer.trim();
    if(!name||name.length>50||/[<>"'\\]/.test(name))return alert('工廠名稱不合法，請使用 1–50 字且不包含特殊標記。');
    if(name===oldName)return;
    if(FACTORIES.includes(name))return alert('此工廠名稱已存在。');
    try{
      if(typeof window.__flareR080ModifyFactory!=='function')throw Error('Firebase 工廠設定交易尚未初始化。');
      await window.__flareR080ModifyFactory({area,name,oldName});
      await refreshR080Catalog();
      showPipeCatalog();showR080BatchGrid();showMessage('自訂工廠清單已儲存至 Firebase；既有工廠資料未改動。');
    }catch(error){alert(`工廠設定未儲存：${error.message}`);}
  };
  const modifyCatalog=async (factory,oldPipe='')=>{
    if(!validateMutation()||!factory)return;
    const answer=prompt(oldPipe?`修改 ${factory} 原管道 ${oldPipe}（舊紀錄不會被改動）：`:`為 ${factory} 新增管道編號：`,oldPipe||'');
    if(answer===null)return;
    const pipe=normalizePipe(answer);
    if(!validPipe(pipe))return alert('管道編號必須是 2–24 個英數字或連字號。');
    if(pipe===oldPipe)return;
    if(factoryForPipe(pipe))return alert(`管道 ${pipe} 已對應 ${factoryForPipe(pipe)}，不得重複設定。`);
    if(oldPipe&&!confirm(`是否將 ${factory} 管道 ${oldPipe} 的未來輸入對應更名為 ${pipe}？歷史紀錄仍保持原管道 ${oldPipe}，且不自動更動其流量。`))return;
    try{
      if(typeof window.__flareR080ModifyCatalog!=='function')throw Error('Firebase 交易元件尚未就緒。');
      await window.__flareR080ModifyCatalog({factory,oldPipe,pipe});
      await refreshR080Catalog();
      showPipeCatalog();showR080BatchGrid();showMessage('工廠／管道對應已儲存至 Firebase。');
    }catch(error){alert(`管道設定未儲存：${error.message}`);}
  };
  const exclusionStatus=(date,area,rows)=>{
    const metadata=currentMeta(date,area),excluded=effectiveExclusions();
    const eligible=[...new Set(rows.flatMap(g=>g.entries).filter(r=>Number(r.amount)>0).map(r=>r.factory))];
    const matched=eligible.filter(f=>(window.__getFlareCloudState?.()?.events||[]).some(e=>e.factory===f&&e.date===date));
    const removed=matched.filter(f=>excluded[dayExcludeKey(f,date)]).length;
    if(matched.length&&removed===matched.length)return '已剔除符合條件的使用日';
    if(removed)return `部分已剔除（${removed}/${matched.length} 工廠）`;
    if(metadata.approvalDate&&metadata.approvalDoc)return '已核備，待人工確認剔除';
    return '尚未確認剔除';
  };
  const openExclusionEditor=async date=>{
    if(!validateMutation())return;
    const host=document.getElementById('r080-exclusion-modal');if(!host)return;
    host.classList.remove('hidden');host.textContent='正在取得 Firebase 最新紀錄並檢查可剔除的工廠…';
    try{
      if(typeof window.__flareR080PreviewExclusion!=='function')throw Error('剔除安全交易尚未初始化。');
      r080Preview=await window.__flareR080PreviewExclusion(date);
      if(!r080Preview.areas.length){host.innerHTML='<div class="r078-modal-card"><p>當日沒有可判定的廠區或干擾流量。</p><button type="button" data-r080-close>關閉</button></div>';return;}
      host.innerHTML=`<div class="r078-modal-card"><div class="r078-modal-head"><strong>${displayDate(date)}｜使用事件日剔除確認</strong><button type="button" data-r080-close>關閉</button></div><p>核備日期與公文均已填寫才可勾選剔除；不刪除原始排放量或干擾流量。</p>${r080Preview.areas.map(a=>`<section class="r080-preview-area"><h4>${html(a.area)}｜${a.approved?'已核備':'尚未完整核備'}</h4><div>核備日期：${html(a.approvalDate||'未填')}｜公文：${html(a.approvalDoc||'未填')}</div>${a.factories.length?`<table class="r07-table"><thead><tr><th>確認剔除</th><th>工廠</th><th>當日干擾流量</th><th>FLARE 原始紀錄</th><th>預計分類影響</th><th>現有剔除</th></tr></thead><tbody>${a.factories.map(f=>`<tr><td><input type="checkbox" data-r080-exclude="${html(f.factory)}" ${a.approved&&f.hasFlare&&!f.excluded?'':'disabled'}></td><td>${html(f.factory)}</td><td>${f.amount.toLocaleString('zh-TW')} NM³</td><td>${f.eventCount} 筆（${html(f.types)}）</td><td>定檢 ${f.taImpact||0} 日／非定檢 ${f.nonTaImpact||0} 日</td><td>${f.excluded?'已剔除，不重複':f.hasFlare?'未剔除':'無使用紀錄，不剔除'}</td></tr>`).join('')}</tbody></table>`:'<p>本廠區沒有正流量紀錄。</p>'}</section>`).join('')}<div id="r080-impact-preview" class="r080-impact-preview">尚未勾選；不影響統計。</div><p class="r07-warn">統計採既有工廠＋日期去重規則。剔除前會再檢查雲端最新紀錄；已由其他操作剔除者不會重複扣除。</p><div class="r07-tools"><button type="button" class="r07-btn primary" data-r080-execute>確認勾選並寫入 Firebase</button><button type="button" class="r07-btn" data-r080-close>取消</button></div></div>`;
      updateR080Impact();
    }catch(error){host.innerHTML=`<div class="r078-modal-card">無法取得最新資料：${html(error.message)} <button type="button" data-r080-close>關閉</button></div>`;r080Preview=null;}
  };
  const updateR080Impact=()=>{
    const host=document.getElementById('r080-exclusion-modal'),target=document.getElementById('r080-impact-preview');
    if(!target||!r080Preview)return;
    const names=new Set([...host.querySelectorAll('[data-r080-exclude]:checked')].map(input=>input.dataset.r080Exclude));
    const chosen=r080Preview.areas.flatMap(a=>a.factories.filter(f=>names.has(f.factory)));
    const ta=chosen.reduce((sum,f)=>sum+(f.taImpact||0),0);
    const nonTa=chosen.reduce((sum,f)=>sum+(f.nonTaImpact||0),0);
    const areaChanges=r080Preview.areas.map(a=>`${a.area}：${a.activeFactories?.length&&a.activeFactories.every(f=>names.has(f))?'減少 1 天':'維持原天數'}`).join('；');
    target.textContent=`預計影響：${chosen.length} 個工廠使用日；定檢 -${ta} 天、非定檢 -${nonTa} 天。廠區合計：${areaChanges}。同廠同日多管道只扣除一次。`;
  };
  const executeExclusion=async()=>{
    if(r080ExclusionBusy||!r080Preview)return;
    const host=document.getElementById('r080-exclusion-modal');
    const factories=[...host.querySelectorAll('[data-r080-exclude]:checked')].map(el=>el.dataset.r080Exclude);
    if(!factories.length)return alert('未選擇可剔除的工廠，原始資料沒有變更。');
    if(!confirm(`${r080Preview.date}：確定剔除下列 ${factories.length} 個工廠的使用事件日？\n${factories.join('、')}\n將影響年度定檢／非定檢及廠區統計，但原始排放紀錄完整保留。`))return;
    if(!confirm('再次確認：只對符合條件、尚未剔除的工廠日期執行，不會重複扣除。確定寫入 Firebase？'))return;
    r080ExclusionBusy=true;
    try{
      const result=await window.__flareR080ConfirmExclusion(r080Preview,factories);
      host.classList.add('hidden');r080Preview=null;
      showMessage(`已成功以 Firebase 交易確認剔除 ${result.count} 個工廠使用日；年度統計將依雲端資料重算。`);
    }catch(error){alert(`剔除未完成：${error.message}。請重新開啟核對雲端資料。`);}
    finally{r080ExclusionBusy=false;}
  };
  const showMessage=text=>{const el=document.getElementById('r07-message');if(el)el.textContent=text;};
  const render=()=>{
    captureInlineDraft();
    const root=document.getElementById('r07-workspace');if(!root)return;
    const kind=root.dataset.kind,year=selectedYear();
    root.querySelector('[data-r07-year]').textContent=String(year);
    const body=root.querySelector('#r07-results');if(!body)return;
    if(kind==='event'){
      const list=yearRows(year,kind).sort(newestFirst);
      body.innerHTML=`<div class="r07-scroll"><table class="r07-table"><thead><tr><th>項目</th><th>日期</th><th>內容</th><th>操作</th></tr></thead><tbody>${list.map((r,i)=>`<tr><td>${i+1}</td><td><strong>${displayDate(r.date)}</strong><div class="r078-approval-sub">核備日期：${html(r.approvalDate||'尚未填寫')}</div><div class="r078-approval-sub">公文：${html(r.approvalDoc||'尚未填寫')}</div></td><td class="r07-content">${html(r.content)} ${r.needsReview?'<span class="r07-warn">待確認</span>':''}</td><td>${rowButton('edit',r,'編輯')} ${rowButton('delete',r,'刪除')}</td></tr>`).join('')||'<tr><td colspan="4">本年度尚無紀錄</td></tr>'}</tbody></table></div>`;
      root.querySelector('[data-r07-count]').textContent=`${list.length} 筆紀錄`;
    } else {
      const groups=groupRows(year,activeArea);
      const valid=yearRows(year,'interference').filter(r=>r.date&&r.factory&&r.amount!==null&&(!activeArea||areaOf(r.factory)===activeArea));
      const sum=valid.reduce((a,r)=>a+r.amount,0);
      const days=new Set(valid.filter(r=>r.amount>0).map(r=>r.date)).size;
      root.querySelector('[data-r07-count]').textContent=`流量合計 ${sum.toLocaleString('zh-TW')} NM³｜有流量日期 ${days} 日｜${groups.length} 筆管道彙整`;
      const dates=[...new Set(groups.map(g=>g.date))].sort((a,b)=>b.localeCompare(a));
      let sequence=0;
      // R0.7.3: one detail/edit control and one delete control per date.
      // The detail is rendered directly under its date, not in a duplicate panel above the list.
      if(activeDate!==null&&!dates.includes(activeDate))activeDate=null;
      body.innerHTML=dates.map(date=>{
        const subs=groups.filter(g=>g.date===date);
        const expanded=activeDate===date;
        const allDayRows=yearRows(year,'interference').filter(r=>r.date===date).sort((a,b)=>
          (AREAS.indexOf(areaOf(a.factory))-AREAS.indexOf(areaOf(b.factory)))||
          a.factory.localeCompare(b.factory,'zh-TW')||(a.createdAt||'').localeCompare(b.createdAt||''));
        const canDelete=/^\d{4}-\d{2}-\d{2}$/.test(date);
        // Only the presentation is grouped by area: each original entry remains untouched.
        // Unknown legacy factories belong to their own visible review group, not a guessed area.
        const areaNames=[...new Set(subs.map(g=>g.area||''))].sort((a,b)=>
          (a?AREAS.indexOf(a):AREAS.length)-(b?AREAS.indexOf(b):AREAS.length));
        const submitSummary=areaNames.filter(Boolean).map(area=>{const value=currentMeta(date,area).submitDate;return value?`${area}：${displayDate(value)}`:'';}).filter(Boolean).join('｜');
        const areaTables=areaNames.map(area=>{
          const areaRows=subs.filter(g=>(g.area||'')===area);
          const subtotal=areaRows.reduce((sum,g)=>sum+g.amount,0);
          const hasNumeric=areaRows.some(g=>g.entries.some(r=>r.amount!==null));
          const title=area||'待確認廠區（歷史資料）';
          const areaMetaRows=areaRows.flatMap(g=>g.entries);
          const metaPairs=new Set(areaMetaRows.map(r=>`${r.approvalDate||''}|${r.approvalDoc||''}`).filter(v=>v!=='|'));
          const metaRecord=currentMeta(date,area);
          const metaLabel=metaPairs.size>1&&!areaMeta[areaMetaKey(date,area)]?'歷史核備資料不一致，請編輯核對':`提送公文日期：${metaRecord.submitDate||'尚未填寫'}｜核備日期：${metaRecord.approvalDate||'尚未填寫'}｜公文：${metaRecord.approvalDoc||'尚未填寫'}`;
          const statusLabel=exclusionStatus(date,area,areaRows);
          const subtotalLabel=hasNumeric?`${subtotal.toLocaleString('zh-TW')} NM³`:'待確認';
          return `<section class="r077-area" data-r077-area="${html(area||'unknown')}"><div class="r077-area-heading"><div><strong>${html(title)}</strong><div class="r078-area-approval">${html(metaLabel)}</div><div class="r080-status">使用事件日剔除：${html(statusLabel)}</div></div><span class="r077-area-subtotal">小計：${subtotalLabel}</span></div><div class="r07-scroll"><table class="r07-table r077-area-table"><thead><tr><th>項目</th><th>工廠</th><th>管道編號</th><th>流量 (NM³)</th><th>內容</th></tr></thead><tbody>${areaRows.map(g=>`<tr><td>${++sequence}</td><td>${html(g.factory)||'<span class="r07-warn">待確認</span>'}</td><td>${html(g.pipe)||'<span class="r07-warn">未指定（舊資料）</span>'}</td><td>${g.entries.every(r=>r.amount===null)?'待確認':g.amount.toLocaleString('zh-TW')}</td><td class="r07-content">${g.entries.map(r=>html(r.content)).filter(Boolean).join('<div class="r07-content-line"></div>')||'—'}</td></tr>`).join('')}</tbody></table></div></section>`;
        }).join('');
        return `<section class="r07-date ${expanded?'r07-date-editing':''}" data-r07-date="${html(date)}"><div class="r07-date-heading"><strong>${displayDate(date)}${expanded?'<span class="r07-edit-indicator">編輯中</span>':''}</strong><div class="r07-date-controls">${`<span class="r080-date-summary">提送公文：${html(submitSummary||'尚未填寫')}</span>`}<button type="button" class="r07-action" data-r080-exclusion="${html(date)}">剔除確認</button><button type="button" class="r07-action" data-r078-edit-approvals="${html(date)}">編輯核備公文</button><button type="button" class="r07-action" data-r07-date-details="${html(date)}" aria-expanded="${expanded}">${expanded?'收合明細':'明細／編輯'}</button><button type="button" class="r07-action r07-danger" data-r07-delete-date="${html(date)}" ${canDelete?'':'disabled title="日期未確認，請先修正日期"'}>刪除當日</button></div></div><div class="r077-areas">${areaTables}</div>${expanded?`<div class="r07-day-detail"><strong>${displayDate(date)}｜當日全部廠區原始明細（${allDayRows.length} 筆）</strong><p>可逐筆編輯／刪除；與上方彙整列不同，這裡保留每筆來源紀錄。</p><div class="r07-scroll"><table class="r07-table"><thead><tr><th>項目</th><th>廠區</th><th>工廠</th><th>管道編號</th><th>流量 (NM³)</th><th>內容</th><th>核備日期／公文</th><th>操作</th></tr></thead><tbody>${allDayRows.map((r,i)=>inlineEdit?.id===r.id?inlineMarkup(r,i):`<tr><td>${i+1}</td><td>${html(areaOf(r.factory))||'<span class="r07-warn">待確認</span>'}</td><td>${html(r.factory)||'<span class="r07-warn">待確認</span>'}</td><td>${html(r.pipe)||'<span class="r07-warn">未指定</span>'}</td><td>${r.amount===null?'待確認':r.amount.toLocaleString('zh-TW')}</td><td class="r07-content">${html(r.content)}</td><td>${html(r.approvalDate||'尚未填寫')}<br>${html(r.approvalDoc||'尚未填寫')}</td><td>${rowButton('edit',r,'編輯')} ${rowButton('delete',r,'刪除')}</td></tr>`).join('')}</tbody></table></div></div>`:''}</section>`;
      }).join('')||'<p class="r07-empty">本年度尚無干擾流量紀錄。</p>';
      root.querySelector('#r07-area-filter').value=activeArea;
    }
    const pending=yearRows(year,kind).filter(r=>r.needsReview).length;
    const warning=root.querySelector('#r07-review-warning');
    if(warning){warning.textContent=pending?`歷史資料有 ${pending} 筆需要人工確認日期／工廠／流量；未確認數值不納入流量統計。原始文字已備份。`:'歷史備註原文已保留，轉換後可逐筆編輯。';}
  };
  const form=()=>document.getElementById('r07-editor');
  const showForm=(record=null)=>{
    if(!leaveInline())return;
    const root=form();if(!root)return;
    batchForm()?.classList.add('hidden');
    const kind=document.getElementById('r07-workspace')?.dataset.kind;
    if(kind==='interference'&&record?.date){activeDate=record.date;render();}
    root.classList.remove('hidden');root.dataset.id=record?.id||'';
    root.querySelector('[name="r07-date"]').value=record?.date||'';
    root.querySelector('[name="r07-factory"]').value=record?.factory||'';
    root.querySelector('[name="r07-pipe"]').value=record?.pipe||'';
    root.querySelector('[name="r07-amount"]').value=record?.amount??'';
    root.querySelector('[name="r07-content"]').value=record?.content||'';
    root.querySelector('[name="r07-approval-date"]').value=record?.approvalDate||'';
    root.querySelector('[name="r07-approval-doc"]').value=record?.approvalDoc||'';
    root.querySelectorAll('.r07-approval-field').forEach(el=>{el.classList.toggle('hidden',kind==='interference');const input=el.querySelector('input');if(input)input.disabled=kind==='interference';});
    root.querySelector('[data-r07-form-title]').textContent=record?'修改紀錄':'新增紀錄';
    root.querySelector('.r07-factory-field').classList.toggle('hidden',kind!=='interference');
    root.querySelector('.r07-amount-field').classList.toggle('hidden',kind!=='interference');
    root.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  const batchForm=()=>document.getElementById('r07-batch-editor');
  const newBatchDraft=()=>({key:id(),factory:'',pipe:'',amount:'',content:'熱擾動',approvalDate:'',approvalDoc:''});
  const readBatchDrafts=()=>{
    const root=batchForm();if(!root)return batchDrafts;
    return [...root.querySelectorAll('[data-r07-batch-row]')].map(row=>({
      key:row.dataset.r07BatchRow,
      factory:normalizeFactory(row.querySelector('[data-r07-batch-field="factory"]')?.value)||'',
      pipe:normalizePipe(row.querySelector('[data-r07-batch-field="pipe"]')?.value),
      amount:row.querySelector('[data-r07-batch-field="amount"]')?.value??'',
      content:row.querySelector('[data-r07-batch-field="content"]')?.value??'',
      approvalDate:row.querySelector('[data-r07-batch-field="approvalDate"]')?.value??'',
      approvalDoc:row.querySelector('[data-r07-batch-field="approvalDoc"]')?.value??''
    }));
  };
  const renderBatchRows=()=>{
    const root=batchForm(),host=root?.querySelector('#r07-batch-items');if(!root||!host)return;
    host.innerHTML=batchDrafts.map((draft,index)=>{
      const options=AREAS.map(area=>`<optgroup label="${html(area)}">${AREA_FACTORIES[area].map(factory=>`<option value="${html(factory)}" ${draft.factory===factory?'selected':''}>${html(factory)}</option>`).join('')}</optgroup>`).join('');
      return `<section class="r07-batch-card" data-r07-batch-row="${html(draft.key)}"><div class="r07-batch-card-head"><strong>第 ${index+1} 筆廠處紀錄</strong>${batchDrafts.length>1?`<button type="button" class="r07-action" data-r07-batch-remove="${html(draft.key)}">移除此筆</button>`:''}</div><div class="r07-batch-fields"><label>工廠（必選）<select data-r07-batch-field="factory" required><option value="">請選擇工廠…</option>${options}</select><small>廠區自動帶入：<strong data-r07-batch-area>${html(areaOf(draft.factory)||'請先選擇工廠')}</strong></small></label><label>管道編號（新資料必填）<input data-r07-batch-field="pipe" list="r076-pipe-list" maxlength="24" required value="${html(draft.pipe||'')}" placeholder="例如 AL01"></label><label>干擾流量（NM³）<input data-r07-batch-field="amount" type="number" step="any" min="0" required value="${html(draft.amount)}" placeholder="0 或正數"></label><label class="r07-batch-content">內容（必填）<textarea data-r07-batch-field="content" rows="2" maxlength="6000" required>${html(draft.content)}</textarea></label><label>核備日期（選填）<input data-r07-batch-field="approvalDate" type="date" value="${html(draft.approvalDate||'')}"></label><label>公文（選填）<input data-r07-batch-field="approvalDoc" type="text" maxlength="120" value="${html(draft.approvalDoc||'')}" placeholder="請輸入公文文號"></label></div></section>`;
    }).join('');
    root.querySelector('[data-r07-batch-count]').textContent=`共 ${batchDrafts.length} 筆廠處紀錄`;
  };
  const showBatchForm=()=>{
    if(!leaveInline())return;
    const single=form(),root=batchForm();if(!root)return;
    single?.classList.add('hidden');if(single)single.dataset.id='';
    root.classList.remove('hidden');
    root.querySelector('[name="r07-batch-date"]').value='';
    root.querySelector('[name="r080-area"]').value=activeArea||'';
    showR080BatchGrid();
    root.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  const prepareBatchRecords=(dateValue,drafts,year=selectedYear())=>{
    const date=isoDate(dateValue,year);
    if(!date||Number(date.slice(0,4))!==Number(year))throw new Error('日期必須符合目前選取的年度。');
    if(!Array.isArray(drafts)||!drafts.length)throw new Error('請至少新增一筆廠處紀錄。');
    const prepared=drafts.map((draft,index)=>{
      const factory=normalizeFactory(draft.factory),pipe=normalizePipe(draft.pipe),amount=toAmount(draft.amount),content=String(draft.content||'').trim(),approvalDate=optionalApprovalDate(draft.approvalDate,year),approvalDoc=String(draft.approvalDoc||'').trim();
      if(!factory)throw new Error(`第 ${index+1} 筆：請選擇有效工廠。`);
      if(!validPipe(pipe))throw new Error(`第 ${index+1} 筆：請填寫有效管道編號（英數字）。`);
      if(amount===null)throw new Error(`第 ${index+1} 筆：干擾流量需輸入 0 或正數。`);
      if(!content)throw new Error(`第 ${index+1} 筆：內容不可空白。`);
      if(factoryForPipe(pipe)&&factoryForPipe(pipe)!==factory&&!confirm(`第 ${index+1} 筆：管道 ${pipe} 的已知對應為 ${factoryForPipe(pipe)}，目前選擇 ${factory}。是否確定？`))throw new Error('已取消工廠／管道不一致的儲存。');
      return normalizeRecord({kind:'interference',date,factory,pipe,amount,content,approvalDate,approvalDoc,source:'manual'});
    });
    return harmonizeAreaApprovals(prepared);
  };
  const r080BatchGrid=()=>document.getElementById('r080-batch-grid');
  const captureR080Batch=()=>[...(r080BatchGrid()?.querySelectorAll('[data-r080-batch-row]')||[])].map(el=>({factory:el.dataset.factory,pipe:el.dataset.pipe,amount:el.querySelector('[name="amount"]')?.value||'',content:el.querySelector('[name="content"]')?.value||'熱擾動'}));
  const showR080BatchGrid=()=>{
    const batch=batchForm(),area=batch?.querySelector('[name="r080-area"]')?.value,date=batch?.querySelector('[name="r07-batch-date"]')?.value,host=r080BatchGrid();if(!host)return;
    if(!area){host.innerHTML='<p>請先選擇廠區。</p>';return;}
    const before=new Map(captureR080Batch().map(r=>[`${r.factory}|${r.pipe}`,r]));
    const factories=AREA_FACTORIES[area]||[];
    const rows=factories.flatMap(factory=>{const pipes=pipeHint(factory);return pipes.length?pipes.map(pipe=>({factory,pipe,hasPipe:true})):[{factory,pipe:'',hasPipe:false}];});
    const existing=yearRows(selectedYear(),'interference').filter(r=>r.date===date);
    host.innerHTML=`<div class="r07-scroll"><table class="r07-table r080-entry-table"><thead><tr><th>工廠</th><th>管道編號</th><th>干擾流量 (NM³)</th><th>內容</th><th>原有紀錄</th></tr></thead><tbody>${rows.map(row=>{const prior=existing.filter(r=>r.factory===row.factory&&r.pipe===row.pipe);const previous=before.get(`${row.factory}|${row.pipe}`);const amount=previous?.amount??(prior.length?String(prior.reduce((sum,r)=>sum+(r.amount||0),0)):'');const content=previous?.content??(prior.length?prior.map(r=>r.content).filter(Boolean).join('；'):'熱擾動');return `<tr data-r080-batch-row data-factory="${html(row.factory)}" data-pipe="${html(row.pipe)}"><td>${html(row.factory)}</td><td>${row.hasPipe?html(row.pipe):'<span class="r07-warn">尚未設定管道，請先至設定新增</span>'}</td><td>${row.hasPipe?`<input type="number" min="0" step="any" name="amount" placeholder="留空不新增" value="${html(amount)}">`:'—'}</td><td>${row.hasPipe?`<input type="text" name="content" maxlength="6000" value="${html(content)}">`:'—'}</td><td>${prior.length?`${prior.length} 筆；${prior.reduce((sum,r)=>sum+(r.amount||0),0).toLocaleString('zh-TW')} NM³`:'無'}</td></tr>`;}).join('')}</tbody></table></div><p class="r080-note">${rows.filter(r=>r.hasPipe).length} 個已設定管道可輸入；沒有管道的工廠仍顯示，請先補建管道。既有流量會預填；送出時直接儲存有變更的資料，空白與 0 不更動原紀錄。</p>`;
  };
  // R0.8.3: Direct manual batch save. CSV and OCR retain their reviewed import path.
  // The comparison is internal to a single Firestore transaction, not a UI preview.
  const r083MaterialSignature=rows=>JSON.stringify((rows||[]).map(r=>({
    id:String(r.id||''),date:String(r.date||''),factory:String(r.factory||''),
    pipe:normalizePipe(r.pipe),amount:toAmount(r.amount),content:String(r.content||''),
    approvalDate:String(r.approvalDate||''),approvalDoc:String(r.approvalDoc||''),
    source:String(r.source||''),createdAt:String(r.createdAt||''),
    needsReview:Boolean(r.needsReview)
  })).sort((a,b)=>a.id.localeCompare(b.id)));
  const submitR080Batch=async ev=>{
    ev.preventDefault();
    if(r083BatchBusy||!validateMutation())return;
    const batch=batchForm(),button=batch?.querySelector('button[type="submit"]');
    const date=isoDate(batch.querySelector('[name="r07-batch-date"]').value,selectedYear());
    const area=batch.querySelector('[name="r080-area"]').value,year=selectedYear();
    if(!date||Number(date.slice(0,4))!==year||!AREAS.includes(area))return alert('請選擇本年度有效日期及廠區。');
    const items=[];
    for(const row of captureR080Batch()){
      const raw=String(row.amount).trim();
      if(!raw)continue;
      const amount=toAmount(raw);
      if(amount===null)return alert(`${row.factory} ${row.pipe} 的流量無效，整批未儲存。`);
      if(amount===0)continue;
      if(!validPipe(row.pipe)||factoryForPipe(row.pipe)!==row.factory||areaOf(row.factory)!==area)
        return alert(`${row.factory}／${row.pipe} 的工廠與管道對應不正確，整批未儲存。`);
      const content=String(row.content||'').trim();
      if(!content)return alert(`${row.factory}／${row.pipe} 的內容不得空白。`);
      items.push({kind:'interference',date,factory:row.factory,pipe:normalizePipe(row.pipe),amount,content});
    }
    if(!items.length)return alert('沒有輸入大於 0 的流量，未新增、修改或刪除任何資料。');
    if(typeof window.__flareR074Read!=='function'||typeof window.__flareR074Atomic!=='function')
      return alert('Firebase 安全交易尚未初始化，請重新整理網頁。');
    const originals=new Map(items.map(row=>[r074Key(row),groupOf(records,r074Key(row))]));
    // Refuse ambiguous old data and duplicate pipe keys before any cloud operation.
    const keys=new Set();
    for(const item of items){
      const key=r074Key(item);
      if(keys.has(key))return alert(`批次輸入重複的管道：${item.factory}／${item.pipe}。`);
      keys.add(key);
      if(originals.get(key).length>1)return alert(`${item.factory}／${item.pipe} 已有多筆原始紀錄，請由「明細／編輯」逐筆處理，未儲存任何資料。`);
      if(records.some(r=>r.kind==='interference'&&r.date===date&&r.factory===item.factory&&!normalizePipe(r.pipe)))
        return alert(`${item.factory} 有尚未指定管道的歷史資料，請先補正後再儲存。`);
    }
    r083BatchBusy=true;if(button){button.disabled=true;button.textContent='儲存中…';}
    showMessage('正在核對最新 Firebase 紀錄並直接儲存，請勿重複提交…');
    const batchId=id(),now=stamp();
    try{
      // If values are identical, verify the authoritative server and do not create any write/audit.
      const sameLocal=items.every(item=>{
        const old=originals.get(r074Key(item));
        return old.length===1&&equalAmount(toAmount(old[0].amount),item.amount)&&normalizedText(old[0].content)===normalizedText(item.content);
      });
      if(sameLocal){
        if(typeof window.__flareR074WaitForIdle==='function')await window.__flareR074WaitForIdle();
        const cloud=await window.__flareR074Read(),serverRows=Array.isArray(cloud.records)?cloud.records:[];
        for(const item of items){
          const key=r074Key(item);
          if(r083MaterialSignature(originals.get(key))!==r083MaterialSignature(groupOf(serverRows,key)))
            throw Error(`${item.factory}／${item.pipe} 的雲端紀錄已變動，請重新整理後再操作。`);
        }
        if(year!==selectedYear())throw Error('年度已切換，未進行儲存。');
        batch.classList.add('hidden');activeDate=null;render();
        showMessage(`資料核對完成：新增 0 筆、更新 0 筆、未變更 ${items.length} 筆（未重複寫入）。`);
        return;
      }
      const result=await window.__flareR074Atomic(batchId,r07=>{
        if(year!==selectedYear())throw Error('年度已切換，已停止儲存。');
        const base=Array.isArray(r07.records)?r07.records:[];
        let next=[...base],entries=[],unchanged=0;
        for(const item of items){
          const key=r074Key(item),before=groupOf(base,key),original=originals.get(key)||[];
          if(r083MaterialSignature(before)!==r083MaterialSignature(original))
            throw Error(`${item.factory}／${item.pipe} 雲端資料已變動，請重新整理後再試；整批未寫入。`);
          if(before.length>1)throw Error(`${item.factory}／${item.pipe} 已有多筆原始資料，不能自動覆蓋。`);
          if(base.some(r=>r.kind==='interference'&&r.date===date&&r.factory===item.factory&&!normalizePipe(r.pipe)))
            throw Error(`${item.factory} 有未指定管道的歷史資料，不能自動覆蓋。`);
          if(r07.pipeCatalog?.[item.pipe] && r07.pipeCatalog[item.pipe]!==item.factory)
            throw Error(`${item.pipe} 的雲端工廠對應已修改，請重新載入。`);
          if(r07.customFactories?.[item.factory] && r07.customFactories[item.factory]!==area)
            throw Error(`${item.factory} 的雲端廠區設定已修改，請重新載入。`);
          if(before.length===1 && equalAmount(toAmount(before[0].amount),item.amount) && normalizedText(before[0].content)===normalizedText(item.content)){
            unchanged++;continue;
          }
          const after=before.length===1
            ? [{...before[0],amount:item.amount,content:item.content}]
            : [normalizeRecord({...item,id:id(),year,createdAt:now,source:'manual'})];
          next=next.filter(r=>r.kind!=='interference'||r074Key(r)!==key);
          next.push(...after);
          entries.push({key,date,factory:item.factory,action:before.length?'replace':'new',before,after});
        }
        if(!entries.length)throw Error('目前雲端資料沒有需要更新的項目，請重新整理以取得最新狀態。');
        const audit={id:batchId,year,filename:`人工批次_${date}_${area}`,sourceType:'manual-batch',createdAt:now,
          status:'committed',entries,newGroups:entries.filter(e=>e.action==='new').length,
          replacedGroups:entries.filter(e=>e.action==='replace').length,
          oldRecordCount:entries.reduce((n,e)=>n+e.before.length,0),newRecordCount:entries.reduce((n,e)=>n+e.after.length,0)};
        if(new TextEncoder().encode(JSON.stringify(audit)).length>850000)
          throw Error('備份資料過大，請分批輸入；未修改雲端。');
        return {nextR07:{...r07,records:next},historyDoc:audit,
          result:{newGroups:audit.newGroups,replacedGroups:audit.replacedGroups,unchanged}};
      });
      // This is after the transaction has committed; the Firestore snapshot updates the table.
      batch.classList.add('hidden');activeDate=null;
      showMessage(`Firebase 已儲存：新增 ${result.newGroups} 筆、更新 ${result.replacedGroups} 筆、未變更 ${result.unchanged} 筆。`);
      if(historyVisible)showImportHistory().catch(err=>console.warn("匯入歷史更新失敗",err));
    }catch(error){
      showMessage(`儲存失敗：${error.message}。已保留本次輸入內容，請確認雲端狀態後重試。`);
      alert(`干擾流量尚未儲存：${error.message}`);
    }finally{
      r083BatchBusy=false;
      if(button){button.disabled=false;button.textContent='儲存當日紀錄';}
    }
  };
  const saveBatchForm=ev=>{
    ev.preventDefault();if(!validateMutation())return;
    const root=batchForm(),submit=root.querySelector('button[type="submit"]');
    if(submit.disabled)return;
    let prepared;
    try{prepared=prepareBatchRecords(root.querySelector('[name="r07-batch-date"]').value,readBatchDrafts(),selectedYear());}
    catch(error){alert(error.message);return;}
    // Validate every row first, then append all rows and queue exactly one cloud save.
    submit.disabled=true;
    try{
      records.push(...prepared);
      root.classList.add('hidden');batchDrafts=[];
      push();showMessage(`已新增 ${prepared.length} 筆廠處干擾流量紀錄，正在同步 Firebase。`);
    }finally{submit.disabled=false;}
  };
  const saveForm=ev=>{
    ev.preventDefault();if(!validateMutation())return;
    const root=form(),rid=root.dataset.id,kind=document.getElementById('r07-workspace').dataset.kind;
    const date=isoDate(root.querySelector('[name="r07-date"]').value,selectedYear());
    const factory=kind==='interference'?normalizeFactory(root.querySelector('[name="r07-factory"]').value):'';
    const pipe=kind==='interference'?normalizePipe(root.querySelector('[name="r07-pipe"]').value):'';
    const amount=kind==='interference'?toAmount(root.querySelector('[name="r07-amount"]').value):null;
    const content=root.querySelector('[name="r07-content"]').value.trim();
    const rawApprovalDate=kind==='event'?root.querySelector('[name="r07-approval-date"]').value.trim():'';
    const approvalDate=kind==='event'?isoDate(rawApprovalDate,selectedYear()):'';
    const approvalDoc=kind==='event'?String(root.querySelector('[name="r07-approval-doc"]').value||'').trim():'';
    if(!date||Number(date.slice(0,4))!==selectedYear())return alert('日期必須符合目前選取的年度。');
    if(kind==='interference'&&!factory)return alert('請選擇有效工廠。');
    if(kind==='interference'&&amount===null)return alert('干擾流量需輸入 0 或正數。');
    if(kind==='interference'&&!validPipe(pipe))return alert('請填寫管道編號。');
    if(!content)return alert('內容不可空白。');
    if(kind==='event'&&rawApprovalDate&&!approvalDate)return alert('核備日期格式不正確。');
    const target=records.find(r=>r.id===rid);
    if(target&&target.linkedEventId){
      if(date !== target.date) return alert('此紀錄與人工排放事件關聯，不能只從備註畫面修改事件日期；請維持原日期。');
      if(!confirm('這筆說明與人工排放紀錄關聯。修改會同步更新原排放紀錄的使用原因，確定修改？'))return;
      const state=typeof window.__getFlareCloudState==='function'?window.__getFlareCloudState():null;
      const linked=state?.events?.find(e=>String(e.id)===target.linkedEventId);
      if(linked){linked.reason=content.replace(/^.*?｜/,'');if(kind==='event')linked.date=date;}
    }
    if(target){Object.assign(target,{date,factory:kind==='event'?target.factory:factory,pipe,amount,content,approvalDate:kind==='event'?approvalDate:target.approvalDate,approvalDoc:kind==='event'?approvalDoc:target.approvalDoc,needsReview:false});}
    else records.push(normalizeRecord({kind,date,factory,pipe,amount,content,approvalDate,approvalDoc,source:'manual'}));
    root.classList.add('hidden');root.dataset.id='';activeDate=null;push();showMessage('紀錄已更新，正在同步 Firebase。');
  };
  const deleteRow=rid=>{
    if(!validateMutation()||!leaveInline())return;
    const row=records.find(r=>r.id===rid);if(!row)return;
    if(!confirm('確定永久刪除此筆紀錄？此操作會同步雲端。'))return;
    if(row.linkedEventId){
      const state=typeof window.__getFlareCloudState==='function'?window.__getFlareCloudState():null;
      const linked=state?.events?.find(e=>String(e.id)===row.linkedEventId);
      if(linked && !confirm('這是人工排放紀錄的關聯備註。刪除將清除其「使用原因」，排放紀錄本身保留。確定繼續？'))return;
      if(linked) linked.reason='';
    }
    records=records.filter(r=>r.id!==rid);push();
  };
  const toggleDateDetails=date=>{
    if(!leaveInline())return;
    activeDate=activeDate===date?null:date;
    form()?.classList.add('hidden');
    render();
    document.querySelector('#r07-results .r07-date-editing')?.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  const deleteDay=date=>{
    if(!validateMutation()||!leaveInline())return;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number(date.slice(0,4))!==selectedYear()){
      alert('日期不正確，請先確認日期後再刪除。');return;
    }
    // Delete the whole date, including rows from other areas while a filter is active.
    const targets=yearRows(selectedYear(),'interference').filter(r=>r.date===date);
    if(!targets.length)return;
    const areas=[...new Set(targets.map(r=>areaOf(r.factory)).filter(Boolean))];
    const factories=new Set(targets.map(r=>r.factory).filter(Boolean));
    const volume=targets.reduce((sum,r)=>sum+(r.amount??0),0);
    const info=`${displayDate(date)}\n廠區：${areas.join('、')||'待確認'}\n工廠：${factories.size} 個\n原始紀錄：${targets.length} 筆\n當日流量合計：${volume.toLocaleString('zh-TW')} NM³`;
    if(!confirm(`${info}\n\n將刪除此日期「全部廠區」的干擾流量紀錄（包含待確認原始資料），確定繼續？`))return;
    if(!confirm(`再次確認：永久刪除 ${displayDate(date)} 當日全部 ${targets.length} 筆干擾流量？\n此操作將同步 Firebase，且不影響原 FLARE 使用事件日數。`))return;
    try{
      localStorage.setItem(`flare_r073_deleted_day_backup_${date}_${Date.now()}`,JSON.stringify(targets));
    }catch(error){alert('本機備份失敗，已取消刪除以保護原始資料。');return;}
    const remove=new Set(targets.map(r=>r.id));
    records=records.filter(r=>!remove.has(r.id));
    activeDate=null;form()?.classList.add('hidden');batchForm()?.classList.add('hidden');
    push();showMessage(`已刪除 ${displayDate(date)} 當日 ${targets.length} 筆干擾流量，原始資料已先備份於本機，正在同步 Firebase。`);
  };
  const parseCSV=(text)=>{
    text=String(text).replace(/^\uFEFF/,'');
    const rows=[];let row=[],value='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
      else if(c===','&&!quoted){row.push(value);value='';}
      else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some(x=>x!==''))rows.push(row);row=[];value='';}
      else value+=c;
    }
    row.push(value);if(row.some(x=>x!==''))rows.push(row);return rows;
  };
  const parseImportRows=matrix=>{
    if(!Array.isArray(matrix)||matrix.length<2)throw Error('檔案必須含標題及資料列。');
    const head=matrix[0].map(x=>clean(x));
    const column=(terms)=>head.findIndex(x=>terms.some(t=>x===clean(t)));
    const d=column(['日期','date']),f=column(['工廠','factory']),p=column(['管道編號','管編','pipe','pipeid']),v=column(['干擾流量NM³','干擾流量NM3','干擾流量','流量NM3','流量']),c=column(['內容','原因','備註']),ad=column(['核備日期']),doc=column(['公文']);
    if([d,f,v,c].some(x=>x<0))throw Error('缺少「日期、工廠、干擾流量（NM³）、內容」欄位。');
    const items=[],messages=[],errors=[];
    matrix.slice(1).forEach((cells,index)=>{
      const yy=selectedYear(),date=isoDate(cells[d],yy),factory=normalizeFactory(cells[f]),pipe=p>=0?normalizePipe(cells[p]):'',amount=toAmount(cells[v]),content=String(cells[c]||'').trim();
      if(!date||Number(date.slice(0,4))!==yy||!factory||amount===null||!content){const error=`第 ${index+2} 列：日期／工廠／流量／內容不正確，已略過。`;messages.push(error);errors.push(error);return;}
      if(amount===0){messages.push(`第 ${index+2} 列：0 NM³ 不建立新紀錄，也不刪除既有紀錄。`);return;}
      if(pipe&&factoryForPipe(pipe)&&factoryForPipe(pipe)!==factory){const error=`第 ${index+2} 列：管道 ${pipe} 的已知工廠為 ${factoryForPipe(pipe)}，與 CSV 的 ${factory} 不一致，請人工修正檔案。`;errors.push(error);messages.push(error);return;}
      if(pipe&&!validPipe(pipe)){const error=`第 ${index+2} 列：管道編號格式不正確。`;errors.push(error);messages.push(error);return;}
      const rawApprovalDate=ad>=0?String(cells[ad]||'').trim():'',approvalDate=rawApprovalDate?isoDate(rawApprovalDate,yy):'',approvalDoc=doc>=0?String(cells[doc]||'').trim():'';
      if(rawApprovalDate&&!approvalDate){const error=`第 ${index+2} 列：核備日期格式不正確。`;errors.push(error);messages.push(error);return;}
      items.push({kind:'interference',date,factory,pipe,amount,content,approvalDate,approvalDoc,source:'import'});
    });
    let harmonized=items;
    try{harmonized=harmonizeAreaApprovals(items);}
    catch(error){errors.push(error.message);messages.push(error.message);}
    const uniques=[],seen=new Set();
    harmonized.forEach(row=>{const sig=signature(row);if(!seen.has(sig)){seen.add(sig);uniques.push(row);}else messages.push('檔案內有完全重複紀錄，已忽略一筆。');});
    return {items:uniques,messages,errors};
  };
  // An import is a date+factory+pipe GROUP operation; the original rows are never
  // implicitly merged away by preview, and unselected groups are untouched.
  const r074Key=r=>`${r.date}|${normalizeFactory(r.factory)}${normalizePipe(r.pipe)?'|'+normalizePipe(r.pipe):''}`;
  const normalizedText=v=>String(v??'').replace(/\r\n?/g,'\n').trim();
  const groupText=rows=>rows.map(r=>normalizedText(r.content)).filter(Boolean).join('；');
  const groupAmount=rows=>rows.every(r=>toAmount(r.amount)===null)?null:rows.reduce((sum,r)=>sum+(toAmount(r.amount)??0),0);
  const equalAmount=(a,b)=>(a===null&&b===null)||(a!==null&&b!==null&&Math.abs(a-b)<0.0000001);
  // Including stable ID and metadata detects later edits, additions and deletions.
  const stableRows=rows=>JSON.stringify((rows||[]).map(r=>Object.keys(r).sort().map(k=>[k,r[k]]))
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const groupOf=(all,key)=>all.filter(r=>r.kind==='interference'&&r074Key(r)===key);
  const compareGroups=(imports,serverRecords)=>{
    const incoming=new Map(),output=[];
    imports.forEach(row=>{
      const key=r074Key(row);
      if(!incoming.has(key))incoming.set(key,[]);
      incoming.get(key).push(row);
    });
    for(const [key,rows] of incoming){
      const existing=groupOf(serverRecords,key),sameFactory=serverRecords.filter(r=>r.kind==='interference'&&r.date===rows[0].date&&normalizeFactory(r.factory)===normalizeFactory(rows[0].factory)),legacyUnknown=sameFactory.filter(r=>!normalizePipe(r.pipe)),ambiguous=(!normalizePipe(rows[0].pipe)||legacyUnknown.length>0)&&!(sameFactory.every(r=>!normalizePipe(r.pipe))&&!normalizePipe(rows[0].pipe)&&existing.length>0),beforeAmount=groupAmount(existing),afterAmount=groupAmount(rows);
      const beforeText=groupText(existing),afterText=groupText(rows);
      const areaRecords=serverRecords.filter(r=>r.kind==='interference'&&r.date===rows[0].date&&areaOf(r.factory)===areaOf(rows[0].factory));
      const beforeApproval={approvalDate:existing.find(r=>r.approvalDate)?.approvalDate||areaRecords.find(r=>r.approvalDate)?.approvalDate||'',approvalDoc:existing.find(r=>r.approvalDoc)?.approvalDoc||areaRecords.find(r=>r.approvalDoc)?.approvalDoc||''};
      const incomingApproval=rows.find(r=>r.approvalDate||r.approvalDoc)||{};
      const afterApproval={approvalDate:incomingApproval.approvalDate||beforeApproval.approvalDate||'',approvalDoc:incomingApproval.approvalDoc||beforeApproval.approvalDoc||''};
      const approvalChanged=Boolean((incomingApproval.approvalDate&&beforeApproval.approvalDate!==incomingApproval.approvalDate)||(incomingApproval.approvalDoc&&beforeApproval.approvalDoc!==incomingApproval.approvalDoc));
      const same=existing.length&&equalAmount(beforeAmount,afterAmount)&&beforeText===afterText&&!approvalChanged;
      const status=ambiguous?'unresolved':!existing.length?'new':same?'same':existing.length>1||!normalizePipe(rows[0].pipe)?'special':'changed';
      output.push({key,date:rows[0].date,factory:rows[0].factory,area:areaOf(rows[0].factory),
        rows,existing,legacyUnknown,beforeAmount,afterAmount,beforeText,afterText,beforeApproval,afterApproval,status,
        baseline:stableRows(existing),amountChanged:!equalAmount(beforeAmount,afterAmount),contentChanged:beforeText!==afterText,approvalChanged});
    }
    return output.sort((a,b)=>b.date.localeCompare(a.date)||a.factory.localeCompare(b.factory,'zh-TW'));
  };
  const importSelection=()=>pendingImport?.diffs.filter(d=>selectedDiffs.has(d.key)&&d.status!=='same'&&d.status!=='unresolved')||[];
  const importPanel=()=>document.getElementById('r07-import-preview');
  const ocrPanel=()=>document.getElementById('r076-ocr-panel');
  const renderImportPreview=()=>{
    const host=importPanel();if(!host)return;
    if(!pendingImport){host.textContent='尚未選擇匯入檔案。';return;}
    const diffs=pendingImport.diffs;
    const count=k=>diffs.filter(d=>d.status===k).length;
    const incomingLabel=pendingImport.sourceType==='ocr'?'OCR 核對值':'CSV 匯入值';
    const labels={new:'新增',changed:'有差異',same:'相同',special:'特殊差異',unresolved:'管道待確認'};
    host.innerHTML=`<div class="r074-summary"><strong>檔案：${html(pendingImport.fileName)}</strong><p>有效 ${pendingImport.rawCount} 筆｜新增 ${count('new')} 組｜有差異 ${count('changed')} 組｜相同 ${count('same')} 組｜特殊差異 ${count('special')} 組｜管道待確認 ${count('unresolved')} 組</p><p class="r074-note">預設全部保留；只提交有勾選的「日期＋工廠＋管道」組。相同資料不重複寫入，來源檔未包含的舊資料不會刪除。</p></div>
      <div class="r07-tools"><button type="button" class="r07-btn" id="r074-select-all">全選可覆蓋項目</button><button type="button" class="r07-btn" id="r074-select-none">全部保留</button><span id="r074-selected-count">已選 ${selectedDiffs.size} 組</span></div>
      <div class="r07-scroll"><table class="r07-table r074-diff-table"><thead><tr><th>確認覆蓋</th><th>狀態</th><th>日期／工廠</th><th>比對欄位</th><th>Firebase 現有值</th><th>${incomingLabel}</th></tr></thead><tbody>${diffs.map(d=>{
        const isSpecial=d.status==='special',unresolved=d.status==='unresolved',allowed=!unresolved&&(!isSpecial||inspectedDiffs.has(d.key));
        const statusClass=d.status==='special'?'r074-special':d.status==='changed'?'r074-changed':d.status==='new'?'r074-new':'r074-same';
        const beforeAmount=d.existing.length?(d.beforeAmount===null?'待確認':String(d.beforeAmount)):'無紀錄';
        const afterAmount=String(d.afterAmount??'待確認');
        const showDetails=isSpecial||unresolved||d.rows.length>1;
        return `<tr class="${statusClass}"><td>${d.status==='same'||unresolved?'—':`<input type="checkbox" data-r074-check="${html(d.key)}" ${selectedDiffs.has(d.key)?'checked':''} ${allowed?'':'disabled title="請先展開原始明細"'} aria-label="覆蓋 ${html(d.date)} ${html(d.factory)}">`}</td><td>${labels[d.status]}</td><td>${displayDate(d.date)}<br>${html(d.area)}｜${html(d.factory)}｜管道 ${html(d.rows[0].pipe||'未指定')}${unresolved?'<br><small class="r07-warn">既有或匯入資料未指定管道：請先補正管道，不可直接覆蓋</small>':''}${showDetails?`<br><button class="r07-action" type="button" data-r074-inspect="${html(d.key)}">${inspectedDiffs.has(d.key)?'收合明細':'展開原始明細'}</button>`:''}${isSpecial&&!inspectedDiffs.has(d.key)?'<br><small class="r07-warn">須先檢視全部舊紀錄</small>':''}</td><td>${d.status==='new'?'新增':`${d.amountChanged?'流量':''}${(d.amountChanged&&d.contentChanged)||(d.approvalChanged&&(d.amountChanged||d.contentChanged))?'＋':''}${d.contentChanged?'內容':''}${d.approvalChanged?`${d.amountChanged||d.contentChanged?'＋':''}核備公文`:''}`||'相同'}</td><td>流量：<strong>${html(beforeAmount)}</strong><div class="r074-long">${html(d.beforeText||'—')}<br>核備日期：${html(d.beforeApproval?.approvalDate||'尚未填寫')}｜公文：${html(d.beforeApproval?.approvalDoc||'尚未填寫')}</div></td><td>流量：<strong>${html(afterAmount)}</strong><div class="r074-long">${html(d.afterText||'—')}<br>核備日期：${html(d.afterApproval?.approvalDate||d.beforeApproval?.approvalDate||'尚未填寫')}｜公文：${html(d.afterApproval?.approvalDoc||d.beforeApproval?.approvalDoc||'尚未填寫')}</div></td></tr>
          ${inspectedDiffs.has(d.key)?`<tr class="r074-details"><td colspan="6"><strong>Firebase 原始明細（${d.existing.length} 筆）</strong><ol>${[...d.existing,...(d.legacyUnknown||[]).filter(r=>!d.existing.includes(r))].map((r,i)=>`<li>${i+1}. ${html(r.id)}（${html(r.pipe||'未指定管道')}）｜${r.amount===null?'待確認':html(r.amount)} NM³｜${html(r.content)}</li>`).join('')||'<li>無既有紀錄</li>'}</ol><strong>${incomingLabel}原始明細（${d.rows.length} 筆）</strong><ol>${d.rows.map((r,i)=>`<li>${i+1}. 管道 ${html(r.pipe||'未指定')}｜${html(r.amount)} NM³｜${html(r.content)}</li>`).join('')}</ol>${isSpecial?'<p class="r07-warn">勾選後將以 CSV 所列全部明細取代本組舊資料；舊資料會完整備份並保留復原功能。</p>':''}</td></tr>`:''}`;
      }).join('')}</tbody></table></div>${pendingImport.messages.map(m=>`<p class="r07-warn">${html(m)}</p>`).join('')}`;
    const countHost=document.getElementById('r074-selected-count');if(countHost)countHost.textContent=`已選 ${selectedDiffs.size} 組`;
    document.getElementById('r07-confirm-import').disabled=importBusy||!importSelection().length||!!pendingImport.errors.length;
  };
  const stageExternalReview=async (items,fileName,sourceType='csv',messages=[],errors=[])=>{
    if(errors.length)throw Error('匯入資料有無效列，不進行部分寫入。');
    if(!items.length)throw Error('沒有可提交的有效紀錄。');
    if(typeof window.__flareR074Read!=='function')throw Error('Firebase 安全比對元件尚未就緒。');
    const year=selectedYear();
    if(typeof window.__flareR074WaitForIdle==='function')await window.__flareR074WaitForIdle();
    const cloud=await window.__flareR074Read();
    if(year!==selectedYear())throw Error('比對期間年度已改變，請重新確認。');
    selectedDiffs.clear();inspectedDiffs.clear();
    pendingImport={year,fileName,sourceType,rawCount:items.length,
      diffs:compareGroups(items,Array.isArray(cloud.records)?cloud.records:[]),messages,errors};
    document.getElementById('r07-import-panel').classList.remove('hidden');
    document.getElementById('r07-import-toggle').setAttribute('aria-expanded','true');
    renderImportPreview();
    importPanel()?.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  const ocrShow=(show)=>{
    const panel=ocrPanel();if(!panel)return;
    panel.classList.toggle('hidden',!show);
    const trigger=document.getElementById('r076-ocr-toggle');if(trigger)trigger.setAttribute('aria-expanded',String(show));
    if(show&&!ocrDraft){const results=document.getElementById('r076-ocr-results');if(results)results.textContent='尚未選擇截圖。';}
    if(show)panel.scrollIntoView({behavior:'smooth',block:'start'});
  };
  const renderOcrDraft=()=>{
    const target=document.getElementById('r076-ocr-results');if(!target)return;
    if(!ocrDraft){target.innerHTML='尚未辨識圖片。';return;}
    const rows=ocrDraft.rows||[];
    const sum=rows.reduce((total,r)=>total+(r.amount>0?r.amount:0),0);
    const delta=Number.isFinite(ocrDraft.referenceTotal)?Math.round((sum-ocrDraft.referenceTotal)*100)/100:null;
    const mismatch=delta!==null&&Math.abs(delta)>.05;
    target.innerHTML=`<p class="r076-ocr-alert">本功能僅辨識你提供的同版型監測表格；圖片只在本機處理，不上傳 OCR 服務。<strong>OCR 數值是累計排放量的預填值，須人工核實是否為當日干擾流量</strong>，不會自動存入 Firebase。</p>
      <p>圖片：${html(ocrDraft.fileName)}｜辨識 ${rows.length} 筆｜辨識方式：${html(ocrDraft.method)}｜0 NM³ 預設不勾選</p>
      <p>各管道正流量顯示合計：${sum.toLocaleString('zh-TW')} NM³｜管編合計：${ocrDraft.referenceTotal===null?'未能辨識，請核對':ocrDraft.referenceTotal.toLocaleString('zh-TW')+' NM³'}${delta!==null?`｜差異：${delta.toFixed(2)} NM³（請人工確認）`:''}</p>${mismatch?'<p class="r07-warn">管道數值合計與管編合計不一致，請逐筆核對，不可直接視為當日流量。</p>':''}
      <form id="r076-ocr-review"><div class="r07-scroll"><table class="r07-table"><thead><tr><th>選取</th><th>監測日期</th><th>工廠</th><th>管道編號</th><th>管道流量（NM³）</th><th>內容</th><th>核備日期</th><th>公文</th><th>提示</th></tr></thead><tbody>${rows.map((r,i)=>`<tr data-r076-ocr-row="${i}"><td><input type="checkbox" name="include" ${r.amount>0&&!r.review?'checked':''} aria-label="選取第${i+1}筆"></td><td><input type="date" name="date" value="${html(r.date||'')}"></td><td><select name="factory">${factoryOptions(r.factory)}</select></td><td><input name="pipe" maxlength="24" list="r076-pipe-list" value="${html(r.pipe||'')}" placeholder="請確認管道"></td><td><input name="amount" type="number" step="any" min="0" value="${html(r.amount)}"></td><td><textarea name="content" rows="2" maxlength="6000">${html(r.content||'熱擾動')}</textarea></td><td><input type="date" name="approvalDate" aria-label="核備日期（選填）"></td><td><input type="text" name="approvalDoc" maxlength="120" aria-label="公文（選填）" placeholder="公文文號"></td><td>${r.amount===0?'0 NM³／預設不匯入':r.review?'<span class="r07-warn">辨識信心較低，請核對</span>':'請核對'}</td></tr>`).join('')}</tbody></table></div>
      <label class="r076-confirm"><input type="checkbox" name="dailyConfirmed" required> 我已對照監測原圖，確認所選資料代表「當日干擾流量」而非未處理的累計讀值。</label>
      <div class="r07-tools"><button type="submit" class="r07-btn primary">核對完成，進入 Firebase 差異比對（尚不寫入）</button><button type="button" class="r07-btn" id="r076-ocr-clear">取消 OCR</button></div></form>`;
  };
  const onOcrImage=async blob=>{
    if(!blob||ocrBusy)return;
    if(!/^image\/(?:png|jpeg|webp)$/.test(blob.type))return alert('只接受 PNG、JPG 或 WebP 圖片。');
    if(blob.size>12*1024*1024)return alert('單張圖片上限 12 MB。');
    if(!window.FlareOcrLite?.recognize)return alert('本機辨識元件未載入，請重新整理網頁。');
    if(!leaveInline())return;
    ocrShow(true);ocrBusy=true;ocrDraft=null;
    document.getElementById('r076-ocr-results').textContent='正在本機辨識日期、管道及數值…';
    try{
      const result=await window.FlareOcrLite.recognize(blob);
      if(!result.rows.length)throw Error('無法在圖片中辨識此版型監測表格。請確認圖片包含完整欄位，或改以 CSV／人工輸入。');
      ocrDraft={...result,fileName:blob.name||'貼上截圖.png',rows:result.rows.map(r=>({
        ...r,factory:factoryForPipe(r.pipe),content:'熱擾動'
      }))};
      renderOcrDraft();
    }catch(error){ocrDraft=null;document.getElementById('r076-ocr-results').textContent=`辨識未完成：${error.message}`;}
    finally{ocrBusy=false;}
  };
  const confirmOcrReview=async event=>{
    event.preventDefault();if(!ocrDraft||!validateMutation())return;
    const form=event.currentTarget;
    if(!form.querySelector('[name="dailyConfirmed"]')?.checked)return alert('請先確認所選數值確實是當日干擾流量。');
    const items=[],currentYear=selectedYear();
    for(const [i,row] of [...form.querySelectorAll('[data-r076-ocr-row]')].entries()){
      if(!row.querySelector('[name="include"]')?.checked)continue;
      const date=isoDate(row.querySelector('[name="date"]')?.value,currentYear),rawApprovalDate=String(row.querySelector('[name="approvalDate"]')?.value||'').trim(),approvalDate=isoDate(rawApprovalDate,currentYear),approvalDoc=String(row.querySelector('[name="approvalDoc"]')?.value||'').trim(),factory=normalizeFactory(row.querySelector('[name="factory"]')?.value),pipe=normalizePipe(row.querySelector('[name="pipe"]')?.value),amount=toAmount(row.querySelector('[name="amount"]')?.value),content=String(row.querySelector('[name="content"]')?.value||'').trim();
      if(!date||Number(date.slice(0,4))!==currentYear) return alert(`第 ${i+1} 筆：日期須屬於目前選取年度。`);
      if(rawApprovalDate&&!approvalDate)return alert(`第 ${i+1} 筆：核備日期格式不正確。`);
      if(!factory||!validPipe(pipe)||amount===null||amount===0||!content)return alert(`第 ${i+1} 筆：請確認工廠、管道、正流量及內容；核備日期、公文可留空，0 NM³ 不建立紀錄。`);
      if(factoryForPipe(pipe)&&factoryForPipe(pipe)!==factory&&!confirm(`第 ${i+1} 筆：管道 ${pipe} 在已知對應中屬於 ${factoryForPipe(pipe)}，目前選擇 ${factory}。是否確定以手動核對結果繼續？`))return;
      items.push({kind:'interference',date,factory,pipe,amount,content,approvalDate,approvalDoc,source:'ocr'});
    }
    if(!items.length)return alert('沒有選取正流量紀錄，未寫入任何資料。');
    let mergedItems;
    try{mergedItems=harmonizeAreaApprovals(items);}catch(error){return alert(error.message);}
    document.getElementById('r076-ocr-results').insertAdjacentHTML('beforeend','<p class="r076-ocr-loading">正在讀取 Firebase 最新資料…</p>');
    try{
      await stageExternalReview(mergedItems,ocrDraft.fileName,'ocr',['OCR 資料已人工確認；來源截圖只在本機使用，不保存到 Firebase。']);
      ocrShow(false);ocrDraft=null;
    }catch(err){const msg=document.querySelector('.r076-ocr-loading');if(msg)msg.textContent=`雲端差異比對失敗：${err.message}`;}
  };
  const onFile=async input=>{
    pendingImport=null;selectedDiffs.clear();inspectedDiffs.clear();
    const file=input.files?.[0];if(!file)return;
    const confirmBtn=document.getElementById('r07-confirm-import');confirmBtn.disabled=true;
    if(!validateMutation())return;
    const currentYear=selectedYear();importPanel().textContent='正在讀取 CSV，並從 Firebase 取得最新資料進行差異比對…';
    try{
      let matrix;
      if(/\.csv$/i.test(file.name))matrix=parseCSV(await file.text());
      else if(/\.(xlsx|xls)$/i.test(file.name)){
        if(!window.XLSX)throw Error('Excel 解析元件尚未載入，請檢查網路。');
        const book=window.XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
        matrix=window.XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:''});
      }else throw Error('僅支援 Excel（.xlsx/.xls）或 CSV。');
      const parsed=parseImportRows(matrix);
      if(parsed.errors.length)throw Error(`有 ${parsed.errors.length} 列無效：${parsed.errors.slice(0,10).join('；')}。請修正後重新匯入，避免部分資料寫入。`);
      if(!parsed.items.length)throw Error('未找到有效資料列。');
      if(currentYear!==selectedYear())throw Error('匯入時年度已改變，請重新選擇檔案。');
      await stageExternalReview(parsed.items,file.name,'csv',parsed.messages,parsed.errors);
    }catch(err){pendingImport=null;importPanel().textContent=`匯入比對失敗：${err.message}`;confirmBtn.disabled=true;}
  };
  const commitDiffs=(r07,approved,batchId,filename,year,sourceType='csv')=>{
    const base=Array.isArray(r07.records)?r07.records:[];
    let next=[...base];
    const entries=[];
    for(const diff of approved){
      const before=groupOf(base,diff.key);
      // Fail the ENTIRE import if any selected group changed since preview.
      if(stableRows(before)!==diff.baseline)throw Error(`雲端資料已變更：${diff.date} ${diff.factory} ${diff.rows[0]?.pipe||''}。請重新取得差異預覽，未覆蓋任何資料。`);
      if(diff.rows[0]?.pipe && base.some(r=>r.kind==='interference'&&r.date===diff.date&&normalizeFactory(r.factory)===diff.factory&&!normalizePipe(r.pipe)))throw Error(`雲端新增了未指定管道的歷史資料：${diff.date} ${diff.factory}，請先人工補正管道再比對。`);
      const areaRecords=base.filter(r=>r.kind==='interference'&&r.date===diff.date&&areaOf(r.factory)===diff.area);
      const inherited={approvalDate:before.find(r=>r.approvalDate)?.approvalDate||areaRecords.find(r=>r.approvalDate)?.approvalDate||'',approvalDoc:before.find(r=>r.approvalDoc)?.approvalDoc||areaRecords.find(r=>r.approvalDoc)?.approvalDoc||''};
      // Missing / blank approval fields in an import preserve existing area metadata.
      const after=diff.rows.map(row=>normalizeRecord({...row,approvalDate:row.approvalDate||inherited.approvalDate,approvalDoc:row.approvalDoc||inherited.approvalDoc,id:id(),year,createdAt:stamp(),source:sourceType==='ocr'?'ocr':sourceType==='manual'?'manual':'import'}));
      next=next.filter(r=>r074Key(r)!==diff.key||r.kind!=='interference');
      next.push(...after);
      entries.push({key:diff.key,date:diff.date,factory:diff.factory,action:before.length?'replace':'new',before,after});
    }
    const audit={id:batchId,year,filename,sourceType,createdAt:stamp(),status:'committed',entries,
      newGroups:entries.filter(e=>e.action==='new').length,replacedGroups:entries.filter(e=>e.action==='replace').length,
      oldRecordCount:entries.reduce((n,e)=>n+e.before.length,0),newRecordCount:entries.reduce((n,e)=>n+e.after.length,0)};
    // Firestore document limit is 1MiB; fail before writes rather than risk an
    // unbacked replacement. Plenty of headroom is reserved for document metadata.
    if(new TextEncoder().encode(JSON.stringify(audit)).length>850000)throw Error('此批匯入備份超過單一文件安全容量，請分批匯入。沒有修改雲端。');
    return {nextR07:{...r07,records:next},historyDoc:audit,result:{...audit,entries:undefined}};
  };
  const confirmImport=async()=>{
    if(importBusy||!validateMutation()||!pendingImport)return;
    const chosen=importSelection();if(!chosen.length)return;
    const year=pendingImport.year;
    if(year!==selectedYear()){alert('年度已變更，請重新匯入比對。');return;}
    if(chosen.some(d=>d.status==='special'&&!inspectedDiffs.has(d.key))){alert('特殊差異須先展開舊紀錄明細。');return;}
    const added=chosen.filter(d=>d.status==='new').length;
    const replaced=chosen.length-added;
    if(!confirm(`年度 ${year}\n已選擇新增 ${added} 組、覆蓋 ${replaced} 組。\n其餘資料維持原狀。\n確定先備份原始明細，再使用 Firebase 交易提交？`))return;
    if(typeof window.__flareR074Atomic!=='function')return alert('Firebase 交易功能尚未就緒。');
    const snapshot=pendingImport;
    const filename=snapshot.fileName;
    const batchId=id();
    importBusy=true;renderImportPreview();showMessage('正在以 Firebase 交易檢查最新資料並建立覆蓋備份，尚未確認成功…');
    try{
      const result=await window.__flareR074Atomic(batchId,r07=>commitDiffs(r07,chosen,batchId,filename,year,snapshot.sourceType||'csv'));
      pendingImport=null;selectedDiffs.clear();inspectedDiffs.clear();
      importPanel().textContent=`已確認雲端交易提交成功：新增 ${result.newGroups} 組、覆蓋 ${result.replacedGroups} 組。匯入批次 ${batchId} 已備份，可由「匯入歷史／復原」查詢。`;
      document.getElementById('r07-file').value='';
      showMessage(`Firebase 已完成：新增 ${result.newGroups} 組、覆蓋 ${result.replacedGroups} 組。`);
      // The realtime snapshot will authoritatively refresh records and counters.
      if(historyVisible)await showImportHistory();
    }catch(err){
      showMessage(`匯入未完成：${err.message}。所有勾選資料均未標示成功；如有疑問請先查詢匯入歷史。`);
      alert(`未能完成 CSV 匯入：${err.message}\n請檢查網路及雲端資料，再重新比對。`);
    }finally{importBusy=false;if(pendingImport)renderImportPreview();else document.getElementById('r07-confirm-import').disabled=true;}
  };
  const showImportHistory=async()=>{
    historyVisible=true;
    const host=document.getElementById('r074-history');if(!host)return;
    host.classList.remove('hidden');host.textContent='正在從 Firebase 讀取匯入歷史…';
    try{
      if(typeof window.__flareR074ListHistory!=='function')throw Error('Firebase 匯入歷史查詢功能尚未就緒。');
      const y=selectedYear();historyRows=await window.__flareR074ListHistory(y);
      if(y!==selectedYear())return showImportHistory();
      host.innerHTML=`<h3>${y} 年匯入歷史及復原</h3><p>備份保存在 Firebase；復原前會再次確認目前資料是否仍與匯入後相同，若後續有修改則整批停止復原。</p><div class="r07-scroll"><table class="r07-table"><thead><tr><th>匯入時間</th><th>檔案</th><th>新增／覆蓋</th><th>狀態</th><th>操作</th></tr></thead><tbody>${historyRows.map(h=>`<tr><td>${html(h.createdAt||'')}</td><td>${html(h.sourceType==='ocr'?'OCR 截圖':h.sourceType==='manual-batch'?'人工批次':'CSV／Excel')}｜${html(h.filename||'')}</td><td>${Number(h.newGroups)||0}／${Number(h.replacedGroups)||0}</td><td>${h.status==='restored'?'已復原':'已提交'}</td><td><button type="button" class="r07-action" data-r074-history-detail="${html(h.id)}">查看備份</button> ${h.status==='restored'?'':`<button type="button" class="r07-action r07-danger" data-r074-restore="${html(h.id)}">復原此批</button>`}</td></tr>`).join('')||'<tr><td colspan="5">本年度尚無匯入歷史</td></tr>'}</tbody></table></div><div id="r074-history-details"></div>`;
    }catch(err){host.textContent=`匯入歷史讀取失敗：${err.message}`;}
  };
  const renderHistoryDetails=auditId=>{
    const audit=historyRows.find(h=>h.id===auditId),host=document.getElementById('r074-history-details');if(!audit||!host)return;
    host.innerHTML=`<h3>備份批次 ${html(audit.id)}</h3><div class="r07-scroll"><table class="r07-table"><thead><tr><th>日期／工廠</th><th>覆蓋前原始紀錄</th><th>匯入後原始紀錄</th></tr></thead><tbody>${(audit.entries||[]).map(e=>`<tr><td>${html(e.date)}<br>${html(e.factory)}</td><td>${(e.before||[]).map(r=>`${html(r.amount)} NM³｜${html(r.content)}<br>`).join('')||'（無）'}</td><td>${(e.after||[]).map(r=>`${html(r.amount)} NM³｜${html(r.content)}<br>`).join('')||'（無）'}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const restoreImport=async auditId=>{
    if(importBusy||!validateMutation())return;
    const audit=historyRows.find(h=>h.id===auditId);if(!audit||audit.status==='restored')return;
    if(Number(audit.year)!==selectedYear()){alert('請切換至匯入批次所屬年度後再操作。');return;}
    if(!confirm(`準備復原匯入批次：${audit.filename}\n影響 ${(audit.entries||[]).length} 組日期＋工廠資料。\n復原前將比對目前雲端是否仍與匯入後一致；任何衝突都會取消整批復原。確定繼續？`))return;
    if(!confirm('第二次確認：復原將移除本批新增／覆蓋後的資料，並恢復覆蓋前完整原始紀錄。確定送出 Firebase 交易？'))return;
    importBusy=true;showMessage('正在進行雲端復原交易與衝突檢查…');
    try{
      await window.__flareR074Atomic(auditId,(r07,stored)=>{
        if(stored.status!=='committed')throw Error('本批資料已復原或狀態不允許復原。');
        const base=Array.isArray(r07.records)?r07.records:[];
        let next=[...base];
        for(const entry of stored.entries||[]){
          if(stableRows(groupOf(base,entry.key))!==stableRows(entry.after))
            throw Error(`復原衝突：${entry.date} ${entry.factory} 已被後續修改、刪除或新增，已停止整批復原。`);
          next=next.filter(r=>r.kind!=='interference'||r074Key(r)!==entry.key);
          next.push(...entry.before);
        }
        return {nextR07:{...r07,records:next},historyDoc:{...stored,status:'restored',restoredAt:stamp()},result:{count:(stored.entries||[]).length}};
      },true);
      showMessage('Firebase 復原交易已完成；受影響資料已還原，其他資料保留。');
      await showImportHistory();
    }catch(err){showMessage(`復原未完成：${err.message}`);alert(`復原未完成：${err.message}`);}
    finally{importBusy=false;}
  };
  const downloadTemplate=()=>{
    const lines=[['日期','工廠','管道編號','干擾流量 (NM³)','內容','核備日期','公文']];
    const blob=new Blob(['\uFEFF'+lines.map(x=>x.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`干擾流量匯入範本_${selectedYear()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  const init=()=>{
    if(initialized)return;initialized=true;
    // R0.7.1: initialize one workspace for both manager views so navigation is in-place;
    // the report DOM and its bound events stay mounted and Firestore never reconnects.
    const kind='event';
    const shell=document.querySelector('.app-shell'),header=shell?.firstElementChild;
    if(!shell||!header)return;
    const el=document.createElement('section');el.id='r07-workspace';el.dataset.kind=kind;el.className='no-print';
    el.innerHTML=`<div class="r07-head"><div><h2>${kind==='event'?'① FLARE 使用事件及原因':'② 干擾流量之使用事件日管理'}</h2><p><span data-r07-year></span> 年度｜<span data-r07-count></span></p></div><div class="r07-tools"><a href="./index.html" class="r07-btn">← 返回統計報表</a><button type="button" id="r07-new" class="r07-btn primary">＋ 新增紀錄</button><button type="button" id="r080-catalog-open" class="r07-btn">工廠／管道設定</button><button type="button" id="r076-ocr-toggle" class="r07-btn" aria-expanded="false">OCR 辨識匯入</button><button type="button" id="r07-import-toggle" class="r07-btn" aria-controls="r07-import-panel" aria-expanded="false">匯入 CSV</button><button type="button" id="r07-csv" class="r07-btn">匯出 CSV</button><button type="button" id="r07-print" class="r07-btn">列印</button></div></div>
      <div class="r07-review" id="r07-review-warning"></div>
      <div class="r07-filter"><label>廠區篩選 <select id="r07-area-filter"><option value="">全部廠區</option>${AREAS.map(a=>`<option value="${a}">${a}</option>`).join('')}</select></label><span>同日同工廠、同管道自動彙總顯示；原始紀錄仍可逐筆修改。</span></div>
      <div class="r07-message" id="r07-message" aria-live="polite"></div><datalist id="r076-pipe-list">${Object.entries(pipeCatalog).map(([pipe,factory])=>`<option value="${html(pipe)}" label="${html(factory)}"></option>`).join('')}</datalist>
      <section id="r076-ocr-panel" class="r07-editor hidden"><h3>OCR 辨識匯入（監測系統表格截圖）</h3><p>選擇圖片或在此區域按 Ctrl+V 貼上截圖。OCR 只在瀏覽器本機辨識，須人工確認後再進入差異比對。</p><div class="r07-tools"><input type="file" id="r076-ocr-file" accept="image/png,image/jpeg,image/webp"><button type="button" class="r07-btn" id="r076-ocr-cancel">關閉 OCR</button></div><div id="r076-ocr-results" aria-live="polite">尚未選擇截圖。</div></section>
      <form id="r07-editor" class="r07-editor hidden"><div class="r07-form-title" data-r07-form-title>新增紀錄</div><div class="r07-grid"><label>日期（必填）<input name="r07-date" type="date" required></label><label class="r07-factory-field">工廠（必選，廠區自動帶入）<select name="r07-factory"><option value="">請選擇…</option>${AREAS.map(a=>`<optgroup label="${a}">${AREA_FACTORIES[a].map(f=>`<option value="${f}">${f}</option>`).join('')}</optgroup>`).join('')}</select></label><label class="r07-pipe-field">管道編號<input name="r07-pipe" list="r076-pipe-list" maxlength="24" placeholder="例如 AL01"></label><label class="r07-amount-field">干擾流量 (NM³)<input name="r07-amount" type="number" step="any" min="0" placeholder="0 或正數"></label><label class="r07-approval-field">核備日期（選填）<input name="r07-approval-date" type="date"></label><label class="r07-approval-field">公文（選填）<input name="r07-approval-doc" type="text" maxlength="120" placeholder="請輸入公文文號"></label><label class="r07-wide">內容（必填）<textarea name="r07-content" rows="3" required maxlength="6000">熱擾動</textarea></label></div><div class="r07-tools"><button type="submit" class="r07-btn primary">儲存紀錄</button><button type="button" id="r07-cancel" class="r07-btn">取消</button></div></form>
      <form id="r07-batch-editor" class="r07-editor hidden"><div class="r07-form-title">干擾流量廠區批次輸入</div><div class="r080-batch-choices"><label>日期（必填）<input name="r07-batch-date" type="date" required></label><label>廠區（必選）<select name="r080-area" required><option value="">請選擇廠區…</option>${AREAS.map(a=>`<option value="${html(a)}">${html(a)}</option>`).join('')}</select></label></div><p>自動列出此廠區所有工廠與已設定管道。空白與 0 不新增，也不刪除既有資料；若已有單筆資料，儲存時自動取代該筆；多筆原始紀錄或雲端版本衝突會停止提交。</p><div id="r080-batch-grid"></div><div class="r07-tools"><span data-r080-batch-count></span><button type="submit" class="r07-btn primary">儲存當日紀錄</button><button type="button" id="r07-batch-cancel" class="r07-btn">取消</button></div></form>
      <div id="r078-approval-modal" class="r078-modal hidden" aria-live="polite"></div><div id="r080-exclusion-modal" class="r078-modal hidden" aria-live="polite"></div><div id="r080-catalog-modal" class="r078-modal hidden" aria-live="polite"></div><div id="r07-results"></div>
      <section id="r07-import-panel" class="r07-import hidden"><h3>Excel／CSV 干擾流量匯入與差異比對</h3><p>使用標準欄位「日期、工廠、管道編號、干擾流量 (NM³)、內容」。上傳後會重新讀取 Firebase 雲端資料，比對「日期＋工廠＋管道編號」的流量和內容；先逐筆勾選，再進行交易提交，沒有選取的資料不變。</p><div class="r07-tools"><button type="button" class="r07-btn" id="r07-template">下載 CSV 範本</button><input type="file" id="r07-file" accept=".xlsx,.xls,.csv"><button type="button" id="r07-confirm-import" class="r07-btn primary" disabled>確認已選取差異並儲存雲端</button><button type="button" id="r074-history-toggle" class="r07-btn">匯入歷史／復原</button></div><div id="r07-import-preview" aria-live="polite"></div><section id="r074-history" class="r074-history hidden"></section></section>`;
    header.insertAdjacentElement('afterend',el);
    el.querySelector('.r07-head a[href="./index.html"]')?.setAttribute('data-r07-return','1');
    document.getElementById('r07-new').addEventListener('click',()=>el.dataset.kind==='interference'?showBatchForm():showForm());
    document.getElementById('r080-catalog-open').addEventListener('click',showPipeCatalog);
    document.getElementById('r07-editor').addEventListener('submit',saveForm);
    document.getElementById('r07-cancel').addEventListener('click',()=>{form().classList.add('hidden');activeDate=null;render();});
    document.getElementById('r07-batch-editor').addEventListener('submit',submitR080Batch);
    document.querySelector('#r07-batch-editor [name="r080-area"]').addEventListener('change',showR080BatchGrid);
    document.querySelector('#r07-batch-editor [name="r07-batch-date"]').addEventListener('change',showR080BatchGrid);
    document.getElementById('r07-batch-cancel').addEventListener('click',()=>batchForm().classList.add('hidden'));
    document.getElementById('r076-ocr-toggle').addEventListener('click',()=>{if(!leaveInline())return;ocrShow(ocrPanel().classList.contains('hidden'));});
    document.getElementById('r076-ocr-file').addEventListener('change',event=>{if(event.target.files?.[0])onOcrImage(event.target.files[0]);event.target.value='';});
    document.getElementById('r076-ocr-cancel').addEventListener('click',()=>{ocrDraft=null;ocrShow(false);});
    document.getElementById('r076-ocr-panel').addEventListener('submit',event=>{if(event.target.id==='r076-ocr-review')confirmOcrReview(event);});
    document.getElementById('r076-ocr-panel').addEventListener('click',event=>{if(event.target.id==='r076-ocr-clear'){ocrDraft=null;ocrShow(false);}});
    document.addEventListener('paste',event=>{
      if(ocrPanel()?.classList.contains('hidden')||document.getElementById('r07-workspace')?.dataset.kind!=='interference')return;
      // Do not intercept normal text pasting inside editable fields.
      if(event.target.closest?.('input,textarea,[contenteditable]'))return;
      const image=[...(event.clipboardData?.items||[])].find(item=>item.kind==='file'&&item.type.startsWith('image/'));
      if(!image)return;
      event.preventDefault();const blob=image.getAsFile();if(blob)onOcrImage(blob);
    });
    document.getElementById('r07-print').addEventListener('click',()=>window.print());
    document.getElementById('r07-csv').addEventListener('click',()=>exportCSV(el.dataset.kind));
    document.getElementById('r07-import-toggle').addEventListener('click',()=>{
      if(!leaveInline())return;
      const panel=document.getElementById('r07-import-panel');
      panel.classList.toggle('hidden');
      document.getElementById('r07-import-toggle').setAttribute('aria-expanded',String(!panel.classList.contains('hidden')));
      if(!panel.classList.contains('hidden'))panel.scrollIntoView({behavior:'smooth',block:'start'});
    });
    el.addEventListener('submit',event=>{if(event.target?.id==='r075-inline-form')saveInline(event);});
    el.addEventListener('click',event=>{
      if(event.target.closest('[data-r075-cancel]')){cancelInline();return;}
      if(event.target.closest('[data-r080-close]')){document.getElementById('r080-exclusion-modal')?.classList.add('hidden');r080Preview=null;return;}
      if(event.target.closest('[data-r080-execute]')){executeExclusion();return;}
      if(event.target.closest('[data-r080-catalog-close]')){document.getElementById('r080-catalog-modal')?.classList.add('hidden');return;}
      const addFactory=event.target.closest('[data-r080-add-factory]');if(addFactory){modifyFactory(addFactory.dataset.r080AddFactory);return;}
      const renameFactory=event.target.closest('[data-r080-rename-factory]');if(renameFactory){modifyFactory(customFactories[renameFactory.dataset.r080RenameFactory],renameFactory.dataset.r080RenameFactory);return;}
      const addCatalog=event.target.closest('[data-r080-add]');if(addCatalog){modifyCatalog(addCatalog.dataset.r080Add);return;}
      const renameCatalog=event.target.closest('[data-r080-rename]');if(renameCatalog){modifyCatalog(renameCatalog.dataset.r080Factory,renameCatalog.dataset.r080Rename);return;}
      const confirmExclusion=event.target.closest('[data-r080-exclusion]');if(confirmExclusion){openExclusionEditor(confirmExclusion.dataset.r080Exclusion);return;}
      const modalSave=event.target.closest('[data-r078-save]');if(modalSave){saveApprovalEditor();return;}const modalClose=event.target.closest('[data-r078-close]');if(modalClose){approvalModal()?.classList.add('hidden');return;}const btn=event.target.closest('[data-r07-action],[data-r07-date-details],[data-r07-delete-date],[data-r078-edit-approvals]');if(!btn)return;
      if(btn.hasAttribute('data-r078-edit-approvals')){openApprovalEditor(btn.dataset.r078EditApprovals);return;}
      if(btn.hasAttribute('data-r07-date-details')){toggleDateDetails(btn.dataset.r07DateDetails);return;}
      if(btn.hasAttribute('data-r07-delete-date')){deleteDay(btn.dataset.r07DeleteDate);return;}
      const row=records.find(r=>r.id===btn.dataset.r07Id);
      if(btn.dataset.r07Action==='edit'&&row){if(row.kind==='interference')startInlineEdit(row);else showForm(row);}
      if(btn.dataset.r07Action==='delete'&&row)deleteRow(row.id);
    });
    el.addEventListener('change',event=>{
      if(event.target.matches('[data-r080-exclude]'))updateR080Impact();
      if(event.target.matches('[name="r075-factory"]')){const label=inlineForm()?.querySelector('[data-r075-area]');if(label)label.textContent=areaOf(event.target.value)||'請選擇工廠';}
    });
    el.querySelector('#r07-area-filter').addEventListener('change',e=>{if(!leaveInline()){e.target.value=activeArea;return;}activeArea=e.target.value;render();});
    el.querySelector('#r07-file').addEventListener('change',e=>onFile(e.target));
    el.querySelector('#r07-confirm-import').addEventListener('click',confirmImport);
    el.querySelector('#r07-template').addEventListener('click',downloadTemplate);
    el.querySelector('#r074-history-toggle').addEventListener('click',()=>{
      if(historyVisible){historyVisible=false;document.getElementById('r074-history').classList.add('hidden');}
      else showImportHistory();
    });
    el.querySelector('#r07-import-preview').addEventListener('click',event=>{
      const inspect=event.target.closest('[data-r074-inspect]');
      if(inspect){const key=inspect.dataset.r074Inspect;if(inspectedDiffs.has(key)){inspectedDiffs.delete(key);selectedDiffs.delete(key);}else inspectedDiffs.add(key);renderImportPreview();return;}
      if(event.target.closest('#r074-select-all')){
        selectedDiffs=new Set((pendingImport?.diffs||[]).filter(d=>d.status!=='same'&&d.status!=='unresolved'&&(d.status!=='special'||inspectedDiffs.has(d.key))).map(d=>d.key));
        renderImportPreview();return;
      }
      if(event.target.closest('#r074-select-none')){selectedDiffs.clear();renderImportPreview();}
    });
    el.querySelector('#r07-import-preview').addEventListener('change',event=>{
      const input=event.target.closest('[data-r074-check]');if(!input)return;
      if(input.checked)selectedDiffs.add(input.dataset.r074Check);else selectedDiffs.delete(input.dataset.r074Check);
      renderImportPreview();
    });
    el.querySelector('#r074-history').addEventListener('click',event=>{
      const detail=event.target.closest('[data-r074-history-detail]');
      if(detail){renderHistoryDetails(detail.dataset.r074HistoryDetail);return;}
      const restore=event.target.closest('[data-r074-restore]');
      if(restore)restoreImport(restore.dataset.r074Restore);
    });

    const activateRoute=()=>{
      const query=new URLSearchParams(location.search);
      const view=query.get('view');
      const isEvent=view==='r07-event';
      const isInterference=view==='r07-interference';
      const isManager=isEvent||isInterference;
      document.documentElement.classList.toggle('flare-r07-view',isManager);
      if(isManager){
        const currentKind=isEvent?'event':'interference';
        el.dataset.kind=currentKind;
        el.querySelector('.r07-head h2').textContent=isEvent?'① FLARE 使用事件及原因':'② 干擾流量之使用事件日管理';
        el.querySelector('.r07-filter').classList.toggle('hidden',!isInterference);
        el.querySelector('#r07-import-toggle').classList.toggle('hidden',!isInterference);
        el.querySelector('#r076-ocr-toggle').classList.toggle('hidden',!isInterference);
        el.querySelector('#r080-catalog-open').classList.toggle('hidden',!isInterference);
        ocrShow(false);ocrDraft=null;
        pendingImport=null;selectedDiffs.clear();inspectedDiffs.clear();historyVisible=false;
        el.querySelector('#r074-history').classList.add('hidden');
        el.querySelector('#r07-import-panel').classList.add('hidden');
        el.querySelector('#r07-import-toggle').setAttribute('aria-expanded','false');
        activeDate=null;inlineEdit=null;
        activeArea=isInterference&&AREAS.includes(query.get('area'))?query.get('area'):'';
        el.querySelector('#r07-area-filter').value=activeArea;
        el.querySelector('#r07-editor').classList.add('hidden');
        el.querySelector('#r07-batch-editor').classList.add('hidden');
        render();
      }
      // Required on entry, return and browser back/forward (including iPad Safari).
      window.scrollTo(0,0);
    };
    const goTo=(view,area='')=>{
      const url=new URL('./index.html',location.href);
      url.searchParams.set('year',String(selectedYear()));
      if(view){url.searchParams.set('view',view);if(area)url.searchParams.set('area',area);}
      if(url.href!==location.href)window.history.pushState({flareView:view||'report'},'',url);
      activateRoute();
    };
    document.addEventListener('click',event=>{
      const link=event.target.closest?.('a#flare-r07-event-link,a#flare-r07-interference-link,a.r07-summary-link,a[data-r07-return]');
      if(!link)return;
      // Only intercept same-site routes; EHS home and unrelated links remain untouched.
      const url=new URL(link.href,location.href);
      const directory=new URL('./',location.href).pathname;
      if(url.origin!==location.origin||![directory,directory+'index.html'].includes(url.pathname))return;
      event.preventDefault();
      if(!leaveInline())return;
      if(link.hasAttribute('data-r07-return'))goTo('');
      else {
        const target=url.searchParams.get('view');
        if(target==='r07-event'||target==='r07-interference')goTo(target,url.searchParams.get('area')||'');
      }
    });
    window.addEventListener('popstate',()=>{const previous=inlineEdit?.url;if(!leaveInline()){history.pushState({flareView:'r07-interference'},'',previous||location.href);return;}activateRoute();});
    activateRoute();
  };
  window.FlareR07={getState,applyCloud,onCloudReady,init,clearAll,addLinkedEvent,syncLinkedChanges,countAreaDays,updateAreaCounters,normalizeFactory,areaOf,isoDate,parseCSV,parseImportRows,getRecords:()=>records.map(x=>({...x})),getPipeCatalog:()=>({...pipeCatalog}),getCustomFactories:()=>({...customFactories}),getAreaMeta:()=>({...areaMeta}),render,migration:()=>({marks:{...marks},count:records.length})};
  const style=document.createElement('style');style.textContent=`
    #r07-workspace .r080-date-summary{font-size:11px;color:#64748b;white-space:normal;max-width:340px;text-align:right}
    #r07-workspace .r080-status{font-size:12px;color:#075985;margin-top:4px;font-weight:700}
    #r07-workspace .r080-batch-choices{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}
    #r07-workspace .r080-batch-choices label{display:flex;flex-direction:column;gap:7px;font-weight:800}
    #r07-workspace .r080-entry-table input{min-width:120px;width:100%;border:1px solid #bfcce0;border-radius:6px;padding:8px}
    #r07-workspace .r080-entry-table th{white-space:nowrap}
    #r07-workspace .r080-impact-preview{background:#edf5ff;border:1px solid #bdd4fc;border-radius:7px;padding:10px;font-size:12px;font-weight:700;color:#1e40af;margin:12px 0}
    #r07-workspace .r080-note{font-size:12px;color:#64748b;padding:8px 0}
    #r07-workspace .r080-preview-area{padding:11px;margin:10px 0;border:1px solid #d9e2ed;border-radius:8px}
    #r07-workspace .r080-preview-area h4{color:#174fb2;font-weight:800;margin-bottom:8px}
    #r07-workspace .r080-catalog-area{border:1px solid #d9e2ed;border-radius:8px;padding:10px;margin-top:10px}
    #r07-workspace .r080-catalog-factory{display:grid;grid-template-columns:minmax(130px,1fr) 2fr;gap:10px;border-top:1px solid #e5e7eb;padding:10px 0}
    @media(max-width:650px){#r07-workspace .r080-batch-choices,#r07-workspace .r080-catalog-factory{grid-template-columns:1fr}}
    .flare-r07-top-btn{display:inline-flex;align-items:center;justify-content:center;padding:8px 11px;border:1px solid #c9d8ef;border-radius:8px;background:#fff;color:#164bb0;font-size:12px;font-weight:800;white-space:nowrap;text-decoration:none}
    .flare-r07-top-btn:hover{background:#edf4ff}
    /* R0.7.1: .flare-report-view's late !important display:block used to revive the report.
       Explicit dual-class selector has greater specificity. Summary is rebuilt as
       .flare-summary-shell by layout-redesign.js and therefore needs its own selector. */
    html.flare-r07-view.flare-report-view .main-layout,
    html.flare-r07-view .app-shell > .flare-summary-shell,
    html.flare-r07-view .app-shell > .bg-white:not(#r07-workspace),
    html.flare-r07-view #top-import-panel{display:none!important}
    #r07-workspace{display:none!important}
    html.flare-r07-view #r07-workspace{display:block!important}
    #r07-workspace{max-width:1220px;margin:12px auto 30px;background:#fff;border:1px solid #d7dfeb;border-radius:12px;box-shadow:0 8px 20px rgba(15,47,95,.06);padding:24px;color:#253248;font-size:13px}
    #r07-workspace .hidden{display:none!important}
    #r07-workspace .r07-head,#r07-workspace .r07-group-heading{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;border-bottom:1px solid #e2e8f0;padding-bottom:16px;margin-bottom:14px}
    #r07-workspace h2{font-size:20px;font-weight:900;color:#0f2f5f}#r07-workspace h3{font-size:15px;font-weight:900;color:#0f2f5f;margin-bottom:8px}
    #r07-workspace .r07-head p{color:#64748b;margin-top:5px;font-size:12px}
    #r07-workspace .r07-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
    #r07-workspace .r07-btn,#r07-workspace .r07-action{display:inline-flex;justify-content:center;align-items:center;border:1px solid #bed0eb;border-radius:7px;padding:8px 12px;background:#fff;color:#1d5fd0;text-decoration:none;font-size:12px;font-weight:800;cursor:pointer}
    #r07-workspace .r07-btn.primary{color:#fff;background:#1d5fd0;border-color:#1d5fd0}#r07-workspace .r07-btn:disabled{opacity:.5;cursor:not-allowed}
    #r07-workspace .r07-review{background:#eff6ff;border:1px solid #d5e4ff;border-radius:8px;padding:10px 12px;color:#476080;margin-bottom:14px}
    #r07-workspace .r07-filter{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:15px 0;color:#64748b}
    #r07-workspace .r07-filter label{display:flex;gap:8px;align-items:center;color:#334155;font-weight:800}
    #r07-workspace select,#r07-workspace input,#r07-workspace textarea{padding:8px;border:1px solid #b8c5d8;border-radius:7px;background:#fff;color:#22334a;max-width:100%;font-size:13px}
    #r07-workspace .r07-editor{background:#f8fbff;border:1px solid #b9d0ed;border-radius:10px;padding:18px;margin:16px 0}
    #r07-workspace .r07-form-title{font-weight:900;margin-bottom:12px;color:#0f2f5f}
    #r07-workspace .r07-batch-date{display:grid;grid-template-columns:minmax(220px,1fr) 2fr;gap:12px;align-items:end;margin-bottom:14px}
    #r07-workspace .r07-batch-date label,#r07-workspace .r07-batch-fields label{display:flex;flex-direction:column;gap:6px;font-weight:800}
    #r07-workspace .r07-batch-date p,#r07-workspace .r07-batch-fields small{color:#64748b;font-size:12px;font-weight:500}
    #r07-workspace .r07-batch-card{border:1px solid #d7dfeb;border-radius:9px;background:#fff;padding:14px;margin:12px 0}
    #r07-workspace .r07-batch-card-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;color:#174fb2}
    #r07-workspace .r07-batch-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    #r07-workspace .r076-ocr-alert{background:#fff7e6;border:1px solid #f3ca72;border-radius:8px;padding:12px;color:#654416;margin:12px 0}
    #r07-workspace #r076-ocr-results{margin:12px 0}
    #r07-workspace #r076-ocr-review td{min-width:110px}
    #r07-workspace #r076-ocr-review input[name="date"],#r07-workspace #r076-ocr-review input[name="pipe"]{min-width:126px}
    #r07-workspace #r076-ocr-review textarea{min-width:145px;width:100%}
    #r07-workspace .r076-confirm{display:flex;align-items:center;gap:10px;font-weight:800;margin:14px 0;color:#7c3f14}
    #r07-workspace .r076-ocr-loading{padding:10px;color:#34599c}
    #r07-workspace .r07-batch-content{grid-column:1/-1}
    #r07-workspace .r07-batch-content textarea{width:100%;min-height:64px}
    #r07-workspace .r07-batch-count{color:#64748b;font-size:12px;font-weight:700;align-self:center}
    #r07-workspace .r07-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:12px}
    #r07-workspace .r07-grid label{display:flex;flex-direction:column;gap:6px;font-weight:700}
    #r07-workspace .r07-wide{grid-column:1/-1}
    #r07-workspace .r07-scroll{overflow-x:auto}#r07-workspace .r07-table{width:100%;border-collapse:collapse;margin:8px 0 16px}
    #r07-workspace .r07-table th,#r07-workspace .r07-table td{text-align:left;padding:10px 9px;border-bottom:1px solid #e2e8f0;vertical-align:top}
    #r07-workspace .r07-table th{background:#eef3fa;color:#24364f;font-weight:850;white-space:nowrap}
    #r07-workspace .r07-content{white-space:pre-wrap;overflow-wrap:anywhere;min-width:250px}
    #r07-workspace .r07-content-line{border-top:1px dashed #cbd5e1;margin:6px 0}
    #r07-workspace .r07-date{margin:16px 0;border:1px solid #d7dfeb;border-radius:8px;overflow:hidden}
    /* R0.7.7: each area gets its own clearly separated table below a single date header. */
    #r07-workspace .r077-areas{padding:12px 14px 2px;display:flex;flex-direction:column;gap:12px}
    #r07-workspace .r077-area{border:1px solid #d7dfeb;border-radius:8px;overflow:hidden;background:#fff;break-inside:avoid}
    #r07-workspace .r077-area-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 12px;background:#f2f6fb;color:#123b70;border-bottom:1px solid #d7dfeb}
    #r07-workspace .r077-area-heading strong{font-weight:900;font-size:14px}
    #r07-workspace .r077-area-subtotal{font-weight:800;color:#1753a6;font-size:12px}
    #r07-workspace .r077-area .r07-scroll{padding:0 10px}
    #r07-workspace .r077-area-table{margin:0 0 3px}
    #r07-workspace .r077-area-table td:last-child{width:40%}
    @media(max-width:760px){#r07-workspace .r077-areas{padding:8px;gap:9px}#r07-workspace .r077-area-heading{padding:9px}}
    #r07-workspace #r076-ocr-review input[name="approvalDate"],#r07-workspace #r076-ocr-review input[name="approvalDoc"]{min-width:135px}
    #r07-workspace .r078-approval-sub{font-size:11px;color:#64748b;margin-top:3px;white-space:nowrap}
    #r07-workspace .r078-area-approval{font-size:11px;color:#64748b;margin-top:4px;font-weight:500}
    #r07-workspace .r078-modal{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}
    #r07-workspace .r078-modal.hidden{display:none!important}
    #r07-workspace .r078-modal-card{background:#fff;border-radius:12px;padding:18px;max-width:680px;width:100%;max-height:85vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.2)}
    #r07-workspace .r078-modal-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
    #r07-workspace .r078-area-form{border:1px solid #d7dfeb;border-radius:8px;padding:12px;margin:10px 0;display:grid;grid-template-columns:1fr 1fr;gap:10px}
    #r07-workspace .r078-area-form h4{grid-column:1/-1;font-weight:800;color:#174fb2}
    #r07-workspace .r078-area-form label{display:flex;flex-direction:column;gap:5px;font-weight:700}
    @media(max-width:650px){#r07-workspace .r078-area-form{grid-template-columns:1fr}}
    #r07-workspace .r07-date-heading{display:flex;justify-content:space-between;flex-wrap:wrap;background:#edf4fd;padding:12px 14px;color:#174fb2}
    #r07-workspace .r07-date-heading span{font-weight:800}
    #r07-workspace .r07-date-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    #r07-workspace .r07-date-controls span{margin-right:8px}
    #r07-workspace .r07-date-editing{border:2px solid #e7a53b;background:#fffaf0;box-shadow:0 0 0 2px rgba(245,158,11,.10)}
    #r07-workspace .r07-date-editing>.r07-date-heading{background:#ffedc4;color:#925200}
    #r07-workspace .r07-edit-indicator{font-size:11px;padding:3px 7px;margin-left:10px;border-radius:10px;background:#f59e0b;color:#fff}
    #r07-workspace .r07-day-detail{padding:14px;background:#fffbf0;border-top:1px solid #f6d898}
    #r07-workspace .r07-day-detail>p{margin:6px 0 10px;font-size:12px;color:#8a5b17}
    #r07-workspace .r075-row-editing td{background:#fff7df;padding:12px;border-left:3px solid #eab04b;border-right:3px solid #eab04b}
    #r07-workspace .r075-inline-form{border:1px solid #eab04b;border-radius:9px;padding:13px;background:#fffaf0;min-width:0}
    #r07-workspace .r075-inline-heading{display:flex;align-items:center;gap:10px;margin-bottom:12px;color:#80500f}
    #r07-workspace .r075-chip{border-radius:14px;background:#f59e0b;color:white;padding:3px 9px;font-size:11px;font-weight:800}
    #r07-workspace .r075-inline-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    #r07-workspace .r075-inline-fields label{display:flex;flex-direction:column;gap:6px;font-weight:800;font-size:12px}
    #r07-workspace .r075-inline-fields input,#r07-workspace .r075-inline-fields select,#r07-workspace .r075-inline-fields textarea{width:100%;max-width:100%;border-radius:6px;border:1px solid #bdcde4;background:#fff;padding:9px;font-size:14px;min-width:0;color:#172b4d}
    #r07-workspace .r075-inline-fields small{font-weight:500;color:#64748b}
    #r07-workspace .r075-content-field{grid-column:1/-1}
    #r07-workspace .r075-inline-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:13px}
    @media(max-width:760px){#r07-workspace .r075-inline-fields{grid-template-columns:1fr}}

    #r07-workspace .r07-action.r07-danger{color:#b42318;border-color:#f5b2ab;background:#fff}
    #r07-workspace .r07-action.r07-danger:hover{background:#fff1ef}
    #r07-workspace .r07-action:disabled{opacity:.5;cursor:not-allowed}
    #r07-workspace .r07-import{border-top:1px solid #e2e8f0;padding-top:20px;margin-top:24px}
    #r07-workspace .r07-import p{color:#64748b;margin-bottom:10px}#r07-workspace .r07-import .r07-tools{margin:10px 0}
    #r07-workspace .r074-diff-table td{min-width:95px;overflow-wrap:anywhere}#r07-workspace .r074-diff-table td:nth-child(1){min-width:76px}#r07-workspace .r074-diff-table td:nth-child(5),#r07-workspace .r074-diff-table td:nth-child(6){min-width:210px}
    #r07-workspace .r074-diff-table .r074-new{background:#f4faf5}#r07-workspace .r074-diff-table .r074-changed{background:#fffdf7}#r07-workspace .r074-diff-table .r074-special{background:#fff7ed}
    #r07-workspace .r074-long{white-space:pre-wrap;overflow-wrap:anywhere;max-width:430px;margin-top:5px}#r07-workspace .r074-summary{padding:12px;border:1px solid #d9e5f5;border-radius:8px;background:#f8fbff;margin:12px 0}
    #r07-workspace .r074-summary .r074-note{font-size:12px;color:#475569}#r07-workspace .r074-details{background:#fffdfa}#r07-workspace .r074-details ol{padding-left:22px;margin:8px 0}#r07-workspace .r074-details li{margin-bottom:4px}
    #r07-workspace .r074-history{border-top:1px solid #d7e3f0;padding-top:15px;margin-top:18px}#r07-workspace .r074-history .r07-table td{max-width:440px;overflow-wrap:anywhere}

    #r07-workspace .r07-warn{font-size:11px;color:#b45309}#r07-workspace .r07-message{color:#146c43;font-size:12px;margin-bottom:8px}
    .r07-summary-link{display:inline-block;margin-top:7px;color:#1d5fd0!important;text-decoration:none!important;border-top:1px solid #e2e8f0;padding-top:7px;font-size:12px;font-weight:800}
    .r07-summary-link:hover{text-decoration:underline!important}
    @media(max-width:760px){#r07-workspace{padding:12px}#r07-workspace .r07-grid,#r07-workspace .r07-batch-fields,#r07-workspace .r07-batch-date{grid-template-columns:1fr}#r07-workspace .r07-table{min-width:580px}}
    @media print{body{background:#fff!important}html.flare-r07-view #r07-workspace{display:block!important;border:0;box-shadow:none;padding:0}html.flare-r07-view .app-shell > .flex.flex-col,html.flare-r07-view #r07-workspace .r07-tools,html.flare-r07-view #r07-workspace .r07-editor,html.flare-r07-view #r07-workspace .r07-import,html.flare-r07-view #r07-workspace .r07-date-controls button,html.flare-r07-view #r07-workspace .r07-day-detail{display:none!important}html.flare-r07-view #r07-workspace,#r07-workspace .r07-head{display:block!important}#r07-workspace .r07-date{break-inside:avoid}}
  `;document.head.appendChild(style);
})();
