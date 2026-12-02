import { emptyDraft, newIngredient, readRecipe, saveRecipe } from './recipe-draft.js?v=20.2';
import { draftMatches, readLibrary } from './recipe-library.js?v=20.2';
import { costingQuote } from './recipe-offers.js';

function context() {
  const value = new URLSearchParams(location.search).get('recipeItem') ?? '';
  const [id, token] = value.split('~');
  return { value, id, token };
}

function targetFrom(draft) {
  const { id, token } = context();
  // Legacy recipe links contained only the ingredient ID.
  if (token ? token !== draft.shoppingToken : Boolean(draft.shoppingToken)) return undefined;
  return draft.ingredients.find(row => row.id === id);
}

function returnUrl(id, added = false) {
  return `recipe.html${added ? '?costing=added' : ''}${id ? `#${encodeURIComponent(id)}` : ''}`;
}

export function recipeShoppingLink() {
  const { value, id } = context();
  if (!value) return;
  const search = document.getElementById('marketplace-search');
  if (search) {
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = 'recipeItem';
    field.value = value;
    search.append(field);
  }
  const { draft } = readRecipe();
  const link = document.createElement('a');
  link.className = 'button primary';
  link.textContent = 'Return to Recipe';
  link.href = returnUrl(targetFrom(draft) ? id : '');
  const bar = document.createElement('nav');
  bar.className = 'wrap recipe-return';
  bar.setAttribute('aria-label', 'Recipe shopping');
  bar.append(link);
  document.querySelector('main').before(bar);
}

function applyQuote(draft, ingredient, quote, product) {
  if (!ingredient) {
    ingredient = newIngredient({ unit: product.ingredientMeasure.unit });
    draft.ingredients.push(ingredient);
  }
  if (!ingredient.name.trim()) ingredient.name = product.name;
  ingredient.productId = product.id;
  ingredient.comparisons = ingredient.comparisons.filter(item => item.offerId !== quote.offerId);
  ingredient.comparisons.push({ ...quote, ingredientId: ingredient.id });
  ingredient.source = 'offer';
  ingredient.selected = `saved:${quote.offerId}`;
  if (!saveRecipe(draft)) return false;
  location.href = returnUrl(ingredient.id, true);
  return true;
}

function chooseTarget(quote, product) {
  const dialog = document.createElement('dialog');
  dialog.className = 'costing-target';
  dialog.setAttribute('aria-labelledby', 'costing-target-title');
  dialog.innerHTML = `
    <form>
      <h2 id="costing-target-title">Use offer in a recipe</h2>
      <p>Choose the recipe and ingredient for this supplier offer.</p>
      <label>Recipe <select name="recipe" autofocus></select></label>
      <label>Ingredient <select name="ingredient"></select></label>
      <p class="costing-dialog-status" role="status"></p>
      <div class="purchase-actions">
        <button class="button product-outline" type="button" data-cancel>Cancel</button>
        <button class="button primary" type="submit">Add to Recipe</button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  const recipes = form.elements.recipe;
  const ingredients = form.elements.ingredient;
  const feedback = dialog.querySelector('.costing-dialog-status');
  const { draft } = readRecipe();
  recipes.add(new Option(draft.name ? `Current draft · ${draft.name}` : 'Current draft', 'current'));
  recipes.add(new Option('Create a new recipe', 'new'));
  let saved = [];
  try {
    saved = readLibrary();
    for (const record of saved) {
      if (record.id !== draft.recipeId) recipes.add(new Option(record.draft.name, record.id));
    }
  } catch {
    feedback.textContent = 'Saved recipes could not be read. You can use the current draft.';
  }
  function syncIngredients() {
    const rows = recipes.value === 'current' ? readRecipe().draft.ingredients
      : saved.find(record => record.id === recipes.value)?.draft.ingredients ?? [];
    ingredients.replaceChildren(new Option('Add a new ingredient', ''));
    for (const [index, row] of rows.entries()) ingredients.add(new Option(row.name || `Ingredient ${index + 1}`, row.id));
    ingredients.disabled = recipes.value === 'new';
  }
  recipes.addEventListener('change', syncIngredients);
  syncIngredients();
  dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const current = readRecipe();
    if (current.error) {
      feedback.textContent = 'The current draft could not be read. Browser data was preserved.';
      return;
    }
    let next = current.draft;
    if (recipes.value !== 'current') {
      if (!draftMatches(next) && !window.confirm('Discard unsaved changes to the current recipe?')) return;
      try {
        next = recipes.value === 'new' ? emptyDraft() : readLibrary().find(record => record.id === recipes.value)?.draft;
      } catch {
        next = null;
      }
      if (!next) {
        feedback.textContent = 'That recipe is unavailable. Close this window and try again.';
        return;
      }
    }
    const row = next.ingredients.find(item => item.id === ingredients.value);
    if (ingredients.value && !row) {
      feedback.textContent = 'That ingredient changed. Choose an ingredient again.';
      syncIngredients();
      return;
    }
    if (!applyQuote(next, row, quote, product)) feedback.textContent = 'The recipe draft could not be saved. Try again.';
  });
  document.body.append(dialog);
  dialog.showModal();
}

export function useForCosting(offer, product, quantity) {
  const quote = costingQuote(offer, product, quantity);
  const { draft, error } = readRecipe();
  if (!quote || error) return false;
  const target = targetFrom(draft);
  if (target) return applyQuote(draft, target, quote, product);
  chooseTarget(quote, product);
  return true;
}
