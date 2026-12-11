import { getValidSubscriptionConfig } from '../config.js';
import {
  createCheckoutNearestGetRequest,
  createCheckoutNearestPostRequest,
  mapCheckoutNearestPayload,
  mapCheckoutNearestWritePayload,
} from './storefront-checkout-nearest-mapper.js';
import { fetchStorefrontJson } from './storefront-json.js';
import { storefrontRequestHeaders } from './storefront-request-headers.js';

/**
 * GET checkout/nearest. Soft-fails: null on missing config, network, or non-OK.
 * `isAllowed: false` is a successful payload, not a failure.
 *
 * @param {string|undefined|null} [cartId]
 * @returns {Promise<import('./storefront-checkout-nearest-mapper.js').CheckoutNearestResult|null>}
 */
export async function fetchCheckoutNearest(cartId) {
  let config;
  try {
    config = getValidSubscriptionConfig();
  } catch {
    return null;
  }

  const { url, init } = createCheckoutNearestGetRequest(
    config.storefrontUrl,
    storefrontRequestHeaders(),
    cartId,
  );
  const payload = await fetchStorefrontJson(url, init, { soft: true });
  return mapCheckoutNearestPayload(payload);
}

/**
 * POST checkout/nearest. Throws API `message` on 4xx/5xx.
 *
 * @returns {Promise<import('./storefront-checkout-nearest-mapper.js').CheckoutNearestWriteResult>}
 */
export async function addCartToNearestSubscription() {
  const config = getValidSubscriptionConfig();
  const { url, init } = createCheckoutNearestPostRequest(
    config.storefrontUrl,
    storefrontRequestHeaders(),
  );
  const payload = await fetchStorefrontJson(url, init);
  return mapCheckoutNearestWritePayload(payload);
}
