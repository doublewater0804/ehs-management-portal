// R0.6：純前端顯示輔助，不讀寫 Firestore；依既有 createdAt 呈現原始新增順序。
const STATUS_TEXT = Object.freeze({
  pending: '待辦', completed: '已完成', cancelled: '已取消', postponed: '已延期'
});

export function categoryColor(raw) {
  const color = String(raw || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  if (/^#[0-9a-f]{3}$/i.test(color)) {
    return '#' + [...color.slice(1)].map(x => x + x).join('');
  }
  return '#9ca3af';
}

// 淺色分類背景，不依賴 CSS color-mix()，並保留固定深色文字對比度。
export function categoryTint(raw, whiteWeight = 0.85) {
  const hex = categoryColor(raw);
  const w = Math.max(0, Math.min(1, whiteWeight));
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return '#' + channels.map(c => Math.round(c * (1 - w) + 255 * w).toString(16).padStart(2, '0')).join('');
}

export function eventTimeText(event) {
  // 全系統使用 24 小時制；跨日延續日不重複顯示起始日時間。
  if (event.allDay) return '全天';
  if (event.occurrenceStart && event.occurrenceDate &&
      event.occurrenceStart !== event.occurrenceDate) return '';
  return event.startTime || '未設定時間';
}

export function eventStatusText(event) {
  const status = event.status || 'pending';
  return STATUS_TEXT[status] || String(status);
}


// R0.5.1: 「出差／公出」須排在「請假」之前。
// 僅於畫面排序時調整副本，分類 ID、Firebase 原始順序及歷史行程不變。
export function orderedCategories(categories) {
  const sorted=[...categories];
  const key=s=>String(s??'').replace(/\s+/g,'').replaceAll('／','/');
  const leave=sorted.findIndex(c=>key(c.name)==='請假');
  const trip=sorted.findIndex(c=>key(c.name)==='出差/公出');
  if(leave<0||trip<0||trip<leave) return sorted;
  const [moved]=sorted.splice(trip,1);
  sorted.splice(leave,0,moved);
  return sorted;
}

// 當日清單及月曆格均維持原始新增順序；優先使用既有 createdAt，
// 舊資料若沒有 createdAt，則保留目前載入順序，不寫入任何排序欄位。
function createdStamp(event) {
  const value = event?.createdAt;
  if (value && Number.isFinite(value.seconds) && Number.isFinite(value.nanoseconds))
    return { seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (value && typeof value.toMillis === 'function')
    return { seconds: Math.floor(value.toMillis() / 1000), nanoseconds: 0 };
  if (value instanceof Date)
    return { seconds: Math.floor(value.getTime() / 1000), nanoseconds: (value.getTime() % 1000) * 1e6 };
  if (typeof value === 'number' && Number.isFinite(value))
    return { seconds: Math.floor(value / 1000), nanoseconds: (value % 1000) * 1e6 };
  return null;
}

export function sortDayEvents(items) {
  return items.map((event, index) => ({ event, index, created: createdStamp(event) }))
    .sort((a, b) => {
      if (a.created !== null && b.created !== null) {
        if (a.created.seconds !== b.created.seconds) return a.created.seconds - b.created.seconds;
        if (a.created.nanoseconds !== b.created.nanoseconds) return a.created.nanoseconds - b.created.nanoseconds;
      }
      if (a.created !== null && b.created === null) return -1;
      if (a.created === null && b.created !== null) return 1;
      return a.index - b.index;
    })
    .map(item => item.event);
}
