import { getCartLine } from './cart-store.js';
import { offersById, productsById } from './catalog-records.js';
import { getApplicableWholesalePrice } from './procurement.js';

export function costingQuote(offer, product, quantity, ingredientId) {
  const unitPrice = getApplicableWholesalePrice(offer, quantity);
  if (!product?.ingredientMeasure || unitPrice === null) return null;
  return {
    offerId: offer.id, productId: product.id, supplierId: offer.supplierId, quantity,
    unitPrice, purchasingUnit: product.unit, packaging: offer.packaging,
    ingredientMeasure: product.ingredientMeasure, ingredientId,
  };
}

export function sampleOffer(product, inventory) {
  for (const offer of offersById.values()) {
    if (offer.productId !== product.id) continue;
    const line = getCartLine({ offerId: offer.id, quantity: offer.minimumOrderQuantity }, offer.minimumOrderQuantity, inventory);
    if (!line.error) return costingQuote(line.offer, product, line.quantity);
  }
  return null;
}
