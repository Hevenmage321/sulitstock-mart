import { offersById, productsById, suppliersById } from './catalog-records.js';
import { findCatalogOffers, readCatalogState } from './catalog.js';
import { getCartLine, cartStore, cartStorageKey } from './cart-store.js';
import { formatQuantity, initializeMarketplace } from './marketplace-ui.js?v=21';
import { resolvePhoto } from './product-photos.js';
import { hasCompatibleOffer, recipeCost, recipeUnits } from './recipe-costing.js?v=20.2';
import { emptyDraft, normalizeDraft, newIngredient, readRecipe, recipeKey, sampleRecipe, saveRecipe } from './recipe-draft.js?v=20.2';

import { deleteLibraryRecipe, draftMatches, readLibrary, recipeLibraryKey, saveLibraryRecipe } from './recipe-library.js?v=20.2';
import { costingQuote } from './recipe-offers.js';
import { menuPricing, validPrice, validServings } from './menu-pricing.js?v=20.2';
import { withMarketWrite } from './market-state.js';

const byId = id => document.getElementById(id);
const list = byId('recipe-lines');
const status = byId('recipe-status');
const name = byId('recipe-name');
const servings = byId('recipe-servings');
const getBuyer = initializeMarketplace(() => render());
let { draft, error } = readRecipe();
let views = [];
let cart;
let costs;
let busy = false;
const menuFields = {
  packaging: byId('menu-packaging'), additional: byId('menu-additional'),
  sellingPrice: byId('menu-selling'),
};
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const moneyLabel = value => Number.isFinite(value) ? peso.format(value / 100) : '—';
const percentLabel = value => Number.isFinite(value) ? `${new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 }).format(value)}%` : '—';


const node = (tag, text = '', className = '') => {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = className;
  return item;
};
const quantityLabel = (value, unit) => formatQuantity(value, unit);

function persist() {
  if (!saveRecipe(draft)) {
    status.textContent = 'The recipe draft could not be saved. Existing browser data was preserved.';
    return false;
  }
  const message = draft.recipeId ? 'Draft kept in this browser. Save Changes to update My Recipes.' : 'Draft kept in this browser. Save Recipe to add it to My Recipes.';
  if (status.textContent !== message) status.textContent = message;
  return true;
}

function label(text, control, className = '') {
  const field = node('label', '', className);
  field.append(node('span', text), control);
  return field;
}

function entry(type, value) {
  const field = node('input');
  field.type = type;
  field.value = value ?? '';
  if (type === 'number') { field.min = '0'; field.step = 'any'; }
  if (type === 'text') field.maxLength = 100;
  return field;
}

function units(value) {
  const select = node('select');
  for (const [id, title] of Object.entries(recipeUnits)) select.add(new Option(title, id));
  select.value = value;
  return select;
}

function choicesFor(row) {
  const productIds = new Set([row.productId, ...row.comparisons.map(item => offersById.get(item.offerId)?.productId)]);
  if (!row.productId && row.name.trim()) {
    const matches = findCatalogOffers(readCatalogState(new URLSearchParams({ q: row.name.trim() })), getBuyer(), offersById.size).offers;
    for (const offer of matches) productIds.add(offer.productId);
  }
  const candidates = cart.items.filter(item => {
    const product = productsById.get(offersById.get(item.offerId)?.productId);
    return productIds.has(product?.id) && Boolean(product?.ingredientMeasure);
  }).map(item => ({ ...item, key: `cart:${item.offerId}` }));
  return candidates.concat(row.comparisons.map(item => ({ ...item, key: `saved:${item.offerId}` })));
}

function details(choice) {
  const offer = offersById.get(choice.offerId);
  if (!offer) return { caption: 'Saved supplier offer unavailable' };
  const product = productsById.get(offer.productId);
  const supplier = suppliersById.get(offer.supplierId);
  const line = getCartLine(choice, choice.quantity, cart.inventory);
  const priceLabel = line.error ? 'Unavailable at this quantity' : `${moneyLabel(line.unitPrice)}/${product.unit}`;
  const caption = `${product.name} · ${supplier.name} · ${priceLabel} · ${quantityLabel(choice.quantity, product.unit)} · ${choice.key.startsWith('cart:') ? 'Cart' : 'Saved quote'}`;
  return { offer, product, supplier, priceLabel, caption };
}

