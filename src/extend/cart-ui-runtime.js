/**
 * Cart / mini-cart / checkout subscription UI without patching stock blocks.
 * Listens to cart/data and paints into Adobe drop-in DOM.
 *
 * Add-on contract: acts only on RecurBuy lines. Without a RecurBuy line in the
 * cart it touches nothing except our own previously painted nodes and makes no
 * network request; rows of other lines never get a RecurBuy node.
 */

import { events } from '@dropins/tools/event-bus.js';
import { getCartDataFromCache } from '@dropins/storefront-cart/api.js';
import { escapeHtml } from '../helpers/dom-html.js';
import { ensureRecurBuyStyles } from '../helpers/ensure-styles.js';
import { renderCartSubscriptionDetails } from '../cart-subscription-details.js';
import { hasRecurbuyLines } from '../recurbuy-line.js';
import {
  planRowPaint,
  resolveCartPaintScope,
  rowUidFromTestId,
} from '../cart-ui-scope.js';
import { createCartDetailsStore } from './cart-details-store.js';

/**
 * @typedef {import('../cart-subscription-details.js').CartSubscriptionDetails} CartDetails
 */

const RUNTIME_ATTRS_CLASS = 'recurbuy-runtime-attrs';
const RUNTIME_SUMMARY_CLASS = 'recurbuy-order-summary-runtime';

/**
 * Pay-now chip is cart-only (Luma). Checkout uses the same drop-in summary
 * class names but must not get this paint — it showed broken duplicate rows.
 */
function removeCheckoutSummaryPaint() {
  document.querySelectorAll(
    `.checkout__order-summary .${RUNTIME_SUMMARY_CLASS}`,
  ).forEach((node) => node.remove());
}

/**
 * @returns {HTMLElement|null}
 */
function findCartOrderSummaryHost() {
  const host = document.querySelector('.commerce-cart .cart__order-summary');
  return host instanceof HTMLElement ? host : null;
}

/**
 * @param {HTMLElement} host
 * @param {HTMLElement} box
 * @returns {boolean} true when badge sits directly above Order Total
 */
function placePayNowBadge(host, box) {
  const totalRow = host.querySelector('[data-testid="total-content"]')
    || host.querySelector('.cart-order-summary__content .cart-order-summary__entry.cart-order-summary__total');
  if (totalRow?.parentElement) {
    if (totalRow.previousElementSibling !== box) {
      totalRow.parentElement.insertBefore(box, totalRow);
    }
    return true;
  }
  return false;
}

/**
 * @param {Element} row
 * @returns {string}
 */
function rowUid(row) {
  return rowUidFromTestId(row.getAttribute('data-testid'));
}

/**
 * @param {Element} row
 */
function removeOwnRowHost(row) {
  row.querySelector(`.${RUNTIME_ATTRS_CLASS}`)?.remove();
}

/**
 * @param {Element} row a row of a RecurBuy line
 * @param {CartDetails} details subscription details of that line
 * @param {'cart'|'mini'} variant
 */
function paintRowDetails(row, details, variant) {
  ensureRecurBuyStyles();
  const anchor = row.querySelector('.dropin-cart-item__attributes')
    || row.querySelector('[data-slot="ProductAttributes"]')
    || row;

  let host = row.querySelector(`.${RUNTIME_ATTRS_CLASS}`);
  if (!(host instanceof HTMLElement)) {
    host = document.createElement('div');
    host.className = RUNTIME_ATTRS_CLASS;
    anchor.appendChild(host);
  }

  host.replaceChildren();
  const detailsRoot = document.createElement('div');
  host.appendChild(detailsRoot);
  renderCartSubscriptionDetails(detailsRoot, details, { variant });
}

/**
 * Luma: grey "You pay now" chip immediately above Order Total.
 * Recurring amount stays on the line ("Regular Payments"); do not repeat it here.
 *
 * @param {Array<object>|null|undefined} items
 * @param {import('../cart-ui-scope.js').CartPaintScope} scope
 * @param {Record<string, unknown>|null} checkoutConfig
 */
function paintOrderSummary(items, scope, checkoutConfig) {
  removeCheckoutSummaryPaint();

  const host = findCartOrderSummaryHost();
  const hasSubscription = (items || []).some((item) => scope.ownedUids.has(item?.uid));

  if (!(host instanceof HTMLElement) || !hasSubscription) {
    host?.querySelector(`.${RUNTIME_SUMMARY_CLASS}`)?.remove();
    document.querySelectorAll(`.commerce-cart .${RUNTIME_SUMMARY_CLASS}`)
      .forEach((node) => node.remove());
    return { needsSummaryWatch: false };
  }

  ensureRecurBuyStyles();
  let box = host.querySelector(`.${RUNTIME_SUMMARY_CLASS}`);
  if (!(box instanceof HTMLElement)) {
    box = document.createElement('div');
    box.className = RUNTIME_SUMMARY_CLASS;
  }

  const rawPayNow = checkoutConfig?.awSarp2GrandTotalYouPayNow;
  const payNow = escapeHtml(
    typeof rawPayNow === 'string' && rawPayNow.trim() ? rawPayNow.trim() : 'You pay now',
  );
  const markup = `
    <div class="cart-order-summary__pay-now" role="note">
      <span class="subscription-pay-now">${payNow}</span>
    </div>
  `.trim();
  if (box.getAttribute('data-rb-markup') !== markup) {
    box.innerHTML = markup;
    box.setAttribute('data-rb-markup', markup);
  }

  const placed = placePayNowBadge(host, box);
  return { needsSummaryWatch: !placed };
}

