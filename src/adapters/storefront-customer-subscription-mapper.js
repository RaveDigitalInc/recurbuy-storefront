import { subscriptionAccountHref } from '../account/subscription-routes.js';

const PROFILE_EDIT_HREF_RE = /href=(["'])([^"']*\/aw_sarp[23]\/profile(?:_edit)?\/(?:edit\/)?index\/profile_id\/(\d+)\/?)\1/gi;

/**
 * @typedef {Object} UpdateListSubscription
 * @property {number} profileId
 * @property {string} incrementId
 * @property {string} status
 * @property {string} planName
 * @property {string} paymentDate
 * @property {string} amount
 */

/**
 * @typedef {Object} UpdateListResult
 * @property {boolean} error
 * @property {string} [message]
 * @property {UpdateListSubscription[]} subscriptions
 */

/**
 * @typedef {Object} AddToSubscriptionResult
 * @property {number} profileId
 * @property {string} incrementId
 * @property {Array<{ type?: string, identifier?: string, html?: string }>} messages
 */

/**
 * Magento PDP `/aw_sarp3/profile/edit/...` (and SARP2 `profile_edit`) → EDS detail hash.
 *
 * @param {string} html
 * @param {number|string|null|undefined} [profileId]
 * @returns {string}
 */
export function rewriteMagentoProfileEditHref(html, profileId) {
  if (typeof html !== 'string' || html === '') return html;
  return html.replace(PROFILE_EDIT_HREF_RE, (_match, quote, _href, idFromUrl) => {
    const id = Number(profileId) > 0 ? profileId : idFromUrl;
    return `href=${quote}${subscriptionAccountHref('detail', { profileId: id })}${quote}`;
  });
}

/**
 * @param {unknown} messages
 * @param {number|string|null|undefined} profileId
 * @returns {Array<{ type?: string, identifier?: string, html?: string }>}
 */
export function rewriteAddToSubscriptionMessages(messages, profileId) {
  if (!Array.isArray(messages)) return [];
  return messages.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const row = /** @type {Record<string, unknown>} */ (entry);
    if (typeof row.html !== 'string') return { ...row };
    return { ...row, html: rewriteMagentoProfileEditHref(row.html, profileId) };
  });
}

/**
 * @param {string} storefrontUrl
 * @param {Record<string, string>} headers
 * @param {number|string} planId
 * @returns {{ url: string, init: RequestInit }}
 */
export function createUpdateListRequest(storefrontUrl, headers, planId) {
  const url = new URL('/api/recurbuy/storefront/customer/update-list', storefrontUrl);
  return {
    url: url.toString(),
    init: {
      method: 'POST',
      credentials: 'omit',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan_id: toNumericId(planId) }),
    },
  };
}

/**
 * Magento buyRequest minus session fields RecurBuy ignores. Does not send `store_id`.
 *
 * @param {string} storefrontUrl
 * @param {Record<string, string>} headers
 * @param {Record<string, unknown>} buyRequest
 * @returns {{ url: string, init: RequestInit }}
 */
export function createAddToSubscriptionRequest(storefrontUrl, headers, buyRequest) {
  const url = new URL('/api/recurbuy/storefront/customer/add-to-subscription', storefrontUrl);
  return {
    url: url.toString(),
    init: {
      method: 'POST',
      credentials: 'omit',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildAddToSubscriptionBody(buyRequest)),
    },
  };
}

/**
 * @param {Record<string, unknown>|null|undefined} buyRequest
 * @returns {Record<string, unknown>}
 */
export function buildAddToSubscriptionBody(buyRequest) {
  const source = buyRequest && typeof buyRequest === 'object' ? buyRequest : {};
  const body = { ...source };
  delete body.customer_id;
  delete body.store_id;
  if ('product' in body) body.product = toNumericId(body.product);
  if ('plan_id' in body) body.plan_id = toNumericId(body.plan_id);
  if ('profile_id' in body) body.profile_id = toNumericId(body.profile_id);
  return body;
}

/**
 * @param {unknown} payload
 * @returns {UpdateListResult|null}
 */
export function mapUpdateListPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;

  const row = /** @type {Record<string, unknown>} */ (payload);
  const raw = row.subscriptions;
  const subscriptions = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? Object.values(/** @type {Record<string, unknown>} */ (raw))
      .map(mapUpdateListRow)
      .filter(Boolean)
    : [];

  const message = typeof row.message === 'string' ? row.message.trim() : '';
  return {
    error: row.error === true,
    ...(message ? { message } : {}),
    subscriptions,
  };
}

/**
 * @param {unknown} payload
 * @returns {AddToSubscriptionResult}
 */
export function mapAddToSubscriptionPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid add-to-subscription response.');
  }
  const row = /** @type {Record<string, unknown>} */ (payload);
  const profileId = Number(row.profile_id);
  if (!Number.isInteger(profileId) || profileId < 1) {
    throw new Error('Invalid add-to-subscription response.');
  }
  const incrementId = typeof row.increment_id === 'string' ? row.increment_id : '';
  return {
    profileId,
    incrementId,
    messages: rewriteAddToSubscriptionMessages(row.messages, profileId),
  };
}

/**
 * @param {unknown} value
 * @returns {number|unknown}
 */
function toNumericId(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : value;
}

/**
 * @param {unknown} entry
 * @returns {UpdateListSubscription|null}
 */
function mapUpdateListRow(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const row = /** @type {Record<string, unknown>} */ (entry);
  const profileId = Number(row.profile_id);
  if (!Number.isInteger(profileId) || profileId < 1) return null;
  return {
    profileId,
    incrementId: readString(row.increment_id),
    status: readString(row.status),
    planName: readString(row.plan_name),
    paymentDate: readString(row.payment_date),
    amount: readString(row.amount),
  };
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function readString(value) {
  return typeof value === 'string' ? value : '';
}
