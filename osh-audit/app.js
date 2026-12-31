import { read, commit, observeAuth, verifyAdmin, login, logout } from "./db.js";
import { hasSubitems, targetLogs as filterTargetLogs, targetGap, hasGroupHistory, hasPartHistory, reconcileImportedGroups } from "./model.js?v=r02";
import {
  uid,
  cn,
  parse,
  exportBook,
  check,
  raw,
  full,
  sum,
  total,
  uniq,
  split,
} from "./book.js?v=r02";

const $ = (id) => document.getElementById(id),
  app = $("app"),
  m = $("modal");
const title = "職業安全衛生管理計畫查核基準及配分";
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (s, a, id = "", c = "") =>
  `<button type="button" data-act="${a}" data-id="${id}" class="${c}">${esc(s)}</button>`;
const opt = (v, s, sel) =>
  `<option value="${esc(v)}" ${v == sel ? "selected" : ""}>${esc(s)}</option>`;
const now = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Taipei" }),
  ),
  cy = now.getFullYear(),
  cq = 1 + Math.floor(now.getMonth() / 3);
const tabs = ["計畫項目與負責人員", "查核基準及細項配分", "查核年度季別總覽"];
let savedNames = [],
  head,
  d,
  v,
  base,
  dirty = false,
  tab = 0,
  gi = 0,
  who = "",
  query = "",
  start = cy - 1,
  session = 0,
  timer,
  busy = false,
  expandedGroups = new Set();
const groups = () => d.groups,
  parts = () => groups().flatMap((g) => g.parts),
  people = () => uniq(parts().flatMap((p) => p.who)),
  group = (id) => groups().find((g) => g.id === id),
  part = (id) => parts().find((p) => p.id === id);
const newest = () => head.versions.find((x) => x.year === v.year)?.id === v.id;
const pct = (n) => (sum(d) ? ((100 * n) / sum(d)).toFixed(2) + "%" : "—");
const idate = (l) => l.year * 4 + l.q,
  sortLogs = (a) => a.sort((x, y) => idate(y) - idate(x)),
  logs = (id) => sortLogs(head.logs.filter((x) => x.g === id && !x.p));
const targetHistory = (g, p = null) =>
    filterTargetLogs(head.logs, g.id, hasSubitems(g) ? p?.id : null),
  season = (l) => (l ? l.year + " Q" + l.q : "尚無紀錄");
function popup(name, body, submit, del) {
  m.innerHTML = `<form><nav><h2>${esc(name)}</h2><i></i>${btn("關閉", "close")}</nav>${body}${submit ? `<footer>${del ? btn("刪除", "remove", "", "danger") : ""}<i></i><button class=ok>確認</button></footer>` : ""}</form>`;
  const form = m.querySelector("form");
  form.onsubmit = (e) => {
    e.preventDefault();
    if (submit) run(() => submit(Object.fromEntries(new FormData(form))));
  };
  if (name === "年度與版本") form.lastElementChild.remove();
  if (del) m.querySelector("[data-act=remove]").onclick = () => run(del);
  if (!m.open) m.showModal();
  m.scrollTop = 0;
}
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 3000);
}
async function run(f) {
  try {
    await f();
  } catch (e) {
    alert(e.message || e);
  }
}
function field(label, k, x = "", type = "text", attr = "") {
  return `<label>${label}<input name="${k}" value="${esc(x)}" type="${type}" ${attr}></label>`;
}
const area = (l, k, x = "", rows = 3) =>
  `<label>${l}<textarea name="${k}" rows="${rows}">${esc(x)}</textarea></label>`;
const number = (l, k, x, req = true) =>
  field(l, k, x, "number", 'min="0" step="any" ' + (req ? "required" : ""));
const yearInput = (y) =>
  field("年度", "year", y, "number", "required min=1900 max=9999");
