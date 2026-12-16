/**
 * Magento PDP "Add to Subscription" next to ATC. Mini-PDP / PLP / Quick View
 * stay out of this module.
 */

import { events } from '@dropins/tools/event-bus.js';
import * as pdpApi from '@dropins/storefront-pdp/api.js';
import {
  addProductToSubscription,
  fetchSubscriptionUpdateList,
} from '../adapters/storefront-customer-subscription-adapter.js';
import { peekCachedSubscriptionConfig } from '../adapters/subscription-config-cache.js';
import { getShopperAuthToken } from '../auth.js';
import { escapeHtml } from '../helpers/dom-html.js';
import { ensureRecurBuyStyles } from '../helpers/ensure-styles.js';
import { showError, showSuccess } from '../helpers/user-prompt.js';
import {
  ADD_TO_SUBSCRIPTION_LABEL,
  buildAddToSubscriptionBuyRequest,
  buildProfilePickerMarkup,
  isPdpAddToSubscriptionDisabled,
  isPdpAddToSubscriptionVisible,
  resolveAddToSubscriptionCatalogPlanId,
  resolveAddToSubscriptionProductId,
  resolveAddToSubscriptionSuccessHtml,
  updateListFeedback,
} from '../pdp-add-to-subscription-request.js';

const HOST_CLASS = 'product-details__add-to-subscription';
const BUTTON_CLASS = 'product-details__add-to-subscription-button';
const PROMPT_CLASS = 'recurbuy-user-prompt';

/**
 * @param {{
 *   block: HTMLElement,
 *   atcSelector: string,
 *   getSelection: () => import('../contract.js').SubscriptionSelection,
 *   isSelectionValid: () => boolean,
 *   isActive: () => boolean,
 *   getProductData?: () => Record<string, unknown>|null,
 * }} options
 * @returns {{ sync: () => void, onProductValid: (valid: boolean) => void, destroy: () => void }}
 */
export function attachPdpAddToSubscription(options) {
  const {
    block,
    atcSelector,
    getSelection,
    isSelectionValid,
    isActive,
    getProductData,
  } = options;

  let productValid = events.lastPayload?.('pdp/valid') !== false;
  let destroyed = false;
  /** @type {HTMLElement|null} */
  let host = null;
  /** @type {HTMLButtonElement|null} */
  let button = null;
  /** @type {MutationObserver|null} */
  let hostObserver = null;
  /** @type {Map<string, ReturnType<typeof updateListFeedback>>} */
  const listCache = new Map();
  /** @type {Set<string>} */
  const listInFlight = new Set();

  const catalogProduct = () => (
    getProductData?.()
    || events.lastPayload('pdp/data')
    || null
  );

  function stopHostWatch() {
    hostObserver?.disconnect();
    hostObserver = null;
  }

  function watchForHost() {
    if (hostObserver || typeof MutationObserver === 'undefined') return;
    hostObserver = new MutationObserver(() => {
      if (!destroyed) sync();
    });
    hostObserver.observe(block, { childList: true, subtree: true });
  }

  function unmount() {
    stopHostWatch();
    host?.remove();
    host = null;
    button = null;
  }

  /**
   * @param {string} catalogPlanId
   */
  function prefetchUpdateList(catalogPlanId) {
    if (listCache.has(catalogPlanId) || listInFlight.has(catalogPlanId)) return;
    listInFlight.add(catalogPlanId);
    fetchSubscriptionUpdateList(catalogPlanId)
      .then((list) => {
        if (destroyed) return;
        listCache.set(catalogPlanId, updateListFeedback(list));
      })
      .finally(() => {
        listInFlight.delete(catalogPlanId);
        if (!destroyed) sync();
      });
  }

  function sync() {
    if (destroyed) return;
    const selection = getSelection() || {};
    const catalogPlanId = resolveAddToSubscriptionCatalogPlanId(selection);
    const loggedIn = Boolean(getShopperAuthToken());
    if (
      loggedIn
      && isActive()
      && selection.purchaseType === 'subscription'
      && catalogPlanId
    ) {
      prefetchUpdateList(catalogPlanId);
    }
    const cached = catalogPlanId ? listCache.get(catalogPlanId) : null;
    const visible = isPdpAddToSubscriptionVisible({
      hasShopperToken: loggedIn,
      selectorActive: isActive(),
      purchaseType: selection.purchaseType,
      catalogPlanId,
      hasMatchingSubscriptions: cached?.kind === 'list',
    });
    const disabled = isPdpAddToSubscriptionDisabled({
      selectionValid: isSelectionValid(),
      productValid,
    });

    if (!visible) {
      unmount();
      return;
    }

    ensureRecurBuyStyles();
    if (!host || !host.isConnected) {
      host = mountHost(block, atcSelector);
      if (!host) {
        watchForHost();
        return;
      }
      stopHostWatch();
      button = host.querySelector(`.${BUTTON_CLASS}`);
      button?.addEventListener('click', onClick);
    }
    if (button) button.disabled = disabled;
  }

  async function onClick() {
    if (!button || button.disabled) return;
    const selection = getSelection() || {};
    const catalogPlanId = resolveAddToSubscriptionCatalogPlanId(selection);
    const optionId = selection.planId || selection.subscriptionOptionId;
    if (!catalogPlanId || !optionId) return;

    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      let feedback = listCache.get(catalogPlanId);
      if (!feedback) {
        const list = await fetchSubscriptionUpdateList(catalogPlanId);
        if (destroyed) return;
        feedback = updateListFeedback(list);
        listCache.set(catalogPlanId, feedback);
      }
      if (feedback.kind === 'empty') {
        sync();
        return;
      }
      const profileId = await pickSubscriptionProfile(block, feedback.subscriptions);
      if (destroyed || profileId == null) return;

      const values = pdpApi.getProductConfigurationValues?.() || {};
      const product = catalogProduct();
      const productId = resolveAddToSubscriptionProductId(
        product,
        peekCachedSubscriptionConfig(product?.externalId || product?.id),
      );
      const result = await addProductToSubscription(buildAddToSubscriptionBuyRequest({
        productId,
        qty: values.quantity,
        planId: catalogPlanId,
        subscriptionOptionId: optionId,
        profileId,
        values,
      }));
      if (destroyed) return;
      const html = resolveAddToSubscriptionSuccessHtml(result);
      if (html) showPdpSuccess(block, html);
    } catch (error) {
      if (destroyed) return;
      const message = error instanceof Error ? error.message : String(error);
      showPdpError(block, message || 'We can\'t do it right now.');
    } finally {
      if (button && !destroyed) {
        button.removeAttribute('aria-busy');
        button.disabled = isPdpAddToSubscriptionDisabled({
          selectionValid: isSelectionValid(),
          productValid,
        });
      }
    }
  }

  return {
    sync,
    onProductValid(valid) {
      productValid = Boolean(valid);
      sync();
    },
    destroy() {
      destroyed = true;
      stopHostWatch();
      button?.removeEventListener('click', onClick);
      host?.remove();
      host = null;
      button = null;
      listCache.clear();
      listInFlight.clear();
    },
  };
}

