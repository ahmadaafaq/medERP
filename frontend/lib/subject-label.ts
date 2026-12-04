/**
 * Normalizes `sub_addinfo` (alphanumeric subject code like `BNC501`, `BCS064`)
 * and discards blank/placeholder values or duplicates matching the numeric `code`.
 */
export function cleanSubjectAddInfo(subAddInfo: unknown, subCode?: unknown): string {
  const addInfo = String(subAddInfo ?? '').trim();
  if (!addInfo) return '';
  const low = addInfo.toLowerCase();
  if (low === 'null' || low === 'undefined' || addInfo === '-') return '';
  const code = String(subCode ?? '').trim();
  if (code && addInfo.toLowerCase() === code.toLowerCase()) return '';
  return addInfo;
}

/**
 * Formats the display label `(${sub_addinfo}) - ${name}` when a distinct alphanumeric
 * code exists (e.g. `(BNC501) - COI`), or falls back cleanly to `${name}`.
 */
export function formatSubjectHeaderLabel(name: unknown, subAddInfo?: unknown, code?: unknown): string {
  const rawName = String(name ?? '').trim();
  const rawCode = String(code ?? '').trim();
  const addInfo = cleanSubjectAddInfo(subAddInfo, rawCode);

  if (addInfo) {
    if (rawName.toUpperCase().startsWith(`(${addInfo.toUpperCase()})`)) {
      return rawName;
    }
    if (
      rawName &&
      rawName.toUpperCase() !== rawCode.toUpperCase() &&
      rawName.toUpperCase() !== addInfo.toUpperCase()
    ) {
      return `(${addInfo}) - ${rawName}`;
    }
    return `(${addInfo})`;
  }

  if (rawName && rawName.toUpperCase() !== rawCode.toUpperCase()) {
    return rawName;
  }
  return '';
}
