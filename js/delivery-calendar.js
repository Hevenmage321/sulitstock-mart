import { offersById, productsById, suppliersById } from './catalog-records.js';
import { inventoryFromOrders } from './market-state.js';
import { resolvePhoto } from './product-photos.js';
import { deliveryConflict, operatingDays, quoteIssues, recurringQuote } from './recurring-purchases.js';
import { addDays, manilaDate, occurrencesInRange, validDate, weekday } from './recurrence.js';

export function mondayOf(date) {
  return addDays(date, -((weekday(date) + 6) % 7));
}

export function moveMonth(date, offset) {
  const month = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + offset;
  if (month < 12 || month >= 9999 * 12) return date;
  const format = number => `${String(Math.floor(number / 12)).padStart(4, '0')}-${String(number % 12 + 1).padStart(2, '0')}-01`;
  const first = format(month);
  const last = addDays(format(month + 1), -1);
  return `${first.slice(0, 8)}${String(Math.min(Number(date.slice(8)), Number(last.slice(8)))).padStart(2, '0')}`;
}

export function monthBounds(date) {
  const first = `${date.slice(0, 7)}-01`;
  const last = new Date(`${first}T00:00:00Z`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return { first, last: last.toISOString().slice(0, 10) };
}

export function monthGrid(date) {
  const start = mondayOf(monthBounds(date).first);
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function estimateFulfillmentDate(createdAt, supplier, leadTimeHours = supplier?.delivery.leadTimeHours) {
  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) return null;
  const lead = Number(leadTimeHours?.[1] ?? 0);
  const estimate = new Date(timestamp + (Number.isFinite(lead) ? Math.max(0, lead) : 0) * 3600000);
  let date = manilaDate(estimate);
  if (supplier) {
    const days = operatingDays(supplier);
    while (days.length && !days.includes(weekday(date))) date = addDays(date, 1);
  }
  return date;
}

export const calendarStatuses = {
  planned: 'Planned recurring', oneTime: 'Confirmed one-time', recurring: 'Confirmed recurring',
  transit: 'In transit', completed: 'Completed', pickup: 'Scheduled pickup', attention: 'Needs review',
};

function committedEvent(order, group) {
  const supplier = suppliersById.get(group.supplierId);
  const date = [group.plannedDate, group.estimatedDate].find(validDate)
    ?? estimateFulfillmentDate(order.createdAt, supplier, group.leadTimeHours);
  const recurring = Boolean(order.recurringOccurrenceId);
  const pickup = group.method === 'Pickup';
  const status = group.status === 'completed' ? 'completed' : group.status === 'delivery' ? 'transit'
    : pickup ? 'pickup' : recurring ? 'recurring' : 'oneTime';
  return {
    id: order.recurringOccurrenceId ?? group.id, date, status, recurring, pickup, committed: true,
    supplierId: group.supplierId, supplierName: group.name ?? supplier?.name,
    method: group.methodLabel ?? group.method, reference: order.id, lines: group.lines,
    subtotal: group.subtotal, fee: group.deliveryFee, total: group.subtotal + group.deliveryFee,
    ready: group.status === 'pickup', tracking: group.status,
  };
}

export function deliveryEvents({ orders = [], schedules = [] }, from, to, today = manilaDate()) {
  const committed = orders.flatMap(order => (order.suppliers ?? [])
    .filter(group => group.status !== 'cancelled').map(group => committedEvent(order, group)));
  // A recorded purchase consumes its occurrence even if that order is later cancelled.
  const purchased = new Set(orders.map(order => order.recurringOccurrenceId).filter(Boolean));
  const inventory = inventoryFromOrders(orders);
  const planned = [];
  const start = from > today ? from : today;
  for (const schedule of schedules) {
    if (schedule.status !== 'active') continue;
    for (const group of schedule.groups) {
      const supplier = suppliersById.get(group.supplierId);
      if (!supplier) continue;
      const dates = occurrencesInRange(schedule, group, start, to, operatingDays(supplier));
      if (!dates.length) continue;
      const quote = recurringQuote(schedule, group, inventory);
      const costIssue = quoteIssues(schedule, group, quote, inventory)[0];
      const lines = group.lines.map(({ offerId, quantity }) => {
        const offer = offersById.get(offerId);
        const product = productsById.get(offer.productId);
        return { offerId, productId: product.id, image: resolvePhoto(product, offer), name: product.name, unit: product.unit, quantity };
      });
      for (const occurrence of dates) {
        if (purchased.has(occurrence.id)) continue;
        const timingIssue = deliveryConflict(supplier, occurrence.date, today);
        const issue = timingIssue ? `Delivery date needs review: ${timingIssue}.` : costIssue;
        const pickup = group.method === 'Pickup';
        planned.push({
          id: occurrence.id, date: occurrence.date, status: issue ? 'attention' : pickup ? 'pickup' : 'planned',
          recurring: true, pickup, committed: false, issue,
          supplierId: supplier.id, supplierName: supplier.name,
          method: quote.groups[0]?.fulfillment?.label ?? group.method,
          reference: schedule.name, scheduleId: schedule.id, lines,
          subtotal: quote.cartError ? null : quote.totals.subtotal,
          fee: quote.deliveryTotal, total: issue ? null : quote.payable,
        });
      }
    }
  }
  return [...committed.filter(event => event.date && event.date >= from && event.date <= to), ...planned]
    .sort((a, b) => a.date.localeCompare(b.date) || Number(b.committed) - Number(a.committed)
      || a.supplierName.localeCompare(b.supplierName) || a.id.localeCompare(b.id));
}

export function filterDeliveries(events, { kind, supplier, method }) {
  return events.filter(event =>
    (kind === 'all' || (kind === 'confirmed' && event.committed)
      || (kind === 'planned' && !event.committed) || (kind === 'completed' && event.status === 'completed'))
    && (!supplier || event.supplierId === supplier)
    && (!method || event.pickup === (method === 'pickup')));
}

export function deliverySpending(events, today) {
  let upcoming = 0;
  let committed = 0;
  let projected = 0;
  let unpriced = 0;
  for (const event of events) {
    if (event.date >= today && event.status !== 'completed' && !event.issue) upcoming++;
    if (event.committed) committed += event.total;
    else if (event.total === null) unpriced++;
    else projected += event.total;
  }
  return { upcoming, committed, projected, total: committed + projected, unpriced };
}
