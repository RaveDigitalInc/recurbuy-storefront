import {
  loadQuoteSubscriptionMarkers,
  peekCapturedQuoteMarkers,
  subscriptionDetailsFromQuoteMarker,
} from './adapters/quote-subscription-markers.js';
import { fetchSubscriptionOptionList } from './adapters/storefront-options-list.js';
import { isPlaceholderPlanLabel } from './adapters/storefront-cart-items-mapper.js';
import {
  clearCartSubscriptionDetails,
  renderCartSubscriptionDetails,
} from './cart-subscription-details-markup.js';
import { getSubscriptionStartDateFromCartItem } from './cart-line-custom-attributes.js';
import { isCatalogDrift } from './plan-price.js';
import {
  getSelectionForCartItem,
  pruneSelectionsToCartItems,
  saveSelectionForUid,
} from './selection-store.js';

export { clearCartSubscriptionDetails, renderCartSubscriptionDetails };

/**
 * @typedef {import('./contract.js').CartSubscriptionDetails} CartSubscriptionDetails
 */

/** @type {Promise<Map<string, CartSubscriptionDetails>>|null} */
let syncInflight = null;

/**
 * Optimistic paint from the in-memory add cache (same document only).
 * Prefer `syncCartSubscriptionDetails` / quote attrs for durable details.
 *
 * @param {{
 *   uid?: string,
 *   sku?: string,
 *   topLevelSku?: string,
 *   customFields?: Record<string, unknown>,
 * }|null|undefined} item
 * @returns {CartSubscriptionDetails|null}
 */
function fetchCartItemSubscriptionDetails(item) {
  if (!item) return null;

  const selection = getSelectionForCartItem(item);
  if (!selection || selection.purchaseType !== 'subscription' || !selection.planId) {
    return null;
  }

  if (item.uid) {
    saveSelectionForUid(item.uid, selection);
  }

  const snapshot = selection.planSnapshot;
  if (!snapshot) {
    return null;
  }

  const startDateFromCart = getSubscriptionStartDateFromCartItem(item);

  return {
    purchaseType: 'subscription',
    planId: selection.planId,
    planLabel: snapshot.planLabel || `Plan ${selection.planId}`,
    period: snapshot.period || { value: 1, unit: 'month' },
    price: snapshot.price || { value: 0, currency: 'USD' },
    startDate: snapshot.startDate || startDateFromCart || undefined,
    ...(snapshot.endsLabel ? { endsLabel: snapshot.endsLabel } : {}),
  };
}

/**
 * Syncs local cart subscription state from cart events / cart data.
 * @param {Array<{
 *   uid?: string,
 *   sku?: string,
 *   topLevelSku?: string,
 *   customFields?: Record<string, unknown>,
 * }>|null|undefined} items
 * @param {Map<string, CartSubscriptionDetails>} detailsByUid
 * @returns {Promise<Map<string, CartSubscriptionDetails>>}
 */
export async function syncCartSubscriptionDetails(items, detailsByUid = new Map()) {
  // Mini-cart and cart page both listen to cart/data — one sync is enough.
  if (syncInflight) {
    const shared = await syncInflight;
    return new Map(shared);
  }

  syncInflight = runCartSubscriptionSync(items, detailsByUid).finally(() => {
    syncInflight = null;
  });

  return syncInflight;
}

/**
 * @param {Array<{
 *   uid?: string,
 *   sku?: string,
 *   topLevelSku?: string,
 *   customFields?: Record<string, unknown>,
 * }>|null|undefined} items
 * @param {Map<string, CartSubscriptionDetails>} detailsByUid
 * @returns {Promise<Map<string, CartSubscriptionDetails>>}
 */
