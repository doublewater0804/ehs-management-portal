import { hasSubitems, targetRows } from "./model.js?v=r02";
function cn(n) {
  return n <= 10
    ? "一二三四五六七八九十"[n - 1]
    : n < 20
      ? "十" + cn(n - 10)
      : n < 100
        ? cn(Math.floor(n / 10)) + "十" + (n % 10 ? cn(n % 10) : "")
        : String(n);
}
const split = (x) =>
  x
    .split(/[、/／,，\n]+/)
    .map((a) => a.trim())
    .filter(Boolean);
const total = (arr) => +arr.reduce((a, b) => a + Number(b || 0), 0).toFixed(6);
const raw = (p) => total(p.rows.map((r) => r.v));
const full = (g) => total(g.parts.map((p) => p.score));
const sum = (d) => total(d.groups.map(full));
const uniq = (a) => [...new Set(a)];
const uid = () => crypto.randomUUID();
const keyOk = (v) => /^[\w-]{1,80}$/.test(v);
function check(d) {
  const ids = new Set();
  for (const g of d.groups) {
    if (!g.name || !g.parts.length) throw Error("請檢查大項名稱與分項");
    for (const p of g.parts)
      if (!Number.isInteger(p.count) || (!p.base && p.score))
        throw Error("請檢查數量和原始滿分。");
    for (const obj of [g, ...g.parts, ...g.parts.flatMap((p) => p.rows)]) {
      if (!keyOk(obj.id) || ids.has(obj.id)) throw Error("編號重複或格式錯誤");
      ids.add(obj.id);
    }
  }
  if (!d.groups.length) throw Error("未找到管理計畫項目");
}
async function parse(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const root = wb.worksheets[0],
    groups = [];
  if (!root || !root.getCell("B1").text.includes("管理計畫"))
    throw Error("請選擇含查核總表及各項工作表的 Excel");
  const groupNotesIncluded = root.getCell("P1").text.trim() === "管理計畫備註";
  const num = (c, blank = null) => {
    if (!c.text.trim() || c.text.trim() === "-") return blank;
    const v = Number(c.text);
    if (!Number.isFinite(v) || v < 0)
      throw Error(c.worksheet.name + " " + c.address + " 配分或數量格式錯誤");
    return v;
  };
  let g;
  for (let n = 2; n <= root.rowCount; n++) {
    const c = (k) => root.getCell(k + n),
      t = (k) => c(k).master.text.trim();
    if (!t("A") || !t("B") || t("A") === "合計") continue;
    if (c("A").master.address === c("A").address) {
      g = {
        id: t("N") || "g" + (groups.length + 1),
        name: t("B"),
        note: groupNotesIncluded ? t("P") : undefined,
        parts: [],
        sheet: t("A"),
        declared: num(c("C")),
      };
      groups.push(g);
    }
    const score = num(c("E"), num(c("C")));
    if (score == null) throw Error("總表第 " + n + " 列缺少配分");
    g.parts.push({
      id: t("O") || g.id + "p" + g.parts.length,
      name: t("D").replace(/^[-－]$/, ""),
      score,
      base: num(c("L")),
      count: num(c("J"), 0),
      old: split(t("F").replace(/^[-－]$/, "")),
      who: split(t("G").replace(/^[-－]$/, "")),
      note: t("K"),
      rows: [],
    });
  }
  for (const [i, item] of groups.entries()) {
    const s = wb.worksheets.find((x) => x.name.trim() === item.sheet.trim());
    if (!s || !s.getCell("B2").text.includes("查核重點"))
      throw Error("缺少或無法識別工作表 " + item.sheet);
    let part = 0;
    for (let j = 3; j <= s.rowCount; j++) {
      const c = (k) => s.getCell(k + j),
        t = (k) => c(k).master.text.trim();
      const h = t("A"),
        text = t("B");
      if (
        (!h && !text && !t("D")) ||
        /^(合計|比例換算|原始合計|正式配分)/.test(h)
      )
        continue;
      if (t("E")) part = Number(t("E")) - 1;
      else if (
        item.parts.length > 1 &&
        /^[(（][一二三四五六七八九十]+[)）]/.test(h)
      )
        part = item.parts.findIndex(
          (_, k) =>
            h.slice(1).startsWith(cn(k + 1) + ")") ||
            h.slice(1).startsWith(cn(k + 1) + "）"),
        );
      const p = item.parts[part];
      if (!p) throw Error(s.name + " 工作表第 " + j + " 列無法判定分項");
      const shared = c("C").master.address !== c("C").address;
      p.rows.push({
        id: t("F") || item.id + "r" + j,
        h,
        t: text,
        v: shared ? null : num(c("C")),
        n: t("D"),
        shared,
      });
    }
    for (const [j, p] of item.parts.entries()) {
      if (p.base === null)
        p.base =
          item.sheet === "六" && j === 0 && p.score === 5
            ? 20
            : item.sheet === "十三" && p.score === 30
              ? 65
              : p.score;
    }
    if (item.declared !== null && item.declared !== full(item))
      throw Error("第 " + item.sheet + " 項總分與分項合計不符，請核對總表");
    delete item.declared;
    delete item.sheet;
  }
  const d = { groups };
  check(d);
  return { ...d, groupNotesIncluded };
}
function exportBook(d, logs, year) {
  const wb = new ExcelJS.Workbook();
  function sheet(name, widths) {
    const s = wb.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
      pageSetup: {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: "1:1",
      },
    });
    widths.forEach((v, i) => (s.getColumn(i + 1).width = v));
    return s;
  }
  function line(s, vals, head = false) {
    const r = s.addRow(vals);
    let height = 1;
    vals.forEach((x, i) => {
      const c = r.getCell(i + 1),
        w = s.getColumn(i + 1).width;
      c.font = {
        name: "Microsoft JhengHei",
        size: 11,
        bold: head,
        color: { argb: head ? "FFFFFFFF" : "FF203850" },
      };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: {
          argb: head ? "FF234764" : r.number % 2 ? "FFF1F6FB" : "FFFFFFFF",
        },
      };
      c.border = { bottom: { style: "thin", color: { argb: "FFCAD9E6" } } };
      c.alignment = { vertical: "middle", wrapText: true };
      if (typeof x === "string")
        height = Math.max(
          height,
          x
            .split("\n")
            .reduce(
              (a, t) => a + Math.max(1, Math.ceil((t.length * 2) / w)),
              0,
            ),
        );
    });
    r.height = Math.min(409, 12 + height * 18);
    return r.number;
  }
  const s = sheet(
    "查核基準(含配分)",
    [7, 42, 10, 22, 10, 18, 18, 3, 12, 10, 22, 12, 12, 40, 40, 35],
  );
  line(
    s,
    [
      "項次",
      "職業安全衛生管理計畫項目",
      "項目配分",
      "查核細項",
      "細項配分",
      "前次分項負責人員",
      "本次分項負責人員",
      "",
      "配分權重",
      "項目數量",
      "補充說明",
      "原始滿分",
      "明細合計",
      "項目ID",
      "分項ID",
      "管理計畫備註",
    ],
    true,
  );
  s.getColumn(14).hidden = s.getColumn(15).hidden = true;
  let end = 2 + total(d.groups.map((g) => g.parts.length));
  d.groups.forEach((g, i) => {
    const start = s.rowCount + 1,
      detail = sheet(cn(i + 1), [32, 93, 13, 24, 9, 40]);
    detail.getColumn(5).hidden = detail.getColumn(6).hidden = true;
    detail.pageSetup.printTitlesRow = "1:2";
    line(detail, [cn(i + 1) + "、" + g.name, "", "", "", "", ""], true);
    detail.mergeCells("A1:D1");
    line(
      detail,
      ["查核細目", "查核重點", "細目配分", "備註", "分項", "細目ID"],
      true,
    );
    g.parts.forEach((p, j) => {
      const n = s.rowCount + 1,
        multi = g.parts.length > 1;
      line(s, [
        cn(i + 1),
        g.name,
        full(g),
        p.name || "-",
        multi ? p.score : null,
        p.old.join("/"),
        p.who.join("/"),
        "",
        {
          formula: "IFERROR(" + (multi ? "E" : "C") + n + "/$C$" + end + ",0)",
          result: sum(d) ? p.score / sum(d) : 0,
        },
        p.count,
        p.note,
        p.base,
        raw(p),
        g.id,
        p.id,
        g.note || "",
      ]);
      s.getCell("I" + n).numFmt = "0.00%";
      const first = detail.rowCount + 1;
      for (const r of p.rows) line(detail, [r.h, r.t, r.v, r.n, j + 1, r.id]);
      for (let k = 0; k < p.rows.length; k++) {
        let last = k;
        while (last + 1 < p.rows.length && p.rows[last + 1].h === p.rows[k].h)
          last++;
        if (last > k) detail.mergeCells(first + k, 1, first + last, 1);
        k = last;
      }
      for (let k = 0; k < p.rows.length; k++) {
        let last = k;
        while (last + 1 < p.rows.length && p.rows[last + 1].shared) last++;
        if (last > k) detail.mergeCells(first + k, 3, first + last, 3);
        k = last;
      }
    });
    if (s.rowCount > start)
      for (let col = 1; col <= 3; col++)
        s.mergeCells(start, col, s.rowCount, col);
    if (s.rowCount > start) s.mergeCells(start, 16, s.rowCount, 16);
    const rawSum = total(g.parts.map(raw));
    line(
      detail,
      [
        "原始合計",
        "",
        detail.rowCount > 2
          ? { formula: "SUM(C3:C" + detail.rowCount + ")", result: rawSum }
          : 0,
        "",
      ],
      true,
    );
    line(
      detail,
      [
        "正式配分",
        g.parts
          .map((p) => `${p.name || g.name}　${p.base} → ${p.score}`)
          .join("\n"),
        full(g),
        "",
      ],
      true,
    );
  });
  line(
    s,
    [
      "合計",
      "",
      { formula: `SUM(C2:C${end - 1})`, result: sum(d) },
      "",
      "",
      "",
      "",
      "",
      { formula: `SUM(I2:I${end - 1})`, result: sum(d) ? 1 : 0 },
      {
        formula: `SUM(J2:J${end - 1})`,
        result: total(d.groups.flatMap((g) => g.parts.map((p) => p.count))),
      },
    ],
    true,
  );
  s.getCell("I" + end).numFmt = "0.00%";
  const years = uniq([year, ...logs.map((l) => l.year)]).sort();
  const periods = years.flatMap((y) => [1, 2, 3, 4].map((q) => y + " Q" + q));
  const grid = sheet("歷年查核總覽", [58, ...periods.map(() => 15)]);
  line(grid, ["管理計畫／獨立查核細項", ...periods], true);
  const targets = targetRows(d.groups).map((target) => ({
    label: target.partId ? `${target.groupName}／${target.label}` : target.groupName,
    history: logs.filter((l) => l.g === target.groupId && (target.partId ? l.p === target.partId : !l.p)),
  }));
  for (const g of d.groups.filter(hasSubitems)) {
    const legacy = logs.filter((l) => l.g === g.id && !l.p);
    if (legacy.length)
      targets.push({ label: `${g.name}／R0.1大項舊紀錄（未分配至細項）`, history: legacy });
  }
  targets.forEach(({ label, history }) =>
    line(grid, [
      label,
      ...periods.map((period) =>
        history
          .filter((l) => period === l.year + " Q" + l.q)
          .map((l) => l.status)
          .join("\n"),
      ),
    ]),
  );
  const log = sheet("查核歷程明細", [42, 38, 12, 10, 14, 34, 50]);
  line(
    log,
    ["查核當時大項", "查核細項", "年度", "季別", "狀態", "當次負責人", "補充說明"],
    true,
  );
  logs.forEach((l) => {
    const g = d.groups.find((x) => x.id === l.g);
    const p = l.p ? g?.parts.find((x) => x.id === l.p) : null;
    line(log, [
      l.groupName || g?.name || l.name,
      l.partName || p?.name || (g && hasSubitems(g) && !l.p ? "R0.1大項舊紀錄（未分配）" : ""),
      l.year,
      "Q" + l.q,
      l.status,
      l.who.join("、"),
      l.note,
    ]);
  });
  return wb.xlsx.writeBuffer();
}

export {
  cn,
  uid,
  full,
  sum,
  total,
  raw,
  parse,
  exportBook,
  uniq,
  split,
  check,
};
