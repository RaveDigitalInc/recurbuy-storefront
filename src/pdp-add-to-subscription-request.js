import { subscriptionAccountHref } from './account/subscription-routes.js';
import { selectionEntriesFromAccsOptionUids } from './bundle-accs-options.js';
import { escapeHtml } from './helpers/dom-html.js';
import {
  ADD_TO_SUBSCRIPTION_LABEL,
  FLASH_ADD_TO_SUBSCRIPTION_SUCCESS,
  NO_MATCHING_SUBSCRIPTIONS_MESSAGE,
  PROFILE_PICKER_ADD_LABEL,
  PROFILE_PICKER_CANCEL_LABEL,
  PROFILE_PICKER_CLOSE_LABEL,
  PROFILE_PICKER_COLUMN_NEXT_AMOUNT,
  PROFILE_PICKER_COLUMN_NEXT_DATE,
  PROFILE_PICKER_COLUMN_PLAN,
  PROFILE_PICKER_COLUMN_PROFILE_ID,
  PROFILE_PICKER_COLUMN_STATUS,
  PROFILE_PICKER_TITLE,
  interpolateStorefrontCopy,
} from './storefront-copy.js';

export {
  ADD_TO_SUBSCRIPTION_LABEL,
  NO_MATCHING_SUBSCRIPTIONS_MESSAGE,
};

const PROMPT_CLASS = 'recurbuy-user-prompt';

/**
 * Magento PDP: logged-in shopper, selector ready, subscription plan that already
 * has a matching profile. No button when update-list is empty (SARP parity).
 *
 * @param {{
 *   hasShopperToken?: boolean,
 *   selectorActive?: boolean,
 *   purchaseType?: string,
 *   catalogPlanId?: string|number|null,
 *   hasMatchingSubscriptions?: boolean,
 * }} state
 * @returns {boolean}
 */
export function isPdpAddToSubscriptionVisible(state = {}) {
  return Boolean(state.hasShopperToken)
    && state.selectorActive === true
    && state.purchaseType === 'subscription'
    && Boolean(state.catalogPlanId)
    && state.hasMatchingSubscriptions === true;
}

/**
 * Magento plan entity id for update-list / buyRequest {@code plan_id}.
 * PDP {@code selection.planId} is Magento option_id — do not send it here.
 *
 * @param {import('./contract.js').SubscriptionSelection|null|undefined} selection
 * @returns {string|null}
 */
export function resolveAddToSubscriptionCatalogPlanId(selection) {
  const n = Number(selection?.selectedPlan?.catalogPlanId);
  return Number.isInteger(n) && n > 0 ? String(n) : null;
}

/**
 * Disabled while the RecurBuy plan or Adobe product configuration is incomplete.
 *
 * @param {{ selectionValid?: boolean, productValid?: boolean }} state
 * @returns {boolean}
 */
export function isPdpAddToSubscriptionDisabled(state = {}) {
  return state.selectionValid === false || state.productValid === false;
}

/**
 * @param {import('./adapters/storefront-customer-subscription-mapper.js')
 *   .UpdateListResult|null} result
 * @returns {{
 *   kind: 'list',
 *   subscriptions: import('./adapters/storefront-customer-subscription-mapper.js')
 *     .UpdateListSubscription[],
 * }|{
 *   kind: 'empty',
 *   message: string,
 * }}
 */
export function updateListFeedback(result) {
  if (!result || result.error === true || !result.subscriptions?.length) {
    const message = typeof result?.message === 'string' && result.message.trim()
      ? result.message.trim()
      : NO_MATCHING_SUBSCRIPTIONS_MESSAGE;
    return { kind: 'empty', message };
  }
  return { kind: 'list', subscriptions: result.subscriptions };
}

/**
 * Magento buyRequest for POST customer/add-to-subscription.
 * Catalog `product` is subscription-config productId (parent). No customer_id / store_id.
 *
 * @param {{
 *   productId?: number|string|null,
 *   qty?: number|string|null,
 *   planId?: number|string|null,
 *   subscriptionOptionId?: number|string|null,
 *   profileId: number|string,
 *   values?: Record<string, unknown>|null,
 * }} input
 * @returns {Record<string, unknown>}
 */
export function buildAddToSubscriptionBuyRequest(input) {
  const qty = Number(input.qty);
  const planId = toNumericId(input.planId);
  const optionId = input.subscriptionOptionId != null && input.subscriptionOptionId !== ''
    ? toNumericId(input.subscriptionOptionId)
    : planId;
  const body = {
    product: toNumericId(input.productId),
    qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
    plan_id: planId,
    profile_id: toNumericId(input.profileId),
    aw_sarp2_subscription_type: optionId,
    ...accsValuesToMagentoBuyRequest(input.values),
  };
  delete body.customer_id;
  delete body.store_id;
  return body;
}

