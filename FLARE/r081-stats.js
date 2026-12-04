/* FLARE R0.8.1 – read-only annual interference-event day statistics.
 * Source: R0.7/R0.8 interference records and date+area approval metadata.
 * Classification is based on completed approval date AND document number;
 * this module never edits excludedDays, original events, or Firestore data.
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

  function summarize(year, records, areaMeta, areaOf, displayedFacilities) {
    const byFacility = Object.create(null);
    const allowed = new Set(Array.isArray(displayedFacilities) ? displayedFacilities : []);
    const rows = Array.isArray(records) ? records : [];
    const meta = areaMeta && typeof areaMeta === 'object' ? areaMeta : {};
    const uniqueDays = new Set();
    const legacyApprovals = new Map();
    const yearNum = Number(year);
    const areaFor = typeof areaOf === 'function' ? areaOf : () => '';

    // Collect historical approval values only as a compatibility fallback.
    // Conflicting nonempty legacy values MUST NOT be treated as an approval.
    for (const row of rows) {
      if (!row || row.kind !== 'interference' || !validDate(row.date, yearNum)) continue;
      const area = areaFor(row.factory);
      if (!area) continue;
      const key = `${row.date}|${area}`;
      if (!legacyApprovals.has(key)) legacyApprovals.set(key, { dates: new Set(), docs: new Set() });
      const entry = legacyApprovals.get(key);
      if (String(row.approvalDate || '').trim()) entry.dates.add(String(row.approvalDate).trim());
      if (String(row.approvalDoc || '').trim()) entry.docs.add(String(row.approvalDoc).trim());
    }

    let approvedTotal = 0;
    let unapprovedTotal = 0;
    for (const row of rows) {
      if (!row || row.kind !== 'interference' || !validDate(row.date, yearNum)) continue;
      const factory = String(row.factory || '').trim();
      // Only count departments actually displayed in the original annual report.
      if (!allowed.has(factory)) continue;
      const amount = Number(row.amount);
      // null, empty, zero, negative, and unconfirmed legacy entries are invalid.
      if (row.amount === null || row.amount === undefined || row.amount === '' ||
          !Number.isFinite(amount) || amount <= 0 || row.needsReview === true) continue;
      const area = areaFor(factory);
      if (!area) continue;
      const dayKey = `${row.date}|${factory}`;
      if (uniqueDays.has(dayKey)) continue;
      uniqueDays.add(dayKey);

      const areaKey = `${row.date}|${area}`;
      const hasMeta = Object.prototype.hasOwnProperty.call(meta, areaKey);
      const info = hasMeta && meta[areaKey] && typeof meta[areaKey] === 'object' ? meta[areaKey] : null;
      const old = legacyApprovals.get(areaKey);
      // Explicit metadata is authoritative even if its fields have been cleared.
      // A property explicitly cleared to '' overrides legacy values; a truly
      // absent property (e.g. old metadata containing submitDate only) falls back.
      const dateSpecified = info && Object.prototype.hasOwnProperty.call(info, 'approvalDate');
      const docSpecified = info && Object.prototype.hasOwnProperty.call(info, 'approvalDoc');
      const approvalDate = dateSpecified ? String(info.approvalDate || '').trim() :
        (old && old.dates.size === 1 ? [...old.dates][0] : '');
      const approvalDoc = docSpecified ? String(info.approvalDoc || '').trim() :
        (old && old.docs.size === 1 ? [...old.docs][0] : '');
      const approved = validDate(approvalDate, Number(approvalDate.slice(0,4))) && !!approvalDoc;

      if (!byFacility[factory]) byFacility[factory] = { approved: 0, unapproved: 0 };
      byFacility[factory][approved ? 'approved' : 'unapproved']++;
      if (approved) approvedTotal++;
      else unapprovedTotal++;
    }
    return { byFacility, approvedTotal, unapprovedTotal };
  }

  global.FlareR081 = Object.freeze({ summarize });
})(typeof window !== 'undefined' ? window : globalThis);
