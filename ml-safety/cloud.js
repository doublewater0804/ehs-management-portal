import { observeAuth, login, logout, verifyAdmin } from "../portal/cloud.js";
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getFirestore,
  doc,
  getDocFromServer,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
export { observeAuth, login, logout, verifyAdmin };
const db = getFirestore(getApp("ehs-portal")),
  ref = (id) => doc(db, "ehs_ml_safety_assignments", id);
export async function read(id) {
  await verifyAdmin();
  return (await getDocFromServer(ref(id))).data() || null;
}
export async function commit(expected, head, id, data) {
  await verifyAdmin();
  await runTransaction(db, async (tx) => {
    const before = (await tx.get(ref("index"))).data();
    if ((before?.rev || 0) !== expected)
      throw Error(
        "其他視窗已更新資料。本次未覆蓋雲端，請先匯出編輯內容再重新整理。",
      );
    tx.set(ref(id), data);
    tx.set(ref("index"), head);
  });
}