function names(chosen) {
  return (
    `<div class=chips>${uniq([...head.names, ...chosen])
      .map(
        (n) =>
          `<label><input type=checkbox value="${esc(n)}" ${chosen.includes(n) ? "checked" : ""}>${esc(n)}</label>`,
      )
      .join("")}</div>` + field("另新增人員（多人以頓號分隔）", "extra")
  );
}
function chosen(f) {
  const a = uniq(
    [...m.querySelectorAll(".chips input:checked")]
      .map((b) => b.value)
      .concat(split(f.extra)),
  );
  return a;
}
function changed() {
  dirty = true;
  m.close();
  render();
}
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
function clean() {
  if (dirty) throw Error("請先儲存或取消本次修改。");
}
function ver(x) {
  return `${x.year} 年 · 第 ${x.n} 版`;
}
function diff(a, b) {
  const flat = (x) => {
    const map = new Map();
    x?.groups.forEach((g, i) => {
      map.set(g.id, [g.name, `第 ${i + 1} 項　${g.name}　備註：${g.note || ""}`]);
      g.parts.forEach((p, j) => {
        map.set(p.id, [
          g.name,
          `${j + 1}. ${p.name}　前次 ${p.old.join("、")}　本次 ${p.who.join("、")}　原始 ${p.base}／正式 ${p.score} 分　數量 ${p.count}　${p.note}`,
        ]);
        p.rows.forEach((r, k) =>
          map.set(r.id, [
            g.name + " " + p.name,
            `${k + 1}. ${r.h}　${r.t}　${r.shared ? "共用配分" : (r.v ?? "—")}　${r.n}`,
          ]),
        );
      });
    });
    return map;
  };
  const x = flat(a),
    y = flat(b),
    out = [];
  for (const k of uniq([...x.keys(), ...y.keys()])) {
    const u = x.get(k),
      w = y.get(k);
    if (u?.[1] !== w?.[1])
      out.push({
        label: (w || u)[0],
        before: u?.[1] || "",
        after: w?.[1] || "",
      });
  }
  return out;
}
function describe(a) {
  return (
    a
      .map(
        (r) =>
          `<div class=change><b>${esc(r.label)}</b>${r.before ? `<p class=old>${esc(r.before)}</p>` : ""}${r.after ? `<p class=new>${esc(r.after)}</p>` : ""}</div>`,
      )
      .join("") || "<p>分工及基準相同</p>"
  );
}
async function save(next = d, y = null, extra = null) {
  if (busy) return;
  check(next);
  const h = structuredClone(head),
    nonce = session;
  const target = y
    ? {
        year: y,
        id: uid(),
        n:
          1 +
          Math.max(
            0,
            ...h.versions.filter((x) => x.year === y).map((x) => x.n),
          ),
      }
    : v;
  if (y) {
    h.versions.unshift(target);
    h.versions.sort((a, b) => b.year - a.year || b.n - a.n);
  }
  if (extra) extra(h);
  h.names = uniq([
    ...h.names,
    ...next.groups.flatMap((g) => g.parts.flatMap((p) => p.who)),
  ]);
  h.rev++;
  const audit = {
    version: target.id,
    caption: ver(target),
    changes: y
      ? [{ label: "建立版本", before: v ? ver(v) : "", after: ver(target) }]
      : diff(base, next),
  };
  if (!y && JSON.stringify(h.names) !== JSON.stringify(savedNames))
    audit.changes.push({
      label: "基本人員名單",
      before: savedNames.join("、"),
      after: h.names.join("、"),
    });
  if (extra)
    audit.changes.push({
      label: "查核歷程",
      before: JSON.stringify(
        head.logs.filter(
          (l) => !h.logs.some((n) => JSON.stringify(n) === JSON.stringify(l)),
        ),
      ),
      after: JSON.stringify(
        h.logs.filter(
          (l) =>
            !head.logs.some((n) => JSON.stringify(n) === JSON.stringify(l)),
        ),
      ),
    });
  busy = true;
  app.inert = m.inert = true;
  try {
    await commit(head.rev, h, target.id, next, audit);
    if (nonce !== session) return;
    v = target;
    d = next;
    head = h;
    savedNames = [...h.names];
    base = structuredClone(d);
    dirty = false;
    m.close();
    if (y) {
      gi = 0;
      tab = 0;
      who = query = "";
    }
    render();
    toast("已儲存至 Firebase");
  } finally {
    busy = false;
    app.inert = m.inert = false;
  }
}
async function load(id) {
  clean();
  const nonce = session,
    x = await read(id);
  if (nonce !== session) return;
  if (!x) throw Error("讀取版本失敗");
  x.groups.forEach((g) => {
    if (typeof g.note !== "string") g.note = "";
  });
  head.logs ||= [];
  head.names ||= [];
  head.versions ||= [];
  check(x);
  savedNames = [...head.names];
  d = x;
  v = head.versions.find((r) => r.id === id);
  base = structuredClone(d);
  expandedGroups = new Set(d.groups.filter(hasSubitems).map((g) => g.id));
  gi = 0;
  who = query = "";
  render();
}
observeAuth(async (u) => {
  const nonce = ++session;
  dirty = false;
  head = d = v = base = null;
  tab = gi = 0;
  who = query = "";
  app.innerHTML = "";
  m.close();
  m.innerHTML = "";
  $("print").innerHTML = "";
  $("logout").hidden = !u;
  if (!u) {
    app.innerHTML = `<aside class=welcome><h1>${title}</h1><p>請使用原 EHS 管理者帳號。</p>${btn("Google 登入", "login", "", "ok")}</aside>`;
    return;
  }
  try {
    await verifyAdmin();
    const h = await read("index");
    if (nonce !== session) return;
    head = h || { rev: 0, names: [], versions: [], logs: [] };
    if (h) await load(h.versions[0].id);
    else
      app.innerHTML = `<aside class=welcome><h1>${title}</h1><p>首次建檔請選取更新包內的 Private／2025.xlsx。確認預覽後才會建立雲端資料。</p>${btn("匯入查核基準", "import", "", "ok")}</aside>`;
  } catch (e) {
    if (nonce === session)
      app.innerHTML = `<aside class=welcome>${esc(e.message)}　${btn("重新載入", "reload")}</aside>`;
  }
});
$("logout").onclick = () => {
  if (!dirty || confirm("放棄未儲存修改並登出？")) run(logout);
};
function historySummary(g, p) {
  const history = targetHistory(g, p);
  const done = history.filter(x => x.status === "已完成");
  const planned = history.filter(x => x.status === "預定").length;
  return {
    latest: season(done[0]),
    detail: targetGap(history, cy, cq) + " · 完成 " + done.length + " 次",
    planned: planned ? "預定 " + planned + " 筆" : ""
  };
}
function historyCell(g, p) {
  const {latest, detail, planned} = historySummary(g, p);
  const link = hasSubitems(g) ? btn(latest, "partLogs", p.id, "link") : btn(latest, "logs", g.id, "link");
  return `<td class=num>${link}<br><small>${detail}</small>${planned ? `<br><span class=planned>${planned}</span>` : ""}</td>`;
}
function printHistory(g, p) {
  const {latest, detail, planned} = historySummary(g, p);
  return [latest, detail, planned].filter(Boolean).join(" ／ ");
}
function overview() {
  const shown = groups()
    .map((g, i) => ({
      g,
      i,
      ps: g.parts.filter(
        (p) =>
          (!who || p.who.includes(who)) &&
          [g.name, g.note || "", p.name, ...p.old, ...p.who, p.note]
            .join(" ")
            .includes(query),
      ),
    }))
    .filter((o) => o.ps.length);
  const matches = shown.flatMap((x) => x.ps);
  const count = total(parts().map((p) => p.count)),
    num = parts()
      .flatMap((p) => p.rows)
      .filter((r) => r.v !== null).length;
  return (
    `<section>${["管理計畫", "分工列數", "總表數量", "正式配分", "本次負責人員"].map((t, i) => `<article>${t}<i></i><b>${[groups().length + " 項", parts().length + " 列", count + " 項", sum(d) + " 分", people().length + " 人"][i]}</b></article>`).join("")}</section>
 <aside><footer><select id=who>${
   opt("", "全部負責人", who) +
   people()
     .map((x) => opt(x, x, who))
     .join("")
 }</select>${search("搜尋項目或人員")}<i></i>${btn("人員名單", "roster")}${newest() ? btn("＋ 管理計畫", "group") : ""}</footer>
 ${who || query ? `<footer><strong>${esc(who)}　符合 ${matches.length} 列　${total(matches.map((p) => p.score))} 分　權重 ${pct(total(matches.map((p) => p.score)))}</strong><small>共同負責按完整配分列示</small></footer>` : ""}
 <div class=scroll><table class=overview><thead><tr>${["項次", "管理計畫項目", "管理計畫備註", "配分", "查核細項", "分項分", "前次負責人", "本次負責人", "權重", "數量", "最近完成／間隔", "補充說明"].map((t) => `<th>${t}</th>`).join("")}</tr></thead><tbody>` +
    shown
      .map(({ g, i, ps }) =>
        ps
          .map((p, j) => {
            const span = `rowspan="${ps.length}"`;
            return `<tr>${j ? "" : `<td ${span}>${cn(i + 1)}</td><td ${span}>${btn(g.name, "detail", i, "link")}${hasSubitems(g) && logs(g.id).length ? btn("大項舊紀錄 " + logs(g.id).length + " 筆", "logs", g.id, "tiny") : ""}${newest() ? btn("編輯名稱／備註", "group", g.id, "tiny") : ""}</td><td ${span}>${newest() ? `<textarea rows=1 aria-label="管理計畫備註" data-group-note="${g.id}">${esc(g.note || "")}</textarea>` : esc(g.note || "")}</td><td ${span} class=num>${full(g)}</td>`}
 <td>${newest() ? (p.name ? btn(p.name, "part", p.id, "link") : "—") : esc(p.name || "—")}</td><td>${g.parts.length > 1 ? p.score : "—"}</td><td>${esc(p.old.join("／") || "—")}</td>
 <td class="${p.old.join() !== p.who.join() ? "alter" : ""}">${p.who.map((n) => btn(n, "who", head.names.indexOf(n), "link")).join("／") || "—"}${newest() ? btn("編輯", "part", p.id, "tiny") : ""}</td><td>${pct(p.score)}</td><td>${p.count}</td>${historyCell(g, p)}
 <td>${newest() ? `<textarea rows=1 aria-label="補充說明" data-note="${p.id}">${esc(p.note)}</textarea>` : esc(p.note)}</td></tr>`;
          })
          .join(""),
      )
      .join("") +
    `</tbody></table></div><footer><strong>正式合計 ${sum(d)} 分</strong><i></i><small>淡黃表示人員異動　｜　總表 ${count} 項，明細 ${num} 個獨立配分格　｜　查核歷程跨年度共用</small></footer></aside>`
  );
}
function search(h) {
  return `<input id=search placeholder="${h}" value="${esc(query)}">${btn("查詢", "search")}${query ? btn("清除", "clear") : ""}`;
}
function mark(t) {
  return query
    ? String(t)
        .split(query)
        .map(esc)
        .join("<mark>" + esc(query) + "</mark>")
    : esc(t);
}
function details() {
  const sel = groups()[gi],
    edit = newest();
  return (
    `<div class=split><aside class=left><h3>管理計畫項目</h3>${groups()
      .map(
        (g, i) =>
          `<div data-act=detail data-id="${i}" class="${gi === i ? "sel" : ""}">${cn(i + 1)}　${esc(g.name)}<i></i><b>${full(g)}</b></div>`,
      )
      .join("")}</aside><div class=right>
 <nav>${search("跨項目搜尋查核重點")}<i></i>${btn("全部展開", "expand")}${btn("收合", "collapse")}</nav>` +
    (query ? groups() : [sel])
      .map((g) => {
        const body = g.parts
          .map((p, index) => {
            const show = !query || [g.name, p.name].join(" ").includes(query);
            const rows = p.rows.filter(
              (r) => show || [r.h, r.t, r.n].join(" ").includes(query),
            );
            if (!show && !rows.length) return "";
            const mismatch = raw(p) !== p.base;
            return `<details ${index === 0 || query ? "open" : ""}><summary>${mark(p.name || g.name)}　｜　明細 ${raw(p)} ／ 原始滿分 ${p.base} → 正式 ${p.score} 分 ${mismatch ? "<em>配分待核對</em>" : ""}</summary>
 <footer>本次負責人　${esc(p.who.join("、"))}<i></i>${edit ? btn("分工與配分", "part", p.id) + btn("＋ 查核重點", "addRow", p.id, "ok") : ""}</footer>
 <div class=scroll><table class=criteria><tr><th>查核細目</th><th>查核重點</th><th>配分</th><th>備註</th></tr>${rows.map((r) => `<tr data-row="${r.id}"><td>${edit && !query ? `<span draggable=true data-drag="${r.id}">⠿</span>` : ""}${mark(r.h)}</td><td>${mark(r.t)}</td><td>${r.shared ? "同上" : (r.v ?? "—")}${edit ? "<br>" + btn("編輯", "row", r.id, "tiny") : ""}</td><td>${mark(r.n)}</td></tr>`).join("")}</table></div></details>`;
          })
          .join("");
        return body
          ? `<nav><h2>${cn(groups().indexOf(g) + 1)}、${mark(g.name)}</h2><i></i>${btn(hasSubitems(g) ? "細項查核歷程" : "查核歷程", hasSubitems(g) ? "groupPartLogs" : "logs", g.id)}${edit ? btn("編輯大項", "group", g.id) + btn("＋ 分項", "newPart", g.id) : ""}</nav><footer>正式配分 ${full(g)} 分　｜　原始明細合計 ${total(g.parts.map(raw))} 分</footer>${body}`
          : "";
      })
      .join("") +
    "</div></div>"
  );
}

