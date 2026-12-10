# 部署及回復說明 R0.1

## A. 部署前
1. 下載正式 GitHub Code > Download ZIP 作備份；記錄現行 commit SHA。
2. 比對本次上傳前提供的基礎 ZIP 和目前正式 GitHub，如其他人修改過同一個檔案，先合併而非覆蓋。
3. 不需要重貼 Firebase Rules，不需要匯入原始 PDF 到 GitHub。

## B. 新增與修改位置（僅這些檔案）
| GitHub 路徑 | 動作 |
|---|---|
| `env-permit/` | 新增整個子目錄（含程式、樣式、測試、說明） |
| `index.html` | 覆蓋根目錄入口（只更新 portal/app.js 版本參數） |
| `portal/builtins.js` | 覆蓋（註冊新系統） |
| `portal/app.js` | 覆蓋（只更新 builtins.js 版本參數） |
| `calendar/index.html` | 覆蓋（R0.5.2；保留原功能） |
| `calendar/app.js` | 覆蓋（唯讀證照期限，可設定啟用） |
| `weekly-report/index.html` | 覆蓋（R1.0.5；新增預設關閉的證照週報項） |
| `weekly-report/admin.mjs` | 覆蓋（讀取證照週報來源） |
| `weekly-report/engine.mjs` | 覆蓋（週報內容與預設值） |
| `weekly-report/runner.mjs` | 覆蓋（正式寄送程式讀取來源，預設未啟用） |

所有其他檔案及 `.github/workflows` 保留原狀。不得新增或修改正式 Firestore Rules、Storage、Authentication、排程 Secret；不需刪除任何資料夾。上傳之後登入 EHS，環保管理 → 環保許可證照申請進度管制系統。

## C. 驗收順序
1. 以管理員登入，確認入口、其他系統仍可使用。
2. 開啟本系統，確認尚未匯入前無自動寫入。先上傳本次 PDF 只做預覽，檢查明細、原報告數、頁碼、日期與異常。比對無誤才按確認匯入。
3. 依 TEST_CHECKLIST.md 執行；先測試不影響正式資料的操作，使用明確標示的測試案件做新增、修改、封存／復原。
4. 先測試行事曆及週報預覽，使用者確認後才手動啟用。不要為了本系統改變既有週報發送時間或啟用新的排程。

## D. 回復舊版
若新入口或整合異常，以備份或 GitHub commit 歷史回復 B 項的九個既有檔案，並可移除新入口註冊；`env-permit/` 可留存而不顯示。先將新系統的行事曆整合設定關閉、週報證照項取消並儲存（若曾啟用）。GitHub 回復只回復程式，不刪除 `ehs_env_permit_r0` 任何資料。需要重新啟用時重新部署。不可使用整個舊 ZIP 覆蓋其他已更新子系統，不自行回滾 Firestore、Rules 或認證。
