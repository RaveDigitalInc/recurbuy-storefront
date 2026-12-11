/**
 * Shopper-facing English copy for PDP Add to Subscription and cart Add to Nearest.
 *
 * Button titles match Magento SARP3 `__('Add to Subscription')` /
 * `__('Add to Nearest Subscription')`. Success templates match
 * `modules/RecurBuy/lang/en/storefront.php`.
 */

/** PDP button (Magento SARP3). */
export const ADD_TO_SUBSCRIPTION_LABEL = 'Add to Subscription';

/** Magento profile-picker modal title. */
export const PROFILE_PICKER_TITLE = 'Subscriptions';

/** Magento profile-picker primary action. */
export const PROFILE_PICKER_ADD_LABEL = 'Add';

/** Magento profile-picker dismiss action. */
export const PROFILE_PICKER_CANCEL_LABEL = 'Cancel';

export const PROFILE_PICKER_CLOSE_LABEL = 'Close';

export const PROFILE_PICKER_COLUMN_PROFILE_ID = 'Profile ID';
export const PROFILE_PICKER_COLUMN_STATUS = 'Status';
export const PROFILE_PICKER_COLUMN_PLAN = 'Subscription Plan';
export const PROFILE_PICKER_COLUMN_NEXT_DATE = 'Next Payment Date';
export const PROFILE_PICKER_COLUMN_NEXT_AMOUNT = 'Next Payment Amount';

/** Magento cart + mini-cart button title. */
export const ADD_TO_NEAREST_LABEL = 'Add to Nearest Subscription';

/** Magento cart shortcut next-payment row (`GetNearestData` subscriptionTotal). */
export const SUBSCRIPTION_SUBTOTAL_LABEL = 'Subscription Subtotal';

/** Magento cart confirm before POST checkout/nearest. */
export const ADD_TO_NEAREST_CONFIRM = (
  'Are you sure you want to add products from the shopping cart to the nearest subscription?'
);

export const ADD_TO_NEAREST_CONFIRM_TITLE = 'Add to nearest subscription?';

/** Confirm body when GET checkout/nearest includes RecurBuy `payment_date`. */
export const ADD_TO_NEAREST_CONFIRM_WITH_DATE = (
  'Items in your cart will be added to your subscription dated :date.'
);

export const SUBSCRIPTION_SUBTOTAL_HINT = (
  'Upcoming subscription payment plus items in this cart, excluding tax and shipping.'
);

/** Magento update-list empty / pay-upfront copy (not in storefront.php). */
export const NO_MATCHING_SUBSCRIPTIONS_MESSAGE = (
  'There are no subscriptions matching the selected plan.'
);

/** storefront.php `flash_add_to_subscription_success` (`:url`, `:label`). */
export const FLASH_ADD_TO_SUBSCRIPTION_SUCCESS = (
  'You successfully added the product to your <a href=":url">#:label</a> subscription.'
);

/** storefront.php `flash_nearest_success` (`:url`). */
export const FLASH_NEAREST_SUCCESS = (
  'You successfully added the products to your next subscription delivery. You can review and edit it in <a href=":url">My account</a>.'
);

/**
 * Laravel-style `:key` interpolation used by RecurBuy storefront.php.
 *
 * @param {string} template
 * @param {Record<string, string|number>} replacements
 * @returns {string}
 */
export function interpolateStorefrontCopy(template, replacements = {}) {
  return Object.entries(replacements).reduce(
    (out, [key, value]) => out.replaceAll(`:${key}`, String(value)),
    template,
  );
}