function grid() {
  const qs = Array.from({ length: 8 }, (_, k) => [
    start + Math.floor(k / 4),
    (k % 4) + 1,
  ]);
  const statusCell = (g, p, y, q, legacy = false) => {
    const hits = targetHistory(g, p).filter((l) => l.year === y && l.q === q);
    const pid = legacy ? "legacy" : p?.id || "-";
    const key = `${g.id}:${pid}:${y}:${q}`;
    if (legacy && !hits.length) return `<td class="${y === cy && q === cq ? "current" : ""}">—</td>`;
    return `<td class="${y === cy && q === cq ? "current" : ""}"><button class=slot data-act=slot data-id="${key}">${
      hits.length
        ? ["預定", "已完成"]
            .map((status, j) => {
              const n = hits.filter((l) => l.status === status).length;
              return n
                ? `<span class="${j ? "done" : "planned"}">${status}${n > 1 ? " ×" + n : ""}</span>`
                : "";
            })
            .join("")
        : "＋"
    }</button></td>`;
  };
  const targetRow = (g, p = null, label = "", legacy = false) => {
    const history = targetHistory(g, p),
      completed = history.find((l) => l.status === "已完成"),
      rowClass = p ? "subitem-row" : legacy ? "legacy-row" : "single-target-row";
    return `<tr class="${rowClass}"><td>${p ? `<span class=subitem-indent>↳</span>${esc(label || p.name)}` : legacy ? `R0.1 大項舊紀錄（未分配至細項）` : esc(label || g.name)}</td>${qs.map(([y, q]) => statusCell(g, p, y, q, legacy)).join("")}<td>${esc(season(completed))}</td><td>${targetGap(history, cy, cq)}</td></tr>`;
  };
  return (
    `<aside><footer>${btn("‹ 前一年", "prev")}<b>${start} – ${start + 1}</b>${btn("後一年 ›", "next")}${btn("本年度", "today")}<i></i><span class=planned>預定</span><span class=done>已完成</span><small>點選各大項或細項的季度格，可獨立登錄或查詢</small></footer>
 <div class=scroll><table class=grid><tr><th>管理計畫項目／查核細項</th>${qs.map(([y, q]) => `<th>${y}<br>Q${q}</th>`).join("")}<th>最近完成／間隔</th><th>間隔</th></tr>` +
    groups()
      .map((g, i) => {
        if (!hasSubitems(g)) return targetRow(g, null, `${cn(i + 1)}、${g.name}`);
        const expanded = expandedGroups.has(g.id);
        const rows = [`<tr class=group-row><td>${btn((expanded ? "▾" : "▸") + " " + cn(i + 1) + "、" + g.name, "toggleGroup", g.id, "link")}${newest() ? btn("編輯名稱／備註", "group", g.id, "tiny") : ""}<small>${g.parts.length} 個細項｜各自獨立查核</small>${g.note ? `<small class=group-note-preview>${esc(g.note)}</small>` : ""}</td><td colspan=8 class=group-no-aggregate>各細項分開管理；大項不合併季度狀態</td><td>—</td><td>—</td></tr>`];
        if (expanded) {
          rows.push(...g.parts.map((p) => targetRow(g, p)));
          if (logs(g.id).length) rows.push(targetRow(g, null, "", true));
        }
        return rows.join("");
      })
      .join("") +
    "</table></div></aside>"
  );
}
function render() {
  if (!groups()[gi]) gi = 0;
  if (!people().includes(who)) who = "";
  app.innerHTML = `<nav><h1>${title}</h1><small>R0.2.1</small><i></i><select id=ver>${head.versions.map((x) => opt(x.id, ver(x), v.id)).join("")}</select>${btn("年度與版本", "versions")}${btn("匯入", "import")}${btn("匯出 Excel", "export")}${btn("列印 / PDF", "print")}</nav>
 <div class=tabs>${tabs.map((t, i) => `<button data-act=tab data-id="${i}" class="${i === tab ? "active" : ""}">${i + 1}　${t}</button>`).join("")}<i></i><small id=state>${dirty ? "尚未儲存" : newest() ? "已儲存" : "歷史基準唯讀"}</small>${newest() ? btn("取消修改", "discard") + btn("儲存修改", "save", "", "ok") : ""}</div>
 ${parts().some((p) => raw(p) !== p.base) ? "<p class=warn>明細合計與原始滿分不符，請在查核基準核對。仍可儲存。</p>" : ""}
 ${[overview, details, grid][tab]()}`;
  $("ver").onchange = (e) => {
    let id = e.target.value;
    e.target.value = v.id;
    run(() => load(id));
  };
  if ($("who"))
    $("who").onchange = (e) => {
      who = e.target.value;
      render();
    };
  if ($("search"))
    $("search").onkeydown = (e) => {
      if (e.key === "Enter") action("search");
    };
  app.querySelectorAll("[data-note]").forEach((t) => {
    t.style.height = t.scrollHeight + 3 + "px";
    t.oninput = () => {
      part(t.dataset.note).note = t.value;
      dirty = true;
      $("state").textContent = "尚未儲存";
    };
  });
  app.querySelectorAll("[data-group-note]").forEach((t) => {
    t.style.height = t.scrollHeight + 3 + "px";
    t.oninput = () => {
      const g = group(t.dataset.groupNote);
      if (!g) return;
      g.note = t.value;
      dirty = true;
      $("state").textContent = "尚未儲存";
    };
  });
}
function logList(id, y, q, pid = null) {
  const g = group(id),
    p = pid ? part(pid) : null,
    items = filterTargetLogs(head.logs, id, pid).filter((l) => !y || (l.year == y && l.q == q));
  const titleText = p ? `${g.name} · ${p.name}` : hasSubitems(g) ? `${g.name} · R0.1 大項舊紀錄` : g.name;
  const addKey = [id, pid || "-", y || "", q || ""].join(":");
  popup(
    titleText + " · " + (y ? y + " Q" + q : "歷次查核"),
    `<footer>${!hasSubitems(g) || p ? btn("＋ 新增查核紀錄", "addLog", addKey, "ok") : ""} ${y ? btn("全部歷程", p ? "partLogs" : "logs", p?.id || id) : ""}<i></i>最近完成 ${season(items.find((x) => x.status === "已完成") || filterTargetLogs(head.logs, id, pid).find((x) => x.status === "已完成"))}</footer>` +
      (items
        .map(
          (l) =>
            `<div class=change><nav><b>${season(l)}</b><span class="${l.status === "預定" ? "planned" : "done"}">${l.status}</span><i></i>${btn("編輯", "editLog", l.id)}</nav>${esc(l.who.join("、"))}<p>${esc(l.note)}</p></div>`,
        )
        .join("") || "<p>此範圍尚無查核紀錄。</p>"),
  );
}
function logEdit(gid, pid, y, q, id) {
  clean();
  const g = group(gid),
    l = head.logs.find((x) => x.id === id),
    targetPart = pid ? part(pid) : null;
  if (hasSubitems(g) && !targetPart && !l)
    throw Error("此管理計畫含有獨立查核細項，請選擇要登錄的細項。");
  const yr = Number(y) || l?.year || cy;
  const years = uniq([
    yr,
    v.year,
    ...Array.from({ length: cy - 1989 + 16 }, (_, i) => 1990 + i),
  ]).sort((a, b) => b - a);
  const targetLabel = targetPart?.name || g.name;
  const targetWho = targetPart?.who || uniq(g.parts.flatMap((part) => part.who));
  const targetList = filterTargetLogs(head.logs, gid, targetPart?.id || null);
  popup(
    targetLabel,
    `<p>本筆紀錄只歸屬「${esc(targetLabel)}」，不會變更同大項其他細項的查核狀態。當次負責人員獨立保存。</p>
 <nav><select name=year>${years.map((a) => opt(a, a + " 年", yr)).join("")}</select><select name=q>${[1, 2, 3, 4].map((a) => opt(a, "Q" + a, q || l?.q || cq)).join("")}</select><select name=status>${["預定", "已完成"].map((a) => opt(a, a, l?.status || "預定")).join("")}</select></nav>
 <h3>當次負責人員</h3>${names(l?.who || targetWho)}${area("補充說明", "note", l?.note)}`,
    async (f) => {
      const list = chosen(f);
      if (!list.length) throw Error("請選取當次負責人員");
      const obj = {
        id: id || uid(),
        name: targetLabel,
        groupName: g.name,
        partName: targetPart?.name || "",
        g: gid,
        ...(targetPart ? { p: targetPart.id } : {}),
        year: +f.year,
        q: +f.q,
        status: f.status,
        who: list,
        note: f.note,
      };
      if (obj.status === "已完成" && idate(obj) > cy * 4 + cq)
        throw Error("未來季度請選預定。");
      if (
        targetList.some((r) => r.id !== id && idate(r) === idate(obj)) &&
        !confirm(
          "該細項／大項的季度已有紀錄。若要把預定改為已完成，請取消並編輯原紀錄。確定另存一筆？",
        )
      )
        return;
      await save(d, null, (h) => {
        h.names = uniq([...h.names, ...list]);
        h.logs = h.logs.filter((x) => x.id !== id).concat(obj);
      });
    },
    l
      ? async () => {
          if (confirm("刪除此筆查核紀錄？"))
            await save(
              d,
              null,
              (h) => (h.logs = h.logs.filter((x) => x.id !== id)),
            );
        }
      : null,
  );
}
function groupPartLogs(gid) {
  const g = group(gid);
  const body = g.parts.map((p) => {
    const history = filterTargetLogs(head.logs, gid, p.id);
    const latest = history.find((l) => l.status === "已完成");
    return `<div class=change><nav><b>${esc(p.name)}</b><i></i>${btn("查看／新增查核紀錄", "partLogs", p.id)}</nav><small>最近完成 ${season(latest)}　｜　完成 ${history.filter((l) => l.status === "已完成").length} 次　｜　${targetGap(history, cy, cq)}</small></div>`;
  }).join("");
  const legacy = logs(gid);
  popup(
    g.name + " · 細項查核歷程",
    body + (legacy.length ? `<div class=change><b>R0.1 大項舊紀錄（未分配至細項）</b><p>保留 ${legacy.length} 筆舊紀錄，不自動歸入任何細項。</p>${btn("查看舊紀錄", "logs", gid)}</div>` : ""),
  );
}

