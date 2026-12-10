# Firebase 影響評估 R0.2
沿用既有 esh-v85 Firebase 專案、Authentication、管理員、Firestore Rules；未修改正式設定或資料。
現有 Collection ehs_process_idle_r01/{YYYY-MM} 及 versions/{revision}/parts/{part} 完全沿用。保留原完整 Excel 分片、SHA-256、revision、transaction 比對、上一版本。新增可選 metadata 欄位 dataDate（YYYY-MM-DD）於使用者按儲存時與新版本一併保存；既有文件無須修改，舊版可忽略額外欄位。日期取自第一表標題，舊資料無此欄位仍能從原檔辨識。較舊資料不自動刪除、不自動遷移。
R0.1 月份由人工選擇，可能與表單日期不一致；本版自動載入以既有月份鍵排序之最新資料，不重命名歷史月份鍵。新上傳以表單日期月份為鍵。不同月份並發寫入仍可能使其他裝置先載入舊月份；下一次重新整理會選最新月份，舊版本不被刪除。同月份衝突由原交易保護。
