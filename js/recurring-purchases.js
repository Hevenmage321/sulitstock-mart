import { offersById, productsById, suppliersById } from './catalog-records.js';
import { buildCheckout } from './checkout.js';
import { locationsById } from './locations.js';
import { applyInventory } from './market-state.js';
import { validateQuantity } from './procurement.js';
import { addDays, frequencies, manilaDate, nextOccurrence, occurrencesInRange, validDate, weekday, weekdays } from './recurrence.js';

export function operatingDays(supplier) {
  const [first, last] = supplier.operatingHours.split(' ')[0].split('–').map(day => weekdays.indexOf(day));
  return weekdays.map((_, index) => index).filter(day => first <= last ? day >= first && day <= last : day >= first || day <= last);
}

export function leadDays(supplier) {
  return Math.max(1, Math.ceil(supplier.delivery.leadTimeHours[1] / 24));
}

function reviewDateFor(supplier, date) {
  const days = operatingDays(supplier);
  let reviewDate = addDays(date, -leadDays(supplier));
  while (!days.includes(weekday(reviewDate))) reviewDate = addDays(reviewDate, -1);
  return reviewDate;
}

export function deliveryConflict(supplier, date, today) {
  if (!operatingDays(supplier).includes(weekday(date))) return `closed on ${weekdays[weekday(date)]}`;
  if (reviewDateFor(supplier, date) < today) return `allow ${leadDays(supplier)} calendar day(s) of lead time and an open supplier day for review`;
  return '';
}

export function nextAvailableDate(supplier, today, from = today) {
  let date = [from, addDays(today, leadDays(supplier))].sort().at(-1);
  while (deliveryConflict(supplier, date, today)) date = addDays(date, 1);
  return date;
}

export function groupOccurrence(schedule, group) {
  return nextOccurrence(schedule, group, operatingDays(suppliersById.get(group.supplierId)));
}

export function recurringQuote(schedule, group, inventory) {
  return buildCheckout(group.lines.map(line => ({ ...line, selected: true })),
    locationsById.get(schedule.destinationId), new Map([[group.supplierId, group.method]]), inventory);
}

export function quoteIssues(schedule, group, model, inventory = new Map()) {
  const issues = [];
  for (const line of group.lines) {
    const offer = applyInventory(offersById.get(line.offerId), inventory);
    const error = validateQuantity(offer, line.quantity);
    if (error) {
      const { name, unit } = productsById.get(offer.productId);
      issues.push(`${name}: ${offer.availableStock} ${unit} available, minimum ${offer.minimumOrderQuantity} ${unit}, step ${offer.quantityIncrement} ${unit}.`);
    }
  }
  if (!issues.length && model.payable === null) {
    const option = model.groups[0]?.options.find(item => item.method === group.method);
    issues.push(option?.reason ?? 'The selected fulfillment method is unavailable.');
  }
  return issues;
}

export function scheduleCosts(schedule, inventory, today, projectMonthly) {
  const quotes = schedule.groups.map(group => recurringQuote(schedule, group, inventory));
  const hasProducts = quotes.length > 0 && quotes.every(quote => !quote.cartError);
  const hasDelivery = hasProducts && quotes.every(quote => quote.payable !== null);
  const subtotal = hasProducts ? quotes.reduce((sum, quote) => sum + quote.totals.subtotal, 0) : null;
  const delivery = hasDelivery ? quotes.reduce((sum, quote) => sum + quote.deliveryTotal, 0) : null;
  const total = hasDelivery ? subtotal + delivery : null;
  let monthly = null;
  if (hasDelivery && projectMonthly) {
    const year = addDays(today, 364);
    const projected = schedule.groups.reduce((sum, group, index) => {
      const supplier = suppliersById.get(group.supplierId);
      const count = occurrencesInRange(schedule, group, today, year, operatingDays(supplier)).length;
      return sum + quotes[index].payable * count;
    }, 0);
    monthly = Math.round(projected / 12);
  }
  return { quotes, subtotal, delivery, total, monthly };
}

