/**
 * Shared paint of cart / mini-cart / success-line subscription facts.
 */

import { renderCartSubscriptionDetails } from '../cart-subscription-details-markup.js';
import { ensureRecurBuyStyles } from '../helpers/ensure-styles.js';

export const RUNTIME_ATTRS_CLASS = 'recurbuy-runtime-attrs';

/**
 * @param {Element} row
 * @param {import('../contract.js').CartSubscriptionDetails} details
 * @param {'cart'|'mini'} variant
 * @param {{ ensureStyles?: () => void, layout?: 'order' }} [options]
 */
export function paintSubscriptionRowDetails(row, details, variant, options = {}) {
  if (!row || typeof document === 'undefined') return;
  const paintStyles = options.ensureStyles || ensureRecurBuyStyles;
  paintStyles();

  let host = row.querySelector(`.${RUNTIME_ATTRS_CLASS}`);
  if (!(host instanceof HTMLElement)) {
    host = document.createElement('div');
    host.className = RUNTIME_ATTRS_CLASS;
  }
  if (options.layout === 'order') {
    placeSubscriptionHost(row, host);
  } else {
    const anchor = row.querySelector('.dropin-cart-item__attributes')
      || row.querySelector('[data-slot="ProductAttributes"]')
      || row;
    if (host.parentElement !== anchor) anchor.appendChild(host);
  }

  const paintKey = `${variant}:${options.layout || ''}:${details?.planId || ''}:${details?.planLabel || ''}:${details?.price?.value ?? ''}:${details?.endsLabel || ''}:${details?.startDate || ''}`;
  const disclosure = host.querySelector('.cart-subscription-details__disclosure');
  const wasOpen = disclosure instanceof HTMLDetailsElement && disclosure.open;
  if (host.getAttribute('data-rb-paint') === paintKey) {
    if (options.layout === 'order') tidyOrderSubscriptionRow(row);
    return;
  }

  host.replaceChildren();
  const detailsRoot = document.createElement('div');
  host.appendChild(detailsRoot);
  renderCartSubscriptionDetails(detailsRoot, details, { variant, layout: options.layout });
  if (options.layout === 'order') tidyOrderSubscriptionRow(row);
  host.setAttribute('data-rb-paint', paintKey);
  if (wasOpen) {
    const next = host.querySelector('.cart-subscription-details__disclosure');
    if (next instanceof HTMLDetailsElement) next.open = true;
  }
}

/**
 * Sit under the title, in the text column (right of the thumbnail).
 * Appending to the row itself lands the block in the first grid cell.
 *
 * @param {Element} row
 * @param {HTMLElement} host
 */
function placeSubscriptionHost(row, host) {
  const title = row.querySelector('.dropin-cart-item__title');
  if (title?.parentElement) {
    if (title.nextElementSibling !== host) title.insertAdjacentElement('afterend', host);
    return;
  }
  const content = row.querySelector(
    '.dropin-cart-item__content, .dropin-cart-item__body, .dropin-cart-item__details',
  ) || row;
  const after = content.querySelector('.dropin-cart-item__sku')
    || content.querySelector('.dropin-cart-item__attributes')
    || content.querySelector('[data-slot="ProductAttributes"]');
  if (after?.parentElement) {
    if (after.nextElementSibling !== host) after.insertAdjacentElement('afterend', host);
    return;
  }
  if (host.parentElement !== content) content.appendChild(host);
}

export function removeSubscriptionRowHost(row) {
  row?.querySelector(`.${RUNTIME_ATTRS_CLASS}`)?.remove();
}

/**
 * Success rows repeat the Magento option ("Subscription: Weekly [#12]") and
 * the catalog strike next to the plan price. Keep one price.
 *
 * @param {Element} row
 */
function tidyOrderSubscriptionRow(row) {
  row.querySelectorAll('li').forEach((item) => {
    const text = (item.textContent || '').replace(/\s+/g, ' ').trim();
    if (/^subscription\s*:/i.test(text)) item.hidden = true;
  });
  const prices = [...row.querySelectorAll('.dropin-price')];
  if (prices.length > 1) {
    prices.slice(0, -1).forEach((node) => { node.hidden = true; });
  }
}

export function isOrderConfirmationNode(node) {
  return Boolean(node?.closest?.('.order-confirmation, .order-order-product-list-content'));
}