/**
 * @param {object|null|undefined} cartData
 * @param {ReturnType<typeof createCartDetailsStore>} session
 * @param {{
 *   isActive: () => boolean,
 *   getCartData: () => object|null|undefined,
 * }} deps `isActive` is false once the runtime is disposed mid-flight
 */
async function paintFromCart(cartData, session, { isActive, getCartData }) {
  const items = cartData?.items || getCartData()?.items || [];
  const scope = resolveCartPaintScope(items);
  if (!scope.active) {
    clearPaintedRuntimeNodes();
    return;
  }

  await session.syncFromCartData(cartData);
  if (!isActive()) return;

  document.querySelectorAll('.dropin-cart-item').forEach((row) => {
    const uid = rowUid(row);
    const details = uid ? session.detailsByUid.get(uid) : null;
    if (planRowPaint(scope, uid, details) === 'paint') {
      paintRowDetails(row, details, row.closest('.cart-mini-cart') ? 'mini' : 'cart');
    } else {
      removeOwnRowHost(row);
    }
  });

  const summary = paintOrderSummary(items, scope, session.getCheckoutConfig());
  return summary;
}

/**
 * Remove everything this runtime painted into the drop-in DOM.
 */
function clearPaintedRuntimeNodes() {
  document.querySelectorAll(`.${RUNTIME_ATTRS_CLASS}, .${RUNTIME_SUMMARY_CLASS}`)
    .forEach((node) => node.remove());
  removeCheckoutSummaryPaint();
}

/**
 * Safe on pages without cart UI.
 *
 * @param {{ getCartData?: () => object|null|undefined }} [options]
 *   `getCartData` reads the cart drop-in's cached cart (injectable for tests)
 * @returns {() => void} dispose — stops listeners/observer and removes painted nodes
 */
export function installCartUiRuntime({ getCartData = getCartDataFromCache } = {}) {
  if (typeof document === 'undefined') return () => {};

  let disposed = false;
  /** @type {MutationObserver|null} */
  let summaryObserver = null;
  const session = createCartDetailsStore({
    getCartItems: () => getCartData()?.items || [],
  });

  const stopSummaryObserver = () => {
    summaryObserver?.disconnect();
    summaryObserver = null;
  };

  const watchCartOrderSummary = () => {
    if (disposed) return;
    const host = findCartOrderSummaryHost();
    if (!(host instanceof HTMLElement)) {
      stopSummaryObserver();
      return;
    }
    if (summaryObserver) return;
    summaryObserver = new MutationObserver(() => {
      if (disposed || !hasRecurbuyLines(getCartData()?.items)) return;
      run(null);
    });
    summaryObserver.observe(host, { childList: true, subtree: true });
  };

  const run = (cartData) => {
    if (disposed) return;
    paintFromCart(cartData, session, {
      isActive: () => !disposed,
      getCartData,
    }).then((summary) => {
      if (disposed) return;
      removeCheckoutSummaryPaint();
      if (summary?.needsSummaryWatch) {
        watchCartOrderSummary();
      } else {
        stopSummaryObserver();
      }
    }).catch((error) => {
      console.error('RecurBuy cart UI runtime failed:', error);
    });
  };

  // Drop-in re-renders after cart/data; paint again on the next frames — but
  // only for a cart that has RecurBuy lines.
  const dataListener = events.on('cart/data', (cartData) => {
    run(cartData);
    if (!hasRecurbuyLines(cartData?.items || getCartData()?.items)) return;
    requestAnimationFrame(() => {
      run(cartData);
      requestAnimationFrame(() => run(cartData));
    });
  }, { eager: true });

  // The mini-cart renders its rows when it is first opened, after the last
  // cart/data. Paint again whenever new cart rows appear in the document.
  let scheduled = false;
  const hasAddedCartRow = (mutations) => mutations.some(({ addedNodes }) => (
    [...addedNodes].some((node) => node instanceof Element
      && (node.matches('.dropin-cart-item') || node.querySelector('.dropin-cart-item')))
  ));
  const observer = new MutationObserver((mutations) => {
    if (scheduled || !hasAddedCartRow(mutations)) return;
    if (!hasRecurbuyLines(getCartData()?.items)) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      run(null);
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    if (disposed) return;
    disposed = true;
    dataListener.off();
    observer.disconnect();
    stopSummaryObserver();
    clearPaintedRuntimeNodes();
    removeCheckoutSummaryPaint();
  };
}
