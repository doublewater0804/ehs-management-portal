import { observeAuth, login, logout, verifyAdmin } from "../portal/cloud.js";
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getFirestore,
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
export { observeAuth, login, logout, verifyAdmin };
const db = getFirestore(getApp("ehs-portal")),
  ref = (id) => doc(db, "ehs_osh_plan_audit", id);
export async function read(id) {
  await verifyAdmin();
  return (await getDocFromServer(ref(id))).data() || null;
}
export async function commit(rev, h, id, data, entry) {
  await verifyAdmin();
  for (const x of [h, data, entry])
    if (new Blob([JSON.stringify(x)]).size > 850000)
      throw Error("內容過長，未儲存。請匯出 Excel 備份。");
  await runTransaction(db, async (tx) => {
    const live = (await tx.get(ref("index"))).data();
    if ((live?.rev || 0) !== rev)
      throw Error("其他視窗已更新資料。請先匯出 Excel 保留修改，再重新整理。");
    tx.set(ref(id), data);
    tx.set(ref("index"), h);
    tx.set(ref("change_" + h.rev), { ...entry, at: serverTimestamp() });
  });
}
