// Read-only reminder; failures never interrupt the existing portal catalog.
import {getApps} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import {getFirestore,collection,onSnapshot} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';
export function watchMorning(ok,fail){const app=getApps().find(a=>a.name==='ehs-portal');if(!app)throw Error('EHS Firebase not initialized');return onSnapshot(collection(getFirestore(app),'morningMeetingMemos'),{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache&&!s.metadata.hasPendingWrites)ok(s.docs.map(d=>d.data()));},fail);}
