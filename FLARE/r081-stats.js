/* FLARE R0.8.2 – read-only annual interference-event statistics, by area (工廠) and date.
 * Data source: ② original positive interference records + date/area approval metadata.
 * This script never writes Firebase, alters events, or edits the existing excludedDays list.
 */
(function (global) {
  'use strict';

  const validDate = (value, year) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    if (y !== Number(year) || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
  };

  const nonempty = value => String(value ?? '').trim();
  const hasValidApprovalDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    validDate(date, Number(date.slice(0, 4)));

  /**
   * Each group is one 工廠 and one date; a 工廠 may have many 廠處/pipes on the date.
   * No one-day count is repeated for each 廠處. The report does NOT show annual totals.
   * Original departments outside the report's configured rows remain untouched and uncounted.
   */
  function summarize(year, records, areaMeta, areaOf, displayedFacilities) {
    const rows = Array.isArray(records) ? records : [];
    const meta = areaMeta && typeof areaMeta === 'object' ? areaMeta : {};
    const allowed = new Set(Array.isArray(displayedFacilities) ? displayedFacilities : []);
    const areaFor = typeof areaOf === 'function' ? areaOf : () => '';
    const yearNum = Number(year);
    const legacyApprovals = new Map();
    const datesByArea = new Map();

    // Preserve historical metadata fallback. Mixed historical approvals are ambiguous;
    // they may NEVER be used to infer that an unconfirmed day was approved.
    for (const row of rows) {
      if (!row || row.kind !== 'interference' || !validDate(row.date, yearNum)) continue;
      const area = areaFor(row.factory);
      if (!area) continue;
      const key = `${row.date}|${area}`;
      if (!legacyApprovals.has(key)) legacyApprovals.set(key, { dates: new Set(), docs: new Set() });
      const old = legacyApprovals.get(key);
      if (nonempty(row.approvalDate)) old.dates.add(nonempty(row.approvalDate));
      if (nonempty(row.approvalDoc)) old.docs.add(nonempty(row.approvalDoc));
    }

    for (const row of rows) {
      if (!row || row.kind !== 'interference' || !validDate(row.date, yearNum)) continue;
      const facility = nonempty(row.factory);
      if (!allowed.has(facility)) continue;
      const amount = Number(row.amount);
      if (row.amount === null || row.amount === undefined || row.amount === '' ||
        !Number.isFinite(amount) || amount <= 0 || row.needsReview === true) continue;
      const area = areaFor(facility);
      if (!area) continue;
      if (!datesByArea.has(area)) datesByArea.set(area, new Set());
      datesByArea.get(area).add(row.date);
    }

    const byArea = Object.create(null);
    for (const [area, datesSet] of datesByArea.entries()) {
      const dates = [...datesSet].sort((a, b) => b.localeCompare(a));
      let approved = 0;
      let unapproved = 0;
      const approvedDates = [];
      for (const date of dates) {
        const key = `${date}|${area}`;
        const info = Object.prototype.hasOwnProperty.call(meta, key) &&
          meta[key] && typeof meta[key] === 'object' ? meta[key] : null;
        const old = legacyApprovals.get(key);
        const dateSpecified = info && Object.prototype.hasOwnProperty.call(info, 'approvalDate');
        const docSpecified = info && Object.prototype.hasOwnProperty.call(info, 'approvalDoc');
        const approvalDate = dateSpecified ? nonempty(info.approvalDate) :
          (old && old.dates.size === 1 ? [...old.dates][0] : '');
        const approvalDoc = docSpecified ? nonempty(info.approvalDoc) :
          (old && old.docs.size === 1 ? [...old.docs][0] : '');
        if (hasValidApprovalDate(approvalDate) && approvalDoc) { approved++; approvedDates.push(date); }
        else unapproved++;
      }
      byArea[area] = { dates, approvedDates, approved, unapproved };
    }
    return { byArea };
  }

  global.FlareR081 = Object.freeze({ summarize });
})(typeof window !== 'undefined' ? window : globalThis);
