import { suppliersById } from './catalog-records.js';
import { calendarStatuses, deliveryEvents, deliverySpending, filterDeliveries, mondayOf, monthGrid, moveMonth } from './delivery-calendar.js';
import { formatPrice, formatQuantity, offerUrl, setMerchantLogo, supplierLink } from './marketplace-ui.js';
import { statusLabels } from './order-service.js';
import { addDays, manilaDate, validDate } from './recurrence.js';
import { element } from './schedule-editor.js';

const dateFormat = new Intl.DateTimeFormat('en-PH', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'UTC' });
const instant = date => new Date(`${date}T00:00:00Z`);
const dateLabel = date => dateFormat.format(instant(date));
const statusSymbols = { planned: '◷', oneTime: '●', recurring: '↻', transit: '→', completed: '✓', pickup: '↑', attention: '!' };
const kindLabels = { all: 'All deliveries', confirmed: 'Confirmed orders', planned: 'Planned recurring', completed: 'Completed deliveries' };
const iconPaths = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  cart: '<path d="M2 3h3l3 12h11l3-9H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  repeat: '<path d="m16 3 4 4-4 4m4-4H8a4 4 0 0 0-4 4m4 10-4-4 4-4m-4 4h12a4 4 0 0 0 4-4"/>',
  total: '<path d="M4 20h16M6 16v-4m6 4V8m6 8V4"/>',
};

function icon(name) {
  const box = element('span', '', 'delivery-icon');
  box.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
  return box;
}

function button(label, className = 'delivery-control') {
  const control = element('button', label, className);
  control.type = 'button';
  return control;
}

function select(options, label) {
  const control = element('select', '', 'delivery-control');
  control.setAttribute('aria-label', label);
  for (const [value, text] of options) control.add(new Option(text, value));
  return control;
}

function statusLabel(event) {
  return calendarStatuses[event.status];
}

function price(value) {
  return value == null ? '—' : formatPrice(value);
}

function eventLabel(event) {
  const item = element('span', '', `delivery-chip status-${event.status}`);
  item.title = `${event.supplierName} · ${statusLabel(event)}`;
  const symbol = element('span', statusSymbols[event.status], 'delivery-symbol');
  symbol.setAttribute('aria-hidden', 'true');
  const detail = element('span', '', 'delivery-chip-text');
  detail.append(element('strong', event.supplierName), element('small', statusLabel(event)));
  item.append(symbol, detail);
  return item;
}

function detailCard(event) {
  const card = element('article', '', 'delivery-detail-card');
  const heading = element('div', '', 'delivery-merchant');
  if (suppliersById.has(event.supplierId)) {
    const logo = element('img', '', 'merchant-logo');
    logo.alt = '';
    logo.width = logo.height = 34;
    setMerchantLogo(logo, event.supplierId);
    heading.append(logo);
  }
  const merchant = element('div');
  const name = element('h4');
  name.append(supplierLink(event.supplierId, event.supplierName));
  merchant.append(name, element('p', event.reference, 'delivery-reference'));
  heading.append(merchant);
  card.append(heading, eventLabel(event));
  if (event.pickup || event.status === 'transit' || event.status === 'completed') {
    card.append(element('p', `${event.committed ? event.recurring ? 'Confirmed recurring order' : 'Confirmed one-time order' : 'Planned recurring'}${event.ready ? ' · Ready for demo pickup' : ''}`, 'cart-muted'));
  }
  if (['pending', 'confirmed', 'preparing'].includes(event.tracking)) {
    card.append(element('p', `Demo fulfillment · ${statusLabels[event.tracking]}`, 'delivery-method cart-muted'));
  }
  card.append(element('p', `${event.method} · ${dateLabel(event.date)}`, 'delivery-method'));
  if (event.issue) card.append(element('p', event.issue, 'delivery-issue'));
  const lines = element('ul', '', 'delivery-products');
  for (const line of event.lines) {
    const item = element('li');
    if (line.image) {
      const photo = element('img');
      photo.src = line.image;
      photo.alt = '';
      photo.loading = 'lazy';
      photo.width = 38;
      photo.height = 30;
      photo.addEventListener('error', () => { photo.src = 'assets/images/products/unavailable.svg'; }, { once: true });
      item.append(photo);
    }
    const link = element('a', line.name);
    link.href = offerUrl(line.offerId);
    item.append(link, element('span', formatQuantity(line.quantity, line.unit)));
    lines.append(item);
  }
  const cost = element('dl', '', 'delivery-card-cost');
  for (const [label, value] of [['Products', event.subtotal], ['Delivery fee', event.fee], [event.committed ? 'Order total' : 'Projected total', event.total]]) {
    const pair = element('div');
    pair.append(element('dt', label), element('dd', price(value)));
    cost.append(pair);
  }
  const link = element('a', event.committed ? 'View order' : 'View schedule', 'button cart-outline');
  link.href = event.committed ? `order.html?order=${encodeURIComponent(event.reference)}`
    : `orders.html#recurring?schedule=${encodeURIComponent(event.scheduleId)}`;
  if (!event.committed) link.dataset.calendarSchedule = event.scheduleId;
  card.append(lines, cost, link);
  return card;
}

