/**
 * Mount the subscription selector into the stock Product Details block
 * without editing its decorate(): waits for the block's price slot, inserts
 * RecurBuy roots next to it, and feeds the selection to the cart hooks.
 */

import { events } from '@dropins/tools/event-bus.js';
import { peekCachedSubscriptionConfig } from '../adapters/subscription-config-cache.js';
import { createDeferredRoots } from './deferred-roots.js';
import { attachPdpAddToSubscription } from './pdp-add-to-subscription.js';
import {
  attachPdpSubscription,
} from './product-details.js';

const DEFAULTS = {
  blockSelector: '.product-details',
  priceSelector: '.product-details__price',
  detailsAfterSelector: '.product-details__add-to-cart-status',
  atcSelector: '.product-details__buttons button, .product-details [class*="add-to-cart"] button',
};

/**
 * @param {string} className
 */
function createRoot(className) {
  const element = document.createElement('div');
  element.className = className;
  return element;
}

/**
 * @param {unknown} value
 */
function normalizeSku(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Parent, configured-variant, and grouped child SKUs the PDP may expose.
 * Configurable ATC often sends only the child SKU without parent_sku; grouped ATC
 * sends associated simple child SKUs without parent_sku. Matching parent alone then
 * skips prepare/finalize and never fires setCustomAttributesOnCartItem.
 *
 * @param {Record<string, any>|null|undefined} product
 * @returns {string[]}
 */
function productSkuCandidates(product) {
  if (!product || typeof product !== 'object') return [];
  const configured = product.configuredVariant || product.configured_variant || {};
  /** @type {unknown[]} */
  const raw = [
    product.sku,
    product.topLevelSku,
    product.parentSku,
    configured.sku,
  ];

  // Grouped product children exposed on AccS PDP model (directly or under options[].values/items).
  const groupedCollections = [
    product.items,
    product.associatedProducts,
    product.associated_products,
    product.products,
    product.children,
  ];
  groupedCollections.forEach((collection) => {
    if (!Array.isArray(collection)) return;
    collection.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return;
      raw.push(entry.sku, entry.product?.sku);
    });
  });

  if (Array.isArray(product.options)) {
    product.options.forEach((option) => {
      let optionItems = [];
      if (Array.isArray(option?.items)) {
        optionItems = option.items;
      } else if (Array.isArray(option?.values)) {
        optionItems = option.values;
      }
      optionItems.forEach((entry) => {
        if (!entry || typeof entry !== 'object') return;
        raw.push(entry.sku, entry.product?.sku);
      });
    });
  }

  // Server subscription-config also lists grouped childSkus when available.
  const productId = product.externalParentId || product.externalId || product.id;
  const cachedConfig = peekCachedSubscriptionConfig(productId);
  if (Array.isArray(cachedConfig?.childSkus)) {
    raw.push(...cachedConfig.childSkus);
  }

  return [...new Set(raw.map(normalizeSku).filter(Boolean))];
}

/**
 * Prefer configurable parent id for subscription-config / eligibility.
 * @param {Record<string, any>|null|undefined} product
 */
function catalogProductData(product) {
  if (!product) return null;
  const parent = typeof product.externalParentId === 'string'
    ? product.externalParentId.trim()
    : '';
  const child = product.externalId || product.id;
  return {
    ...product,
    externalId: parent || child,
    id: parent || child,
  };
}

/**
 * @param {HTMLButtonElement} native
 */
function wrapNativeButton(native) {
  return {
    setProps(updater) {
      const next = typeof updater === 'function'
        ? updater({ disabled: native.disabled })
        : updater;
      if (next && Object.prototype.hasOwnProperty.call(next, 'disabled')) {
        native.disabled = Boolean(next.disabled);
      }
    },
  };
}

/**
 * @param {HTMLElement} block
 * @param {ReturnType<typeof attachPdpSubscription>} controller
 * @param {string} atcSelector
 * @returns {() => void} stop waiting for the native button
 */
function bindAtcButton(block, controller, atcSelector) {
  const bind = () => {
    const native = block.querySelector(atcSelector);
    if (!(native instanceof HTMLButtonElement)) return false;
    controller.bindCartButton(wrapNativeButton(native));
    return true;
  };
  if (bind()) return () => {};
  const observer = new MutationObserver(() => {
    if (bind()) observer.disconnect();
  });
  observer.observe(block, { childList: true, subtree: true });
  return () => observer.disconnect();
}

