(function(){
  const api={
    available:false,
    initError:'',
    ADMIN_EMAIL:'doublewater0804@gmail.com'
  };
  window.EHSCloud=api;

  try{
    if(!window.firebase || !firebase.initializeApp || !firebase.auth || !firebase.firestore){
      api.initError='Firebase SDK 未載入；目前使用本機預覽。';
      return;
    }

    const firebaseConfig={
      apiKey:'AIzaSyBGgf0A5MFOqPxQvlX8tACski48bMYI_DU',
      authDomain:'esh-v85.firebaseapp.com',
      projectId:'esh-v85',
      storageBucket:'esh-v85.firebasestorage.app',
      messagingSenderId:'1021350670476',
      appId:'1:1021350670476:web:afd5bc96ff28c910f48ba9',
      measurementId:'G-MMVQN63GDG'
    };

    let app;
    try{
      app=firebase.app('ehs-org-management');
    }catch(_){
      app=firebase.initializeApp(firebaseConfig,'ehs-org-management');
    }
    const auth=app.auth();
    const db=app.firestore();
    const provider=new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({prompt:'select_account'});
    const root='ehs_org';

    auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(()=>{});
    auth.getRedirectResult().catch(()=>{});

    api.available=true;
    api.observeAuth=cb=>auth.onAuthStateChanged(cb);
    api.login=async()=>{
      try{
        return await auth.signInWithPopup(provider);
      }catch(e){
        if(['auth/popup-blocked','auth/cancelled-popup-request','auth/operation-not-supported-in-this-environment'].includes(e && e.code)){
          await auth.signInWithRedirect(provider);
          return null;
        }
        throw e;
      }
    };
    api.logout=()=>auth.signOut();
    api.isAdminUser=(user=auth.currentUser)=>!!(user && user.emailVerified && user.email===api.ADMIN_EMAIL);
    api.verifyAdmin=async()=>{if(!api.isAdminUser()) throw new Error('請使用已驗證的 EHS 管理者 Google 帳號登入。');};
    api.currentUser=()=>auth.currentUser;

    // Exact legacy hierarchy. New draft docs do not alter legacy documents before publishing.
    const col=name=>db.collection(root).doc(name).collection('items');
    const metaRef=db.collection(root).doc('meta');
    const drafts=()=>col('layoutDrafts');
    const token=m=>String(m?.version||'')+'|'+(m?.updatedAt?.toMillis?.()??m?.updatedAt??'');
    const plain=v=>JSON.parse(JSON.stringify(v,(k,x)=>x===undefined?null:x));
    const cleanStaff=item=>{let {legacyReadOnlyHydration,...s}=item;return plain(s);};
    const writeableStaff=item=>Object.fromEntries(['id','name','title','unit','business','jurisdiction','targetRole','supervisorRole','education','joinMonth','level','employeeType','status','nodeId','version','pdfSlotId','profileSchemaVersion','layoutDirty','previousPlacementProfileId','orgProfileId','orgSlotNode','orgPending','orgOrder','orgForceOther','deletedAt','deletedFromStatus'].filter(k=>Object.hasOwn(item,k)).map(k=>[k,item[k]]));
    async function readCollection(name){const v=await col(name).get({source:"server"});return v.docs.map(d=>({...d.data(),id:d.id}));}
    api.loadAll=async()=>{await api.verifyAdmin();const ms=await metaRef.get({source:"server"});const [staff,nodes,versions,changes,ds]=await Promise.all(['staff','nodes','versions','changes','layoutDrafts'].map(readCollection));const meta=ms.exists?ms.data():null;const verify=await metaRef.get({source:"server"});if(token(verify.exists?verify.data():null)!==token(meta))throw Error('讀取期間正式資料已異動，請重新整理再試。');return {meta,staff,nodes,versions,changes,drafts:ds,baseToken:token(meta)};};
    api.initializePrivate=async file=>{await api.verifyAdmin();const now=await api.loadAll();if(now.meta||['staff','nodes','versions','changes','drafts'].some(k=>now[k].length))throw Error('雲端已有資料，禁止初始化。');if(file.schema!=='ehs-org-private-r41-migration-v2'||file.meta?.version!=='R41'||!Array.isArray(file.staff)||!file.staff.length||!Array.isArray(file.nodes)||!Array.isArray(file.versions))throw Error('初始化資料格式錯誤');const items=[...file.staff.map(a=>['staff',a]),...file.nodes.map(a=>['nodes',a]),...file.versions.map(a=>['versions',a])];if(items.length+1>490||items.some(([k,a])=>!a.id||typeof a.id!=='string'||a.id.includes('/'))||new Set(items.map(([k,a])=>k+'/'+a.id)).size!==items.length)throw Error('初始化資料識別碼或筆數錯誤');const refs=items.map(([k,a])=>col(k).doc(a.id));await db.runTransaction(async tx=>{const reads=await Promise.all([tx.get(metaRef),...refs.map(r=>tx.get(r))]);if(reads.some(r=>r.exists))throw Error('雲端有資料，已停止初始化。');const stamp=firebase.firestore.FieldValue.serverTimestamp();for(let i=0;i<items.length;i++){const [k,a]=items[i];let next=k==='staff'?writeableStaff(cleanStaff(a)):plain(a);if(k==='versions'&&a.version==='R41'){next.snapshot=file.staff.map(cleanStaff);next.nodeSnapshot=plain(file.nodes);next.staffingSnapshot=plain(file.meta.pdfStaffingPlan||{});next.topSummarySnapshot=plain(file.meta.pdfTopSummary||{});next.approvalDateSnapshot=file.meta.approvalDate||'';}tx.set(refs[i],{...next,updatedAt:stamp});}tx.set(metaRef,{...plain(file.meta),hasDraft:false,updatedAt:stamp});});};
    api.saveDraft=async draft=>{await api.verifyAdmin();if(!draft.id||!draft.name)throw Error('草稿識別碼及名稱不可為空');const ref=drafts().doc(draft.id);return db.runTransaction(async tx=>{const [ms,ds]=await Promise.all([tx.get(metaRef),tx.get(ref)]);if(!ms.exists)throw Error('雲端正式資料不存在，已停止寫入。');if(token(ms.data())!==draft.baseToken)throw Error('正式資料已更新；請備份本草稿後自最新版另建草稿。');const prior=ds.exists?ds.data():null;if(prior?.publishedVersion)throw Error('此草稿已發布，不可覆蓋');if((prior?.rev||0)!==(draft.rev||0))throw Error('此草稿已有較新的雲端版本，請重新載入。');const next={...plain(draft),rev:(draft.rev||0)+1,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};tx.set(ref,next);return next.rev;});};
    api.deleteDraft=async d=>{await api.verifyAdmin();await db.runTransaction(async tx=>{const ref=drafts().doc(d.id),snap=await tx.get(ref);if(!snap.exists)return;const old=snap.data();if(old.publishedVersion||old.rev!==d.rev)throw Error('草稿已更新或發布，取消刪除。');tx.delete(ref);});};
    api.publish=async({draft,version,changes})=>{await api.verifyAdmin();let snap=draft.snapshot;if(!snap||!Array.isArray(snap.staff)||!Array.isArray(snap.nodes))throw Error('草稿資料不完整');if(!/^R\d+$/.test(version.version))throw Error('版次格式錯誤');let ids=snap.staff.map(a=>a.id);if(new Set(ids).size!==ids.length||ids.some(id=>!id||id.includes('/')))throw Error('人員識別碼不合法');let dr=drafts().doc(draft.id),vr=col('versions').doc(version.version);
      await db.runTransaction(async tx=>{
       const [mr,dd,vd]=await Promise.all([tx.get(metaRef),tx.get(dr),tx.get(vr)]);if(!mr.exists||token(mr.data())!==draft.baseToken)throw Error('正式資料已變更，禁止以舊草稿覆寫。');if(!dd.exists||dd.data().rev!==draft.rev||dd.data().publishedVersion)throw Error('草稿已更新或發布。請重新載入。');if(vd.exists)throw Error('版次已存在，禁止覆寫。');snap=dd.data().snapshot;if(!snap||!Array.isArray(snap.staff)||!Array.isArray(snap.nodes))throw Error('已儲存草稿不完整');let savedIds=snap.staff.map(x=>x.id);if(new Set(savedIds).size!==savedIds.length||savedIds.some(id=>!id||id.includes('/')))throw Error('已儲存草稿的人員識別碼有誤');
       const n=Number(String(mr.data().version).replace(/\D/g,''));if(version.version!=='R'+(n+1))throw Error('版次與現行版次不符');if(snap.staff.length+snap.nodes.length+changes.length+4>490)throw Error('資料量超出單一交易上限，安全停止發布。');
       let stamp=firebase.firestore.FieldValue.serverTimestamp();const clean=snap.staff.map(p=>({...cleanStaff(p),version:version.version}));const orgLayout=plain(snap.layout||{}),orgUnits=plain(snap.orgUnits||{}),newMeta={version:version.version,revisionDate:version.revisionDate,hasDraft:false,pdfStaffingPlan:plain(snap.meta.pdfStaffingPlan||{}),pdfTopSummary:plain(snap.meta.pdfTopSummary||{}),approvalDate:snap.meta.approvalDate||'',orgLayout,orgUnits,updatedAt:stamp};
       for(const s of clean)tx.set(col('staff').doc(s.id),{...writeableStaff(s),updatedAt:stamp},{merge:true}); // Legacy node documents are not overwritten; organization overrides live in meta.orgUnits.
       for(const c of changes)tx.set(col('changes').doc(c.id),{...plain(c),publishedVersion:version.version,publishedAt:stamp},{merge:true});
       tx.set(vr,{...version,changeCount:changes.length,changes:plain(changes),snapshot:clean,staffingSnapshot:newMeta.pdfStaffingPlan,topSummarySnapshot:newMeta.pdfTopSummary,approvalDateSnapshot:newMeta.approvalDate,orgLayout,orgUnits,nodeSnapshot:plain(snap.nodes),createdAt:stamp});
       // Replace the known layout maps rather than deep-merging stale removed overrides; preserve unknown top-level metadata.
       tx.set(metaRef,{...mr.data(),...newMeta});tx.set(dr,{publishedVersion:version.version,publishedAt:stamp},{merge:true});
      });};
  }catch(e){console.error('Firebase 初始化失敗',e);api.initError=e?.message||'Firebase 初始化失敗。';api.available=false;}
})();