function renderLine(row) {
  const article = node('article', '', 'recipe-line');
  article.id = row.id;
  article.tabIndex = -1;
  const rowName = entry('text', row.name);
  const qty = entry('number', row.quantity);
  const unit = units(row.unit);
  const yieldInput = entry('number', row.yield);
  yieldInput.max = '100';
  const shop = node('button', '', 'button cart-outline recipe-shop');
  shop.type = 'button';
  shop.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 10h18l-2 9H5l-2-9Zm4 0 3-6m7 6-3-6M9 13v3m6-3v3"/></svg> Shop';
  const remove = node('button', 'Remove', 'text-button');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Remove ingredient');
  const actions = node('div', '', 'recipe-actions');
  actions.append(shop, remove);
  const measure = node('div', '', 'recipe-measure');
  const yieldField = label('Yield %', yieldInput);
  const help = node('span', 'ⓘ', 'recipe-yield-help');
  help.tabIndex = 0;
  help.setAttribute('aria-label', 'About ingredient yield');
  const tooltip = node('span', 'Usable percentage after trimming or preparation. At 80% yield, 100 g usable requires 125 g purchased.', 'recipe-tooltip');
  tooltip.id = `yield-${row.id}`;
  tooltip.setAttribute('role', 'tooltip');
  help.setAttribute('aria-describedby', tooltip.id);
  yieldInput.setAttribute('aria-describedby', tooltip.id);
  help.append(tooltip);
  yieldField.firstElementChild.append(' ', help);
  measure.append(label('Recipe quantity', qty), label('Unit', unit), yieldField);

  const source = node('select');
  source.add(new Option('Marketplace offer', 'offer'));
  source.add(new Option('Manual price', 'manual'));
  source.value = row.source;
  const offerPicker = node('div', '', 'recipe-picker');
  const offerSelect = node('select');
  const preview = node('div', '', 'recipe-offer-preview');
  offerPicker.append(label('Supplier offer', offerSelect), preview);
  const manual = node('div', '', 'recipe-manual');
  const price = entry('number', row.manualPrice === null ? '' : row.manualPrice / 100);
  const priceUnit = units(row.manualUnit);
  manual.append(label('Manual price (₱)', price), label('Price per', priceUnit));
  const sourcing = node('div', '', 'recipe-source');
  sourcing.append(label('Cost source', source), offerPicker, manual);

  const output = node('div', '', 'recipe-output');
  const rate = node('p', '', 'cart-muted');
  const subtotal = node('strong', '—');
  const subtotalLabel = node('span', 'Ingredient subtotal', 'recipe-subtotal-label');
  const issue = node('p', '', 'recipe-issue');
  output.append(subtotalLabel, subtotal, rate, issue);
  const identity = node('div', '', 'recipe-identity');
  identity.append(label('Ingredient', rowName, 'recipe-name-field'), actions);
  article.append(identity, measure, sourcing, output);

  let options = [];
  let choice;
  function refill() {
    options = choicesFor(row).map(item => ({ ...item, ...details(item) }));
    choice = options.find(item => item.key === row.selected)
      ?? (row.selected ? undefined : options.find(item => hasCompatibleOffer(row.unit, item.product)));
    offerSelect.replaceChildren(new Option(row.selected && !choice ? 'Offer removed or incompatible' : 'Select an offer', ''));
    for (const item of options) {
      const needsUnit = item.product && !hasCompatibleOffer(row.unit, item.product);
      offerSelect.add(new Option(needsUnit ? `${item.caption} · Change recipe unit` : item.caption, item.key));
    }
    offerSelect.value = choice?.key ?? '';
    preview.replaceChildren();
    if (choice?.product) {
      const image = node('img');
      image.src = resolvePhoto(choice.product, choice.offer) ?? 'assets/images/products/unavailable.svg';
      image.alt = '';
      image.width = 42;
      image.height = 35;
      const summary = node('span');
      summary.append(node('strong', `${choice.supplier.name} · ${choice.priceLabel}`),
        node('span', `${quantityLabel(choice.quantity, choice.product.unit)} · ${choice.offer.packaging}`));
      preview.append(image, summary);
    } else {
      preview.append(node('span', choice || row.selected ? 'Selected offer unavailable. Choose a replacement or enter a manual price.' : options.length ? 'Choose a matching or saved offer.' : 'No matching offers. Shop for a quote or enter a manual price.'));
    }
    offerPicker.hidden = row.source !== 'offer';
    manual.hidden = row.source !== 'manual';
  }

  function calculate() {
    const result = recipeCost(row, choice, cart.inventory);
    rate.textContent = result.error || row.source !== 'manual' ? '' : `${moneyLabel(result.unitPrice)} / ${result.rateUnit}`;
    subtotal.textContent = moneyLabel(result.cost);
    issue.textContent = result.error ?? '';
    return result;
  }

  const inputValues = new Map([
    [rowName, ['name', () => rowName.value]], [qty, ['quantity', () => qty.valueAsNumber]],
    [yieldInput, ['yield', () => yieldInput.valueAsNumber || (yieldInput.value === '' ? 100 : 0)]],
    [unit, ['unit', () => unit.value]], [source, ['source', () => source.value]],
    [price, ['manualPrice', () => price.valueAsNumber * 100]], [priceUnit, ['manualUnit', () => priceUnit.value]],
  ]);
  for (const [field, [key, value]] of inputValues) {
    field.addEventListener('input', () => {
      row[key] = value();
      if (key === 'name' && row.productId && productsById.get(row.productId)?.name !== row.name) row.productId = '';
      if (['name', 'unit', 'source'].includes(key)) refill();
      updateTotals();
      persist();
    });
  }
  offerSelect.addEventListener('change', () => {
    row.selected = offerSelect.value;
    refill();
    updateTotals();
    persist();
  });
  shop.addEventListener('click', () => {
    if (choice && !row.selected) row.selected = choice.key;
    const query = productsById.get(row.productId)?.name || row.name.trim();
    draft.shoppingToken = crypto.randomUUID();
    const context = `${row.id}~${draft.shoppingToken}`;
    if (persist()) location.href = `products.html?${new URLSearchParams({ q: query, recipeItem: context })}`;
  });
  remove.addEventListener('click', () => {
    draft.ingredients = draft.ingredients.filter(item => item.id !== row.id);
    persist();
    render();
    byId('recipe-add').focus();
  });
  refill();
  return { article, calculate, get choice() { return choice; } };
}