/**
 * Catalog entity id from subscription-config, then AccS parent/child ids.
 *
 * @param {Record<string, unknown>|null|undefined} product
 * @param {Record<string, unknown>|null|undefined} cachedConfig
 * @returns {number|null}
 */
export function resolveAddToSubscriptionProductId(product, cachedConfig) {
  const fromConfig = toPositiveInt(cachedConfig?.productId);
  if (fromConfig) return fromConfig;
  const parent = product?.externalParentId ?? product?.externalId ?? product?.id;
  return toPositiveInt(parent);
}

/**
 * AccS PDP values → Magento add-to-cart option keys.
 *
 * @param {Record<string, unknown>|null|undefined} values
 * @returns {Record<string, unknown>}
 */
export function accsValuesToMagentoBuyRequest(values) {
  if (!values || typeof values !== 'object') return {};

  /** @type {Record<string, unknown>} */
  const extra = {};
  const uids = Array.isArray(values.optionsUIDs) ? values.optionsUIDs : [];
  const superAttribute = {};
  const customOptions = {};

  uids.forEach((uid) => {
    const decoded = decodeOptionUid(uid);
    if (!decoded) return;
    if (decoded.kind === 'configurable') {
      superAttribute[decoded.attributeId] = String(decoded.valueIndex);
    } else if (decoded.kind === 'custom-option' && decoded.valueId != null) {
      customOptions[decoded.optionId] = String(decoded.valueId);
    }
  });

  const bundleEntries = selectionEntriesFromAccsOptionUids(
    /** @type {string[]} */ (uids),
  );
  const bundleOption = {};
  const bundleOptionQty = {};
  Object.entries(bundleEntries).forEach(([optionId, entries]) => {
    if (!entries.length) return;
    const ids = entries.map((entry) => entry.selectionId);
    bundleOption[optionId] = ids.length === 1 ? ids[0] : ids;
    bundleOptionQty[optionId] = entries[0].qty;
  });

  if (Object.keys(superAttribute).length) extra.super_attribute = superAttribute;
  if (Object.keys(bundleOption).length) {
    extra.bundle_option = bundleOption;
    extra.bundle_option_qty = bundleOptionQty;
  }

  const entered = values.enteredOptions;
  if (Array.isArray(entered)) {
    entered.forEach((option) => {
      if (!option || typeof option !== 'object') return;
      const decoded = decodeOptionUid(option.uid);
      if (decoded?.kind !== 'custom-option') return;
      customOptions[decoded.optionId] = String(option.value ?? '');
    });
  }

  if (Object.keys(customOptions).length) extra.options = customOptions;
  return extra;
}

/**
 * Radio list for Magento-style profile picker (no DOM).
 *
 * @param {import('./adapters/storefront-customer-subscription-mapper.js')
 *   .UpdateListSubscription[]} subscriptions
 * @returns {string}
 */
