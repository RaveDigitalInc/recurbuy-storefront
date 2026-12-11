import { subscriptionAccountHref } from './account/subscription-routes.js';
import { escapeHtml } from './helpers/dom-html.js';
import {
  ADD_TO_NEAREST_CONFIRM,
  ADD_TO_NEAREST_CONFIRM_TITLE,
  ADD_TO_NEAREST_CONFIRM_WITH_DATE,
  ADD_TO_NEAREST_LABEL,
  FLASH_NEAREST_SUCCESS,
  SUBSCRIPTION_SUBTOTAL_HINT,
  SUBSCRIPTION_SUBTOTAL_LABEL,
  interpolateStorefrontCopy,
} from './storefront-copy.js';

export {
  ADD_TO_NEAREST_CONFIRM,
  ADD_TO_NEAREST_CONFIRM_TITLE,
  ADD_TO_NEAREST_LABEL,
  SUBSCRIPTION_SUBTOTAL_HINT,
  SUBSCRIPTION_SUBTOTAL_LABEL,
};

export const NEAREST_HOST_CLASS = 'recurbuy-add-to-nearest';
export const NEAREST_TOTAL_HOST_CLASS = 'recurbuy-add-to-nearest-total';

/** Cart page summary + mini-cart nodes the nearest shortcut mounts into. */
export const CART_UI_MOUNT_SELECTOR = [
  '.dropin-cart-item',
  '.cart-mini-cart',
  '.cart-mini-cart__footer',
  '.cart__order-summary',
  '.recurbuy-add-to-nearest-total',
].join(', ');

const NEAREST_SURFACE_SELECTOR = '.cart__order-summary, .cart-mini-cart__footer';

/**
 * GET checkout/nearest is the only nearest visibility signal. Call it for any
 * logged-in non-empty cart — including one-off-only carts (no RecurBuy lines).
 *
 * @param {{ hasShopperToken?: boolean, itemCount?: number }} state
 * @returns {boolean}
 */
export function shouldFetchCheckoutNearest(state = {}) {
  return Boolean(state.hasShopperToken) && Number(state.itemCount) > 0;
}

/**
 * @param {{ isAllowed?: boolean }|null|undefined} nearest
 * @returns {boolean}
 */
export function isNearestButtonVisible(nearest) {
  return nearest?.isAllowed === true;
}

/**
 * Extra cart/data paints: RecurBuy line UI, or nearest (logged-in + items).
 *
 * @param {{
 *   hasShopperToken?: boolean,
 *   itemCount?: number,
 *   hasRecurbuyLines?: boolean,
 * }} state
 * @returns {boolean}
 */
export function shouldRepaintCartUi(state = {}) {
  return state.hasRecurbuyLines === true || shouldFetchCheckoutNearest(state);
}

/**
 * @param {object|null|undefined} cartData
 * @returns {number}
 */
export function cartItemCount(cartData) {
  const items = cartData?.items;
  if (Array.isArray(items) && items.length > 0) return items.length;
  const qty = Number(cartData?.totalQuantity);
  return Number.isFinite(qty) && qty > 0 ? qty : 0;
}

/**
 * Drop-in cart id (masked or numeric). Logged-in GET still sends it: the API
 * documents `cart_id` as the quote. Backend currently prefers `carts/mine`
 * when the customer token is present and ignores this value.
 *
 * @param {object|null|undefined} cartData
 * @returns {string}
 */
export function dropinCartId(cartData) {
  const id = cartData?.id ?? cartData?.cartId;
  return typeof id === 'string' ? id.trim() : '';
}

/**
 * Cart drop-in replaces `.cart__order-summary` children after the first paint
 * and wipes the nearest button. Re-paint on those mutations, including
 * one-off carts (no `.dropin-cart-item` add).
 *
 * @param {Array<{ addedNodes?: ArrayLike<unknown>, removedNodes?: ArrayLike<unknown>, target?: { nodeType?: number, parentElement?: unknown, closest?: Function, classList?: { contains: Function }, matches?: Function, querySelector?: Function } }>} mutations
 * @returns {boolean}
 */
export function isCartUiMutation(mutations) {
  return mutations.some((mutation) => {
    const target = mutation.target?.nodeType === 1
      ? mutation.target
      : mutation.target?.parentElement;
    // Opening mini-cart <details> mutates inside our paint host. Ignore it or
    // paintRowDetails rebuilds the node and snaps the disclosure shut.
    if (isRecurBuyPaintRoot(target)) return false;
    const nodes = [
      ...(mutation.addedNodes || []),
      ...(mutation.removedNodes || []),
    ].filter((node) => !isRecurBuyPaintRoot(node));
    if (nodes.some((node) => elementMatchesCartUi(node))) return true;
    // See Details only mutates inside an existing line. Repaint would rebuild
    // the disclosure and the popover would grow a scrollbar (width jump).
    if (target?.closest?.('.dropin-cart-item')) return false;
    return Boolean(target?.closest?.(NEAREST_SURFACE_SELECTOR));
  });
}

