import { offersById, productsById, suppliersById } from './catalog-records.js';
import { locationsById } from './locations.js';
import { readInventory, withMarketWrite } from './market-state.js';
import { orderStore, recurringQuoteSignature } from './order-service.js';
import { formatPrice, formatQuantity, offerUrl, setMerchantLogo, showProductImage, supplierLink } from './marketplace-ui.js';
import { element, estimateText, scheduleEditor } from './schedule-editor.js';
import { frequencies, weekdays } from './recurrence.js';
import { occurrenceReadiness, quoteIssues, recurringQuote, scheduleEstimate } from './recurring-purchases.js';

function button(text, action, primary = false) {
  const control = element('button', text, `button ${primary ? 'primary' : 'cart-outline'}`);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function showLine(container, line) {
  const offer = offersById.get(line.offerId);
  const product = productsById.get(offer.productId);
  const item = element('li', '', 'recurring-product');
  const photo = element('span', '', 'recurring-photo');
  const fallback = element('span', 'Photo unavailable', 'image-fallback');
  fallback.hidden = true;
  photo.append(element('img'), fallback);
  showProductImage(photo, product, { offer, decorative: true });
  const link = element('a', product.name);
  link.href = offerUrl(offer.id);
  item.append(photo, link, element('strong', formatQuantity(line.quantity, product.unit)));
  container.append(item);
}

export function renderRecurring(panel, schedules, onChange) {
  panel.append(element('p', 'Review and confirm each due supplier purchase. All schedules, orders and payments are simulated in this browser.', 'cart-muted'));
  if (!schedules.length) {
    const empty = element('section', '', 'cart-panel empty-cart');
    const shop = element('a', 'Continue Shopping', 'button primary');
    shop.href = 'products.html';
    empty.append(element('h2', 'No recurring purchases'), element('p', 'Choose Repeat purchase at checkout to create a schedule.'), shop);
    panel.append(empty);
  }
  const inventory = readInventory();
  for (const schedule of [...schedules].reverse()) {
    const card = element('article', '', 'cart-panel recurring-card');
    const title = element('h2', schedule.name);
    title.tabIndex = -1;
    title.dataset.scheduleTitle = schedule.id;
    const header = element('div', '', 'order-supplier-heading');
    const status = element('span', schedule.status[0].toUpperCase() + schedule.status.slice(1), 'order-badge');
    header.append(title, status);
    const days = schedule.frequency === 'weekly' ? ` · ${schedule.weekdays.map(day => weekdays[day]).join(', ')}` : '';
    const destination = locationsById.get(schedule.destinationId)?.label;
    const lastDay = schedule.end ? ` · Ends ${schedule.end}` : '';
    card.append(header, element('p', `${frequencies[schedule.frequency]}${days} · ${destination}${lastDay}`, 'cart-muted'));
    if (schedule.status !== 'cancelled') card.append(element('p', estimateText(scheduleEstimate(schedule, inventory), schedule.groups.length)));
    const workspace = element('div', '', 'recurring-workspace');
    const feedback = element('p', '', 'cart-warning');
    feedback.hidden = true;
    feedback.setAttribute('role', 'status');
    feedback.tabIndex = -1;
    let busy = false;

    async function change(action, values = {}, purchase = false) {
      if (busy) return;
      busy = true;
      const result = await withMarketWrite(() => purchase
        ? orderStore.confirmRecurring({ id: schedule.id, revision: schedule.revision, ...values })
        : orderStore.changeSchedule(schedule.id, schedule.revision, action, values));
      busy = false;
      if (result.order) {
        location.href = `order-confirmation.html?order=${encodeURIComponent(result.order.id)}`;
      } else if (!result.error) {
        onChange(action === 'simulate' ? 'Demo occurrence is ready for review.' : 'Purchase schedule updated.', schedule.id);
      } else if (result.error === 'estimate-changed' || result.error === 'invalid-quantity' || result.error === 'schedule-changed' || result.error === 'fulfillment') {
        onChange('Schedule, price, stock, or delivery options changed. Review the latest details.', schedule.id);
      } else {
        feedback.textContent = result.message ?? 'This action could not be saved. Check the schedule and try again.';
        feedback.hidden = false;
        feedback.focus();
      }
    }

    function openEditor(control) {
      const available = schedule.groups.map(({ supplierId }) => ({
        supplierId, lines: [...offersById.values()].filter(offer => offer.supplierId === supplierId).map(offer => ({ offerId: offer.id })),
      }));
      const editor = scheduleEditor({ available, existing: schedule, context: () => ({
        destinationId: schedule.destinationId, methods: new Map(schedule.groups.map(group => [group.supplierId, group.method])),
      }) });
      workspace.replaceChildren(editor.root, button('Save schedule', () => {
        const { schedule: draft, issue } = editor.refresh();
        if (!issue) change('edit', draft);
      }, true), button('Close editor', () => { workspace.replaceChildren(); control.focus(); }));
      editor.refresh();
      editor.root.querySelector('input').focus();
    }

    for (const group of schedule.groups) {
      const supplier = suppliersById.get(group.supplierId);
      const { occurrence, due, conflict, reviewDate } = occurrenceReadiness(schedule, group);
      const block = element('section', '', 'recurring-supplier');
      block.setAttribute('aria-label', supplier.name);
      const heading = element('h3', '', 'recurring-merchant');
      const logo = element('img', '', 'merchant-logo');
      logo.alt = '';
      setMerchantLogo(logo, supplier.id);
      heading.append(logo, supplierLink(supplier.id));
      const method = group.method === 'Pickup' ? 'pickup' : 'delivery';
      const date = occurrence ? `Next planned ${method}: ${occurrence.date}` : 'No remaining occurrences';
      block.append(heading, element('p', date, 'cart-muted'));
      const list = element('ul', '', 'recurring-products');
      for (const line of group.lines) showLine(list, line);
      block.append(list);
      if (occurrence) {
        const model = recurringQuote(schedule, group, inventory);
        const issues = quoteIssues(schedule, group, model, inventory);
        const changedEstimate = model.payable !== null && (model.payable !== group.lastQuote
          || (group.lastQuoteSignature && recurringQuoteSignature(model) !== group.lastQuoteSignature));
        const estimateChange = model.payable === group.lastQuote
          ? 'Prices or quantities changed since the previous estimate. The total is unchanged.'
          : `Estimate changed from ${formatPrice(group.lastQuote)} to ${formatPrice(model.payable)}.`;
        if (model.payable !== null) {
          block.append(element('p', `Estimated per ${method}: ${formatPrice(model.payable)} · ${group.method}`));
          if (changedEstimate) block.append(element('p', estimateChange, 'cart-warning'));
        }
        for (const issue of issues) block.append(element('p', issue, 'cart-warning'));
        if (conflict) block.append(element('p', conflict, 'cart-warning'));
        if (schedule.status === 'active') {
          const actions = element('div', '', 'order-actions');
          const identity = { supplierId: supplier.id, occurrenceId: occurrence.id };
          const reschedule = button('Reschedule next', () => {
            const form = element('form', '', 'purchase-fields');
            const label = element('label', `New date for ${supplier.name} `);
            const input = element('input');
            input.type = 'date';
            input.required = true;
            input.value = occurrence.date;
            const save = element('button', 'Save date', 'button primary');
            form.addEventListener('submit', event => {
              event.preventDefault();
              change('reschedule', { ...identity, date: input.value });
            });
            label.append(input);
            form.append(label, save, button('Close', () => { workspace.replaceChildren(); reschedule.focus(); }));
            workspace.replaceChildren(form);
            input.focus();
          });
          actions.append(reschedule, button('Skip next', () => change('skip', identity)));
          if (due) {
            const review = button('Review due purchase', () => {
              const quote = element('section', '', 'recurring-review');
              const title = element('h3', `Review ${supplier.name} · ${occurrence.date}`);
              title.tabIndex = -1;
              quote.append(title);
              if (changedEstimate) quote.append(element('p', estimateChange, 'cart-warning'));
              for (const line of model.groups[0].lines) {
                const product = productsById.get(line.offer.productId);
                quote.append(element('p', `${product.name} · ${formatQuantity(line.quantity, product.unit)}${line.error ? ' · Unavailable' : ` × ${formatPrice(line.unitPrice)}/${product.unit} = ${formatPrice(line.subtotal)}`}`));
              }
              for (const issue of issues) quote.append(element('p', issue, 'cart-warning'));
              if (model.payable !== null) {
                quote.append(element('p', `Products ${formatPrice(model.totals.subtotal)} · Delivery ${formatPrice(model.deliveryTotal)} · Total ${formatPrice(model.payable)}`),
                  element('p', 'This creates a simulated order and deducts demo inventory. No payment is collected.', 'cart-muted'),
                  button('Confirm demo purchase', () => change('confirm', { ...identity, expectedQuote: recurringQuoteSignature(model) }, true), true));
              }
              quote.append(button('Close review', () => { workspace.replaceChildren(); review.focus(); }));
              workspace.replaceChildren(quote);
              title.focus();
            }, true);
            actions.append(review);
          } else if (!conflict) {
            block.append(element('p', `Review opens ${reviewDate} (Philippine time).`, 'cart-muted'));
            actions.append(button('Demo: make purchase due', () => change('simulate', identity)));
          }
          block.append(actions);
        }
      }
      card.append(block);
    }
    if (schedule.status !== 'cancelled') {
      const actions = element('div', '', 'order-actions');
      const edit = button('Edit schedule', () => openEditor(edit));
      const toggle = schedule.status === 'paused' ? 'resume' : 'pause';
      const cancel = button('Cancel schedule', () => {
        workspace.replaceChildren(element('p', 'Cancel future purchases? Confirmed orders stay in My Orders.'),
          button('Confirm cancellation', () => change('cancel'), true),
          button('Keep schedule', () => { workspace.replaceChildren(); cancel.focus(); }));
        workspace.querySelector('button:last-child').focus();
      });
      actions.append(edit, button(toggle === 'resume' ? 'Resume' : 'Pause', () => change(toggle)), cancel);
      card.append(actions, workspace, feedback);
    }
    panel.append(card);
  }
}
