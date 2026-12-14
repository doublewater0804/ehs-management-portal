import {firebaseConfig, ADMIN_EMAIL} from '../portal/config.js';
const el=id=>document.getElementById(id);
const main=document.querySelector('main');
let active=false, generation=0, auth, b, c, db, saving=false;
const authorized=u=>!!u&&u.email===ADMIN_EMAIL&&u.emailVerified===true;
function sync(text,state,title=text){const chip=el('cloud');chip.textContent=text;chip.dataset.state=state;chip.title=title;}
function gate(message, {login=false,logout=false}={}) {
  main.hidden=true; main.inert=true;
  el('authNotice').hidden=false; el('authNotice').textContent=message;
  el('headerActions').hidden=true; sync(/失敗|無法/.test(message)?'連線異常':login?'尚未登入':message.includes('改用')?'帳號未授權':logout?'登入／讀取中':'尚未連線', /失敗|無法/.test(message)?'error':'pending',message); el('login').hidden=!login; el('logout').hidden=!logout;
}
function validatePayload(p){
  if(!p||!p.years||!Object.keys(p.years).length||!Array.isArray(p.rules)||p.rules.length!==11||!Array.isArray(p.master)||p.master.length!==6)throw Error('雲端資料格式不符，已停止讀取及寫入。');
  for(const [y,z] of Object.entries(p.years)){
    if(!/^\d{4}$/.test(y)||!Array.isArray(z.rows)||typeof z.notes!=='string'||z.rows.some(r=>!Array.isArray(r.fields)||r.fields.length!==6||!Array.isArray(r.dates)||r.dates.length!==13))throw Error('年度資料格式不符，已停止讀取及寫入。');
  }
  return p;
}
async function observe(user){
  const g=++generation;
  if(active){active=false;window.appCloud.deactivate()}
  if(!authorized(user)){
    gate(user?'請登出後改用已驗證的 EHS 管理者帳號。':'請使用 EHS 管理者 Google 帳號登入。',{login:!user,logout:!!user});return;
  }
  gate('已登入，正在讀取定檢資料…',{logout:true});
  try{
    const ref=c.doc(db,'ehs_plant_turnaround_r0','workspace');
    const snap=await c.getDocFromServer(ref);
    if(g!==generation||!authorized(auth.currentUser))return;
    let revision=snap.exists()?snap.data().revision:null;
    if(snap.exists()&&(!Number.isInteger(revision)||revision<1))throw Error('雲端資料版本無效。');
    const payload=snap.exists()?validatePayload(JSON.parse(snap.data().payload)):null;
    window.appCloud.activate(payload,async next=>{
      if(g!==generation||!active||!authorized(auth.currentUser))throw Error('登入狀態已失效。');
      if(saving)throw Error('已有儲存作業進行中，請稍後再試。');
      const data=JSON.stringify(validatePayload(next));
      if(new TextEncoder().encode(data).length>850000)throw Error('資料接近 Firestore 單文件限制，請先備份並升級分年度資料架構。');
      saving=true; sync('同步中','pending');
      try{
        await c.runTransaction(db,async tx=>{
          if(g!==generation||!authorized(auth.currentUser))throw Error('登入狀態已失效。');
          const current=await tx.get(ref), rev=current.exists()?current.data().revision:null;
          if(rev!==revision)throw Error('其他裝置已更新，請重新整理以載入最新資料。');
          tx.set(ref,{payload:data,revision:(revision??0)+1,updatedAt:c.serverTimestamp(),updatedBy:auth.currentUser.uid});
        });
        revision=(revision??0)+1;
        if(g!==generation)throw Error('登入狀態已變更，請重新登入查閱儲存結果。');
        sync('已同步','ok','Firebase 已確認儲存成功');
      }catch(e){if(g===generation)sync('儲存未成功','error',e.message);throw e;}finally{saving=false}
    });
    active=true; main.hidden=false; main.inert=false;
    // Fit after the authenticated table becomes measurable, not while hidden.
    el('fit').click();
    el('authNotice').hidden=true; el('headerActions').hidden=false; if(snap.exists())sync('已同步','ok','Firebase 已連線並載入雲端資料');else sync('初始資料未儲存','pending','Firebase 已連線｜初始資料尚未寫入');
    el('login').hidden=true; el('logout').hidden=false;
  }catch(e){if(g===generation)gate('雲端資料讀取失敗：'+e.message+'（請重新整理）',{logout:true})}
}
el('login').onclick=async()=>{try{el('login').disabled=true;await b.signInWithPopup(auth,new b.GoogleAuthProvider())}catch(e){gate('登入失敗：'+e.message,{login:true})}finally{el('login').disabled=false}};
el('logout').onclick=async()=>{if(saving){alert('儲存中，請完成後再登出。');return}if(!confirm('登出 EHS？尚未儲存的內容將捨棄。'))return;try{await b.signOut(auth)}catch(e){alert('登出失敗：'+e.message)}};
try{
  const [a,authSdk,firestore]=await Promise.all([import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js')]);
  b=authSdk;c=firestore;
  // Same named app as portal/cloud.js: reuse persisted Google login on the same origin.
  const app=a.initializeApp(firebaseConfig,'ehs-portal');auth=b.getAuth(app);db=c.getFirestore(app);
  b.onAuthStateChanged(auth,observe,e=>gate('EHS 登入服務失敗：'+e.message));
}catch(e){gate('無法連接 EHS 登入服務：'+e.message+'（請確認網路後重新整理）')}
