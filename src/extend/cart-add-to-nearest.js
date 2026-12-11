/**
 * Cart page + mini-cart «Add to Nearest Subscription». Visibility is GET
 * checkout/nearest `isAllowed` only — not RecurBuy line presence.
 */

import {
  addCartToNearestSubscription,
  fetchCheckoutNearest,
} from '../adapters/storefront-checkout-nearest-adapter.js';
import { getShopperAuthToken } from '../auth.js';
import {
  NEAREST_HOST_CLASS,
  NEAREST_TOTAL_HOST_CLASS,
  buildNearestButtonMarkup,
  buildNearestTotalRowMarkup,
  cartItemCount,
  dropinCartId,
  isNearestButtonVisible,
  nearestRedirectHref,
  resolveNearestConfirmCopy,
  shouldFetchCheckoutNearest,
} from '../cart-add-to-nearest.js';
import { ensureRecurBuyStyles } from '../helpers/ensure-styles.js';
import { confirmAction, showError } from '../helpers/user-prompt.js';

const CHECKOUT_BUTTON_SELECTOR = [
  '[data-testid="checkout-button"]',
  '[data-testid="route-checkout-button"]',
].join(', ');

/**
 * @param {{
 *   fetchNearest?: typeof fetchCheckoutNearest,
 *   addToNearest?: typeof addCartToNearestSubscription,
 *   refreshCart?: () => Promise<unknown>,
 *   getShopperToken?: () => string|undefined,
 *   redirect?: (href: string) => void,
 * }} [deps]
 */
export function createCartNearestUi({
  fetchNearest = fetchCheckoutNearest,
  addToNearest = addCartToNearestSubscription,
  refreshCart = async () => {},
  getShopperToken = getShopperAuthToken,
  redirect = defaultRedirect,
} = {}) {
  /** @type {import('../adapters/storefront-checkout-nearest-mapper.js')
   *   .CheckoutNearestResult|null} */
  let nearest = null;
  let cacheKey = '';
  let fetchGen = 0;
  /** @type {{ key: string, promise: Promise<void> }|null} */
  let inflight = null;
  let disposed = false;
  let submitting = false;

  function removeHosts() {
    document.querySelectorAll(`.${NEAREST_HOST_CLASS}, .${NEAREST_TOTAL_HOST_CLASS}`)
      .forEach((node) => node.remove());
  }

  function paint() {
    if (disposed) return;
    if (!isNearestButtonVisible(nearest)) {
      removeHosts();
      return;
    }

    ensureRecurBuyStyles();
    mountPoints().forEach(({ root, variant }) => {
      paintTotalRow(root, variant);
      paintButton(root, variant);
    });
  }

  /**
   * @param {HTMLElement} root
   * @param {'cart'|'mini'} variant
   */
  function paintButton(root, variant) {
    const markup = buildNearestButtonMarkup();
    let host = root.querySelector(`.${NEAREST_HOST_CLASS}`);
    if (!(host instanceof HTMLElement)) {
      host = document.createElement('div');
      host.className = NEAREST_HOST_CLASS;
      host.setAttribute('data-rb-variant', variant);
    }
    placeButtonHost(root, host);
    if (host.getAttribute('data-rb-markup') !== markup) {
      host.innerHTML = markup;
      host.setAttribute('data-rb-markup', markup);
      host.querySelector(`.${NEAREST_HOST_CLASS}__button`)
        ?.addEventListener('click', onClick);
    }
    setBusy(host, submitting);
  }

  /**
   * @param {HTMLElement} root
   * @param {'cart'|'mini'} variant
   */
  function paintTotalRow(root, variant) {
    const markup = buildNearestTotalRowMarkup(nearest);
    let host = root.querySelector(`.${NEAREST_TOTAL_HOST_CLASS}`);
    if (!markup) {
      host?.remove();
      return;
    }
    if (!(host instanceof HTMLElement)) {
      host = document.createElement('div');
      host.className = variant === 'cart'
        ? `${NEAREST_TOTAL_HOST_CLASS} cart-order-summary__entry`
        : NEAREST_TOTAL_HOST_CLASS;
      host.setAttribute('data-rb-variant', variant);
    }
    placeTotalHost(root, host);
    if (host.getAttribute('data-rb-markup') !== markup) {
      host.innerHTML = markup;
      host.setAttribute('data-rb-markup', markup);
    }
  }

  async function onClick(event) {
    if (disposed || submitting) return;
    const host = event.currentTarget instanceof Element
      ? event.currentTarget.closest(`.${NEAREST_HOST_CLASS}`)
      : null;
    const promptRoot = promptHost(host);
    const copy = resolveNearestConfirmCopy(nearest);
    const confirmed = await confirmAction(
      typeof document !== 'undefined' ? document.body : promptRoot,
      copy.message,
      { title: copy.title },
    );
    if (!confirmed || disposed) return;

    submitting = true;
    setAllBusy(true);
    try {
      const result = await addToNearest();
      if (disposed) return;
      try {
        if (typeof refreshCart === 'function') {
          await refreshCart();
        }
      } catch (error) {
        console.error('RecurBuy refreshCart after nearest failed:', error);
      }
      if (disposed) return;
      redirect(nearestRedirectHref(result.profileId));
    } catch (error) {
      if (disposed) return;
      const message = error instanceof Error ? error.message : String(error);
      showError(promptRoot, message || 'We can\'t do it right now.');
    } finally {
      submitting = false;
      if (!disposed) setAllBusy(false);
    }
  }

  return {
    /**
     * @param {object|null|undefined} cartData
     */
    async sync(cartData) {
      if (disposed) return;
      const itemCount = cartItemCount(cartData);
      const eligible = shouldFetchCheckoutNearest({
        hasShopperToken: Boolean(getShopperToken()),
        itemCount,
      });
      if (!eligible) {
        fetchGen += 1;
        cacheKey = '';
        nearest = null;
        paint();
        return;
      }

      const key = nearestCacheKey(cartData);
      if (key === cacheKey) {
        paint();
        return;
      }

      if (isNearestButtonVisible(nearest)) paint();

      if (inflight?.key === key) {
        await inflight.promise;
        if (!disposed) paint();
        return;
      }

      const gen = fetchGen + 1;
      fetchGen = gen;
      const promise = fetchNearest(dropinCartId(cartData) || undefined)
        .then((result) => {
          if (disposed || gen !== fetchGen) return;
          nearest = result;
          // Soft-fail (CORS, 5xx, HTML login) must not stick in cache or the
          // shortcut never retries for this cart.
          cacheKey = result == null ? '' : key;
        });
      inflight = { key, promise };
      try {
        await promise;
      } finally {
        if (inflight?.promise === promise) inflight = null;
      }
      if (disposed || gen !== fetchGen) return;
      paint();
    },
    paint,
    destroy() {
      disposed = true;
      removeHosts();
    },
  };
}

