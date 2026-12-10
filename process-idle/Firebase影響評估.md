# Firebase 影響評估｜R0.1
- 既有 `portal/config.js`、Firebase `esh-v85`、Firestore `(default)`、命名 app `ehs-portal`、Google 登入、既有經驗證管理員條件。未變更任何既有 Firebase 設定與權限。
- 新增獨立 Collection `ehs_process_idle_r01`；先讀取，不在登入時自動初始化／寫入。
- `ehs_process_idle_r01/{YYYY-MM}`：目前版本指標及資訊 `revision,name,bytes,parts,sha256,updatedAt,updatedBy`。
- `ehs_process_idle_r01/{YYYY-MM}/versions/{revision}`：同版不可變的版本資訊；`.../parts/{0...n-1}` 為完整 XLSX 分塊 Base64，每塊原始 300,000 bytes（約 400,000 Base64 字元），限原始及修改後 4 MiB。
- 以 Firestore transaction 原子建立版本、分塊與當月指標，並檢查預期 revision 與版本不存在，防止同月跨裝置覆蓋。SHA-256 驗證完整性；伺服器讀取，不誤報快取。各月份獨立，舊版保留，不刪除既有記錄，不設定 TTL。
- 舊版本隨保存次數累計，需留意 Firestore 儲存及讀寫配額。此版提供歷史月份切換，不提供任意舊版回復按鈕；必要時以先前匯出檔重新匯入，或另行授權設計舊版本復原。
- 沿用 R3 既有 Rules 基準，不需改規則。未在正式雲端測試、無法確認當下實際 Rules 或舊系統資料路徑。部署後須用核准帳號與未授權帳號分別驗收。
