export const CUSTOMER_READY = 'recurbuy-customer-ready';
export const CUSTOMER_CONTEXT = 'recurbuy-customer-context';
export const CUSTOMER_RESIZE = 'recurbuy-customer-resize';
export const CUSTOMER_UNAUTHENTICATED = 'recurbuy-customer-unauthenticated';

export const CUSTOMER_EMBED_PATH = '/dist/storefront/index.html';

/** Local-only: `?rb-panel=http://127.0.0.1:5174` on the EDS account page. */
export const PANEL_EMBED_QUERY = 'rb-panel';
export const PANEL_EMBED_STORAGE = 'recurbuy-panel-embed';

/**
 * @param {string} storefrontUrl
 * @returns {string}
 */
export function customerEmbedUrl(storefrontUrl) {
  const base = String(storefrontUrl || '').replace(/\/$/, '');
  return `${base}${CUSTOMER_EMBED_PATH}`;
}

/**
 * Origin for the customer iframe. Query wins, then sessionStorage, else null.
 * http/https only. Persists so detail/edit hashes keep the local Vite embed.
 *
 * @param {string} [search]
 * @param {Pick<Storage, 'getItem'|'setItem'>|null} [storage]
 * @returns {string|null}
 */
export function readPanelEmbedOrigin(search, storage) {
  const fromQuery = new URLSearchParams(search || '').get(PANEL_EMBED_QUERY);
  const fromQueryOrigin = normalizePanelOrigin(fromQuery);
  if (fromQueryOrigin) {
    storage?.setItem(PANEL_EMBED_STORAGE, fromQueryOrigin);
    return fromQueryOrigin;
  }

  return normalizePanelOrigin(storage?.getItem(PANEL_EMBED_STORAGE));
}

/**
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizePanelOrigin(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * @param {string} storefrontUrl
 * @returns {string}
 */
export function customerPanelOrigin(storefrontUrl) {
  return new URL(customerEmbedUrl(storefrontUrl)).origin;
}
