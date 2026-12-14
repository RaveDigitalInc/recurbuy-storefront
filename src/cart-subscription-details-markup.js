/**
 * DOM markup for cart / mini-cart / success subscription facts.
 * No drop-in imports — checkout-success tests run in Node without `window`.
 */

import { isPlaceholderPlanLabel } from './adapters/storefront-cart-items-mapper.js';
import { formatBillingCycle, formatMoney } from './format.js';
import { escapeHtml } from './helpers/dom-html.js';

/**
 * @typedef {import('./contract.js').CartSubscriptionDetails} CartSubscriptionDetails
 */

/**
 * Renders subscription details for a cart item.
 * @param {HTMLElement} root
 * @param {CartSubscriptionDetails|null|undefined} details
 */
export function renderCartSubscriptionDetails(root, details, options = {}) {
  if (!root) return;

  const variant = options.variant === 'mini' ? 'mini' : 'cart';
  const layout = options.layout === 'order' ? 'order' : variant;
  root.className = layout === 'cart'
    ? 'cart-subscription-details'
    : `cart-subscription-details cart-subscription-details--compact cart-subscription-details--${layout}`;

  if (!details || details.purchaseType !== 'subscription') {
    clearCartSubscriptionDetails(root);
    return;
  }

  const facts = renderSubscriptionFacts(details, {
    includePlan: layout === 'mini',
    layout,
  });
  const summary = layout === 'order' ? 'View Details' : 'See Details';
  root.hidden = false;
  root.innerHTML = layout === 'cart'
    ? `
      <div class="cart-subscription-details__content">
        ${facts}
      </div>
    `
    : `
      <div class="cart-subscription-details__content">
        <span class="cart-subscription-details__badge">Subscription</span>
        <details class="cart-subscription-details__disclosure">
          <summary class="cart-subscription-details__summary">${summary}</summary>
          ${facts}
        </details>
      </div>
    `;
}

/**
 * @param {HTMLElement} root
 */
export function clearCartSubscriptionDetails(root) {
  if (!root) return;
  root.className = 'cart-subscription-details';
  root.hidden = true;
  root.innerHTML = '';
}

/**
 * @param {CartSubscriptionDetails} details
 * @param {{ includePlan?: boolean }} [options]
 * @returns {string}
 */
/**
 * @param {string} label
 * @param {string} value
 * @returns {string}
 */
function factRow(label, value) {
  return `
    <div class="cart-subscription-details__row">
      <dt class="cart-subscription-details__label">${escapeHtml(label)}</dt>
      <dd class="cart-subscription-details__value">${escapeHtml(value)}</dd>
    </div>
  `;
}

function renderSubscriptionFacts(details, options = {}) {
  const cycle = formatBillingCycle(details.period);
  const amount = details.price ? formatMoney(details.price) : '';
  const payment = amount && cycle ? `${amount} / ${cycle}` : amount;
  const startLabel = formatStartDate(details.startDate);
  const planLabel = options.includePlan && !isPlaceholderPlanLabel(details.planLabel)
    ? details.planLabel
    : '';
  const endsLabel = details.endsLabel || 'Cancel Anytime';

  if (options.layout === 'order') {
    const payLabel = cycle ? `Regular Payments / ${cycle}` : 'Regular Payments';
    return `
      <dl class="cart-subscription-details__list">
        ${amount ? factRow(payLabel, amount) : ''}
        ${startLabel ? factRow('Subscription Starts', startLabel) : ''}
        ${factRow('Subscription End Date', endsLabel)}
      </dl>
    `;
  }

  return `
    <dl class="cart-subscription-details__list">
      ${planLabel ? factRow('Subscription Plan', planLabel) : ''}
      ${payment ? `
        <div class="cart-subscription-details__row">
          <dt class="cart-subscription-details__label">Regular Payments</dt>
          <dd class="cart-subscription-details__value">
            <span>${escapeHtml(payment)}</span>
            ${startLabel ? `<span class="cart-subscription-details__note">starting ${escapeHtml(startLabel)}</span>` : ''}
          </dd>
        </div>
      ` : ''}
      ${factRow('Subscription End Date', endsLabel)}
    </dl>
  `;
}

/**
 * @param {string|undefined} startDate
 * @returns {string}
 */
function formatStartDate(startDate) {
  if (!startDate) return '';
  // Quote flags already localize dates ("9/15/26"). Reparsing those shifts the year.
  if (!/^\d{4}-\d{2}-\d{2}/.test(startDate)) return startDate;
  const date = new Date(startDate);
  if (Number.isNaN(date.getTime())) return startDate;

  try {
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(date);
  } catch {
    return startDate;
  }
}
