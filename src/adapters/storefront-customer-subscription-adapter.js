import { getValidSubscriptionConfig } from '../config.js';
import {
  createAddToSubscriptionRequest,
  createUpdateListRequest,
  mapAddToSubscriptionPayload,
  mapUpdateListPayload,
} from './storefront-customer-subscription-mapper.js';
import { fetchStorefrontJson } from './storefront-json.js';
import { storefrontRequestHeaders } from './storefront-request-headers.js';

/**
 * POST customer/update-list. Soft-fails: null on missing config, network, or non-OK.
 *
 * @param {number|string} planId
 * @returns {Promise<import('./storefront-customer-subscription-mapper.js').UpdateListResult|null>}
 */
export async function fetchSubscriptionUpdateList(planId) {
  let config;
  try {
    config = getValidSubscriptionConfig();
  } catch {
    return null;
  }

  const { url, init } = createUpdateListRequest(
    config.storefrontUrl,
    storefrontRequestHeaders(),
    planId,
  );
  const payload = await fetchStorefrontJson(url, init, { soft: true });
  return mapUpdateListPayload(payload);
}

/**
 * POST customer/add-to-subscription. Throws API `message` on 4xx/5xx.
 *
 * @param {Record<string, unknown>} buyRequest
 * @returns {Promise<import('./storefront-customer-subscription-mapper.js').AddToSubscriptionResult>}
 */
export async function addProductToSubscription(buyRequest) {
  const config = getValidSubscriptionConfig();
  const { url, init } = createAddToSubscriptionRequest(
    config.storefrontUrl,
    storefrontRequestHeaders(),
    buyRequest,
  );
  const payload = await fetchStorefrontJson(url, init);
  return mapAddToSubscriptionPayload(payload);
}
