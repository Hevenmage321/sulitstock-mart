export const marketStorageKey = 'sulitstock-cart';

export function readMarketRecord(storage, { reportParseError = false } = {}) {
  const raw = storage.getItem(marketStorageKey);
  if (raw === null) return { version: 1, items: [], orders: [], schedules: [] };
  let record;
  try {
    record = JSON.parse(raw);
  } catch (error) {
    if (reportParseError) throw error;
    return null;
  }
  return normalizeMarketRecord(record);
}

function normalizeMarketRecord(record) {
  if (record?.version !== 1 || !Array.isArray(record.items)) return null;
  if (record.orders !== undefined && !Array.isArray(record.orders)) return null;
  if (record.schedules !== undefined && !Array.isArray(record.schedules)) return null;
  return { ...record, orders: record.orders ?? [], schedules: record.schedules ?? [] };
}