/**
 * RecurBuy nodes painted into cart / mini-cart drop-in DOM.
 *
 * @param {unknown} node
 * @returns {boolean}
 */
function isRecurBuyPaintRoot(node) {
  if (!node || node.nodeType !== 1 || typeof node.closest !== 'function') return false;
  return Boolean(node.closest(
    '.cart-subscription-details, .recurbuy-runtime-attrs, .recurbuy-add-to-nearest, .recurbuy-add-to-nearest-total, .recurbuy-order-summary-runtime',
  ));
}

/**
 * @param {unknown} node
 * @returns {boolean}
 */
function elementMatchesCartUi(node) {
  if (!node || node.nodeType !== 1) return false;
  if (node.classList?.contains?.(NEAREST_HOST_CLASS)) return true;
  if (typeof node.matches === 'function' && node.matches(CART_UI_MOUNT_SELECTOR)) return true;
  return typeof node.querySelector === 'function'
    && Boolean(node.querySelector(CART_UI_MOUNT_SELECTOR));
}

/**
 * Success HTML from POST checkout/nearest `messages`.
 *
 * @param {Array<{ html?: string, identifier?: string }>|null|undefined} messages
 * @returns {string}
 */
export function nearestSuccessHtml(messages) {
  if (!Array.isArray(messages)) return '';
  const success = messages.find((entry) => (
    entry
    && typeof entry.html === 'string'
    && entry.html.trim() !== ''
    && (entry.identifier === 'awSarp2NearestProfileUpdateSuccessMessage' || entry.identifier == null)
  ));
  return typeof success?.html === 'string' ? success.html : '';
}

/**
 * API `messages` HTML, else storefront.php `flash_nearest_success`.
 *
 * @param {{
 *   profileId?: number|string|null,
 *   messages?: Array<{ html?: string, identifier?: string }>,
 * }|null|undefined} result
 * @returns {string}
 */
export function resolveNearestSuccessHtml(result) {
  const fromApi = nearestSuccessHtml(result?.messages);
  if (fromApi) return fromApi;
  const profileId = result?.profileId;
  const url = profileId == null || profileId === ''
    ? subscriptionAccountHref()
    : subscriptionAccountHref('detail', { profileId });
  return interpolateStorefrontCopy(FLASH_NEAREST_SUCCESS, { url });
}

/**
 * @param {number|string|null|undefined} profileId
 * @returns {string}
 */
export function nearestRedirectHref(profileId) {
  return subscriptionAccountHref('detail', { profileId });
}

/**
 * Secondary capsule CTA (PDP Add to Subscription pattern). No drop-in primary.
 *
 * @returns {string}
 */
export function buildNearestButtonMarkup() {
  return `
    <button
      type="button"
      class="${NEAREST_HOST_CLASS}__button dropin-button dropin-button--medium"
      title="${escapeHtml(ADD_TO_NEAREST_LABEL)}"
    >
      ${escapeHtml(ADD_TO_NEAREST_LABEL)}
    </button>
  `.trim();
}

/**
 * Totals-row markup for Subscription Subtotal (lives with other price rows).
 *
 * @param {{ subscriptionTotal?: string|null }} nearest
 * @returns {string}
 */
export function buildNearestTotalRowMarkup(nearest) {
  const amount = typeof nearest?.subscriptionTotal === 'string'
    ? nearest.subscriptionTotal.trim()
    : '';
  if (!amount) return '';
  return `
    <span class="${NEAREST_TOTAL_HOST_CLASS}__label">
      ${escapeHtml(SUBSCRIPTION_SUBTOTAL_LABEL)}
      <button
        type="button"
        class="${NEAREST_TOTAL_HOST_CLASS}__hint"
        title="${escapeHtml(SUBSCRIPTION_SUBTOTAL_HINT)}"
        aria-label="${escapeHtml(SUBSCRIPTION_SUBTOTAL_HINT)}"
      >?</button>
    </span>
    <span class="${NEAREST_TOTAL_HOST_CLASS}__amount">${escapeHtml(amount)}</span>
  `.trim();
}

/**
 * @param {{ paymentDate?: string|null }} [nearest]
 * @returns {{ title: string, message: string }}
 */
export function resolveNearestConfirmCopy(nearest) {
  const date = typeof nearest?.paymentDate === 'string' ? nearest.paymentDate.trim() : '';
  return {
    title: ADD_TO_NEAREST_CONFIRM_TITLE,
    message: date
      ? interpolateStorefrontCopy(ADD_TO_NEAREST_CONFIRM_WITH_DATE, { date })
      : ADD_TO_NEAREST_CONFIRM,
  };
}

/**
 * @param {{ subscriptionTotal?: string|null }} nearest
 * @returns {string}
 */
export function buildNearestShortcutMarkup(nearest) {
  const total = buildNearestTotalRowMarkup(nearest);
  const totalHtml = total
    ? `<p class="${NEAREST_TOTAL_HOST_CLASS}">${total}</p>`
    : '';
  return `${buildNearestButtonMarkup()}${totalHtml ? `\n    ${totalHtml}` : ''}`.trim();
}