export function buildProfilePickerMarkup(subscriptions) {
  const rows = (subscriptions || []).map((entry, index) => {
    const id = `recurbuy-profile-${entry.profileId}`;
    const profileLabel = profilePickerIdLabel(entry);
    return `
      <tr class="${PROMPT_CLASS}__row">
        <td class="${PROMPT_CLASS}__radio">
          <input
            type="radio"
            id="${id}"
            name="recurbuy-profile"
            value="${escapeHtml(entry.profileId)}"
            ${index === 0 ? 'checked' : ''}
          >
        </td>
        <td><label for="${id}">${escapeHtml(profileLabel)}</label></td>
        <td>${escapeHtml(entry.status || '')}</td>
        <td>${escapeHtml(entry.planName || '')}</td>
        <td>${escapeHtml(entry.paymentDate || '')}</td>
        <td>${escapeHtml(entry.amount || '')}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="${PROMPT_CLASS}__panel">
      <div class="${PROMPT_CLASS}__header">
        <h2 id="recurbuy-add-to-subscription-title" class="${PROMPT_CLASS}__title">
          ${escapeHtml(PROFILE_PICKER_TITLE)}
        </h2>
        <button
          type="button"
          class="${PROMPT_CLASS}__close"
          aria-label="${escapeHtml(PROFILE_PICKER_CLOSE_LABEL)}"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
            <path d="M6 6l12 12"/>
            <path d="M18 6L6 18"/>
          </svg>
        </button>
      </div>
      <div class="${PROMPT_CLASS}__table-wrap">
        <table class="${PROMPT_CLASS}__table">
          <thead>
            <tr>
              <th scope="col"><span class="${PROMPT_CLASS}__legend">Select</span></th>
              <th scope="col">${escapeHtml(PROFILE_PICKER_COLUMN_PROFILE_ID)}</th>
              <th scope="col">${escapeHtml(PROFILE_PICKER_COLUMN_STATUS)}</th>
              <th scope="col">${escapeHtml(PROFILE_PICKER_COLUMN_PLAN)}</th>
              <th scope="col">${escapeHtml(PROFILE_PICKER_COLUMN_NEXT_DATE)}</th>
              <th scope="col">${escapeHtml(PROFILE_PICKER_COLUMN_NEXT_AMOUNT)}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="${PROMPT_CLASS}__actions">
        <button type="button" class="${PROMPT_CLASS}__cancel">
          ${escapeHtml(PROFILE_PICKER_CANCEL_LABEL)}
        </button>
        <button type="button" class="${PROMPT_CLASS}__confirm">
          ${escapeHtml(PROFILE_PICKER_ADD_LABEL)}
        </button>
      </div>
    </div>
  `;
}

/**
 * Magento table shows increment_id; fall back to zero-padded profile id.
 *
 * @param {{ incrementId?: string, profileId?: number }} entry
 * @returns {string}
 */
function profilePickerIdLabel(entry) {
  const increment = typeof entry.incrementId === 'string' ? entry.incrementId.trim() : '';
  if (increment) return increment;
  const id = Number(entry.profileId);
  if (Number.isInteger(id) && id > 0) return String(id).padStart(10, '0');
  return '';
}

/**
 * First success message HTML (already rewritten by the adapter).
 *
 * @param {Array<{ html?: string, identifier?: string }>|null|undefined} messages
 * @returns {string}
 */
export function addToSubscriptionSuccessHtml(messages) {
  if (!Array.isArray(messages)) return '';
  const success = messages.find((entry) => (
    entry
    && typeof entry.html === 'string'
    && entry.html.trim() !== ''
    && (entry.identifier === 'awSarp2AddToSubscriptionSuccessMessage' || entry.identifier == null)
  ));
  return typeof success?.html === 'string' ? success.html : '';
}

/**
 * API `messages` HTML, else storefront.php `flash_add_to_subscription_success`.
 *
 * @param {{
 *   profileId?: number|string|null,
 *   incrementId?: string|null,
 *   messages?: Array<{ html?: string, identifier?: string }>,
 * }|null|undefined} result
 * @returns {string}
 */
export function resolveAddToSubscriptionSuccessHtml(result) {
  const fromApi = addToSubscriptionSuccessHtml(result?.messages);
  if (fromApi) return fromApi;
  const profileId = result?.profileId;
  if (profileId == null || profileId === '') return '';
  const label = typeof result.incrementId === 'string' && result.incrementId.trim()
    ? result.incrementId.trim()
    : String(profileId);
  return interpolateStorefrontCopy(FLASH_ADD_TO_SUBSCRIPTION_SUCCESS, {
    url: subscriptionAccountHref('detail', { profileId }),
    label: escapeHtml(label),
  });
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
 * @param {unknown} value
 * @returns {number|null}
 */
function toPositiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * @param {unknown} uid
 * @returns {{
 *   kind: 'configurable',
 *   attributeId: number,
 *   valueIndex: number,
 * }|{
 *   kind: 'custom-option',
 *   optionId: number,
 *   valueId?: number,
 * }|null}
 */
function decodeOptionUid(uid) {
  if (typeof uid !== 'string' || !uid.trim()) return null;
  const raw = decodeUidString(uid.trim());
  if (!raw) return null;

  const configurable = /^configurable\/(\d+)\/(\d+)$/i.exec(raw);
  if (configurable) {
    return {
      kind: 'configurable',
      attributeId: Number(configurable[1]),
      valueIndex: Number(configurable[2]),
    };
  }

  const custom = /^custom-option\/(\d+)(?:\/(\d+))?$/i.exec(raw);
  if (custom) {
    return {
      kind: 'custom-option',
      optionId: Number(custom[1]),
      ...(custom[2] ? { valueId: Number(custom[2]) } : {}),
    };
  }

  return null;
}

/**
 * @param {string} uid
 * @returns {string}
 */
function decodeUidString(uid) {
  if (/^(configurable|bundle|custom-option)\//i.test(uid)) return uid;
  try {
    return atob(uid);
  } catch {
    return uid;
  }
}
