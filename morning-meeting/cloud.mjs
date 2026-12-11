import {initializeApp,getApps} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,signInWithRedirect,getRedirectResult,signOut} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {getFirestore,collection,doc,onSnapshot,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';
import {getStorage,ref as storageRef,uploadBytes,getBlob} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js';
import {firebaseConfig,ADMIN_EMAIL} from '../portal/config.js';
import {COLLECTIONS,validate,completion,uid} from './model.mjs';
const app=getApps().find(a=>a.name==='ehs-portal')||initializeApp(firebaseConfig,'ehs-portal');
const auth=getAuth(app),db=getFirestore(app),storage=getStorage(app);
const allowed=u=>!!u&&u.email===ADMIN_EMAIL&&u.emailVerified;
function guard(){if(!allowed(auth.currentUser))throw Error('請使用已驗證的 EHS 管理員帳號登入');}
const ref=(kind,id)=>doc(db,COLLECTIONS[kind],id);
export const watchAuth=cb=>onAuthStateChanged(auth,u=>cb(allowed(u)?u:null,u));
export async function login(){try{await signInWithPopup(auth,new GoogleAuthProvider());}catch(e){if(['auth/popup-blocked','auth/operation-not-supported-in-this-environment'].includes(e.code))await signInWithRedirect(auth,new GoogleAuthProvider());else throw e;}}
export const logout=()=>signOut(auth);
export const redirect=()=>getRedirectResult(auth);
export function watch(kind,cb,err){guard();return onSnapshot(collection(db,COLLECTIONS[kind]),{includeMetadataChanges:true},s=>{if(s.metadata.fromCache||s.metadata.hasPendingWrites)return;cb(s.docs.map(d=>({...d.data(),id:d.id})));},err);}
const revision=m=>Number(m?.revision||0);
export async function save(kind,value,expected){guard();if(kind==='memos')validate(value);await runTransaction(db,async tx=>{const r=ref(kind,value.id),old=(await tx.get(r)).data();if(revision(old)!==expected)throw Error('資料已由其他裝置更新，請關閉編輯後重新開啟');tx.set(r,{...value,revision:expected+1,createdAt:old?.createdAt||serverTimestamp(),updatedAt:serverTimestamp(),updatedBy:auth.currentUser.email});});}
export async function complete(m,day,categoryName){guard();const hid=uid();await runTransaction(db,async tx=>{const r=ref('memos',m.id),old=(await tx.get(r)).data();if(!old||revision(old)!==revision(m))throw Error('資料已變更，請重新確認');const result=completion({...old,id:m.id},day);tx.update(r,{...result,revision:revision(old)+1,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.email});tx.set(ref('history',hid),{memoId:m.id,title:old.title,content:old.content||'',categoryId:old.category||'',categoryName,priority:old.priority||'normal',attachments:old.attachments||[],link:old.link||'',date:day,scheduledDate:old.due||'',count:result.count,at:serverTimestamp(),actor:auth.currentUser.email});});}
export async function upload(id,file){guard();if(file.size>20*1024*1024)throw Error('單一附件上限20 MB');const key=uid();const path=`morningMeeting/${id}/${key}`;const r=storageRef(storage,path);await uploadBytes(r,file,{contentType:file.type||'application/octet-stream'});return {id:key,path,name:file.name,size:file.size,type:file.type||'application/octet-stream'};}
export async function download(a){guard();if(!a.path?.startsWith('morningMeeting/'))throw Error('附件路徑無效');return getBlob(storageRef(storage,a.path),20*1024*1024);}
