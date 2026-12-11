# 晨會宣導事項管理系統 R0.1

## 更新方式
本 ZIP 僅含新增及更新檔案，來源為使用者提供的 EHS 2026-12-10 版本（e72b05ce）。解壓縮後在 GitHub repository 根目錄上傳 `index.html`、`portal/` 內的三個檔案及 `morning-meeting/` 全目錄，保留其餘既有檔案。不要刪除或覆蓋整個 repository。若 GitHub 在來源快照之後另外修改過 `index.html`、`portal/app.js` 或 `portal/builtins.js`，應先合併差異，避免覆蓋後續異動。

入口在現有「綜合管理」（general）。部署後重新整理 EHS 首頁。新增提醒僅以唯讀監聽晨會 MEMO，若讀取失敗，不影響原入口清單。

## 資料與登入
直接引用既有 `../portal/config.js`，Firebase 專案、Google 登入及 EHS 管理員帳號沿用現有設定。不新增或覆蓋 Firebase 規則，不修改既有 Collection。實際使用的獨立 Collection：`morningMeetingMemos`、`morningMeetingHistory`、`morningMeetingCategories`。保留 `morningMeetingSettings` 命名供未來擴充，本版不寫入。分類預設值在程式中提供，修改或新增時才寫入。刪除為軟刪除，可還原。歷史紀錄與完成狀態以 Firestore transaction 原子寫入，revision 防止舊資料覆蓋。每次宣導保存當時標題、內容、分類名稱及附件引用。

## 週期與日期
統一使用台灣日期。未指定日期視為可於今日宣導；首次週期未填日期，從今日開始。已逾期未宣導事項不消失。重複宣導採單一待辦，不累積多筆過期週期；完成後依週期算出下一個未來日期，週期截止後改為已宣導。每月 29–31 日遇短月以該月最後一天計。今日統計含逾期與未指定日期。已宣導統計以目前已宣導狀態的 MEMO 筆數計，實際宣導次數另見歷史紀錄。

## 附件與 PDF
沿用現有 Firebase Storage bucket 設定，路徑 `morningMeeting/<memoId>/<uniqueId>`。單檔 20 MB、每筆最多 20 個附件，支援 JPG/PNG/WEBP、PDF、DOC/DOCX、XLS/XLSX。下載使用 SDK 經登入讀取 blob，不產生公開下載連結。正式使用前須由管理員確認 Storage 已啟用、計費方案及對應路徑的規則僅允許指定管理員存取；若 SDK 下載遇 CORS 也需檢查 bucket 設定。本包不修改 Storage 設定，不開通付費服務。上傳失敗會顯示錯誤，不會確認 MEMO 已成功儲存；若上傳成功但後續 Firestore 寫入失敗，可能留下未引用附件。移除附件、刪除 MEMO 均不實體刪除檔案，避免歷史附件失效。Excel 依目前篩選結果匯出 .xlsx（沿用專案常用 SheetJS CDN）；PDF 透過瀏覽器列印選擇另存為 PDF，A4 版面。

## 驗收
已執行 JS 語法、日期週期與統計單元測試、原入口清單註冊及靜態結構檢查。瀏覽器政策阻擋本地及模擬網頁載入，未能驗證完整互動；正式 Firebase 登入、同步、Storage、Excel CDN 和列印均需部署後實際驗證。未連線或寫入正式 Firebase，未修改 GitHub。

部署後建議：登入→新增純文字 MEMO→另一裝置確認同步→晨會完成→查歷史→測每日/每週重複→確認首頁數量→測附件上傳/下載→匯出 Excel 與 PDF→確認舊入口系統仍可使用。
