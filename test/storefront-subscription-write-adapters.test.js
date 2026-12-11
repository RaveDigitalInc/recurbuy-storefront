import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAddToSubscriptionBody,
  createAddToSubscriptionRequest,
  createUpdateListRequest,
  mapAddToSubscriptionPayload,
  mapUpdateListPayload,
  rewriteMagentoProfileEditHref,
} from '../src/adapters/storefront-customer-subscription-mapper.js';
import {
  createCheckoutNearestGetRequest,
  createCheckoutNearestPostRequest,
  mapCheckoutNearestPayload,
  mapCheckoutNearestWritePayload,
} from '../src/adapters/storefront-checkout-nearest-mapper.js';

const STOREFRONT = 'https://panel.example.com';
const HEADERS = {
  Accept: 'application/json',
  Authorization: 'Bearer connection-jwt',
  'X-RecurBuy-Connection-Token': 'connection-jwt',
  'X-RecurBuy-Customer-Token': 'shopper-jwt',
};

describe('createUpdateListRequest', () => {
  it('POSTs customer/update-list with plan_id only', () => {
    const { url, init } = createUpdateListRequest(STOREFRONT, HEADERS, '14');
    assert.equal(url, `${STOREFRONT}/api/recurbuy/storefront/customer/update-list`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-RecurBuy-Customer-Token'], 'shopper-jwt');
    assert.equal(init.headers.Authorization, 'Bearer connection-jwt');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(String(init.body)), { plan_id: 14 });
    assert.equal('store_id' in JSON.parse(String(init.body)), false);
  });
});

describe('createAddToSubscriptionRequest', () => {
  it('POSTs Magento buyRequest with product, plan_id, profile_id and strips customer_id', () => {
    const { url, init } = createAddToSubscriptionRequest(STOREFRONT, HEADERS, {
      product: '42',
      qty: 2,
      plan_id: '14',
      profile_id: '59',
      aw_sarp2_subscription_type: 7,
      customer_id: 99,
      store_id: 1,
      super_attribute: { 93: '12' },
    });

    assert.equal(url, `${STOREFRONT}/api/recurbuy/storefront/customer/add-to-subscription`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-RecurBuy-Customer-Token'], 'shopper-jwt');
    assert.deepEqual(JSON.parse(String(init.body)), {
      product: 42,
      qty: 2,
      plan_id: 14,
      profile_id: 59,
      aw_sarp2_subscription_type: 7,
      super_attribute: { 93: '12' },
    });
  });
});

describe('buildAddToSubscriptionBody', () => {
  it('does not invent store_id or customer_id', () => {
    const body = buildAddToSubscriptionBody({ product: 1, plan_id: 2, profile_id: 3 });
    assert.equal('store_id' in body, false);
    assert.equal('customer_id' in body, false);
  });
});

describe('createCheckoutNearestGetRequest', () => {
  it('omits cart_id when the drop-in has no cart id yet', () => {
    const { url, init } = createCheckoutNearestGetRequest(STOREFRONT, HEADERS);
    assert.equal(url, `${STOREFRONT}/api/recurbuy/storefront/checkout/nearest`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers['X-RecurBuy-Customer-Token'], 'shopper-jwt');
    assert.equal(init.body, undefined);
  });

  it('sends guest cart_id as a query param only when provided', () => {
    const { url } = createCheckoutNearestGetRequest(STOREFRONT, HEADERS, '  mask-1  ');
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get('cart_id'), 'mask-1');
    assert.equal(parsed.searchParams.get('store_id'), null);
  });
});