/**
 * @param {HTMLElement} block
 * @param {string} atcSelector
 * @returns {HTMLElement|null}
 */
function mountHost(block, atcSelector) {
  const existing = block.querySelector(`.${HOST_CLASS}`);
  if (existing instanceof HTMLElement) return existing;

  const buttonsRow = block.querySelector('.product-details__buttons');
  const anchor = buttonsRow
    || block.querySelector('.product-details__buttons__add-to-cart')
    || block.querySelector(atcSelector);
  if (!anchor) return null;

  const next = document.createElement('div');
  next.className = HOST_CLASS;
  next.innerHTML = `
    <button
      type="button"
      class="${BUTTON_CLASS} dropin-button dropin-button--medium"
      title="${escapeHtml(ADD_TO_SUBSCRIPTION_LABEL)}"
    >
      ${calendarPlusIconMarkup()}
      ${escapeHtml(ADD_TO_SUBSCRIPTION_LABEL)}
    </button>
  `;
  // Column 1 of the ATC + wishlist grid, row under Add to Cart.
  if (buttonsRow) {
    buttonsRow.appendChild(next);
  } else {
    anchor.after(next);
  }
  return next;
}

/** Calendar + plus: add to an existing schedule, not a new subscription. */
function calendarPlusIconMarkup() {
  return `
    <span class="${BUTTON_CLASS}-icon" aria-hidden="true">
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="5" width="18" height="16" rx="2"/>
        <path d="M3 10h18"/>
        <path d="M8 3v4"/>
        <path d="M16 3v4"/>
        <path d="M16 14v6"/>
        <path d="M13 17h6"/>
      </svg>
    </span>
  `;
}

/**
 * @param {HTMLElement} block
 * @param {import('../adapters/storefront-customer-subscription-mapper.js')
 *   .UpdateListSubscription[]} subscriptions
 * @returns {Promise<number|null>}
 */
function pickSubscriptionProfile(block, subscriptions) {
  return new Promise((resolve) => {
    document.querySelector(`.${PROMPT_CLASS}--wide`)?.remove();

    const dialog = document.createElement('div');
    dialog.className = `${PROMPT_CLASS} ${PROMPT_CLASS}--wide`;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'recurbuy-add-to-subscription-title');
    dialog.innerHTML = buildProfilePickerMarkup(subscriptions);
    document.body.appendChild(dialog);

    const finish = (profileId) => {
      dialog.remove();
      resolve(profileId);
    };

    dialog.querySelector(`.${PROMPT_CLASS}__cancel`)?.addEventListener('click', () => {
      finish(null);
    });
    dialog.querySelector(`.${PROMPT_CLASS}__close`)?.addEventListener('click', () => {
      finish(null);
    });
    dialog.querySelector(`.${PROMPT_CLASS}__table tbody`)?.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const row = target?.closest('tr');
      const input = row?.querySelector('input[name="recurbuy-profile"]');
      if (input instanceof HTMLInputElement) input.checked = true;
    });
    dialog.querySelector(`.${PROMPT_CLASS}__confirm`)?.addEventListener('click', () => {
      const checked = dialog.querySelector('input[name="recurbuy-profile"]:checked');
      const profileId = Number(checked instanceof HTMLInputElement ? checked.value : 0);
      finish(Number.isInteger(profileId) && profileId > 0 ? profileId : null);
    });

    /** @type {HTMLButtonElement|null} */
    const confirmBtn = dialog.querySelector(`.${PROMPT_CLASS}__confirm`);
    confirmBtn?.focus();
  });
}

/**
 * @param {HTMLElement} block
 * @param {string} message
 */
function showPdpError(block, message) {
  showError(messageHost(block), message);
}

/**
 * @param {HTMLElement} block
 * @param {string} html
 */
function showPdpSuccess(block, html) {
  showSuccess(messageHost(block), html);
}

/**
 * @param {HTMLElement} block
 * @returns {HTMLElement}
 */
function messageHost(block) {
  const alert = block.querySelector('.product-details__alert');
  return alert instanceof HTMLElement ? alert : block;
}