function updateTotals() {
  costs = menuPricing(views.map(view => view.calculate()), draft.servings, draft.menu);
  for (const key of ['batchCost', 'portion', 'profit']) byId(`menu-${key}`).textContent = moneyLabel(costs[key]);
  for (const key of ['costPercent', 'margin']) byId(`menu-${key}`).textContent = percentLabel(costs[key]);
  const missing = views.length > 0 && costs.ingredientTotal === null;
  byId('menu-note').textContent = missing ? 'Complete each ingredient cost.'
    : !validServings(draft.servings) ? 'Enter a positive whole number for servings per batch.'
    : !validPrice(draft.menu.packaging) || !validPrice(draft.menu.additional) ? 'Enter zero or positive packaging and additional costs.'
    : draft.menu.sellingPrice !== null && costs.costPercent === null && costs.portion !== null ? 'Enter a selling price above ₱0.'
    : '';
}

function savedCosts(record) {
  if (record.costs && Object.hasOwn(record.costs, 'batchCost')) return record.costs;
  const recipe = record.draft;
  const results = recipe.ingredients.map(row => recipeCost(row,
    row.comparisons.find(quote => row.selected === `saved:${quote.offerId}`), cart.inventory));
  return menuPricing(results, recipe.servings, recipe.menu);
}

function render() {
  cart = cartStore.read();
  name.value = draft.name;
  servings.value = draft.servings ?? '';
  for (const [key, field] of Object.entries(menuFields)) {
    const value = draft.menu[key];
    field.value = value === null ? '' : value / 100;
  }
  byId('save-recipe').textContent = draft.recipeId ? 'Save Changes' : 'Save Recipe';
  byId('save-new-recipe').hidden = !draft.recipeId;
  views = draft.ingredients.map(renderLine);
  list.replaceChildren(...views.map(view => view.article));
  if (!views.length) list.append(node('p', 'Add an ingredient or load the Pad Kra Pao sample.', 'cart-muted'));
  updateTotals();
}

for (const [field, key] of [[name, 'name'], [servings, 'servings']]) {
  field.addEventListener('input', () => {
    draft[key] = field === name ? field.value : field.valueAsNumber;
    updateTotals();
    persist();
  });
}

