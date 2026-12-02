import { estimateFulfillmentDate } from './delivery-calendar.js';
import { deliveryConflict, groupOccurrence, nextAvailableDate, occurrenceReadiness, recurringQuote, validateSchedule } from './recurring-purchases.js';
import { addDays, frequencies, manilaDate, validDate } from './recurrence.js';
import { resolvePhoto } from './product-photos.js';
import { offersById, productsById, suppliersById } from './catalog-records.js';
import { readSavedCart } from './cart-store.js';
import { buildCheckout, paymentMethods } from './checkout.js';
import { inventoryFromOrders } from './market-state.js';
import { marketStorageKey, readMarketRecord } from './market-record.js';
import { locationsById } from './locations.js';

export const statusLabels = {
  pending: 'Pending confirmation', confirmed: 'Confirmed', preparing: 'Preparing order',
  delivery: 'Out for delivery', pickup: 'Ready for pickup', completed: 'Completed', cancelled: 'Cancelled',
};
export const paymentLabels = { cod: 'Cash on Delivery', gcash: 'GCash', 'bank-transfer': 'Bank Transfer' };

export function statusPath(method) {
  return ['pending', 'confirmed', 'preparing', method === 'Pickup' ? 'pickup' : 'delivery', 'completed'];
}

export function nextSupplierStatus(group) {
  const path = statusPath(group.method);
  const index = path.indexOf(group.status);
  return index === -1 ? undefined : path[index + 1];
}

export function canCancel(order) {
  return order.suppliers.every(group => ['pending', 'confirmed'].includes(group.status));
}

export function orderTab(order) {
  const statuses = order.suppliers.map(group => group.status);
  if (statuses.every(status => status === 'cancelled')) return 'cancelled';
  if (statuses.every(status => status === 'completed' || status === 'cancelled')) return 'completed';
  return 'active';
}

export function reorderLines(order) {
  if (orderTab(order) !== 'completed') return [];
  return order.suppliers.filter(group => group.status === 'completed').flatMap(group =>
    group.lines.map(({ offerId, name, quantity }) => ({ offerId, name, quantity })));
}

export function selectionSignature(items) {
  return JSON.stringify(items.filter(item => item.selected).map(({ offerId, quantity }) => [offerId, quantity]));
}

function normalizeBuyer(buyer, delivering) {
  const limits = { business: 120, contact: 100, phone: 26, email: 180, address: 240, barangay: 120, instructions: 500 };
  const clean = Object.fromEntries(Object.entries(limits).map(([key, limit]) => [key,
    typeof buyer?.[key] === 'string' ? buyer[key].trim().slice(0, limit) : '',
  ]));
  if (!clean.business || !clean.contact || !/^\+?[\d ().-]+$/.test(clean.phone)
      || !/^\d{7,15}$/.test(clean.phone.replace(/\D/g, ''))
      || !/^[^\s@]+@[^\s@]+$/.test(clean.email)
      || (delivering && (!clean.address || !clean.barangay))) return null;
  return { ...clean, invoice: buyer.invoice === true };
}

export function recurringQuoteSignature(model) {
  return JSON.stringify([model.deliveryTotal, model.payable,
    model.groups.flatMap(group => group.lines.map(line => [line.offerId, line.quantity, line.unitPrice]))]);
}