export function scheduleEstimate(schedule, inventory, today = manilaDate()) {
  const { subtotal, delivery, total, monthly } = scheduleCosts(schedule, inventory, today, true);
  return total === null ? null : { subtotal, delivery, total, monthly };
}

export function scheduleTimingIssue(schedule, today, previous) {
  if (!Object.hasOwn(frequencies, schedule.frequency)) return 'Choose a purchase frequency.';
  if (!validDate(schedule.start)) return 'Choose a first recurring delivery date.';
  if (schedule.end && (!validDate(schedule.end) || schedule.end < schedule.start || schedule.end < today)) {
    return 'Choose an end date on or after the first recurring delivery and today.';
  }
  const weekly = schedule.frequency === 'weekly';
  if (weekly && schedule.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) return 'Choose valid weekdays.';
  const samePattern = previous && previous.start === schedule.start && previous.frequency === schedule.frequency
    && String(previous.weekdays) === String(schedule.weekdays);
  const conflicts = [];
  for (const group of schedule.groups) {
    const supplier = suppliersById.get(group.supplierId);
    const days = operatingDays(supplier);
    if (weekly) {
      const closed = schedule.weekdays.filter(day => !days.includes(day));
      if (closed.length) conflicts.push(`${supplier.name} is closed on ${closed.map(day => weekdays[day]).join(', ')}.`);
    }
    const conflict = !samePattern && deliveryConflict(supplier, schedule.start, today);
    if (conflict) {
      const alternative = nextAvailableDate(supplier, today, schedule.start);
      conflicts.push(`${supplier.name}: ${conflict}. Try ${alternative} or a later operating day.`);
    }
  }
  if (conflicts.length) return `${conflicts.join(' ')} Choose compatible dates or weekdays, or use separate schedules for suppliers with different operating days.`;
  if (weekly && !schedule.weekdays.includes(weekday(schedule.start))) {
    return `Include ${weekdays[weekday(schedule.start)]}, the first delivery weekday, or choose a first date that matches your selected days.`;
  }
  return '';
}

export function validateSchedule(schedule, inventory, today, previous, quotes) {
  if (!schedule.name.trim() || schedule.name.length > 80) return 'Enter a schedule name of up to 80 characters.';
  if (!locationsById.has(schedule.destinationId)) return 'Choose a valid buyer location.';
  if (!schedule.groups.length || new Set(schedule.groups.map(group => group.supplierId)).size !== schedule.groups.length) return 'Select at least one product and group each supplier once.';
  for (const group of schedule.groups) {
    const supplier = suppliersById.get(group.supplierId);
    if (!supplier || !group.lines.length || new Set(group.lines.map(line => line.offerId)).size !== group.lines.length
      || group.lines.some(line => offersById.get(line.offerId)?.supplierId !== group.supplierId)) return 'Review the selected supplier products.';
    if (!supplier.delivery.methods.includes(group.method)) return `Choose fulfillment for ${supplier.name}.`;
  }
  const timingIssue = scheduleTimingIssue(schedule, today, previous);
  if (timingIssue) return timingIssue;
  for (const [index, group] of schedule.groups.entries()) {
    const model = quotes?.[index] ?? recurringQuote(schedule, group, inventory);
    const issue = quoteIssues(schedule, group, model, inventory)[0];
    if (issue) return `${suppliersById.get(group.supplierId).name}: ${issue}`;
  }
  return '';
}

export function occurrenceReadiness(schedule, group, today = manilaDate()) {
  const occurrence = groupOccurrence(schedule, group);
  if (!occurrence || schedule.status !== 'active') return { occurrence, due: false, conflict: '' };
  const supplier = suppliersById.get(group.supplierId);
  const simulated = group.simulated === occurrence.id;
  if (!operatingDays(supplier).includes(weekday(occurrence.date))) return { occurrence, due: false, conflict: 'Supplier is closed on this date. Reschedule or skip this delivery.' };
  const reviewDate = reviewDateFor(supplier, occurrence.date);
  if (today > reviewDate) return { occurrence, due: false, conflict: 'The lead time has passed. Reschedule or skip this delivery.' };
  return { occurrence, due: simulated || today === reviewDate, conflict: '', reviewDate };
}
