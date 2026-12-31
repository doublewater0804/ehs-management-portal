import {firebaseConfig,ADMIN_EMAIL} from '../portal/config.js'
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js'
import {getFirestore,doc,getDocFromServer,runTransaction,collection,getDocs,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js'
const app=initializeApp(firebaseConfig,'ehs-portal'), auth=getAuth(app),db=getFirestore(app),ref=doc(db,'ehs_vocs_vendors','RATT084'),logs=collection(ref,'history')
export const login=()=>signInWithPopup(auth,new GoogleAuthProvider()),logout=()=>signOut(auth)
export function watch(cb){onAuthStateChanged(auth,u=>cb(u?u.email===ADMIN_EMAIL&&u.emailVerified?u.email:false:null))}
export async function read(){return (await getDocFromServer(ref)).data()}
export async function history(){return (await getDocs(logs)).docs.map(d=>d.data()).sort((a,b)=>b.rev-a.rev)}
export async function write(state,event){
 if(auth.currentUser?.email!==ADMIN_EMAIL)throw Error('請重新登入')
 await runTransaction(db,async t=>{
 const old=(await t.get(ref)).data()
 if((old?.rev||0)!==state.rev-1)throw Error('其他視窗已更新，請重新整理後再操作')
 t.set(ref,state)
 t.set(doc(logs),{...event,rev:state.rev,user:auth.currentUser.email,time:serverTimestamp()})
 })
}