byId('recipe-add').addEventListener('click', () => {
  const ingredient = newIngredient();
  draft.ingredients.push(ingredient);
  persist();
  render();
  byId(ingredient.id).querySelector('input').focus();
});

for (const [key, field] of Object.entries(menuFields)) {
  field.addEventListener('input', () => {
    const value = field.valueAsNumber;
    draft.menu[key] = Number.isFinite(value) ? value * 100 : key === 'sellingPrice' ? null : 0;
    updateTotals();
    persist();
  });
}

function pinnedDraft() {
  const snapshot = normalizeDraft({ ...draft, shoppingToken: null });
  snapshot.ingredients = snapshot.ingredients.map((row, index) => {
    const choice = views[index].choice;
    if (row.source !== 'offer' || !choice) return row;
    const live = choice.offer && getCartLine(choice, choice.quantity, cart.inventory);
    const quote = (live && costingQuote(live.offer, choice.product, choice.quantity, row.id))
      || row.comparisons.find(item => item.offerId === choice.offerId)
      || { offerId: choice.offerId, quantity: choice.quantity };
    return { ...row, productId: quote.productId ?? row.productId, selected: `saved:${quote.offerId}`,
      comparisons: [...row.comparisons.filter(item => item.offerId !== quote.offerId), quote] };
  });
  return snapshot;
}

function mayReplace() {
  return draftMatches(draft) || window.confirm('Discard unsaved changes to the current recipe?');
}

