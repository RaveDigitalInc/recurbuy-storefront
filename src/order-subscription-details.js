/**
 * Subscription facts for checkout success OrderProductList (mini-cart parity).
 * Pure: no drop-in imports, safe for Node tests.
 */

import { cartLines } from './cart-lines.js';
import { isPlaceholderPlanLabel } from './adapters/storefront-cart-items-mapper.js';
import { parseQuoteBillingPeriod } from './format.js';
import { isRecurbuyLine, lineOptionId } from './recurbuy-line.js';

const SUBSCRIPTION_OPTION_VALUE_RE = /\[#(\d+)\]/;

/**
 * @param {unknown} value
 * @returns {string}
 */
function asTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * @param {Record<string, any>|null|undefined} item
 * @returns {Array<Record<string, any>>}
 */
export function itemOptionEntries(item) {
  if (!item || typeof item !== 'object') return [];
  return [
    item.selectedOptions,
    item.selected_options,
    item.enteredOptions,
    item.entered_options,
    item.customizableOptions,
    item.customizable_options,
  ].flatMap((list) => (Array.isArray(list) ? list : []));
}

/**
 * @param {Array<Record<string, any>>|null|undefined} options
 * @returns {boolean}
 */
export function itemOptionsHaveSubscriptionMarker(options) {
  if (!Array.isArray(options)) return false;
  return options.some((opt) => Boolean(parseSubscriptionOptionValue(opt)));
}

/**
 * @param {Record<string, any>|null|undefined} opt
 * @returns {{ planId: string, planLabel: string }|null}
 */
export function parseSubscriptionOptionValue(opt) {
  if (!opt || typeof opt !== 'object') return null;
  const label = asTrimmedString(opt.label ?? opt.title).toLowerCase();
  const value = asTrimmedString(opt.value);
  if (!value || value.toLowerCase() === 'one-time') return null;

  const marked = value.match(SUBSCRIPTION_OPTION_VALUE_RE);
  if (marked) {
    const planLabel = value.replace(SUBSCRIPTION_OPTION_VALUE_RE, '').trim();
    return {
      planId: marked[1],
      planLabel: planLabel || `Plan ${marked[1]}`,
    };
  }
  if (label === 'subscription') {
    return { planId: '', planLabel: value };
  }
  return null;
}

/**
 * @param {Record<string, any>|null|undefined} item
 * @returns {{ planId: string, planLabel: string }|null}
 */
export function findSubscriptionOption(item) {
  const entries = itemOptionEntries(item);
  for (let i = 0; i < entries.length; i += 1) {
    const parsed = parseSubscriptionOptionValue(entries[i]);
    if (parsed) return parsed;
  }
  return null;
}

/**
 * @param {Record<string, any>|null|undefined} item
 * @returns {string}
 */
export function lineSku(item) {
  if (!item || typeof item !== 'object') return '';
  return asTrimmedString(
    item.sku
    || item.productSku
    || item.topLevelSku
    || item.product?.sku,
  );
}

/**
 * parseSubscriptionPeriod('Daily') strips ly to dai. Map common plan names.
 *
 * @param {string} planLabel
 * @returns {import('./contract.js').SubscriptionPeriod}
 */
function periodFromPlanLabel(planLabel) {
  const raw = asTrimmedString(planLabel);
  if (!raw) return { value: 1, unit: 'month' };
  const lower = raw.toLowerCase();
  if (/(daily|\bdays?\b)/.test(lower) || lower === 'dai') return { value: 1, unit: 'day' };
  if (/(weekly|\bweeks?\b)/.test(lower)) return { value: 1, unit: 'week' };
  if (/(yearly|\byears?\b)/.test(lower)) return { value: 1, unit: 'year' };
  if (/(monthly|\bmonths?\b)/.test(lower)) return { value: 1, unit: 'month' };
  const parsed = parseQuoteBillingPeriod(raw);
  if (parsed && ['day', 'week', 'month', 'year'].includes(parsed.unit)) return parsed;
  return { value: 1, unit: 'month' };
}

function moneyFromItem(item) {
  const stamped = item?.recurbuy?.planUnit;
  if (stamped && typeof stamped.value === 'number') {
    return {
      value: stamped.value,
      currency: asTrimmedString(stamped.currency) || 'USD',
    };
  }

  const candidates = [
    item?.price,
    item?.productSalePrice,
    item?.prices?.price,
    item?.itemPrices?.price,
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    const amount = candidates[i];
    if (amount && typeof amount.value === 'number') {
      return {
        value: amount.value,
        currency: asTrimmedString(amount.currency) || 'USD',
      };
    }
  }
  return { value: 0, currency: 'USD' };
}

/**
 * Cart quote bag or Magento/Adobe selectedOptions → mini-cart details shape.
 *
 * @param {Record<string, any>|null|undefined} item
 * @returns {import('./contract.js').CartSubscriptionDetails|null}
 */
export function detailsFromOrderItem(item) {
  if (!item || typeof item !== 'object') return null;

  const parsed = findSubscriptionOption(item);
  const optionId = lineOptionId(item) || parsed?.planId || '';
  if (!optionId && !parsed && !isRecurbuyLine(item)) return null;

  const bag = item.recurbuy && typeof item.recurbuy === 'object' ? item.recurbuy : {};
  const planLabel = asTrimmedString(bag.planLabel) || parsed?.planLabel || '';
  const period = bag.period || periodFromPlanLabel(planLabel);
  const startDate = asTrimmedString(bag.startDate);
  const endsLabel = asTrimmedString(bag.endsLabel);

  return {
    purchaseType: 'subscription',
    planId: String(optionId || parsed?.planId || ''),
    ...(optionId ? { subscriptionOptionId: String(optionId) } : {}),
    planLabel: planLabel || (optionId ? `Plan ${optionId}` : 'Subscription'),
    period,
    price: moneyFromItem(item),
    ...(startDate ? { startDate } : {}),
    ...(endsLabel ? { endsLabel } : {}),
  };
}

/**
 * @param {Map<string, import('./contract.js').CartSubscriptionDetails>|null|undefined} snapshot
 * @param {string} sku
 * @returns {import('./contract.js').CartSubscriptionDetails|null}
 */
function snapshotGet(snapshot, sku) {
  if (!snapshot || !sku) return null;
  if (snapshot.has(sku)) return snapshot.get(sku) || null;
  const wanted = sku.toLowerCase();
  let found = null;
  snapshot.forEach((details, key) => {
    if (!found && String(key).toLowerCase() === wanted) found = details;
  });
  return found;
}

/**
 * @param {Array<Record<string, any>>|Record<string, any>|null|undefined} cartOrItems
 * @returns {Map<string, import('./contract.js').CartSubscriptionDetails>}
 */
export function snapshotSubscriptionDetailsBySku(cartOrItems) {
  const items = Array.isArray(cartOrItems) ? cartOrItems : cartLines(cartOrItems);
  /** @type {Map<string, import('./contract.js').CartSubscriptionDetails>} */
  const next = new Map();
  items.forEach((item) => {
    const sku = lineSku(item);
    const details = detailsFromOrderItem(item);
    if (sku && details) next.set(sku, details);
  });
  return next;
}

/**
 * Empty cart after place-order keeps the last snapshot. A live non-empty cart
 * without RecurBuy lines clears it.
 *
 * @param {Map<string, import('./contract.js').CartSubscriptionDetails>} prev
 * @param {Record<string, any>|null|undefined} cart
 * @returns {Map<string, import('./contract.js').CartSubscriptionDetails>}
 */
export function rememberSubscriptionSnapshot(prev, cart) {
  const items = cartLines(cart);
  if (!items.length) return prev;
  const next = snapshotSubscriptionDetailsBySku(items);
  return next.size > 0 ? next : new Map();
}

/**
 * @param {Record<string, any>|null|undefined} item
 * @param {Map<string, import('./contract.js').CartSubscriptionDetails>|null|undefined} snapshot
 * @returns {import('./contract.js').CartSubscriptionDetails|null}
 */
export function detailsForOrderItem(item, snapshot) {
  const fromSnap = snapshotGet(snapshot, lineSku(item));
  if (fromSnap) {
    const fallback = detailsFromOrderItem(item);
    if (!fallback) return fromSnap;
    const keepSnapLabel = isPlaceholderPlanLabel(fromSnap.planLabel)
      && fallback.planLabel
      && !isPlaceholderPlanLabel(fallback.planLabel);
    return {
      ...fromSnap,
      planLabel: keepSnapLabel ? fallback.planLabel : fromSnap.planLabel,
      period: fromSnap.period || fallback.period,
      price: fromSnap.price?.value ? fromSnap.price : (fallback.price || fromSnap.price),
      startDate: fromSnap.startDate || fallback.startDate,
      endsLabel: fromSnap.endsLabel || fallback.endsLabel,
    };
  }
  return detailsFromOrderItem(item);
}

/**
 * @param {Element|null|undefined} row
 * @returns {string}
 */
export function skuFromProductRow(row) {
  if (!row) return '';
  const attr = asTrimmedString(row.getAttribute?.('data-sku'));
  if (attr) return attr;
  const el = row.querySelector?.('.dropin-cart-item__sku, [data-testid="cart-item-sku"]');
  const text = asTrimmedString(el?.textContent).replace(/^SKU\s+/i, '').trim();
  return text;
}

/**
 * @param {Array<Record<string, any>>|null|undefined} items
 * @param {Map<string, import('./contract.js').CartSubscriptionDetails>|null|undefined} snapshot
 * @param {Array<{ sku?: string }>} rows
 * @returns {Array<import('./contract.js').CartSubscriptionDetails|null>}
 */
export function detailsForProductRows(items, snapshot, rows) {
  const list = Array.isArray(items) ? items : [];
  const rowList = Array.isArray(rows) ? rows : [];
  const subItems = list.filter((item) => detailsForOrderItem(item, snapshot));

  return rowList.map((row, index) => {
    const sku = asTrimmedString(row?.sku);
    if (sku) {
      const wanted = sku.toLowerCase();
      const item = list.find((entry) => lineSku(entry).toLowerCase() === wanted);
      if (item) return detailsForOrderItem(item, snapshot);
      return snapshotGet(snapshot, sku);
    }
    if (list.length === rowList.length) {
      return detailsForOrderItem(list[index], snapshot);
    }
    if (rowList.length === 1 && subItems.length === 1) {
      return detailsForOrderItem(subItems[0], snapshot);
    }
    return null;
  });
}