export function createOrderStore(getStorage, now = () => new Date().toISOString(), makeId = () => crypto.randomUUID()) {
  function transact(operation, change) {
    let stage = 'read saved market record';
    try {
      const storage = getStorage();
      const record = readMarketRecord(storage, { reportParseError: true });
      if (!record) throw new Error('Saved market record has an unsupported structure or invalid JSON.');
      stage = 'build market update';
      const result = change(record);
      if (result.error || result.duplicate) return result;
      stage = 'serialize market update';
      const serialized = JSON.stringify(record);
      stage = 'write market update';
      storage.setItem(marketStorageKey, serialized);
      return result;
    } catch (error) {
      globalThis.console?.error(`[SulitStock] ${operation}: ${stage} failed`, error);
      return { error: stage === 'build market update' || stage === 'serialize market update' ? 'order-processing' : 'storage' };
    }
  }

  function appendOrder(record, request, model, destination, buyer, createdAt, occurrence) {
    const id = `SSM-${createdAt.slice(0, 10).replaceAll('-', '')}-${makeId().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
    if (record.orders.some(order => order?.id === id)) return { error: 'reference-collision' };
    const order = {
      id, requestId: request.requestId, createdAt, buyer, payment: request.payment, destination: destination.label,
      subtotal: model.totals.subtotal, savings: model.totals.savings,
      deliveryTotal: model.deliveryTotal, total: model.payable,
      ...(occurrence && { recurringOccurrenceId: occurrence.id }),
      suppliers: model.groups.map((group, index) => ({
        id: `${id}-${index + 1}`, supplierId: group.supplier.id, name: group.supplier.name,
        location: group.supplier.location.label, method: group.fulfillment.method, methodLabel: group.fulfillment.label,
        estimatedDate: occurrence?.date ?? estimateFulfillmentDate(createdAt, group.supplier),
        deliveryFee: group.fulfillment.fee, leadTimeHours: [...group.supplier.delivery.leadTimeHours],
        subtotal: group.totals.subtotal, ...(occurrence && { plannedDate: occurrence.date }), status: 'pending', events: [{ status: 'pending', at: createdAt }],
        lines: group.lines.map(line => {
          const product = productsById.get(line.offer.productId);
          return {
            offerId: line.offerId, productId: product.id, name: product.name, image: resolvePhoto(product, line.offer), unit: product.unit,
            quantity: line.quantity, unitPrice: line.unitPrice, subtotal: line.subtotal, savings: line.savings,
          };
        }),
      })),
    };
    record.orders.push(order);
    return { order };
  }

  function latestConfirmedDate(record, scheduleId, supplierId) {
    const prefix = `repeat:${scheduleId}:${supplierId}:`;
    return record.orders.filter(order => typeof order?.recurringOccurrenceId === 'string' && order.recurringOccurrenceId.startsWith(prefix))
      .map(order => order.suppliers?.[0]?.plannedDate).filter(validDate).sort().at(-1);
  }

  function place(request) {
    return transact('Checkout', record => {
      if (!request.requestId) return { error: 'invalid' };
      const previous = record.orders.find(order => order?.requestId === request.requestId);
      if (previous) return { order: previous, duplicate: true };
      const items = readSavedCart(JSON.stringify(record)).items;
      if (selectionSignature(items) !== request.selection) return { error: 'selection-changed' };
      const destination = locationsById.get(request.destinationId);
      if (!destination || !paymentMethods.includes(request.payment)) return { error: 'invalid' };
      const inventory = inventoryFromOrders(record.orders);
      const model = buildCheckout(items, destination, request.methods, inventory);
      if (model.cartError) return { error: model.cartError };
      if (model.payable === null) return { error: 'fulfillment' };
      if (model.payable !== request.expectedPayable) return { error: 'estimate-changed' };
      const buyer = normalizeBuyer(request.buyer, model.groups.some(group => group.fulfillment.method !== 'Pickup'));
      if (!buyer) return { error: 'buyer' };
      const createdAt = now();
      const today = manilaDate(new Date(createdAt));
      const eligible = new Set(items.filter(item => item.selected).map(item => item.offerId));
      const schedules = [];
      for (const draft of request.schedules ?? []) {
        const groups = draft.groups.map(group => ({
          supplierId: group.supplierId,
          method: model.groups.find(item => item.supplier.id === group.supplierId)?.fulfillment.method,
          lines: group.lines.map(({ offerId, quantity }) => ({ offerId, quantity })),
        }));
        if (groups.some(group => group.lines.some(line => !eligible.has(line.offerId)))) return { error: 'schedule', message: 'Select recurring products from the current checkout.' };
        const schedule = {
          ...draft, groups, id: `${request.requestId}:${schedules.length + 1}`, status: 'active', revision: 1,
          destinationId: destination.id, payment: request.payment, buyer,
        };
        const issue = validateSchedule(schedule, inventory, today);
        if (issue) return { error: 'schedule', message: issue };
        for (const group of groups) {
          const quote = recurringQuote(schedule, group, inventory);
          group.lastQuote = quote.payable;
          group.lastQuoteSignature = recurringQuoteSignature(quote);
        }
        schedules.push(schedule);
      }
      const result = appendOrder(record, request, model, destination, buyer, createdAt);
      if (result.error) return result;
      if (schedules.length) {
        result.order.recurringScheduleIds = schedules.map(schedule => schedule.id);
        record.schedules.push(...schedules);
      }
      record.items = items.filter(item => !item.selected);
      return result;
    });
  }

  function changeSchedule(id, revision, change, values = {}) {
    return transact('Edit recurring schedule', record => {
      const schedule = record.schedules.find(item => item?.id === id);
      if (!schedule || schedule.revision !== revision || schedule.status === 'cancelled') return { error: 'schedule-changed' };
      const group = schedule.groups.find(item => item.supplierId === values.supplierId);
      const today = manilaDate(new Date(now()));
      if (change === 'edit') {
        const { name, start, end, frequency, weekdays } = values;
        const groups = values.groups.map(draft => {
          const stored = schedule.groups.find(item => item.supplierId === draft.supplierId);
          if (!stored) return null;
          const changedPattern = start !== schedule.start || frequency !== schedule.frequency
            || String(weekdays) !== String(schedule.weekdays);
          return { ...stored, lines: draft.lines, ...(changedPattern && { override: null, simulated: null }) };
        });
        if (groups.includes(null)) return { error: 'invalid' };
        const next = { ...schedule, name, start, end, frequency, weekdays, groups };
        const issue = validateSchedule(next, inventoryFromOrders(record.orders), today, schedule);
        if (issue) return { error: 'schedule', message: issue };
        for (const item of groups) {
          const nextDate = groupOccurrence(next, item)?.date;
          const prior = latestConfirmedDate(record, id, item.supplierId);
          if (nextDate && prior && nextDate <= prior) return { error: 'schedule', message: `Choose a next date after the last confirmed delivery (${prior}).` };
        }
        Object.assign(schedule, next);
      } else if (change === 'pause' && schedule.status === 'active') schedule.status = 'paused';
      else if (change === 'resume' && schedule.status === 'paused') schedule.status = 'active';
      else if (change === 'cancel') schedule.status = 'cancelled';
      else if (group && schedule.status === 'active') {
        const occurrence = groupOccurrence(schedule, group);
        if (!occurrence || occurrence.id !== values.occurrenceId) return { error: 'schedule-changed' };
        if (change === 'skip') {
          group.after = occurrence.nominal;
          group.override = group.simulated = null;
        } else if (change === 'simulate') {
          const readiness = occurrenceReadiness(schedule, group, today);
          if (readiness.conflict) return { error: 'schedule', message: readiness.conflict };
          group.simulated = occurrence.id;
        } else if (change === 'reschedule') {
          const { date } = values;
          const following = groupOccurrence(schedule, { ...group, after: occurrence.nominal, override: null });
          if (!validDate(date) || (schedule.end && date > schedule.end) || (following && date >= following.date)) {
            return { error: 'schedule', message: 'Choose a date within the schedule and before the following delivery, or skip and edit the schedule.' };
          }
          const prior = latestConfirmedDate(record, id, group.supplierId);
          if (prior && date <= prior) return { error: 'schedule', message: 'Choose a date after the last confirmed delivery.' };
          const supplier = suppliersById.get(group.supplierId);
          const conflict = deliveryConflict(supplier, date, today);
          if (conflict) {
            const suggested = nextAvailableDate(supplier, today, prior ? addDays(prior, 1) : today);
            const alternative = (!schedule.end || suggested <= schedule.end) && (!following || suggested < following.date)
              ? ` Try ${suggested}.` : ' Skip this occurrence or edit the schedule.';
            return { error: 'schedule', message: `Choose another date: ${conflict}.${alternative}` };
          }
          group.override = { nominal: occurrence.nominal, date };
          group.simulated = null;
        } else return { error: 'invalid' };
      } else return { error: 'invalid' };
      schedule.revision++;
      return { schedule };
    });
  }

  function confirmRecurring({ id, supplierId, occurrenceId, revision, expectedQuote }) {
    return transact('Confirm recurring purchase', record => {
      const existing = record.orders.find(order => order?.recurringOccurrenceId === occurrenceId);
      if (existing && occurrenceId) return { order: existing, duplicate: true };
      const schedule = record.schedules.find(item => item?.id === id);
      const group = schedule?.groups.find(item => item.supplierId === supplierId);
      if (!group || schedule.revision !== revision) return { error: 'schedule-changed' };
      const createdAt = now();
      const { occurrence, due } = occurrenceReadiness(schedule, group, manilaDate(new Date(createdAt)));
      if (!due || occurrence.id !== occurrenceId) return { error: 'not-eligible' };
      const inventory = inventoryFromOrders(record.orders);
      const model = recurringQuote(schedule, group, inventory);
      if (model.cartError) return { error: model.cartError };
      if (model.payable === null) return { error: 'fulfillment' };
      if (recurringQuoteSignature(model) !== expectedQuote) return { error: 'estimate-changed' };
      const result = appendOrder(record, { requestId: occurrence.id, payment: schedule.payment },
        model, locationsById.get(schedule.destinationId), schedule.buyer, createdAt, occurrence);
      if (result.error) return result;
      group.after = occurrence.nominal;
      group.override = group.simulated = null;
      group.lastQuote = model.payable;
      group.lastQuoteSignature = recurringQuoteSignature(model);
      schedule.revision++;
      return result;
    });
  }

  function advance(orderId, supplierOrderId) {
    return transact('Advance order', record => {
      const order = record.orders.find(item => item?.id === orderId);
      const group = order?.suppliers.find(item => item.id === supplierOrderId);
      const status = group && nextSupplierStatus(group);
      if (!status) return { error: 'not-eligible' };
      group.status = status;
      group.events.push({ status, at: now() });
      return { order };
    });
  }

  function cancel(orderId) {
    return transact('Cancel order', record => {
      const order = record.orders.find(item => item?.id === orderId);
      if (!order || !canCancel(order)) return { error: 'not-eligible' };
      const at = now();
      for (const group of order.suppliers) {
        group.status = 'cancelled';
        group.events.push({ status: 'cancelled', at });
      }
      return { order };
    });
  }

  function read() {
    try {
      const record = readMarketRecord(getStorage());
      if (!record) return { orders: [], schedules: [], error: 'storage' };
      const orders = record.orders.filter(order => typeof order?.id === 'string' && order.buyer
        && Number.isFinite(Date.parse(order.createdAt)) && Array.isArray(order.suppliers) && order.suppliers.length
        && order.suppliers.every(group => group && Array.isArray(group.lines) && group.lines.every(line => line)
          && Array.isArray(group.events) && Array.isArray(group.leadTimeHours)));
      const schedules = record.schedules.filter(schedule => typeof schedule?.id === 'string'
        && ['active', 'paused', 'cancelled'].includes(schedule.status) && Object.hasOwn(frequencies, schedule.frequency)
        && validDate(schedule.start) && Array.isArray(schedule.weekdays)
        && Array.isArray(schedule.groups) && schedule.groups.every(group => suppliersById.has(group?.supplierId)
          && Array.isArray(group.lines) && group.lines.every(line => offersById.has(line?.offerId))));
      return { orders, schedules,
        error: orders.length !== record.orders.length || schedules.length !== record.schedules.length ? 'partial-storage' : null };
    } catch { return { orders: [], error: 'storage' }; }
  }

  return { read, place, advance, cancel, changeSchedule, confirmRecurring };
}

export const orderStore = createOrderStore(() => globalThis.localStorage);

export { withMarketWrite as serializeOrderWrite } from './market-state.js';