function showLibrary(show) {
  byId('calculator-panel').hidden = show;
  byId('library-panel').hidden = !show;
  for (const [tab, selected] of [[byId('calculator-tab'), !show], [byId('library-tab'), show]]) {
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  if (show) renderLibrary();
}

function openDraft(next) {
  if (!mayReplace()) return;
  if (!saveRecipe(next)) {
    status.textContent = 'The recipe draft could not be saved. Existing browser data was preserved.';
    return;
  }
  draft = next;
  showLibrary(false);
  render();
  status.textContent = next.recipeId ? 'Opened saved recipe. Ingredient estimates use current marketplace prices.' : '';
  name.focus();
}

function libraryActionButton(title, action) {
  const button = node('button', title, 'button cart-outline');
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

async function libraryAction(action, message) {
  if (busy) return;
  busy = true;
  try {
    const result = await withMarketWrite(() => {
      try { action(); } catch (error) { return { cause: error }; }
      return {};
    });
    if (result.cause) throw result.cause;
    if (result.error) throw Error('Recipe library could not be updated. Check browser storage.');
    status.textContent = message;
    if (!byId('library-panel').hidden) renderLibrary();
  } catch (error) {
    console.warn('[SulitStock] Recipe library update failed', error);
    status.textContent = error.message || 'Recipe library could not be updated.';
  } finally {
    busy = false;
  }
}

function renderLibrary() {
  const container = byId('saved-recipes');
  let records;
  try { records = readLibrary(); } catch {
    container.replaceChildren(node('p', 'The recipe library could not be read. Existing browser data was preserved.', 'recipe-issue'));
    return;
  }
  const query = byId('recipe-search').value.trim().toLowerCase();
  const sort = byId('recipe-sort').value;
  const matching = records.filter(record => record.draft.name.toLowerCase().includes(query))
    .map(record => ({ ...record, costs: savedCosts(record) }));
  matching.sort((a, b) => {
    if (sort === 'name') return a.draft.name.localeCompare(b.draft.name);
    if (sort === 'portion') return (a.costs?.portion ?? Infinity) - (b.costs?.portion ?? Infinity) || a.draft.name.localeCompare(b.draft.name);
    return b.updated.localeCompare(a.updated);
  });
  if (!matching.length) {
    container.replaceChildren(node('p', records.length ? 'No saved recipes match your search.' : 'No saved recipes yet. Create and save a recipe to build your library.', 'recipe-library-empty'));
    return;
  }
  container.replaceChildren(...matching.map(record => {
    const recipe = record.draft;
    const summary = record.costs ?? {};
    const card = node('article', '', 'recipe-library-card');
    const title = node('div');
    title.append(node('h3', recipe.name), node('p', `Updated ${new Date(record.updated).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' })}`, 'cart-muted'));
    const figures = node('dl');
    for (const [label, value] of [
      ['Servings', recipe.servings ?? '—'], ['Ingredients', recipe.ingredients.length],
      ['Cost per batch', moneyLabel(summary.batchCost)], ['Cost per serving', moneyLabel(summary.portion)],
      ['Selling price', moneyLabel(summary.sellingPrice)], ['Cost percentage', percentLabel(summary.costPercent)],
    ]) {
      const figure = node('div');
      figure.append(node('dt', label), node('dd', String(value)));
      figures.append(figure);
    }
    const actions = node('div', '', 'recipe-actions');
    actions.append(
      libraryActionButton('Open Recipe', () => openDraft(recipe)),
      libraryActionButton('Duplicate Recipe', () => libraryAction(() => {
        const suffix = ' (copy)';
        saveLibraryRecipe({ ...recipe, name: recipe.name.slice(0, 100 - suffix.length) + suffix }, summary, { asNew: true });
      }, 'Recipe duplicated.')),
      libraryActionButton('Delete Recipe', () => {
        if (!window.confirm(`Delete “${recipe.name}” from My Recipes?`)) return;
        libraryAction(() => {
          deleteLibraryRecipe(record.id, record.revision);
          if (draft.recipeId === record.id) {
            draft = { ...draft, recipeId: null, revision: null };
            saveRecipe(draft);
            render();
          }
        }, 'Recipe deleted.');
      }),
    );
    card.append(title, figures, actions);
    return card;
  }));
}

function saveToLibrary(asNew) {
  if (!name.value.trim()) {
    status.textContent = 'Enter a recipe name before saving.';
    name.focus();
    return;
  }
  const snapshot = pinnedDraft();
  snapshot.name = snapshot.name.trim();
  const summary = costs;
  const original = JSON.stringify(draft);
  libraryAction(() => {
    const record = saveLibraryRecipe(snapshot, summary, { asNew });
    if (JSON.stringify(draft) !== original) return;
    draft = record.draft;
    if (!saveRecipe(draft)) {
      render();
      throw Error('The recipe was saved to My Recipes, but the working draft could not be updated.');
    }
    render();
  }, 'Recipe saved to My Recipes.');
}

document.querySelector('.recipe-tabs').addEventListener('keydown', event => {
  const directions = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
  if (!directions.includes(event.key)) return;
  event.preventDefault();
  const show = event.key === 'End' || (event.key !== 'Home' && event.target.id === 'calculator-tab');
  showLibrary(show);
  byId(show ? 'library-tab' : 'calculator-tab').focus();
});
byId('calculator-tab').addEventListener('click', () => showLibrary(false));
byId('library-tab').addEventListener('click', () => showLibrary(true));
byId('recipe-search').addEventListener('input', renderLibrary);
byId('recipe-sort').addEventListener('change', renderLibrary);
byId('save-recipe').addEventListener('click', () => saveToLibrary(false));
byId('save-new-recipe').addEventListener('click', () => saveToLibrary(true));
byId('new-recipe').addEventListener('click', () => openDraft(emptyDraft()));
byId('library-new').addEventListener('click', () => openDraft(emptyDraft()));
byId('sample-recipe').addEventListener('click', () => openDraft(sampleRecipe(cartStore.read().inventory)));

function restoreFromBrowser() {
  const saved = readRecipe();
  if (saved.error) {
    status.textContent = 'The saved recipe draft could not be read. Browser data was preserved.';
    return;
  }
  draft = saved.draft;
  render();
}

window.addEventListener('storage', event => {
  if (event.key === recipeLibraryKey && !byId('library-panel').hidden) renderLibrary();
  if (event.key === recipeKey && event.newValue === null) restoreFromBrowser();
  if (event.key === cartStorageKey || event.key === null) render();
});
window.addEventListener('pageshow', event => { if (event.persisted) restoreFromBrowser(); });
if (error) status.textContent = 'The saved recipe draft could not be read. Browser data was preserved.';
render();
const returnId = location.hash.slice(1);
const returnedRow = byId(returnId);
if (returnedRow?.classList.contains('recipe-line')) {
  returnedRow.focus();
  if (new URLSearchParams(location.search).has('costing')) {
    status.textContent = 'Supplier offer added to the ingredient. Save your changes to keep it in My Recipes.';
  }
}
