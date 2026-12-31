// Preserve existing registrations; add plant turnaround R0.1.
const registrations = [
  {id: "osh-audit", title: "職業安全衛生管理計畫查核基準及配分", description: "管理16項計畫、人員分工、查核基準配分及各細項年度季別查核歷程。", href: "osh-audit/index.html?v=r02", category: "safety", order: 59, visible: true, favorite: false},
  {id: "plant-turnaround-management-r01", title: "生產廠定檢（工檢）工安業務管理系統", description: "年度定檢工安業務執行總表、預計及實際日期管制、定檢時程及年度備註。", href: "plant-turnaround-management/index.html?v=r01", category: "general", order: 57, visible: true, favorite: false},
  {id: 'office-seating', title: '安衛處辦公座位及人員管理系統', description: '各駐區辦公位置圖、固定座位編號、分機及人員異動管理。', href: 'office-seating/index.html?v=r03', category: 'general', order: 56, visible: true, favorite: false},
  {id: "morning-meeting-r01", title: "晨會宣導事項管理系統", description: "快速 MEMO、待宣導提醒、晨會模式、重複宣導及歷史紀錄。", href: "morning-meeting/index.html?v=r01", category: "general", order: 53, visible: true, favorite: false},
  {id: "env-permit-r01", title: "環保許可證照申請進度管制系統", description: "PDF 月報匯入、證照申請進度、補正及期限預警、歷史版本管理。", href: "env-permit/index.html?v=r01", category: "environment", order: 87, visible: true, favorite: false},
  {id: 'process-idle-r01', title: '製程停車與閒置設施管理系統', description: '每月 Excel 五個工作表上傳、查閱、修正、雲端保存與原始格式匯出。', href: 'process-idle/index.html?v=r01', category: 'safety', order: 125, visible: true, favorite: false},
  {id: 'esg-operating-sites', title: '台化營運據點管理系統', description: '營運據點清單、Excel 匯入匯出、統計分析與異動追溯。', href: 'esg-operating-sites/index.html?v=r01', category: 'esg', order: 90, visible: true, favorite: false},
  {
    id: 'air-emergency-drill-r01', title: '空氣污染突發事故緊急應變演練管理系統',
    description: '麥寮廠與海豐廠年度應變演練輪值、演練日期、30日備查期限與發文管制，含廠區廠處基本資料、法規重點與 Excel 管理。',
    href: 'air-emergency-drill/index.html?v=r01', category: 'environment', order: 86, visible: true, favorite: false
  },
  {
    id: 'ehs-smart-calendar-r0', title: 'EHS 智慧行事曆',
    description: '月份行事曆、中文智慧新增、活動分類、Google 日曆 CSV 匯入／匯出及 Discord 提醒。',
    href: 'calendar/index.html', category: 'general', order: 52, visible: true, favorite: false
  },
  {
    id: 'equipment-voc-r01', title: '設備元件 VOC 檢測管理系統',
    description: '每季統計表圖片上傳、OCR 數字與備註辨識、人工校對、版本追溯、Dashboard 及歷年比較。',
    href: 'equipment-voc/index.html?v=20261111-r01', category: 'environment', order: 85, visible: true, favorite: false
  },
  {
    id: 'storage-facilities',
    title: '防止貯存系統污染地下水體-貯存設施統計表',
    description: '管理地上儲槽、地下儲槽與貯存容器基本資料，共用監測設定、井數統計及 Excel 匯出。',
    href: 'storage-facilities/index.html', category: 'environment', order: 130, visible: true, favorite: false
  },
  {
    id: 'incident-investigation', title: '事故調查輪值人員管理',
    description: '台灣、大陸及越南輪值設定、人員名冊、調查紀錄與 A4 橫式列印。',
    href: 'incident-investigation/index.html', category: 'incident', order: 140, visible: true, favorite: false
  },
  {
    id: 'weekly-focus', title: '每周安全永續組工作重點',
    description: '雙 Sheet 原樣式工作表、手動增修刪、更新差異比對、私人雲端同步及最新版 Excel 匯出。',
    href: 'weekly-focus/index.html', category: 'general', order: 55, visible: true, favorite: false
  },
  {
    id: 'organization-management', title: '安全衛生處組織編制管理',
    description: '安全衛生處組織圖、人員資料、版次異動、Excel 匯入匯出及固定版型 PDF 輸出。',
    href: 'organization-management/index.html', category: 'admin', order: 150, visible: true, favorite: false
  },
  {
    id: 'supervisor-board', title: '主管交辦布告欄',
    description: '記錄主管指示與要求，支援歷史查詢及修改歷程追溯。',
    href: 'supervisor-board/index.html', category: 'general', order: 99999, visible: true, favorite: false
  }
];
export function registeredRows(rows) {
  let next=[...rows];
  for (const registration of registrations) {
    const target=new URL(registration.href,'https://doublewater0804.github.io/ehs-management-portal/').pathname;
    const match=r=>r.id===registration.id || new URL(r.href,'https://doublewater0804.github.io/ehs-management-portal/').pathname===target;
    const exists=next.some(match);
    if (!exists)next.push({...registration});
    else if(registration.id==='office-seating'){
      // Only this explicitly requested entry is made visible and updated; retain ID, favorite and order.
      const first=next.find(match);
      next=next.filter(r=>!match(r)||r===first).map(r=>r===first?{...r,title:registration.title,href:registration.href,category:'general',visible:true}:r);
    }
    else if(registration.id==='osh-audit'){
      // Upgrade the existing R0.1 entry in place; preserve its ID, favorite and custom order.
      const first=next.find(match);
      next=next.filter(r=>!match(r)||r===first).map(r=>r===first?{...r,title:registration.title,description:registration.description,href:registration.href,category:'safety',visible:true}:r);
    }
  }
  return next;
}
