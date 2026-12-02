import { offersById, productsById } from './catalog-records.js';
import { getCartLine } from './cart-store.js';

export const recipeUnits = {
  g: 'Grams (g)', kg: 'Kilograms (kg)', mL: 'Milliliters (mL)', L: 'Liters (L)',
  piece: 'Pieces', bottle: 'Bottles', tray: 'Trays', sack: 'Sacks',
};

const base = {
  g: { unit: 'g', amount: 1 }, kg: { unit: 'g', amount: 1000 },
  mL: { unit: 'mL', amount: 1 }, L: { unit: 'mL', amount: 1000 },
  piece: { unit: 'piece', amount: 1 },
};

function measure(unit, product) {
  if (Object.hasOwn(base, unit)) return base[unit];
  const net = product?.ingredientMeasure;
  if (unit === 'bottle' && net?.package?.unit === 'mL') return net.package;
  if (unit === 'tray' && product?.id === 'chicken-eggs') return net;
  if (unit === 'sack' && product?.unit === 'sack') return net;
  return null;
}

function ratio(from, to, product) {
  const input = measure(from, product);
  const output = measure(to, product);
  return input && output && input.unit === output.unit ? input.amount / output.amount : null;
}

export function hasCompatibleOffer(unit, product) {
  const input = measure(unit, product);
  return Boolean(input && input.unit === product?.ingredientMeasure?.unit);
}

export function recipeCost(ingredient, choice, inventory) {
  const { quantity } = ingredient;
  if (!Number.isFinite(ingredient.yield) || ingredient.yield <= 0 || ingredient.yield > 100) return { error: 'Yield must be above 0% and at most 100%.' };
  let billedQuantity;
  let unitPrice;
  let rateUnit;
  if (ingredient.source === 'manual') {
    if (!Number.isFinite(ingredient.manualPrice) || ingredient.manualPrice < 0 || ingredient.manualPrice > Number.MAX_SAFE_INTEGER) return { error: 'Enter a manual price.' };
    const product = productsById.get(ingredient.productId);
    const conversion = ingredient.unit === ingredient.manualUnit ? 1 : ratio(ingredient.unit, ingredient.manualUnit, product);
    if (conversion === null) return { error: 'These units need a compatible conversion.' };
    billedQuantity = quantity * conversion;
    unitPrice = ingredient.manualPrice;
    rateUnit = ingredient.manualUnit;
  } else {
    if (!choice) return { error: 'Choose a supplier offer or enter a manual price.' };
    const offer = offersById.get(choice.offerId);
    if (!offer || offer.status !== 'available') return { error: 'This supplier offer is unavailable. Choose a replacement or enter a manual price.' };
    const product = productsById.get(offer.productId);
    const input = measure(ingredient.unit, product);
    if (!input || input.unit !== product.ingredientMeasure?.unit) return { error: 'Choose a recipe unit compatible with this offer.' };
    const line = getCartLine(choice, choice.quantity, inventory);
    if (line.error) return { error: 'Purchasing quantity is outside current MOQ, increment, or stock limits.' };
    billedQuantity = quantity * input.amount / product.ingredientMeasure.amount;
    unitPrice = line.unitPrice;
    rateUnit = product.unit;
  }
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: 'Enter an ingredient quantity.' };
  const cost = billedQuantity * unitPrice * 100 / ingredient.yield;
  if (!Number.isFinite(cost) || cost > Number.MAX_SAFE_INTEGER) return { error: 'The calculated cost is outside the supported range.' };
  return { cost, unitPrice, rateUnit };
}