function groupEdit(g) {
  popup(
    "管理計畫項目",
    field("項目名稱", "name", g?.name, "text", "required") +
      area("管理計畫備註", "note", g?.note || "", 4) +
      (g ? "" : number("正式配分", "score", 0)),
    (f) => {
      if (!f.name.trim()) throw Error("請輸入名稱");
      if (g) {
        g.name = f.name.trim();
        g.note = f.note || "";
      } else {
        groups().push({
          id: uid(),
          name: f.name.trim(),
          note: f.note || "",
          parts: [
            {
              id: uid(),
              name: "",
              who: [],
              old: [],
              note: "",
              score: +f.score,
              base: +f.score,
              count: 0,
              rows: [],
            },
          ],
        });
        gi = groups().length - 1;
        tab = 1;
      }
      changed();
    },
    g
      ? () => {
          if (groups().length <= 1 || hasGroupHistory(head.logs, g.id))
            throw Error("須保留至少一項，且已有大項或細項查核歷程的管理計畫不可刪除。");
          if (confirm("確定移除此大項及其下所有查核重點？")) {
            d.groups = groups().filter((x) => x !== g);
            changed();
          }
        }
      : null,
  );
}
function partEdit(g, p) {
  popup(
    g.name,
    field("分項名稱（未分項可空白）", "name", p?.name) +
      field("前次負責人員", "old", p?.old.join("、")) +
      "<h3>本次負責人員</h3>" +
      names(p?.who || []) +
      `<div class=inputs>${number("原始滿分", "base", p?.base ?? 0)}${number("正式配分", "score", p?.score ?? 0)}${number("總表數量", "count", p?.count ?? 0)}</div><small>換算方式為原始得分 × 正式配分 ÷ 原始滿分。明細合計 ${p ? raw(p) : 0} 分。</small>` +
      area("補充說明", "note", p?.note),
    (f) => {
      if (!Number.isInteger(+f.count) || (!+f.base && +f.score))
        throw Error("數量須為整數，有正式配分時原始滿分須大於零。");
      const x = {
        name: f.name.trim(),
        who: chosen(f),
        old: split(f.old),
        base: +f.base,
        score: +f.score,
        count: +f.count,
        note: f.note,
      };
      head.names = uniq([...head.names, ...x.who]);
      if (p) Object.assign(p, x);
      else g.parts.push({ ...x, id: uid(), rows: [] });
      changed();
    },
    p && g.parts.length > 1
      ? () => {
          if (hasPartHistory(head.logs, p.id))
            throw Error("此分項已有查核歷程，為保留歷史資料不可刪除。");
          if (confirm("確定刪除此分項及全部明細？")) {
            g.parts = g.parts.filter((x) => x !== p);
            changed();
          }
        }
      : null,
  );
}
function rowEdit(p, r) {
  const i = p.rows.indexOf(r);
  popup(
    "查核細目與重點",
    area("查核細目", "h", r?.h, 2) +
      area("查核重點", "t", r?.t, 7) +
      number("細目配分（說明列可留白）", "v", r?.v ?? "", false) +
      `<small>${r?.shared ? "本列與前列共用配分，填入分數即改為獨立配分。" : "同一查核細目可有多筆重點。"}</small>` +
      area("備註", "n", r?.n),
    (f) => {
      if (!f.h.trim() && !f.t.trim()) throw Error("請輸入查核細目或重點");
      const x = {
        h: f.h,
        t: f.t,
        n: f.n,
        v: f.v === "" ? null : +f.v,
        shared: !!r?.shared && f.v === "",
      };
      if (r) Object.assign(r, x);
      else p.rows.push({ ...x, id: uid() });
      changed();
    },
    r
      ? () => {
          if (p.rows[i + 1]?.shared)
            throw Error("請先處理與此列共用配分的下一列。");
          if (confirm("刪除此筆查核重點？")) {
            p.rows.splice(i, 1);
            changed();
          }
        }
      : null,
  );
}
function importBook() {
  clean();
  popup(
    "匯入 Excel",
    yearInput(v?.year || 2025) +
      '<p>選取總表及各大項明細。只匯入基準與人員，查核歷程沿用雲端資料。</p><input type=file accept=".xlsx" required id=file>',
    async (f) => {
      const file = $("file").files[0],
        nonce = session;
      const parsed = await parse(file);
      if (session !== nonce || !m.open) return;
      const noteColumnIncluded = parsed.groupNotesIncluded;
      delete parsed.groupNotesIncluded;
      const x = parsed;
      const y = +f.year;
      if (!d && x.groups.length !== 16)
        throw Error("首次建檔請使用完整的 16 項查核基準。");
      const from = d;
      if (from) {
        reconcileImportedGroups(x.groups, from.groups, noteColumnIncluded);
        for (const g of x.groups) {
          const existing = from.groups.find((a) => a.id === g.id);
          if (existing && existing.name !== g.name && hasGroupHistory(head.logs, g.id) && !confirm(
            `項目名稱由「${existing.name}」變更為「${g.name}」，是否仍沿用原查核歷程？`,
          )) return;
        }
        check(x);
      } else {
        x.groups.forEach((g) => { if (typeof g.note !== "string") g.note = ""; });
      }
      popup(
        "預覽 · " + y + " 年",
        `<p>${x.groups.length} 大項　${x.groups.flatMap((g) => g.parts).length} 列分工　正式配分 ${sum(x)} 分。確認後另建版本，原版保留。</p><table><tr><th>項目／分項</th><th>負責人</th><th>明細／原始 → 正式</th></tr>${x.groups.map((g) => g.parts.map((p) => `<tr><td>${esc(p.name || g.name)}</td><td>${esc(p.who.join("、"))}</td><td>${raw(p)} ／ ${p.base} → ${p.score} ${raw(p) !== p.base ? "⚠" : ""}</td></tr>`).join("")).join("")}</table>`,
        () => save(x, y),
      );
    },
  );
}
function versions() {
  const vs = head.versions;
  popup(
    "年度與版本",
    `<p>以 ${ver(v)} 為來源建立副本。跨年度會將本次負責人帶入前次欄位，保留原分工供調整。</p>${yearInput(v.year)}<footer><button class=ok>建立年度／修訂版</button>${btn("修改紀錄", "changes")}</footer>
 <h3>版本比較</h3>${[0, 1].map((i) => `<label>${i ? "新版" : "舊版"}<select id="comp${i}">${vs.map((r) => opt(r.id, ver(r), i ? v.id : vs.find((a) => a.id !== v.id)?.id)).join("")}</select></label>`).join("")}${btn("比較差異", "compare")}<div id=diff></div>`,
    (f) => {
      clean();
      const x = structuredClone(d);
      if (+f.year !== v.year)
        for (const g of x.groups) for (const p of g.parts) p.old = [...p.who];
      return save(x, +f.year);
    },
  );
}

