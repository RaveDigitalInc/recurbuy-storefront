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
 * @param {unknown} raw
 * @returns {string}
 */
function asOptionValue(raw) {
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw).trim();
  if (raw && typeof raw === 'object') {
    return asTrimmedString(raw.value ?? raw.valueLabel ?? raw.print_value);
  }
  return '';
}

/**
 * Adobe order drop-in may keep Magento options as selectedOptions, a
 * configurableOptions record (`{ Subscription: 'Monthly [#4]' }`), or
 * optionLabel/valueLabel pairs.
 *
 * @param {unknown} source
 * @returns {Array<Record<string, any>>}
 */
function flattenOptionSource(source) {
  if (!source) return [];
  if (Array.isArray(source)) {
    return source.flatMap((entry) => flattenOptionSource(entry));
  }
  if (typeof source !== 'object') return [];
  if (
    source.label != null
    || source.title != null
    || source.optionLabel != null
    || source.value != null
    || source.valueLabel != null
  ) {
    return [source];
  }
  return Object.entries(source).map(([label, value]) => ({ label, value }));
}

export function itemOptionEntries(item) {
  if (!item || typeof item !== 'object') return [];
  const rawProductOptions = item.productOptions || item.product_options;
  const productOptions = rawProductOptions && typeof rawProductOptions === 'object'
    ? rawProductOptions
    : {};
  return [
    item.selectedOptions,
    item.selected_options,
    item.enteredOptions,
    item.entered_options,
    item.customizableOptions,
    item.customizable_options,
    item.configurableOptions,
    item.configurable_options,
    item.additionalOptions,
    item.additional_options,
    productOptions.options,
    productOptions.additional_options,
  ].flatMap((list) => flattenOptionSource(list));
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
  const label = asTrimmedString(opt.label ?? opt.title ?? opt.optionLabel).toLowerCase();
  const value = asOptionValue(opt.value ?? opt.valueLabel);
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
 * Magento sales-item option copy: "Subscription: Monthly [#4]".
 *
 * @param {import('./contract.js').CartSubscriptionDetails|null|undefined} details
 * @returns {string}
 */
export function formatOrderSubscriptionOptionLabel(details) {
  if (!details || details.purchaseType !== 'subscription') return '';
  const planLabel = asTrimmedString(details.planLabel);
  const planId = asTrimmedString(details.planId);
  const showLabel = planLabel && !isPlaceholderPlanLabel(planLabel);
  if (showLabel && planId) return `Subscription: ${planLabel} [#${planId}]`;
  if (showLabel) return `Subscription: ${planLabel}`;
  if (planId) return `Subscription: [#${planId}]`;
  return 'Subscription';
}

/**
 * @param {unknown} text
 * @returns {import('./contract.js').CartSubscriptionDetails|null}
 */
export function detailsFromSubscriptionOptionText(text) {
  const normalized = asTrimmedString(text).replace(/\s+/g, ' ');
  const match = normalized.match(/subscription\s*:\s*(.+)/i);
  if (!match) return null;
  return detailsFromOrderItem({
    selectedOptions: [{ label: 'Subscription', value: match[1].trim() }],
  });
}

/**
 * @param {Element|null|undefined} row
 * @returns {import('./contract.js').CartSubscriptionDetails|null}
 */
export function detailsFromProductRow(row) {
  if (!row?.querySelectorAll) return null;
  const nodes = row.querySelectorAll(
    'li, .dropin-cart-item__attributes, [data-slot="ProductAttributes"]',
  );
  for (let i = 0; i < nodes.length; i += 1) {
    const parsed = detailsFromSubscriptionOptionText(nodes[i].textContent);
    if (parsed) return parsed;
  }
  return detailsFromSubscriptionOptionText(row.textContent);
}

/**
 * Same SKU can be one-time and subscription. Index-align with OrderProductList.
 * Snapshot fills items that omitted options, unless a sibling SKU already
 * carries its own Magento/Adobe subscription option.
 *
 * @param {Record<string, any>} item
 * @param {number} index
 * @param {Array<Record<string, any>>} list
 * @param {Map<string, import('./contract.js').CartSubscriptionDetails>|null|undefined} snapshot
 * @returns {import('./contract.js').CartSubscriptionDetails|null}
 */
function detailsForIndexedItem(item, index, list, snapshot) {
  const own = detailsFromOrderItem(item);
  if (own) return detailsForOrderItem(item, snapshot);
  const sku = lineSku(item).toLowerCase();
  if (sku) {
    const siblingOwnsOption = list.some((entry, other) => (
      other !== index
      && lineSku(entry).toLowerCase() === sku
      && Boolean(detailsFromOrderItem(entry))
    ));
    if (siblingOwnsOption) return null;
  }
  return detailsForOrderItem(item, snapshot);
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
  const used = new Set();
  const subItems = list.filter((item) => detailsForOrderItem(item, snapshot));

  return rowList.map((row, index) => {
    if (list.length === rowList.length) {
      return detailsForIndexedItem(list[index], index, list, snapshot);
    }

    const sku = asTrimmedString(row?.sku);
    if (sku) {
      const wanted = sku.toLowerCase();
      let anyIdx = -1;
      let subIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        if (!used.has(i) && lineSku(list[i]).toLowerCase() === wanted) {
          if (anyIdx < 0) anyIdx = i;
          if (subIdx < 0 && detailsFromOrderItem(list[i])) {
            subIdx = i;
            break;
          }
        }
      }
      const chosen = subIdx >= 0 ? subIdx : anyIdx;
      if (chosen >= 0) {
        used.add(chosen);
        return detailsForIndexedItem(list[chosen], chosen, list, snapshot);
      }
      return snapshotGet(snapshot, sku);
    }

    if (rowList.length === 1 && subItems.length === 1) {
      return detailsForOrderItem(subItems[0], snapshot);
    }
    return null;
  });
}