describe('createCheckoutNearestPostRequest', () => {
  it('POSTs empty JSON without profile_id or cart_id', () => {
    const { url, init } = createCheckoutNearestPostRequest(STOREFRONT, HEADERS);
    assert.equal(url, `${STOREFRONT}/api/recurbuy/storefront/checkout/nearest`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-RecurBuy-Customer-Token'], 'shopper-jwt');
    assert.deepEqual(JSON.parse(String(init.body)), {});
  });
});

describe('mapUpdateListPayload', () => {
  it('maps keyed Magento subscriptions and keeps error/message', () => {
    const mapped = mapUpdateListPayload({
      error: false,
      subscriptions: {
        profile_59: {
          profile_id: 59,
          increment_id: 'SUB-000000059',
          status: 'Active',
          plan_name: 'Monthly',
          payment_date: 'Oct 1, 2026',
          amount: '$14.00',
        },
      },
    });
    assert.deepEqual(mapped, {
      error: false,
      subscriptions: [{
        profileId: 59,
        incrementId: 'SUB-000000059',
        status: 'Active',
        planName: 'Monthly',
        paymentDate: 'Oct 1, 2026',
        amount: '$14.00',
      }],
    });
  });

  it('returns empty subscriptions without treating pay-upfront as a hard fail', () => {
    assert.deepEqual(mapUpdateListPayload({ error: false, subscriptions: {} }), {
      error: false,
      subscriptions: [],
    });
  });

  it('keeps unknown-plan message when error is true', () => {
    const mapped = mapUpdateListPayload({
      error: true,
      subscriptions: [],
      message: 'No such entity with planId = 99',
    });
    assert.equal(mapped.error, true);
    assert.equal(mapped.message, 'No such entity with planId = 99');
    assert.deepEqual(mapped.subscriptions, []);
  });

  it('returns null when the read failed (soft fetch)', () => {
    assert.equal(mapUpdateListPayload(null), null);
  });
});

describe('rewriteMagentoProfileEditHref', () => {
  it('rewrites Magento SARP3 profile edit href to EDS detail hash', () => {
    const html = 'You added to <a href="/aw_sarp3/profile/edit/index/profile_id/59/">#SUB-000000059</a>.';
    assert.equal(
      rewriteMagentoProfileEditHref(html, 59),
      'You added to <a href="/customer/subscriptions#rb/detail/59">#SUB-000000059</a>.',
    );
  });

  it('rewrites Magento SARP2 profile_edit href using the id in the URL', () => {
    const html = '<a href="/aw_sarp2/profile_edit/index/profile_id/58/">58</a>';
    assert.equal(
      rewriteMagentoProfileEditHref(html),
      '<a href="/customer/subscriptions#rb/detail/58">58</a>',
    );
  });
});

describe('mapAddToSubscriptionPayload', () => {
  it('rewrites success message hrefs', () => {
    const mapped = mapAddToSubscriptionPayload({
      profile_id: 59,
      increment_id: 'SUB-000000059',
      messages: [{
        type: 'success',
        identifier: 'awSarp2AddToSubscriptionSuccessMessage',
        html: 'You successfully added the product to your <a href="/aw_sarp3/profile/edit/index/profile_id/59/">#SUB-000000059</a> subscription.',
      }],
    });
    assert.equal(mapped.profileId, 59);
    assert.equal(mapped.incrementId, 'SUB-000000059');
    assert.equal(mapped.messages[0].identifier, 'awSarp2AddToSubscriptionSuccessMessage');
    assert.ok(mapped.messages[0].html.includes('href="/customer/subscriptions#rb/detail/59"'));
    assert.equal(mapped.messages[0].html.includes('/aw_sarp3/'), false);
  });

  it('throws when the write payload has no profile_id', () => {
    assert.throws(
      () => mapAddToSubscriptionPayload({ messages: [] }),
      { message: 'Invalid add-to-subscription response.' },
    );
  });
});

describe('mapCheckoutNearestPayload', () => {
  it('maps isAllowed true with totals and profile ids', () => {
    assert.deepEqual(mapCheckoutNearestPayload({
      isAllowed: true,
      subscriptionTotal: '$89.00',
      profile_id: 59,
      increment_id: 'SUB-000000059',
      payment_date: 'Oct 1, 2026',
    }), {
      isAllowed: true,
      subscriptionTotal: '$89.00',
      profileId: 59,
      incrementId: 'SUB-000000059',
      paymentDate: 'Oct 1, 2026',
    });
  });

  it('keeps isAllowed false as a successful mapped payload', () => {
    assert.deepEqual(mapCheckoutNearestPayload({
      isAllowed: false,
      subscriptionTotal: null,
    }), {
      isAllowed: false,
      subscriptionTotal: null,
      profileId: null,
      incrementId: null,
      paymentDate: null,
    });
  });

  it('returns null when the GET failed (soft fetch)', () => {
    assert.equal(mapCheckoutNearestPayload(null), null);
  });
});

describe('mapCheckoutNearestWritePayload', () => {
  it('passes through nearest success messages', () => {
    const mapped = mapCheckoutNearestWritePayload({
      profile_id: 59,
      increment_id: 'SUB-000000059',
      messages: [{
        type: 'success',
        identifier: 'awSarp2NearestProfileUpdateSuccessMessage',
        html: 'You successfully added the products to your next subscription delivery.',
      }],
    });
    assert.equal(mapped.profileId, 59);
    assert.equal(mapped.messages[0].identifier, 'awSarp2NearestProfileUpdateSuccessMessage');
  });
});
