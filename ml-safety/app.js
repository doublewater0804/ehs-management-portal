import {
  observeAuth,
  verifyAdmin,
  read,
  commit,
  login,
  logout,
} from "./cloud.js";

const $ = (id) => document.getElementById(id),
  app = $("app"),
  m = $("modal"),
  esc = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  uid = () => crypto.randomUUID();
const btn = (label, act, id = "", cls = "") =>
    `<button type="button" class="${cls}" data-act="${act}" data-id="${id}">${esc(label)}</button>`,
  opt = (v, t, sel) =>
    `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(t)}</option>`;
let d,
  head,
  vid,
  base,
  mode = 0,
  filter = "",
  dirty = false,
  epoch = 0,
  busy = false,
  timer,
  drag;
const types = ["groups", "people", "tasks", "notes"],
  labels = ["組別", "人員", "業務", "備註"],
  views = ["分工總覽", "依人員", "依組別", "依業務", "依廠處"],
  title = "麥寮工安組業務分工",
  get = (k, id, x = d) => x[k].find((o) => o.id === id),
  hist = () => vid !== head.versions[0]?.id;
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 3200);
}
function validate(x) {
  const seen = new Set();
  if (!/^\d{4}-\d\d-\d\d$/.test(x.date) || !Number.isFinite(Date.parse(x.date)))
    throw Error("請填寫生效日期");
  for (const k of types)
    for (const o of x[k]) {
      if (
        typeof o.id !== "string" ||
        !/^[\w-]+$/.test(o.id) ||
        seen.has(o.id) ||
        typeof (o.name ?? o.text) !== "string" ||
        !(o.name ?? o.text).trim()
      )
        throw Error("資料格式或名稱有誤");
      seen.add(o.id);
      if (
        (k === "groups" &&
          (!Array.isArray(o.dept) ||
            !o.dept.length ||
            o.dept.some((t) => typeof t !== "string" || !t.trim()))) ||
        (k === "people" && !get("groups", o.g, x)) ||
        (k === "tasks" &&
          (!get("people", o.p, x) || typeof o.note !== "string"))
      )
        throw Error("請檢查廠處、人員與業務歸屬");
    }
  if (new Blob([JSON.stringify(x)]).size > 850000)
    throw Error("版本內容過大，請縮短補充說明。");
}
function changed() {
  dirty = true;
  if ($("state")) $("state").textContent = "尚未儲存";
}
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
function popup(t, body, submit, del = false) {
  m.innerHTML = `<form><footer><h2>${esc(t)}</h2><i></i>${btn("關閉", "close")}</footer>${body}${submit ? `<footer>${del ? btn("刪除", "remove", "", "red") : ""}<i></i><button class="ok">確認</button></footer>` : ""}</form>`;
  m.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    if (submit) run(() => submit(Object.fromEntries(new FormData(e.target))));
  };
  if (!m.open) m.showModal();
}
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    alert(e.message || String(e));
  }
}
function start() {
  app.innerHTML = `<aside class="box"><h1>${title}</h1><p>首次建檔請選取更新包中 Private 資料夾的 2027.json。核對分工後按「儲存分工」，即可在其他裝置使用。</p><input type=file id=seed accept=".json"></aside>`;
  $("seed").onchange = (e) =>
    run(async () => {
      const nonce = epoch,
        x = JSON.parse(await e.target.files[0].text());
      if (nonce !== epoch) return;
      validate(x);
      d = x;
      vid = undefined;
      base = null;
      changed();
      render();
    });
}
async function load(id) {
  const nonce = epoch,
    x = await read(id);
  if (nonce !== epoch) return;
  if (!x) throw Error("找不到版本資料");
  validate(x);
  base = structuredClone(x);
  d = x;
  vid = id;
  mode = 0;
  filter = "";
  dirty = false;
  render();
}
observeAuth(async (u) => {
  const nonce = ++epoch;
  m.close();
  m.innerHTML = "";
  $("paper").innerHTML = "";
  dirty = false;
  d = base = head = vid = null;
  mode = 0;
  filter = "";
  $("logout").hidden = !u;
  app.innerHTML = "";
  if (!u) {
    app.innerHTML = `<aside class="box"><h1>${title}</h1><p>請使用 EHS 管理者帳號登入。</p>${btn("Google 登入", "login", "", "ok")}</aside>`;
    return;
  }
  try {
    await verifyAdmin();
    const h = await read("index");
    if (epoch !== nonce) return;
    head = h || { rev: 0, versions: [] };
    if (h) await load(h.versions[0].id);
    else start();
  } catch (e) {
    if (epoch === nonce)
      app.innerHTML = `<aside class="box">${esc(e.message)}<p>${btn("重新載入", "reload")}</p></aside>`;
  }
});
$("logout").onclick = () => {
  if (!dirty || confirm("放棄尚未儲存的修改並登出？")) run(logout);
};
async function save(date) {
  if (busy || hist()) return;
  const nonce = epoch,
    x = structuredClone(d),
    id = date || !vid ? uid() : vid,
    h = structuredClone(head);
  if (date) x.date = date;
  validate(x);
  if (id !== vid) h.versions.unshift({ id, date: x.date });
  h.rev++;
  busy = true;
  app.inert = true;
  m.inert = true;
  try {
    await commit(head.rev, h, id, x);
    if (epoch !== nonce) return;
    head = h;
    vid = id;
    base = structuredClone(x);
    d = x;
    dirty = false;
    m.close();
    render();
    toast("已儲存至 Firebase");
  } finally {
    busy = false;
    app.inert = false;
    m.inert = false;
  }
}
function choices() {
  return [
    [],
    d.people.map((p) => [p.id, p.name]),
    d.groups.map((g) => [g.id, g.name]),
    d.tasks.map((t) => [t.id, t.text]),
    [...new Set(d.groups.flatMap((g) => g.dept))].map((a) => [a, a]),
  ][mode];
}
function handle(k, id) {
  return hist()
    ? ""
    : `<span draggable="true" data-kind="${k}" data-key="${id}" title="拖曳調整，或點選文字編輯">⠿</span>`;
}
function table(print = false) {
  const ro = print || hist(),
    match = (i, v) => print || mode !== i || !filter || filter === v;
  let s =
    '<table><thead><tr><th style="width:17%">事業部（廠處）</th><th style="width:12%">督導人員</th><th style="width:45%">個人重點業務</th><th>補充說明</th></tr></thead><tbody>';
  d.groups.forEach((g, idx) => {
    if (
      !match(2, g.id) ||
      (!print && mode === 4 && filter && !g.dept.includes(filter))
    )
      return;
    let rows = [];
    for (const p of d.people.filter((p) => p.g === g.id && match(1, p.id))) {
      const ts = d.tasks.filter((t) => t.p === p.id && match(3, t.id));
      if (!ts.length && !match(3, "")) continue;
      if (!ts.length) ts.push(null);
      ts.forEach((t, i) => rows.push({ t, p, i, n: ts.length }));
    }
    if (!rows.length) {
      if (!match(1, "") || !match(3, "")) return;
      rows.push({});
    }
    rows.forEach(({ p, t, i, n }, j) => {
      s += `<tr class="c${idx % 3} ${!i ? "start" : ""}" data-g="${g.id}" data-p="${p?.id || ""}" data-t="${t?.id || ""}">`;
      if (!j)
        s += `<td class="block" rowspan="${rows.length}">${ro ? esc(g.name) : btn(g.name, "groups", g.id, "link")}\n${esc(g.dept.join("\n"))}</td>`;
      if (!i)
        s += `<td class="block" rowspan="${n || 1}">${!p ? "尚無人員" : print ? esc(p.name) : handle("people", p.id) + btn(p.name, "people", p.id, "link")}</td>`;
      s += !t
        ? '<td colspan="2">—</td>'
        : `<td>${ro ? esc(`${i + 1}. ${t.text}`) : handle("tasks", t.id) + btn(`${i + 1}. ${t.text}`, "tasks", t.id, "link")}</td><td>${ro ? esc(t.note) : `<textarea aria-label="${esc(p.name)} 第${i + 1}項補充說明" rows="1" data-note="${t.id}">${esc(t.note)}</textarea>`}</td>`;
      s += "</tr>";
    });
  });
  return s + "</tbody></table>";
}
function render() {
  const ro = hist(),
    opts = choices();
  if (!opts.some(([v]) => v === filter)) filter = "";
  app.innerHTML = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h1>${title}</h1><small>R0.1</small><i></i>${vid ? btn("歷史版本", "history") + btn("版本比較", "compare") + (ro ? btn("返回最新版", "latest", "", "ok") : btn("＋ 建立新版本", "version")) : ""}${btn("匯出報表 ▾", "export")}</div>
 <section>${["督導組別", "督導人員", "重點業務", "生效日期"].map((l, i) => `<article>${l}<b>${[d.groups.length + " 組", d.people.length + " 人", d.tasks.length + " 項", d.date.replaceAll("-", "/")][i]}</b></article>`).join("")}</section>
 <aside><nav>${views.map((t, i) => btn(t, "view", i, mode === i ? "active" : "")).join("")}<i></i><small id="state">${ro ? "歷史版本・唯讀" : dirty ? "尚未儲存" : "已儲存"}</small>${
   ro
     ? ""
     : labels
         .slice(0, 3)
         .map((l, i) => btn("＋ " + l, types[i]))
         .join("") +
       btn("取消", "cancel") +
       btn("儲存分工", "save", "", "ok")
 }</nav>
 ${mode ? `<nav><select id="filter">${opt("", "全部") + opts.map(([v, t]) => opt(v, t, filter)).join("")}</select></nav>` : ""}
 <div class="scroll">${table()}</div></aside><aside><nav><h2>分工備註</h2><i></i>${ro ? "" : btn("＋ 新增備註", "notes")}</nav>${d.notes.map((o, i) => `<footer data-n="${o.id}">${handle("notes", o.id)}<b>註 ${i + 1}</b><div>${esc(o.text)}</div>${ro ? "" : btn("編輯", "notes", o.id) + btn("刪除", "deleteNote", o.id)}</footer>`).join("")}</aside>`;
  if (mode)
    $("filter").onchange = (e) => {
      filter = e.target.value;
      render();
    };
  app.querySelectorAll("textarea").forEach((a) => {
    a.style.height = a.scrollHeight + 2 + "px";
    a.oninput = () => {
      get("tasks", a.dataset.note).note = a.value;
      changed();
      if (a.scrollHeight > a.clientHeight)
        a.style.height = a.scrollHeight + 2 + "px";
    };
  });
}

function remove(k, id) {
  if (
    (k === "groups" && d.people.some((p) => p.g === id)) ||
    (k === "people" && d.tasks.some((t) => t.p === id))
  )
    throw Error("請先移轉所屬人員或業務。");
  if (confirm("確定刪除此項？儲存分工後才會生效。")) {
    d[k] = d[k].filter((o) => o.id !== id);
    m.close();
    changed();
    render();
  }
}
function edit(k, id) {
  const o = get(k, id) || {},
    label = labels[types.indexOf(k)],
    field = ["groups", "people"].includes(k) ? "name" : "text";
  let html = `<label>${label}${field === "name" ? "名稱" : "內容"}<textarea name="${field}" rows="${field === "name" ? 1 : 4}" required>${esc(o[field])}</textarea></label>`;
  if (k === "groups")
    html += `<label>事業部及廠處（每行一項）<textarea name="dept" rows=6 required>${esc(o.dept?.join("\n"))}</textarea></label>`;
  if (k === "people" || k === "tasks") {
    const p = k === "people",
      list = p ? d.groups : d.people,
      key = p ? "g" : "p";
    if (!list.length) throw Error("請先建立" + (p ? "組別" : "人員"));
    html += `<label>${p ? "督導組別" : "負責人"}<select name="${key}">${list.map((a) => opt(a.id, a.name, o[key] || (mode === (p ? 2 : 1) ? filter : ""))).join("")}</select></label>`;
    if (p && id)
      html +=
        "<h2>個人重點業務</h2>" +
        d.tasks
          .filter((t) => t.p === id)
          .map(
            (t) =>
              `<p>${esc(t.text)}<br><small style="white-space:pre-wrap">${esc(t.note)}</small></p>`,
          )
          .join("");
  }
  popup(
    (id ? "編輯" : "新增") + label,
    html,
    (f) => {
      f[field] = f[field].trim();
      if (!f[field]) throw Error("內容不可空白");
      if (k === "groups") {
        f.dept = f.dept
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
        if (!f.dept.length) throw Error("請填寫廠處");
      }
      if (id) Object.assign(o, f);
      else
        d[k].push({ id: uid(), ...f, ...(k === "tasks" ? { note: "" } : {}) });
      m.close();
      changed();
      filter = "";
      render();
    },
    !!id,
  );
  m.querySelector("[data-act=remove]")?.addEventListener("click", () =>
    run(() => remove(k, id)),
  );
}
function diff(a, b) {
  const changes = [];
  for (const k of types) {
    const describe = (x, o) =>
      k === "groups"
        ? o.name + " " + o.dept.join("、")
        : k === "people"
          ? o.name + " ／ " + get("groups", o.g, x).name
          : k === "tasks"
            ? get("people", o.p, x).name +
              " ／ " +
              o.text +
              (o.note ? "（" + o.note + "）" : "")
            : o.text;
    for (const o of a[k]) {
      const n = get(k, o.id, b);
      if (!n) changes.push(["刪除", describe(a, o)]);
      else if (
        o.g !== n.g ||
        o.p !== n.p ||
        Object.keys(o).some(
          (key) => JSON.stringify(o[key]) !== JSON.stringify(n[key]),
        )
      )
        changes.push([
          o.g !== n.g || o.p !== n.p ? "移轉" : "修改",
          describe(a, o) + " → " + describe(b, n),
        ]);
    }
    for (const n of b[k])
      if (!get(k, n.id, a)) changes.push(["新增", describe(b, n)]);
    const common = (x, y) =>
      x[k]
        .filter((o) => get(k, o.id, y))
        .map((o) => o.id)
        .join(",");
    if (common(a, b) !== common(b, a))
      changes.push(["排序", labels[types.indexOf(k)] + "順序調整"]);
  }
  return (
    changes
      .map(([l, t]) => `<p class="diff ${l}"><b>${l}</b>　${esc(t)}</p>`)
      .join("") || "<p>兩版分工內容相同。</p>"
  );
}
function compare() {
  const vs = head.versions;
  if (vs.length < 2) throw Error("建立第二個版本後即可比較。");
  popup(
    "版本比較",
    ["原版本", "新版本"]
      .map(
        (l, i) =>
          `<label>${l}<select id="v${i}">${vs.map((v) => opt(v.id, v.date, vs[1 - i].id)).join("")}</select></label>`,
      )
      .join("") + '<div id="changes"></div>',
  );
  let seq = 0;
  function update() {
    const n = ++seq;
    run(async () => {
      const el = $("changes");
      el.textContent = "讀取中…";
      const [a, b] = await Promise.all([
        read($("v0").value),
        read($("v1").value),
      ]);
      if (n === seq) el.innerHTML = diff(a, b);
    });
  }
  $("v0").onchange = $("v1").onchange = update;
  update();
}
async function action(act, id) {
  if (act === "login") return login();
  if (act === "reload") return location.reload();
  if (act === "close") return m.close();
  if (act === "view") {
    mode = +id;
    filter = "";
    return render();
  }
  if (act === "history")
    return popup(
      "歷史版本",
      head.versions
        .map(
          (v, i) =>
            `<p>${btn(v.date + (i ? "" : "　最新版"), "open", v.id)}</p>`,
        )
        .join(""),
    );
  if (act === "open" || act === "latest") {
    if (dirty && !confirm("放棄未儲存的修改並切換版本？")) return;
    m.close();
    return load(id || head.versions[0].id);
  }
  if (act === "compare") return compare();
  if (act === "export")
    return popup(
      "匯出完整分工表",
      `<p>${d.date}　全部組別${dirty ? "（含尚未儲存的修改）" : ""}</p>${btn("Excel", "xlsx")} ${btn("Word 核定格式", "docx")} ${btn("列印／另存 PDF", "print")}<p>Word 保留三欄及備註，不含補充說明。Excel 和 PDF 包含補充說明。</p>`,
    );
  if (act === "print") {
    m.close();
    $("paper").innerHTML =
      `<h2>${title}　${d.date}</h2>` +
      table(true) +
      d.notes.map((n, i) => `<p>註 ${i + 1}　${esc(n.text)}</p>`).join("");
    window.print();
    return;
  }
  if (["xlsx", "docx"].includes(act)) {
    m.close();
    toast("正在產生報表…");
    const r = await import("./reports.js");
    await r.download(d, act);
    return toast("已產生報表");
  }
  if (hist()) return;
  if (types.includes(act)) return edit(act, id);
  if (act === "deleteNote") return remove("notes", id);
  if (act === "cancel" && dirty && confirm("取消這次所有未儲存的修改？")) {
    dirty = false;
    if (base) {
      d = structuredClone(base);
      render();
    } else start();
  }
  if (act === "save") return save();
  if (act === "version") {
    popup(
      "建立新版本",
      `<p>將目前畫面（含未儲存修改）存為最新版，原先已儲存的版本將保留為唯讀。建立後立即切換，不排程。</p><label>新生效日期（須晚於 ${d.date}）<input type=date required name=date></label>`,
      (f) => {
        if (f.date <= d.date) throw Error("請選擇較晚的生效日期");
        return save(f.date);
      },
    );
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b && !busy) run(() => action(b.dataset.act, b.dataset.id));
});
window.onafterprint = () => ($("paper").innerHTML = "");
app.ondragstart = (e) => {
  drag = null;
  if (!e.target.dataset.kind) return;
  drag = e.target.dataset;
  e.dataTransfer.setData("text/plain", drag.key);
};
const target = (e) =>
  drag &&
  e.target.closest(drag.kind === "notes" ? "footer[data-n]" : "tr[data-g]");
function clear() {
  app.querySelector(".over")?.classList.remove("over");
}
app.ondragover = (e) => {
  const row = target(e);
  clear();
  if (row) {
    e.preventDefault();
    row.classList.add("over");
  }
};
app.ondragend = () => {
  clear();
  drag = null;
};
app.ondrop = (e) => {
  const row = target(e);
  if (!row || hist()) return;
  e.preventDefault();
  clear();
  const { kind: k, key } = drag;
  drag = null;
  const { g, p, t, n } = row.dataset,
    to = k === "notes" ? n : k === "people" ? p : t;
  if (key === to || (k === "tasks" && !p)) return;
  const a = d[k],
    o = get(k, key);
  if (!o) return;
  if (k === "tasks") o.p = p;
  if (k === "people") o.g = g;
  a.splice(a.indexOf(o), 1);
  const rect = row.getBoundingClientRect(),
    after = e.clientY > rect.top + rect.height / 2;
  a.splice(
    to ? a.findIndex((o) => o.id === to) + Number(after) : a.length,
    0,
    o,
  );
  changed();
  render();
};
