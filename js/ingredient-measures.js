// Net recipe measures per billed unit, independent of shipping weight and purchase increments.
const byBilledUnit = {
  kg: { unit: 'g', amount: 1000 },
  g: { unit: 'g', amount: 1 },
  L: { unit: 'mL', amount: 1000 },
};

const byProduct = {
  'ground-chicken': { unit: 'g', amount: 1000, package: { unit: 'g', amount: 1000 } },
  'holy-basil': { unit: 'g', amount: 1, package: { unit: 'g', amount: 100 } },
  'bird-eye-chili': { unit: 'g', amount: 1000, package: { unit: 'g', amount: 1000 } },
  'chicken-eggs': { unit: 'piece', amount: 30 },
  'jasmine-rice': { unit: 'g', amount: 25000 },
  'well-milled-rice': { unit: 'g', amount: 25000 },
  'unsalted-butter': { unit: 'g', amount: 227 },
  'lumpia-wrappers': { unit: 'piece', amount: 50 },
  'black-tea': { unit: 'piece', amount: 100 },
  'bottled-water': { unit: 'mL', amount: 8400, package: { unit: 'mL', amount: 350 } },
  'cooking-oil': { unit: 'mL', amount: 1000, package: { unit: 'mL', amount: 1000 } },
  'fish-sauce': { unit: 'mL', amount: 1000, package: { unit: 'mL', amount: 1000 } },
  'oyster-sauce': { unit: 'mL', amount: 1000, package: { unit: 'mL', amount: 1000 } },
  'light-soy-sauce': { unit: 'mL', amount: 1000, package: { unit: 'mL', amount: 500 } },
  'dark-soy-sauce': { unit: 'mL', amount: 1000, package: { unit: 'mL', amount: 500 } },
};

export function ingredientMeasure(productId, billedUnit) {
  return byProduct[productId] ?? byBilledUnit[billedUnit] ?? null;
}
