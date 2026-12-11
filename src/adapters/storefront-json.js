import { SUBSCRIPTION_REQUEST_TIMEOUT_MS } from '../config.js';

/**
 * @param {Response} response
 * @returns {Promise<string>}
 */
export async function readStorefrontErrorMessage(response) {
  try {
    const payload = await response.json();
    if (payload && typeof payload === 'object' && typeof payload.message === 'string') {
      const message = payload.message.trim();
      if (message) return message;
    }
  } catch {
    // Non-JSON error bodies still surface as HTTP status.
  }
  return `Storefront API returned status ${response.status}.`;
}

/**
 * @param {string} url
 * @param {RequestInit} init
 * @param {{ soft?: boolean }} [options] soft: return null on network / non-OK (reads)
 * @returns {Promise<unknown|null>}
 */
export async function fetchStorefrontJson(url, init, options = {}) {
  const soft = options.soft === true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUBSCRIPTION_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...init,
      credentials: 'omit',
      signal: controller.signal,
    });

    if (!response.ok) {
      if (soft) return null;
      throw new Error(await readStorefrontErrorMessage(response));
    }

    try {
      return await response.json();
    } catch {
      if (soft) return null;
      throw new Error('Invalid storefront response.');
    }
  } catch (error) {
    if (soft) return null;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