function metric(label, value, symbol, featured = false) {
  const card = element('div', '', `delivery-metric${featured ? ' delivery-highlight' : ''}`);
  card.append(icon(symbol));
  const text = element('div');
  text.append(element('span', label), element('strong', value));
  card.append(text);
  return card;
}

export function calendarState(hash) {
  const params = new URLSearchParams(hash.split('?')[1]);
  const date = params.get('date');
  const kind = params.get('kind');
  const supplier = params.get('supplier');
  const method = params.get('method');
  return { date: validDate(date) && Number(date.slice(0, 4)) >= 1900 && Number(date.slice(0, 4)) <= 9998 ? date : manilaDate(),
    view: params.get('view') === 'list' ? 'list' : 'month',
    kind: Object.hasOwn(kindLabels, kind) ? kind : 'all',
    supplier: suppliersById.has(supplier) ? supplier : '',
    method: ['pickup', 'delivery'].includes(method) ? method : '' };
}

export function renderDeliveryCalendar(panel, records, state, persist) {
  const today = manilaDate();
  const root = element('div', '', 'delivery-dashboard');
  root.innerHTML = `
    <header class="delivery-header">
      <div><h2>Delivery Calendar</h2><p class="cart-muted">Track supplier fulfillment and forecast procurement spending.</p></div>
      <span class="delivery-timezone">Philippine time · Demo estimates</span>
    </header>
    <section class="delivery-overview" aria-label="Procurement summary">
      <div class="delivery-period"></div>
      <div class="delivery-metrics"></div>
      <p class="delivery-week cart-muted"></p>
    </section>
    <div class="delivery-layout">
      <section class="delivery-board" aria-label="Monthly deliveries">
        <div class="delivery-toolbar">
          <div class="delivery-navigation"></div>
          <div class="delivery-toolbar-actions">
            <div class="delivery-view" role="group" aria-label="Calendar view"></div>
          </div>
        </div>
        <div class="delivery-filters" aria-label="Filter deliveries"></div>
        <div class="delivery-events"></div>
        <p class="delivery-legend cart-muted"></p>
      </section>
      <aside class="delivery-detail" aria-label="Selected date deliveries"></aside>
    </div>`;
  panel.append(root);
  const find = selector => root.querySelector(selector);
  const previous = button('‹');
  previous.setAttribute('aria-label', 'Previous month');
  const next = button('›');
  next.setAttribute('aria-label', 'Next month');
  const now = button('Today');
  const month = select(Array.from({ length: 12 }, (_, index) => [
    index + 1, monthName.format(instant(`2024-${String(index + 1).padStart(2, '0')}-01`)),
  ]), 'Month');
  const year = element('input', '', 'delivery-control delivery-year');
  year.type = 'number';
  year.min = '1900';
  year.max = '9998';
  year.setAttribute('aria-label', 'Year');
  find('.delivery-navigation').append(previous, month, year, next);
  find('.delivery-toolbar-actions').prepend(now);
  const monthButton = button('Month');
  const listButton = button('List');
  find('.delivery-view').append(monthButton, listButton);
  const kind = select(Object.entries(kindLabels), 'Delivery status');
  const supplier = select([['', 'All suppliers'], ...[...suppliersById.values()]
    .sort((a, b) => a.name.localeCompare(b.name)).map(item => [item.id, item.name])], 'Supplier');
  const method = select([['', 'Delivery and pickup'], ['delivery', 'Delivery only'], ['pickup', 'Pickup only']], 'Fulfillment method');
  const clear = button('Clear filters', 'text-button delivery-clear');
  find('.delivery-filters').append(kind, supplier, method, clear);
  const body = find('.delivery-events');
  const detail = find('.delivery-detail');
  let events;
  let loadedMonth;

  function updateDate(date, focusDay = false) {
    if (!validDate(date) || date.slice(0, 4) < '1900' || date.slice(0, 4) > '9998') return;
    state.date = date;
    update();
    if (focusDay) body.querySelector(`button[data-date="${date}"]`)?.focus();
  }

  function renderGrid(byDate) {
    const table = element('table', '', 'delivery-grid');
    table.setAttribute('aria-label', monthFormat.format(instant(state.date)));
    const headings = table.createTHead().insertRow();
    for (const [short, full] of [['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday'], ['Sun', 'Sunday']]) {
      const cell = element('th', short);
      cell.scope = 'col';
      cell.setAttribute('aria-label', full);
      headings.append(cell);
    }
    const weeks = table.createTBody();
    const dates = monthGrid(state.date);
    for (let index = 0; index < dates.length; index += 7) {
      const row = weeks.insertRow();
      for (const date of dates.slice(index, index + 7)) {
        const outside = date.slice(0, 7) !== state.date.slice(0, 7);
        const entries = outside ? [] : byDate.get(date) ?? [];
        const cell = row.insertCell();
        const day = button('', 'delivery-day');
        day.dataset.date = date;
        day.tabIndex = date === state.date ? 0 : -1;
        day.setAttribute('aria-label', `${dateLabel(date)}, ${entries.length} scheduled${entries.length ? `: ${entries.map(event => `${event.supplierName} ${statusLabel(event)}`).join(', ')}` : ''}`);
        day.setAttribute('aria-pressed', String(date === state.date));
        if (outside) day.classList.add('outside-month');
        if (date === today) day.setAttribute('aria-current', 'date');
        day.append(element('span', String(Number(date.slice(8))), 'delivery-day-number'));
        const markers = element('span', '', 'delivery-markers');
        for (const event of entries.slice(0, 2)) markers.append(eventLabel(event));
        if (entries.length > 2) markers.append(element('small', `+${entries.length - 2} more`, 'delivery-more'));
        day.append(markers);
        day.addEventListener('click', () => updateDate(date, true));
        cell.append(day);
      }
    }
    body.replaceChildren(table);
  }

  function renderList(byDate) {
    const list = element('ul', '', 'delivery-list');
    if (!byDate.size) {
      body.replaceChildren(element('p', 'No fulfillment entries match this month and filters.', 'delivery-list-empty'));
      return;
    }
    for (const [date, entries] of byDate) {
      const row = element('li');
      const day = button(dateLabel(date));
      day.dataset.date = date;
      day.setAttribute('aria-pressed', String(state.date === date));
      day.addEventListener('click', () => updateDate(date, true));
      row.append(day);
      if (date === today) row.append(element('span', 'Today', 'delivery-timezone'));
      const labels = element('div', '', 'delivery-list-labels');
      for (const event of entries) labels.append(eventLabel(event));
      row.append(labels);
      list.append(row);
    }
    body.replaceChildren(list);
  }

  function update() {
    const monthKey = state.date.slice(0, 7);
    if (loadedMonth !== monthKey) {
      const weekRange = monthGrid(state.date);
      // The 42-cell range includes dates in boundary weeks for weekly spending.
      events = deliveryEvents(records, weekRange[0], weekRange.at(-1), today);
      loadedMonth = monthKey;
    }
    const filtered = filterDeliveries(events, state);
    const monthly = filtered.filter(event => event.date.slice(0, 7) === monthKey);
    const week = mondayOf(state.date);
    const weekly = deliverySpending(filtered.filter(event => event.date >= week && event.date <= addDays(week, 6)), today);
    const spending = deliverySpending(monthly, today);
    const byDate = new Map();
    for (const event of monthly) {
      if (!byDate.has(event.date)) byDate.set(event.date, []);
      byDate.get(event.date).push(event);
    }
    const picked = byDate.get(state.date) ?? [];
    const count = picked.length;
    const daily = deliverySpending(picked, today);
    month.value = String(Number(state.date.slice(5, 7)));
    year.value = state.date.slice(0, 4);
    previous.disabled = monthKey === '1900-01';
    next.disabled = monthKey === '9998-12';
    kind.value = state.kind;
    supplier.value = state.supplier;
    method.value = state.method;
    clear.hidden = state.kind === 'all' && !state.supplier && !state.method;
    monthButton.setAttribute('aria-pressed', String(state.view === 'month'));
    listButton.setAttribute('aria-pressed', String(state.view === 'list'));
    find('.delivery-period').replaceChildren(element('h3', 'Monthly forecast'), element('span', monthFormat.format(instant(state.date))));
    find('.delivery-metrics').replaceChildren(
      metric('Upcoming deliveries', String(spending.upcoming), 'calendar'),
      metric('Confirmed procurement expenses', price(spending.committed), 'cart'),
      metric('Projected recurring expenses', price(spending.projected), 'repeat'),
      metric('Total projected spending', price(spending.total), 'total', true),
    );
    find('.delivery-week').textContent = `Week of ${dateLabel(week)} · ${price(weekly.committed)} confirmed · ${price(weekly.projected)} projected recurring · ${price(weekly.total)} total`
      + (spending.unpriced ? ` · ${spending.unpriced} monthly plans need review and are excluded from spending.` : '');
    find('.delivery-legend').textContent = 'Forecasts include delivery fees. Open a date for supplier names, statuses and details.';
    if (state.view === 'list') renderList(byDate);
    else renderGrid(byDate);
    const dateHeading = element('h3', dateLabel(state.date));
    detail.replaceChildren(icon('calendar'), element('p', 'Selected date', 'delivery-detail-label'), dateHeading,
      element('p', `${count} scheduled ${count === 1 ? 'entry' : 'entries'}`, 'cart-muted'));
    const amount = element('div', '', 'delivery-day-total');
    amount.append(element('span', 'Estimated procurement'), element('strong', price(daily.total)));
    detail.append(amount);
    if (daily.unpriced) detail.append(element('p', 'Entries needing review are excluded from this total.', 'cart-muted'));
    if (count) detail.append(...picked.map(detailCard));
    else detail.append(element('p', 'No deliveries or pickups on this date.', 'delivery-detail-empty'));
    announce.textContent = `${dateHeading.textContent}, ${count} scheduled, ${price(daily.total)} estimated.`;
    persist(state);
  }

  const announce = element('p', '', 'sr-only');
  announce.setAttribute('role', 'status');
  root.append(announce);
  previous.addEventListener('click', () => updateDate(moveMonth(state.date, -1)));
  next.addEventListener('click', () => updateDate(moveMonth(state.date, 1)));
  now.addEventListener('click', () => updateDate(today));
  function pickMonth() {
    if (!year.checkValidity() || !year.value) {
      year.value = state.date.slice(0, 4);
      return;
    }
    const offset = (Number(year.value) - Number(state.date.slice(0, 4))) * 12 + Number(month.value) - Number(state.date.slice(5, 7));
    updateDate(moveMonth(state.date, offset));
  }
  month.addEventListener('change', pickMonth);
  year.addEventListener('change', pickMonth);
  monthButton.addEventListener('click', () => { state.view = 'month'; update(); });
  listButton.addEventListener('click', () => { state.view = 'list'; update(); });
  for (const [filter, control] of [['kind', kind], ['supplier', supplier], ['method', method]]) {
    control.addEventListener('change', () => { state[filter] = control.value; update(); });
  }
  clear.addEventListener('click', () => {
    Object.assign(state, { kind: 'all', supplier: '', method: '' });
    update();
    kind.focus();
  });
  body.addEventListener('keydown', event => {
    const day = event.target.closest('.delivery-day');
    if (!day) return;
    const { date } = day.dataset;
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const target = offset ? addDays(date, offset)
      : event.key === 'PageUp' ? moveMonth(date, -1) : event.key === 'PageDown' ? moveMonth(date, 1)
      : event.key === 'Home' ? mondayOf(date) : event.key === 'End' ? addDays(mondayOf(date), 6) : null;
    if (!target) return;
    event.preventDefault();
    updateDate(target, true);
  });
  update();
}
