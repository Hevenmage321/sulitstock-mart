import { offersById, productsById, suppliersById } from './catalog-records.js';
import { readInventory } from './market-state.js';
import { formatPrice, formatQuantity, showProductImage } from './marketplace-ui.js';
import { frequencies, manilaDate, validDate, weekday, weekdays } from './recurrence.js';
import { getApplicablePricingTier } from './procurement.js';
import { operatingDays, quoteIssues, scheduleCosts, scheduleTimingIssue, validateSchedule } from './recurring-purchases.js';

export function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function estimateText(estimate, supplierCount) {
  const basis = supplierCount === 1 ? 'delivery or pickup' : 'cycle across suppliers';
  return estimate ? `Products ${formatPrice(estimate.subtotal)} · Delivery ${formatPrice(estimate.delivery)} · ${formatPrice(estimate.total)} per ${basis} · ${formatPrice(estimate.monthly)}/month estimated`
    : 'Estimate unavailable until each selected offer can be fulfilled.';
}

export function scheduleEditor({ available, existing, context, preselect = true }) {
  const root = element('fieldset', '', 'purchase-editor');
  root.innerHTML = `
    <legend>Purchase schedule details</legend>
    <div class="buyer-fields purchase-fields">
      <label>Schedule name <input data-name maxlength="80"></label>
      <label>Frequency <select data-frequency></select></label>
      <label>First recurring delivery date <input data-start type="date"></label>
      <label>End date (optional) <input data-end type="date"></label>
    </div>
    <fieldset class="purchase-weekdays" hidden><legend>Preferred weekdays</legend></fieldset>
    <p data-weekday-help class="cart-muted" hidden></p>
    <div data-products></div>
    <p class="cart-muted">Daily schedules run on supplier operating days. Monthly estimates average the next 365 days.</p>
    <div class="purchase-cost-summary" data-estimate role="status" aria-atomic="true">
      <h3>Estimated recurring purchase cost</h3>
      <dl class="cart-totals">
        <div><dt>Product subtotal</dt><dd data-cost="subtotal"></dd></div>
        <div><dt>Estimated delivery fees</dt><dd data-cost="delivery"></dd></div>
        <div><dt>Total per recurring delivery or pickup</dt><dd data-cost="total"></dd></div>
        <div><dt>Estimated monthly procurement</dt><dd data-cost="monthly"></dd></div>
      </dl>
      <p data-cost-help class="cart-muted"></p>
    </div>
    <p data-schedule-error class="cart-warning" role="status" hidden></p>`;
  const find = selector => root.querySelector(selector);
  const name = find('[data-name]');
  const frequency = find('[data-frequency]');
  const start = find('[data-start]');
  const end = find('[data-end]');
  const weekly = find('.purchase-weekdays');
  const costFields = [...root.querySelectorAll('[data-cost]')];
  const costHelp = find('[data-cost-help]');
  const weekdayHelp = find('[data-weekday-help]');
  let lastAutoDate;
  const feedback = find('[data-schedule-error]');
  const groupFields = [];
  for (const [id, label] of Object.entries(frequencies)) frequency.add(new Option(label, id));
  const weekdayFields = weekdays.map((label, index) => {
    const field = element('label');
    const input = element('input');
    input.type = 'checkbox';
    input.value = index;
    input.checked = existing?.weekdays.includes(index) ?? false;
    const caption = element('span');
    field.append(input, caption);
    weekly.append(field);
    return { input, caption, label };
  });
  name.value = existing?.name ?? '';
  frequency.value = existing?.frequency ?? 'weekly';
  start.value = existing?.start ?? '';
  end.value = existing?.end ?? '';

  for (const { supplierId, lines } of available) {
    const supplier = suppliersById.get(supplierId);
    const group = element('fieldset', '', 'purchase-items');
    group.append(element('legend', supplier.name), element('p', supplier.operatingHours, 'cart-muted'));
    const controls = [];
    const supplierCost = element('p', '', 'purchase-supplier-cost');
    const supplierStatus = element('p', '', 'cart-muted');
    for (const { offerId, quantity } of lines) {
      const offer = offersById.get(offerId);
      if (!offer) continue;
      const product = productsById.get(offer.productId);
      const savedLine = existing?.groups.find(item => item.supplierId === supplierId)?.lines.find(item => item.offerId === offerId);
      const row = element('div', '', 'purchase-line');
      row.dataset.offerId = offerId;
      const description = element('div', '', 'purchase-product');
      const photo = element('span', '', 'recurring-photo');
      const fallback = element('span', 'Photo unavailable', 'image-fallback');
      fallback.hidden = true;
      photo.append(element('img'), fallback);
      showProductImage(photo, product, { offer, decorative: true });
      const checkLabel = element('label');
      const details = element('div');
      const check = element('input');
      check.type = 'checkbox';
      check.checked = existing ? Boolean(savedLine) : preselect;
      checkLabel.append(check, ` ${product.name}`);
      details.append(checkLabel, element('p', `Unit: ${product.unit} · MOQ: ${formatQuantity(offer.minimumOrderQuantity, product.unit)}`, 'cart-muted'));
      description.append(photo, details);
      const qtyLabel = element('span', 'Quantity', 'cart-muted');
      const quantityControl = element('div', '', 'purchase-quantity');
      const qty = element('input');
      qty.type = 'number';
      qty.inputMode = 'decimal';
      qty.min = offer.minimumOrderQuantity;
      qty.step = offer.quantityIncrement;
      qty.value = savedLine?.quantity ?? quantity ?? offer.minimumOrderQuantity;
      qty.setAttribute('aria-label', `${product.name} quantity in ${product.unit}`);
      qty.disabled = !check.checked;
      const steps = element('div', '', 'purchase-steps');
      const buttons = [-1, 1].map(direction => {
        const step = element('button', direction < 0 ? '−' : '+', 'button cart-outline');
        step.type = 'button';
        step.setAttribute('aria-label', `${direction < 0 ? 'Decrease' : 'Increase'} recurring quantity for ${product.name}`);
        step.addEventListener('click', () => {
          if (direction < 0) qty.stepDown();
          else qty.stepUp();
          refresh();
        });
        return step;
      });
      steps.append(buttons[0], qty, buttons[1]);
      quantityControl.append(qtyLabel, steps);
      const lineCost = element('p', '', 'purchase-line-cost');
      lineCost.dataset.lineCost = '';
      row.append(description, quantityControl, lineCost);
      group.append(row);
      controls.push({ offerId, check, qty, buttons, lineCost, product, offer });
    }
    supplierCost.dataset.supplierCost = supplier.id;
    group.append(supplierCost, supplierStatus);
    find('[data-products]').append(group);
    groupFields.push({ supplierId, controls, supplierCost, supplierStatus });
  }

  function read() {
    const { destinationId, methods } = context();
    const preferredDays = [...weekly.querySelectorAll('input:checked')].map(input => Number(input.value));
    const changedPattern = existing && (existing.start !== start.value || existing.frequency !== frequency.value
      || String(existing.weekdays) !== String(preferredDays));
    const groups = groupFields.map(({ supplierId, controls }) => ({
      ...existing?.groups.find(group => group.supplierId === supplierId),
      ...(changedPattern && { override: null, simulated: null }),
      supplierId, method: methods.get(supplierId),
      lines: controls.filter(({ check }) => check.checked).map(({ offerId, qty }) => ({ offerId, quantity: qty.valueAsNumber })),
    })).filter(group => group.lines.length);
    return { ...existing, name: name.value.trim(), start: start.value, end: end.value, frequency: frequency.value,
      weekdays: preferredDays,
      groups, destinationId, id: existing?.id ?? 'preview', status: existing?.status ?? 'active' };
  }

  function updateWeekdays() {
    const isWeekly = frequency.value === 'weekly';
    weekly.hidden = weekdayHelp.hidden = !isWeekly;
    if (!isWeekly) return;

    const selected = groupFields.filter(({ controls }) => controls.some(({ check }) => check.checked))
      .map(({ supplierId }) => suppliersById.get(supplierId));
    const restrictions = weekdayFields.map((_, index) => selected.filter(supplier => !operatingDays(supplier).includes(index)));
    const startDay = validDate(start.value) ? weekday(start.value) : null;
    if (!existing && startDay !== null && lastAutoDate !== start.value && !restrictions[startDay].length) {
      weekdayFields[startDay].input.checked = true;
      lastAutoDate = start.value;
    }
    if (startDay === null) lastAutoDate = undefined;

    for (const [index, { input, caption, label }] of weekdayFields.entries()) {
      const closed = restrictions[index];
      const closedForAll = closed.length > 0 && closed.length === selected.length;
      // Keep a previously selected day operable so the buyer can remove it.
      input.disabled = closedForAll && !input.checked;
      caption.textContent = closed.length
        ? ` ${label} · ${closedForAll ? 'Closed' : `Closed for ${closed.map(supplier => supplier.name).join(', ')}`}`
        : ` ${label}${index === startDay ? ' · First delivery' : ''}`;
    }

    const help = ['Choose weekdays that work for every selected supplier.'];
    if (startDay !== null) {
      help.push(restrictions[startDay].length
        ? `${weekdays[startDay]} is closed for ${restrictions[startDay].map(supplier => supplier.name).join(', ')}. Choose another first date or split the schedule.`
        : `The first delivery is on ${weekdays[startDay]}. Keep that day selected or change the first date.`);
    }
    if (restrictions.some(closed => closed.length && closed.length < selected.length)) {
      help.push('Operating days differ. Use separate schedules to order from suppliers on different days.');
    }
    weekdayHelp.textContent = help.join(' ');
  }

  function updateCosts(schedule, inventory, timingIssue, costs) {
    const quoteBySupplier = new Map(costs.quotes.map(quote => [quote.groups[0].supplier.id, quote]));
    for (const { supplierId, controls, supplierCost, supplierStatus } of groupFields) {
      const quote = quoteBySupplier.get(supplierId);
      const lines = new Map(quote?.groups[0].lines.map(line => [line.offerId, line]));
      for (const { offerId, check, qty, buttons, product, offer, lineCost } of controls) {
        qty.disabled = !check.checked;
        buttons[0].disabled = !check.checked || qty.valueAsNumber <= offer.minimumOrderQuantity;
        buttons[1].disabled = !check.checked;
        const line = lines.get(offerId);
        qty.setAttribute('aria-invalid', String(Boolean(line?.error)));
        if (!line) lineCost.textContent = 'Excluded from this schedule.';
        else if (line.error) {
          lineCost.textContent = {
            'below-minimum': `Minimum order is ${formatQuantity(offer.minimumOrderQuantity, product.unit)}.`,
            'insufficient-stock': `Only ${formatQuantity(line.offer.availableStock, product.unit)} in stock.`,
            'invalid-increment': `Increase from the minimum in steps of ${formatQuantity(offer.quantityIncrement, product.unit)}.`,
          }[line.error] ?? 'Enter a valid quantity.';
        } else {
          const tier = getApplicablePricingTier(line.offer, line.quantity);
          lineCost.textContent = `Tier ${formatQuantity(tier.minimumQuantity, product.unit)} and up · ${formatPrice(line.unitPrice)}/${product.unit} · Subtotal ${formatPrice(line.subtotal)}`;
        }
      }
      supplierCost.hidden = !quote;
      supplierStatus.hidden = true;
      if (quote) {
        const subtotal = quote.cartError ? '—' : formatPrice(quote.totals.subtotal);
        const fee = quote.deliveryTotal === null ? '—' : formatPrice(quote.deliveryTotal);
        supplierCost.textContent = `Supplier subtotal ${subtotal} · Estimated delivery fee ${fee}`;
        if (!quote.cartError && quote.deliveryTotal === null) {
          const group = schedule.groups.find(item => item.supplierId === supplierId);
          supplierStatus.textContent = quoteIssues(schedule, group, quote, inventory)[0];
          supplierStatus.hidden = false;
        }
      }
    }

    for (const field of costFields) {
      const amount = costs[field.dataset.cost];
      field.textContent = amount === null ? '—' : formatPrice(amount);
    }
    costHelp.textContent = !schedule.groups.length ? 'Select recurring products to see estimates.'
      : costs.subtotal === null ? 'Correct the flagged quantities to calculate the schedule totals.'
      : costs.delivery === null ? 'Choose an available fulfillment option for the selected products. The product subtotal is shown above.'
      : timingIssue ? 'Resolve the delivery date or weekday message below to calculate monthly spending.'
      : '';
    costHelp.hidden = !costHelp.textContent;
  }

  function refresh() {
    updateWeekdays();
    end.min = validDate(start.value) ? start.value : '';
    const schedule = read();
    const inventory = readInventory();
    const today = manilaDate();
    const timingIssue = scheduleTimingIssue(schedule, today, existing);
    const costs = scheduleCosts(schedule, inventory, today, !timingIssue);
    const issue = validateSchedule(schedule, inventory, today, existing, costs.quotes);
    feedback.textContent = timingIssue || issue;
    feedback.hidden = !feedback.textContent;
    updateCosts(schedule, inventory, timingIssue, costs);
    return { schedule, issue };
  }
  root.addEventListener('input', refresh);
  root.addEventListener('change', refresh);
  return { root, refresh };
}