/**
 * @param {string} href
 */
function defaultRedirect(href) {
  if (typeof window !== 'undefined') {
    window.location.assign(href);
  }
}

/**
 * @returns {Array<{ root: HTMLElement, variant: 'cart'|'mini' }>}
 */
function mountPoints() {
  /** @type {Array<{ root: HTMLElement, variant: 'cart'|'mini' }>} */
  const points = [];
  const cartSummary = document.querySelector('.commerce-cart .cart__order-summary');
  if (cartSummary instanceof HTMLElement) {
    points.push({ root: cartSummary, variant: 'cart' });
  }
  document.querySelectorAll('.cart-mini-cart').forEach((mini) => {
    if (!(mini instanceof HTMLElement)) return;
    const footer = mini.querySelector('.cart-mini-cart__footer');
    points.push({
      root: footer instanceof HTMLElement ? footer : mini,
      variant: 'mini',
    });
  });
  return points;
}

/**
 * Checkout first (primary), nearest second (secondary). View Cart stays last.
 *
 * @param {HTMLElement} root
 * @param {HTMLElement} host
 */
function placeButtonHost(root, host) {
  const checkout = root.querySelector(CHECKOUT_BUTTON_SELECTOR);
  if (checkout) {
    if (checkout.nextElementSibling !== host) {
      checkout.insertAdjacentElement('afterend', host);
    }
    return;
  }
  if (host.parentElement !== root) {
    root.appendChild(host);
  }
}

/**
 * Keep Subscription Subtotal with other price rows, not between CTAs.
 *
 * @param {HTMLElement} root
 * @param {HTMLElement} host
 */
function placeTotalHost(root, host) {
  const subtotalPrice = root.querySelector('[data-testid="subtotal"]');
  const subtotal = root.querySelector('.cart-order-summary__subTotal')
    || subtotalPrice?.closest('.cart-order-summary__entry')
    || root.querySelector('[data-testid="subtotal-content"]');
  if (subtotal) {
    if (subtotal.nextElementSibling !== host) {
      subtotal.insertAdjacentElement('afterend', host);
    }
    return;
  }
  const ctas = root.querySelector('.cart-mini-cart__footer__ctas');
  if (ctas?.parentElement) {
    if (ctas.previousElementSibling !== host) {
      ctas.parentElement.insertBefore(host, ctas);
    }
    return;
  }
  const total = root.querySelector('[data-testid="total-content"]')
    || root.querySelector('.cart-order-summary__total');
  if (total) {
    if (total.previousElementSibling !== host) {
      total.parentElement?.insertBefore(host, total);
    }
    return;
  }
  if (host.parentElement !== root) {
    root.prepend(host);
  }
}

/**
 * @param {Element|null} host
 * @returns {HTMLElement}
 */
function promptHost(host) {
  const notification = document.querySelector('.commerce-cart .cart__notification');
  if (notification instanceof HTMLElement) return notification;
  if (host instanceof HTMLElement) return host;
  const cart = document.querySelector('.commerce-cart');
  return cart instanceof HTMLElement ? cart : document.body;
}

/**
 * @param {HTMLElement} host
 * @param {boolean} busy
 */
function setBusy(host, busy) {
  const button = host.querySelector(`.${NEAREST_HOST_CLASS}__button`);
  if (!(button instanceof HTMLButtonElement)) return;
  button.disabled = busy;
  if (busy) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
}

/**
 * @param {boolean} busy
 */
function setAllBusy(busy) {
  document.querySelectorAll(`.${NEAREST_HOST_CLASS}`).forEach((node) => {
    if (node instanceof HTMLElement) setBusy(node, busy);
  });
}

/**
 * @param {object|null|undefined} cartData
 * @returns {string}
 */
function nearestCacheKey(cartData) {
  const items = Array.isArray(cartData?.items) ? cartData.items : [];
  const uids = items.map((item) => item?.uid || '').join(',');
  return `${cartData?.id || ''}:${cartItemCount(cartData)}:${uids}`;
}
