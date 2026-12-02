import { productsById } from './catalog-records.js';
import { sampleOffer } from './recipe-offers.js';
import { recipeUnits } from './recipe-costing.js?v=20.2';

export const recipeKey = 'sulitstock-recipe-draft';
export const emptyDraft = () => ({
  version: 2, name: '', servings: 1, ingredients: [], recipeId: null, revision: null, shoppingToken: null,
  menu: { packaging: 0, additional: 0, sellingPrice: null },
});
const number = (value, fallback = null) => Number.isFinite(value) ? value : fallback;
const unit = value => Object.hasOwn(recipeUnits, value) ? value : 'g';

export function newIngredient(fields = {}) {
  return {
    id: globalThis.crypto.randomUUID(), name: '', productId: '', quantity: null, unit: 'g', yield: 100,
    source: 'offer', selected: '', comparisons: [], manualUnit: 'kg', manualPrice: null, ...fields,
  };
}

function readIngredient(raw) {
  return {
    id: raw.id, name: String(raw.name ?? '').slice(0, 100), productId: typeof raw.productId === 'string' ? raw.productId : '',
    quantity: number(raw.quantity), unit: unit(raw.unit), yield: number(raw.yield, 100),
    source: raw.source === 'manual' ? 'manual' : 'offer',
    selected: typeof raw.selected === 'string' ? raw.selected : '',
    comparisons: (Array.isArray(raw.comparisons) ? raw.comparisons : []).filter(entry => typeof entry?.offerId === 'string'
      && Number.isFinite(entry.quantity) && entry.quantity > 0),
    manualUnit: unit(raw.manualUnit ?? 'kg'), manualPrice: number(raw.manualPrice),
  };
}

export function normalizeDraft(saved) {
  if (![1, 2].includes(saved?.version) || (saved.ingredients !== undefined && !Array.isArray(saved.ingredients))) throw Error('Unsupported recipe draft');
  const ingredients = (saved.ingredients ?? []).filter(row => row && typeof row.id === 'string').map(readIngredient);
  const menu = saved.menu ?? {};
  // Phase 20 quantities were entered for the original servings. Its target was only a display multiplier.
  return { version: 2, name: String(saved.name ?? '').slice(0, 100),
    servings: number(saved.servings, saved.version === 1 ? 1 : null), ingredients,
    recipeId: typeof saved.recipeId === 'string' ? saved.recipeId : null,
    revision: number(saved.revision),
    shoppingToken: typeof saved.shoppingToken === 'string' ? saved.shoppingToken : null,
    menu: { packaging: number(menu.packaging, 0), additional: number(menu.additional, 0), sellingPrice: number(menu.sellingPrice) } };
}

export function readRecipe(storage) {
  try {
    const raw = (storage ?? localStorage).getItem(recipeKey);
    return { draft: raw === null ? emptyDraft() : normalizeDraft(JSON.parse(raw)) };
  } catch {
    return { draft: emptyDraft(), error: true };
  }
}

export function saveRecipe(draft, storage) {
  try {
    if (readRecipe(storage).error) return false;
    (storage ?? localStorage).setItem(recipeKey, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function sampleRecipe(inventory = new Map()) {
  const ingredients = [
    ['ground-chicken', 400, 'g'], ['holy-basil', 35, 'g'], ['garlic', 24, 'g'], ['bird-eye-chili', 12, 'g'],
    ['oyster-sauce', 30, 'mL'], ['fish-sauce', 15, 'mL'], ['light-soy-sauce', 15, 'mL'],
    ['dark-soy-sauce', 8, 'mL'], ['white-sugar', 8, 'g'], ['cooking-oil', 20, 'mL'],
    ['jasmine-rice', 300, 'g'], ['chicken-eggs', 4, 'piece'],
  ];
  return { ...emptyDraft(), name: 'Pad Kra Pao with rice and fried eggs', servings: 4, ingredients: ingredients.map(([productId, quantity, unit]) => {
    const product = productsById.get(productId);
    const ingredient = newIngredient({ productId, name: product.name, quantity, unit });
    const quote = sampleOffer(product, inventory);
    if (quote) {
      ingredient.comparisons = [{ ...quote, ingredientId: ingredient.id }];
      ingredient.selected = `saved:${quote.offerId}`;
    }
    return ingredient;
  }) };
}
