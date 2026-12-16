import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FLASH_DISMISS_MS } from '../src/helpers/user-prompt.js';
import { PROFILE_PICKER_ADD_LABEL } from '../src/storefront-copy.js';
import {
  ADD_TO_SUBSCRIPTION_LABEL,
  NO_MATCHING_SUBSCRIPTIONS_MESSAGE,
  addToSubscriptionSuccessHtml,
  buildAddToSubscriptionBuyRequest,
  buildProfilePickerMarkup,
  isPdpAddToSubscriptionDisabled,
  isPdpAddToSubscriptionVisible,
  resolveAddToSubscriptionCatalogPlanId,
  resolveAddToSubscriptionProductId,
  resolveAddToSubscriptionSuccessHtml,
  updateListFeedback,
} from '../src/pdp-add-to-subscription-request.js';
import {
  SUBSCRIPTION_PLAN_LABEL,
  resolveSubscribeAndSaveTitle,
} from '../src/subscription-selector-markup.js';

const b64 = (raw) => Buffer.from(raw, 'utf8').toString('base64');

describe('FLASH_DISMISS_MS', () => {
  it('matches Adobe cart InLineAlert auto-dismiss (5s)', () => {
    assert.equal(FLASH_DISMISS_MS, 5000);
  });
});

describe('isPdpAddToSubscriptionVisible', () => {
  it('hides for guests even when a subscription plan is selected', () => {
    assert.equal(isPdpAddToSubscriptionVisible({
      hasShopperToken: false,
      selectorActive: true,
      purchaseType: 'subscription',
      catalogPlanId: '2',
      hasMatchingSubscriptions: true,
    }), false);
  });

  it('hides for one-time purchase', () => {
    assert.equal(isPdpAddToSubscriptionVisible({
      hasShopperToken: true,
      selectorActive: true,
      purchaseType: 'one_time',
      catalogPlanId: '2',
      hasMatchingSubscriptions: true,
    }), false);
  });

  it('hides when the RecurBuy selector is not active', () => {
    assert.equal(isPdpAddToSubscriptionVisible({
      hasShopperToken: true,
      selectorActive: false,
      purchaseType: 'subscription',
      catalogPlanId: '2',
      hasMatchingSubscriptions: true,
    }), false);
  });

  it('hides when the shopper has no profile on the selected plan', () => {
    assert.equal(isPdpAddToSubscriptionVisible({
      hasShopperToken: true,
      selectorActive: true,
      purchaseType: 'subscription',
      catalogPlanId: '2',
      hasMatchingSubscriptions: false,
    }), false);
  });

  it('hides until Magento plan_id is known', () => {
    assert.equal(isPdpAddToSubscriptionVisible({
      hasShopperToken: true,
      selectorActive: true,
      purchaseType: 'subscription',
      hasMatchingSubscriptions: true,
    }), false);
  });

  it('shows for a logged-in shopper with a matching profile on the selected plan', () => {
    assert.equal(isPdpAddToSubscriptionVisible({
      hasShopperToken: true,
      selectorActive: true,
      purchaseType: 'subscription',
      catalogPlanId: '2',
      hasMatchingSubscriptions: true,
    }), true);
  });
});

describe('resolveAddToSubscriptionCatalogPlanId', () => {
  it('uses Magento plan_id from the selected plan, not option_id', () => {
    assert.equal(resolveAddToSubscriptionCatalogPlanId({
      purchaseType: 'subscription',
      planId: '5',
      selectedPlan: { id: '5', catalogPlanId: '2', label: 'Weekly' },
    }), '2');
  });

  it('returns null when catalogPlanId is missing so option_id is not posted as plan_id', () => {
    assert.equal(resolveAddToSubscriptionCatalogPlanId({
      purchaseType: 'subscription',
      planId: '5',
      selectedPlan: { id: '5', label: 'Weekly' },
    }), null);
  });
});

describe('isPdpAddToSubscriptionDisabled', () => {
  it('disables when the RecurBuy selection is incomplete or pdp/valid is false', () => {
    assert.equal(isPdpAddToSubscriptionDisabled({
      selectionValid: false,
      productValid: true,
    }), true);
    assert.equal(isPdpAddToSubscriptionDisabled({
      selectionValid: true,
      productValid: false,
    }), true);
    assert.equal(isPdpAddToSubscriptionDisabled({
      selectionValid: true,
      productValid: true,
    }), false);
  });
});