/**
 * @param {HTMLElement} block
 * @param {typeof DEFAULTS} selectors
 * @param {(provider: import('./cart-mutation-hooks.js').CartSelectionProvider) => () => void
 * } registerSelectionProvider
 * @returns {(() => void)|null} unmount, or null when the block is not ready yet
 */
function mountInBlock(block, selectors, registerSelectionProvider) {
  const price = block.querySelector(selectors.priceSelector);
  if (!(price instanceof HTMLElement)) return null;

  // Roots enter the document only while RecurBuy has something to show.
  const priceRoot = createRoot('product-details__subscription-price');
  const selectorRoot = createRoot('product-details__subscription');
  const detailsRoot = createRoot('product-details__subscription-details');
  const roots = createDeferredRoots({
    roots: [priceRoot, selectorRoot, detailsRoot],
    attach: () => {
      const shortDesc = block.querySelector('.product-details__short-description');
      if (shortDesc instanceof HTMLElement) {
        price.after(shortDesc, priceRoot, selectorRoot);
      } else {
        price.after(priceRoot, selectorRoot);
      }
      selectorRoot.after(detailsRoot);
    },
  });

  /** @type {{ sync: () => void, onProductValid: (valid: boolean) => void, destroy: () => void }} */
  const addToSubscription = {
    sync() {},
    onProductValid() {},
    destroy() {},
  };

  const controller = attachPdpSubscription({
    selectorRoot,
    priceRoot,
    productPriceRoot: price,
    detailsRoot,
    onChange: (_selection, meta) => {
      roots.setVisible(meta.visible);
      addToSubscription.sync();
    },
  });

  Object.assign(addToSubscription, attachPdpAddToSubscription({
    block,
    atcSelector: selectors.atcSelector,
    getSelection: () => controller.getSelection(),
    isSelectionValid: () => controller.isSelectionValid(),
    isActive: () => controller.isActive(),
    getProductData: () => catalogProductData(events.lastPayload('pdp/data')),
  }));

  const validListener = events.on('pdp/valid', (valid) => {
    controller.onProductValid(valid);
    addToSubscription.onProductValid(valid);
  }, { eager: true });
  const stopBinding = bindAtcButton(block, controller, selectors.atcSelector);
  addToSubscription.sync();

  const unregister = registerSelectionProvider({
    matches(skus) {
      const own = productSkuCandidates(events.lastPayload('pdp/data'));
      return own.some((sku) => skus.includes(sku));
    },
    getSelection: () => controller.getSelection(),
    isSelectionValid: () => controller.isSelectionValid(),
    getProductData: () => catalogProductData(events.lastPayload('pdp/data')),
  });

  return () => {
    unregister();
    stopBinding();
    validListener.off();
    addToSubscription.destroy();
    controller.destroy?.();
    roots.dispose();
  };
}

/**
 * No-op on pages without a Product Details block.
 *
 * @param {Partial<typeof DEFAULTS> & {
 *   registerSelectionProvider: (
 *     provider: import('./cart-mutation-hooks.js').CartSelectionProvider,
 *   ) => () => void,
 * }} options
 * @returns {() => void} unmount
 */
export function autoMountProductDetails({ registerSelectionProvider, ...overrides }) {
  if (typeof registerSelectionProvider !== 'function') {
    throw new Error('autoMountProductDetails requires registerSelectionProvider');
  }
  if (typeof document === 'undefined') return () => {};
  const selectors = { ...DEFAULTS, ...overrides };
  const block = document.querySelector(selectors.blockSelector);
  if (!(block instanceof HTMLElement)) return () => {};

  let unmount = mountInBlock(block, selectors, registerSelectionProvider);
  if (unmount) return () => unmount();

  const observer = new MutationObserver(() => {
    const mounted = mountInBlock(block, selectors, registerSelectionProvider);
    if (!mounted) return;
    unmount = mounted;
    observer.disconnect();
  });
  observer.observe(block, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    unmount?.();
  };
}