function printForm() {
  popup(
    "列印或另存 PDF",
    `<p>列印目前版本，包含尚未儲存的畫面內容。</p><select name=scope>${opt("overview", "分工總表")}${opt("all", "總表及全部查核基準")}${opt("grid", "季別總覽")}${groups()
      .map((g) => opt(g.id, g.name))
      .join("")}</select>`,
    (f) => {
      const scope = f.scope;
      let content = "";
      if (scope === "overview" || scope === "all") {
        content =
          "<table><tr><th>項目／分項</th><th>管理計畫備註</th><th>前次</th><th>本次</th><th>配分</th><th>權重</th><th>數量</th><th>最近完成／間隔</th><th>說明</th></tr>" +
          groups()
            .map((g) =>
              g.parts
                .map(
                  (p) =>
                    `<tr>${[g.name + " " + p.name, g.note || "", p.old.join("、"), p.who.join("、"), p.score, pct(p.score), p.count, printHistory(g, p), p.note].map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`,
                )
                .join(""),
            )
            .join("") +
          `</table>正式合計 ${sum(d)} 分`;
      }
      if (scope === "grid")
        content =
          grid().split("<div class=scroll>")[1].split("</table>")[0] +
          "</table>";
      for (const g of groups().filter(
        (g) => scope === "all" || scope === g.id,
      )) {
        content +=
          `<h2 class="${scope === "all" ? "break" : ""}">${esc(g.name)}　${full(g)} 分</h2>${g.note ? `<p>管理計畫備註：${esc(g.note)}</p>` : ""}` +
          g.parts
            .map(
              (p) =>
                `<h3>${esc(p.name)}　${esc(p.who.join("、"))}　原始 ${p.base} → 正式 ${p.score} 分</h3><table><thead><tr><th width="22%">細目</th><th>查核重點</th><th width="9%">配分</th><th width="16%">備註</th></tr></thead>${p.rows.map((r) => `<tr><td>${esc(r.h)}</td><td>${esc(r.t)}</td><td>${r.shared ? "同上" : (r.v ?? "—")}</td><td>${esc(r.n)}</td></tr>`).join("")}</table>`,
            )
            .join("");
      }
      $("print").innerHTML = `<h1>${title}　${ver(v)}</h1>` + content;
      m.close();
      window.print();
    },
  );
}
async function action(a, id) {
  if (a === "login") return login();
  if (a === "reload") return location.reload();
  if (a === "close") return m.close();
  if (a === "import") return importBook();
  if (a === "tab") {
    tab = +id;
    query = who = "";
    return render();
  }
  if (a === "detail") {
    gi = +id;
    tab = 1;
    query = "";
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (a === "search" || a === "clear") {
    query = a === "clear" ? "" : $("search").value.trim();
    return render();
  }
  if (a === "expand" || a === "collapse") {
    document.querySelectorAll("details").forEach((x) => (x.open = a === "expand"));
    expandedGroups = a === "expand" ? new Set(groups().filter(hasSubitems).map((g) => g.id)) : new Set();
    return render();
  }
  if (a === "who") {
    who = head.names[+id];
    query = "";
    return render();
  }
  if (a === "save" && dirty) return save();
  if (a === "save") return toast("目前沒有未儲存的修改");
  if (a === "discard") {
    if (dirty && confirm("放棄尚未儲存的修改？")) {
      dirty = false;
      head.names = [...savedNames];
      d = structuredClone(base);
      render();
    }
    return;
  }
  if (a === "versions") {
    clean();
    return versions();
  }
  if (a === "compare") {
    const [x, y] = await Promise.all([
      read($("comp0").value),
      read($("comp1").value),
    ]);
    $("diff").innerHTML = describe(diff(x, y));
    return;
  }
  if (a === "changes") {
    const list = Array.from({ length: head.rev }, (_, k) => head.rev - k);
    popup(
      "修改紀錄",
      `<select id=rev>${list.map((n) => opt(n, "儲存序號 " + n)).join("")}</select><div id=changes></div>`,
    );
    const show = () =>
      run(async () => {
        const r = await read("change_" + $("rev").value);
        $("changes").innerHTML =
          `<p>${esc(r.caption)}　${esc(r.at?.toDate?.().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" }))}</p>` +
          describe(r.changes);
      });
    $("rev").onchange = show;
    return show();
  }
  if (a === "print") return printForm();
  if (a === "export") {
    const file = `查核基準及配分_${v.year}_V${v.n}.xlsx`;
    const data = await exportBook(d, sortLogs([...head.logs]), v.year);
    const link = document.createElement("a");
    link.download = file;
    link.href = URL.createObjectURL(new Blob([data]));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  if (a === "prev" || a === "next" || a === "today") {
    start = a === "today" ? cy - 1 : start + (a === "prev" ? -1 : 1);
    return render();
  }
  if (a === "logs") return logList(id);
  if (a === "groupPartLogs") return groupPartLogs(id);
  if (a === "partLogs") {
    const p = part(id);
    const g = groups().find((item) => item.parts.some((x) => x.id === id));
    return logList(g.id, undefined, undefined, p.id);
  }
  if (a === "toggleGroup") {
    if (expandedGroups.has(id)) expandedGroups.delete(id);
    else expandedGroups.add(id);
    return render();
  }
  if (a === "slot") {
    const [gid, rawPid, y, q] = id.split(":");
    const pid = rawPid === "-" || rawPid === "legacy" ? null : rawPid;
    const g = group(gid);
    const target = filterTargetLogs(head.logs, gid, pid).filter((l) => l.year == y && l.q == q);
    return target.length
      ? logList(gid, y, q, pid)
      : logEdit(gid, pid, y, q);
  }
  if (a === "addLog") {
    const [gid, rawPid, y, q] = id.split(":");
    return logEdit(gid, rawPid === "-" || rawPid === "legacy" ? null : rawPid, y, q);
  }
  if (a === "editLog") {
    const l = head.logs.find((r) => r.id === id);
    return logEdit(l.g, l.p || null, l.year, l.q, id);
  }
  if (a === "roster") {
    return popup(
      "人員名單",
      "<p>每行一人。修改候選名單不會變更既有分工與過去查核人員。</p>" +
        area("可選人員", "names", head.names.join("\n"), 10),
      (f) => {
        head.names = uniq([...split(f.names), ...people()]);
        changed();
      },
    );
  }
  if (!newest()) return;
  if (a === "group") return groupEdit(group(id));
  if (a === "part")
    return partEdit(
      groups().find((g) => g.parts.includes(part(id))),
      part(id),
    );
  if (a === "newPart") return partEdit(group(id));
  if (a === "addRow") return rowEdit(part(id));
  if (a === "row") {
    const p = parts().find((p) => p.rows.some((r) => r.id === id));
    return rowEdit(
      p,
      p.rows.find((r) => r.id === id),
    );
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b && !busy) run(() => action(b.dataset.act, b.dataset.id));
});
let drag;
app.ondragstart = (e) => {
  drag = e.target.dataset.drag;
  if (drag) e.dataTransfer.setData("text/plain", drag);
};
app.ondragover = (e) => {
  if (drag && e.target.closest("[data-row]")) e.preventDefault();
};
app.ondragend = () => (drag = null);
app.ondrop = (e) => {
  const to = e.target.closest("[data-row]")?.dataset.row;
  if (!drag || !to || to === drag) return;
  e.preventDefault();
  const p = parts().find((p) => p.rows.some((r) => r.id === drag)),
    rows = p.rows;
  const i = rows.findIndex((r) => r.id === drag),
    j = rows.findIndex((r) => r.id === to);
  if (j < 0) return toast("限同一分項內調整順序");
  if ([i, j].some((n) => rows[n].shared || rows[n + 1]?.shared))
    return toast("共用配分的列需保持相鄰，請先拆分配分。");
  rows.splice(j, 0, rows.splice(i, 1)[0]);
  drag = null;
  changed();
};