describe('updateListFeedback', () => {
  it('treats a missing payload as no matching subscriptions', () => {
    assert.deepEqual(updateListFeedback(null), {
      kind: 'empty',
      message: NO_MATCHING_SUBSCRIPTIONS_MESSAGE,
    });
  });

  it('treats an empty subscriptions object as no matching subscriptions', () => {
    assert.deepEqual(updateListFeedback({ error: false, subscriptions: [] }), {
      kind: 'empty',
      message: NO_MATCHING_SUBSCRIPTIONS_MESSAGE,
    });
  });

  it('surfaces the API message when update-list errors', () => {
    assert.deepEqual(updateListFeedback({
      error: true,
      message: 'No such entity with planId = 99',
      subscriptions: [],
    }), {
      kind: 'empty',
      message: 'No such entity with planId = 99',
    });
  });

  it('returns profiles for the picker when the list is non-empty', () => {
    const subscriptions = [{
      profileId: 59,
      incrementId: 'SUB-000000059',
      status: 'Active',
      planName: 'Monthly',
      paymentDate: 'Oct 1, 2026',
      amount: '$14.00',
    }];
    assert.deepEqual(updateListFeedback({ error: false, subscriptions }), {
      kind: 'list',
      subscriptions,
    });
  });
});

describe('buildAddToSubscriptionBuyRequest', () => {
  it('sends Magento buyRequest fields without customer_id or store_id', () => {
    const body = buildAddToSubscriptionBuyRequest({
      productId: '42',
      qty: 2,
      planId: '14',
      profileId: '59',
      values: {
        quantity: 2,
        optionsUIDs: [b64('configurable/93/12')],
      },
    });
    assert.deepEqual(body, {
      product: 42,
      qty: 2,
      plan_id: 14,
      profile_id: 59,
      aw_sarp2_subscription_type: 14,
      super_attribute: { 93: '12' },
    });
    assert.equal('customer_id' in body, false);
    assert.equal('store_id' in body, false);
  });

  it('sends Magento plan_id separately from subscription option_id', () => {
    const body = buildAddToSubscriptionBuyRequest({
      productId: 42,
      planId: '2',
      subscriptionOptionId: '5',
      profileId: 59,
    });
    assert.equal(body.plan_id, 2);
    assert.equal(body.aw_sarp2_subscription_type, 5);
  });

  it('maps AccS bundle option UIDs to Magento bundle_option', () => {
    const body = buildAddToSubscriptionBuyRequest({
      productId: 7,
      planId: 3,
      profileId: 8,
      values: {
        optionsUIDs: [b64('bundle/10/101/2')],
      },
    });
    assert.deepEqual(body.bundle_option, { 10: 101 });
    assert.deepEqual(body.bundle_option_qty, { 10: 2 });
  });
});

describe('resolveAddToSubscriptionProductId', () => {
  it('prefers subscription-config productId over the AccS child id', () => {
    assert.equal(resolveAddToSubscriptionProductId(
      { id: '99', externalId: '99' },
      { productId: 42 },
    ), 42);
  });
});

describe('buildProfilePickerMarkup', () => {
  it('renders radios for each update-list profile', () => {
    const html = buildProfilePickerMarkup([{
      profileId: 59,
      incrementId: 'SUB-000000059',
      status: 'Active',
      planName: 'Monthly',
      paymentDate: 'Oct 1, 2026',
      amount: '$14.00',
    }]);
    assert.ok(html.includes('type="radio"'));
    assert.ok(html.includes('name="recurbuy-profile"'));
    assert.ok(html.includes('value="59"'));
    assert.ok(html.includes('checked'));
    assert.ok(html.includes('SUB-000000059'));
    assert.ok(html.includes('Profile ID'));
    assert.ok(html.includes('Next Payment Amount'));
    assert.ok(html.includes('Subscriptions'));
    assert.ok(html.includes(PROFILE_PICKER_ADD_LABEL));
    assert.ok(html.includes('aria-label="Close"'));
  });
});

describe('addToSubscriptionSuccessHtml', () => {
  it('uses the Magento success identifier html', () => {
    assert.equal(addToSubscriptionSuccessHtml([{
      identifier: 'awSarp2AddToSubscriptionSuccessMessage',
      html: 'You added it.',
    }]), 'You added it.');
  });
});

describe('resolveAddToSubscriptionSuccessHtml', () => {
  it('falls back to storefront.php flash_add_to_subscription_success', () => {
    const html = resolveAddToSubscriptionSuccessHtml({
      profileId: 59,
      incrementId: 'SUB-000000059',
      messages: [],
    });
    assert.equal(
      html,
      'You successfully added the product to your <a href="/customer/subscriptions#rb/detail/59">#SUB-000000059</a> subscription.',
    );
  });
});

describe('resolveSubscribeAndSaveTitle', () => {
  it('replaces panel placeholder copy with Subscription plan', () => {
    assert.equal(resolveSubscribeAndSaveTitle('Subscribe And Save Text'), SUBSCRIPTION_PLAN_LABEL);
    assert.equal(resolveSubscribeAndSaveTitle('Subscribe and Save'), SUBSCRIPTION_PLAN_LABEL);
  });

  it('keeps merchant-authored titles', () => {
    assert.equal(resolveSubscribeAndSaveTitle('Delivery frequency'), 'Delivery frequency');
  });
});
