export function hasSubitems(group) {
  const parts = Array.isArray(group?.parts) ? group.parts : [];
  return parts.length > 1 || parts.some((part) => String(part?.name || '').trim() !== '');
}

export function targetLogs(allLogs, groupId, partId = null) {
  return (Array.isArray(allLogs) ? allLogs : [])
    .filter((log) => log.g === groupId && (partId ? log.p === partId : !log.p))
    .sort((a, b) => (b.year * 4 + b.q) - (a.year * 4 + a.q));
}

export function targetRows(groups) {
  return (Array.isArray(groups) ? groups : []).flatMap((group) => {
    if (hasSubitems(group)) {
      return group.parts.map((part) => ({
        groupId: group.id,
        partId: part.id,
        groupName: group.name,
        label: part.name || group.name,
        group,
        part,
      }));
    }
    const part = group.parts?.[0] || null;
    return [{
      groupId: group.id,
      partId: null,
      groupName: group.name,
      label: group.name,
      group,
      part,
    }];
  });
}

export function targetGap(logs, currentYear, currentQuarter) {
  const latest = (Array.isArray(logs) ? logs : [])
    .filter((log) => log.status === '已完成')
    .sort((a, b) => (b.year * 4 + b.q) - (a.year * 4 + a.q))[0];
  if (!latest) return '—';
  const elapsed = currentYear * 4 + currentQuarter - (latest.year * 4 + latest.q);
  return elapsed === 0 ? '本季' : elapsed > 0 ? `${elapsed} 季` : '未來季別';
}

export function hasGroupHistory(allLogs, groupId) {
  return (Array.isArray(allLogs) ? allLogs : []).some((log) => log.g === groupId);
}

export function hasPartHistory(allLogs, partId) {
  return (Array.isArray(allLogs) ? allLogs : []).some((log) => log.p === partId);
}

export function reconcileImportedGroups(importedGroups, existingGroups, hasGroupNoteColumn) {
  const allowPositionalMatch = importedGroups.length === existingGroups.length;
  for (const [index, imported] of importedGroups.entries()) {
    const existing = existingGroups.find((group) => group.id === imported.id)
      || existingGroups.find((group) => group.name === imported.name)
      || (allowPositionalMatch ? existingGroups[index] : null);
    if (!existing) {
      if (typeof imported.note !== 'string') imported.note = '';
      continue;
    }
    imported.id = existing.id;
    if (!hasGroupNoteColumn) imported.note = existing.note || '';
    imported.parts.forEach((part, index) => {
      const oldPart = existing.parts.find((old) => old.name === part.name) || existing.parts[index];
      if (oldPart) part.id = oldPart.id;
    });
  }
  return importedGroups;
}
