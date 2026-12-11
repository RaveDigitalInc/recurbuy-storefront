/**
 * @typedef {Object} CheckoutNearestResult
 * @property {boolean} isAllowed
 * @property {string|null} subscriptionTotal
 * @property {number|null} profileId
 * @property {string|null} incrementId
 * @property {string|null} paymentDate RecurBuy extra (formatted next payment)
 */

/**
 * @typedef {Object} CheckoutNearestWriteResult
 * @property {number} profileId
 * @property {string} incrementId
 * @property {Array<{ type?: string, identifier?: string, html?: string }>} messages
 */

/**
 * GET checkout/nearest. Pass the drop-in cart id when known. Logged-in shoppers
 * also send `X-RecurBuy-Customer-Token`. The API currently loads `carts/mine`
 * whenever that token is present and ignores `cart_id`.
 *
 * @param {string} storefrontUrl
 * @param {Record<string, string>} headers
 * @param {string|undefined|null} [cartId] Guest mask only
 * @returns {{ url: string, init: RequestInit }}
 */
export function createCheckoutNearestGetRequest(storefrontUrl, headers, cartId) {
  const url = new URL('/api/recurbuy/storefront/checkout/nearest', storefrontUrl);
  const trimmed = typeof cartId === 'string' ? cartId.trim() : '';
  if (trimmed) {
    url.searchParams.set('cart_id', trimmed);
  }
  return {
    url: url.toString(),
    init: {
      method: 'GET',
      credentials: 'omit',
      headers,
    },
  };
}

/**
 * POST checkout/nearest. Empty JSON body — `profile_id` / `cart_id` are ignored by the API.
 *
 * @param {string} storefrontUrl
 * @param {Record<string, string>} headers
 * @returns {{ url: string, init: RequestInit }}
 */
export function createCheckoutNearestPostRequest(storefrontUrl, headers) {
  const url = new URL('/api/recurbuy/storefront/checkout/nearest', storefrontUrl);
  return {
    url: url.toString(),
    init: {
      method: 'POST',
      credentials: 'omit',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    },
  };
}

/**
 * @param {unknown} payload
 * @returns {CheckoutNearestResult|null}
 */
export function mapCheckoutNearestPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const row = /** @type {Record<string, unknown>} */ (payload);
  const profileId = Number(row.profile_id);
  return {
    isAllowed: row.isAllowed === true,
    subscriptionTotal: typeof row.subscriptionTotal === 'string' ? row.subscriptionTotal : null,
    profileId: Number.isInteger(profileId) && profileId > 0 ? profileId : null,
    incrementId: typeof row.increment_id === 'string' && row.increment_id.trim()
      ? row.increment_id.trim()
      : null,
    paymentDate: typeof row.payment_date === 'string' && row.payment_date.trim()
      ? row.payment_date.trim()
      : null,
  };
}

/**
 * @param {unknown} payload
 * @returns {CheckoutNearestWriteResult}
 */
export function mapCheckoutNearestWritePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid nearest-subscription response.');
  }
  const row = /** @type {Record<string, unknown>} */ (payload);
  const profileId = Number(row.profile_id);
  if (!Number.isInteger(profileId) || profileId < 1) {
    throw new Error('Invalid nearest-subscription response.');
  }
  return {
    profileId,
    incrementId: typeof row.increment_id === 'string' ? row.increment_id : '',
    messages: Array.isArray(row.messages) ? row.messages : [],
  };
}
