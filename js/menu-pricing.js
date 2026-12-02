export const validServings = value => Number.isSafeInteger(value) && value > 0;
export const validPrice = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

export function menuPricing(results, servings, menu) {
  const { packaging, additional, sellingPrice } = menu;
  const ingredientTotal = results.length > 0 && results.every(result => validPrice(result.cost))
    ? results.reduce((sum, result) => sum + result.cost, 0) : null;
  const extras = packaging + additional;
  const complete = validPrice(ingredientTotal) && validServings(servings) && validPrice(packaging) && validPrice(additional);
  const batchCost = complete ? ingredientTotal + extras * servings : null;
  const portion = validPrice(batchCost) ? ingredientTotal / servings + extras : null;
  const canEstimate = portion !== null && validPrice(sellingPrice) && sellingPrice > 0;
  return {
    ingredientTotal,
    batchCost: validPrice(batchCost) ? batchCost : null,
    portion,
    sellingPrice,
    costPercent: canEstimate ? portion / sellingPrice * 100 : null,
    margin: canEstimate ? (sellingPrice - portion) / sellingPrice * 100 : null,
    profit: canEstimate ? sellingPrice - portion : null,
  };
}