async function runCartSubscriptionSync(items, detailsByUid) {
  const next = new Map(detailsByUid);
  const list = items || [];

  pruneSelectionsToCartItems(list);

  // AccS guest carts: do not call GET …/checkout/cart-items (REST 404 on masked
  // guest carts). Presentation lives on quote custom_attributes; options-list
  // only backfills titles for lines stamped before plan_label existed.
  const quoteMarkers = peekCapturedQuoteMarkers(list)
    ?? await loadQuoteSubscriptionMarkers((await resolveCommerceCartId()) || '');

  const titleProductIds = new Set();
  const resolved = await Promise.all(list.map(async (item) => {
    if (!item?.uid) return null;

    const marker = quoteMarkers.get(item.uid);
    const quoteDetails = marker ? await subscriptionDetailsFromQuoteMarker(marker) : null;
    // Same-document optimistic cache only — never a durable SoR.
    const optimistic = fetchCartItemSubscriptionDetails(item);
    const details = mergeQuoteDetailsWithSnapshot(quoteDetails, optimistic);

    if (details && isPlaceholderPlanLabel(details.planLabel) && marker?.catalogProductId) {
      titleProductIds.add(String(marker.catalogProductId));
    }

    return { item, marker, details };
  }));

  /** @type {Map<string, Record<string, string>>} */
  const titlesByProductId = new Map();
  if (titleProductIds.size > 0) {
    await Promise.all([...titleProductIds].map(async (productId) => {
      const optionList = await fetchSubscriptionOptionList(productId);
      titlesByProductId.set(productId, optionList?.titles || {});
    }));
  }

  resolved.forEach((entry) => {
    if (!entry?.item?.uid) return;

    let { details } = entry;
    if (details && isPlaceholderPlanLabel(details.planLabel) && entry.marker?.catalogProductId) {
      const title = titlesByProductId
        .get(String(entry.marker.catalogProductId))?.[String(details.planId)];
      if (title) {
        details = { ...details, planLabel: title };
      }
    }

    if (details) {
      rememberQuoteSelection(entry.item, details);
      next.set(entry.item.uid, details);
    } else {
      // One-time (or unmarked) line — do not copy a prior bySku plan onto this uid.
      next.delete(entry.item.uid);
    }
  });

  // Drop entries for removed items
  const liveUids = new Set(list.map((item) => item?.uid).filter(Boolean));
  [...next.keys()].forEach((uid) => {
    if (!liveUids.has(uid)) next.delete(uid);
  });

  return next;
}

/**
 * Keep the in-memory add cache aligned with quote details for slot paints
 * that run before the next sync in this document.
 *
 * @param {{ uid?: string, sku?: string, topLevelSku?: string }} item
 * @param {CartSubscriptionDetails} details
 */
function rememberQuoteSelection(item, details) {
  const selection = {
    purchaseType: 'subscription',
    planId: details.planId,
    planSnapshot: {
      planLabel: details.planLabel,
      period: details.period,
      price: details.price,
      ...(details.startDate ? { startDate: details.startDate } : {}),
      ...(details.endsLabel ? { endsLabel: details.endsLabel } : {}),
    },
  };

  // Quote attrs are SoR; only bind the line uid so a later one-time add of the
  // same SKU is not painted from bySku.
  if (item.uid) saveSelectionForUid(item.uid, selection);
}

/**
 * Quote attrs win. In-memory optimistic details fill only the gap before attrs land.
 *
 * @param {CartSubscriptionDetails|null} quoteDetails
 * @param {CartSubscriptionDetails|null} optimistic
 * @returns {CartSubscriptionDetails|null}
 */
function mergeQuoteDetailsWithSnapshot(quoteDetails, optimistic) {
  if (!quoteDetails) return optimistic;
  if (!optimistic || optimistic.purchaseType !== 'subscription') return quoteDetails;

  const keepOptimisticLabel = isPlaceholderPlanLabel(quoteDetails.planLabel)
    && !isPlaceholderPlanLabel(optimistic.planLabel);

  // Magento quote unit is SoR when it matches the plan. AccS dynamic bundles often
  // skip selection save_before after a one-time of the same picks, so GraphQL
  // prices.price stays the catalog/sale child sum while the plan unit is half of
  // link. Prefer same-document snapshot, else quoteDetails already prefers stamped
  // recurbuy_plan_unit when Magento looks like catalog.
  const magentoPrice = quoteDetails.price;
  const planPrice = optimistic.price;
  const magentoValue = typeof magentoPrice?.value === 'number' ? magentoPrice.value : null;
  const planValue = typeof planPrice?.value === 'number' ? planPrice.value : null;
  const magentoLooksLikeCatalog = isCatalogDrift(magentoValue, planValue);

  return {
    ...quoteDetails,
    planLabel: keepOptimisticLabel ? optimistic.planLabel : quoteDetails.planLabel,
    period: quoteDetails.period || optimistic.period,
    endsLabel: quoteDetails.endsLabel || optimistic.endsLabel,
    startDate: quoteDetails.startDate || optimistic.startDate,
    price: magentoLooksLikeCatalog
      ? planPrice
      : (magentoPrice || planPrice),
  };
}

/**
 * @returns {Promise<string|null>}
 */
async function resolveCommerceCartId() {
  try {
    const cartApi = await import('@dropins/storefront-cart/api.js');
    const cachedCart = cartApi.getCartDataFromCache?.();
    const cartId = cartApi.config?.cartId || cachedCart?.id;
    return typeof cartId === 'string' && cartId.trim() ? cartId.trim() : null;
  } catch {
    return null;
  }
}
