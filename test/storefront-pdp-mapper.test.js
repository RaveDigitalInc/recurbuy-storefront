import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapStorefrontPayloadToEligibility } from '../src/adapters/storefront-pdp-mapper.js';

describe('mapStorefrontPayloadToEligibility allowOneTime', () => {
  it('disables one-time purchase for subscription_only non-configurable products without optionList', () => {
    const payload = {
      productType: 'bundle',
      productId: 117,
      sku: 'coffee-bundle',
      currencyFormat: '$%s',
      isFirstOptionNoPlan: false,
      regularPrices: {
        productType: 'bundle',
        options: {
          10: { finalPrice: { amount: 55, aw_period: 'Month' } },
          11: { finalPrice: { amount: 82.5, aw_period: 'Week' } },
        },
      },
      planOptions: {
        10: { title: 'Monthly', plan_id: 3 },
        11: { title: 'Weekly', plan_id: 2 },
      },
    };

    const result = mapStorefrontPayloadToEligibility(payload, 'coffee-bundle', { externalId: '117' }, null);

    assert.equal(result.eligible, true);
    assert.equal(result.allowOneTime, false);
    assert.equal(result.defaultPurchaseType, 'subscription');
    assert.equal(result.plans[0].id, '10');
    assert.equal(result.plans[0].catalogPlanId, '3');
    assert.equal(result.plans[1].id, '11');
    assert.equal(result.plans[1].catalogPlanId, '2');
  });

  it('disables one-time purchase when option 0 is absent even without isFirstOptionNoPlan', () => {
    const payload = {
      productType: 'simple',
      productId: 101,
      sku: 'coffee-bag',
      currencyFormat: '$%s',
      regularPrices: {
        productType: 'simple',
        options: {
          10: { finalPrice: { amount: 50, aw_period: 'Month' } },
        },
      },
    };

    const result = mapStorefrontPayloadToEligibility(payload, 'coffee-bag', { externalId: '101' }, null);

    assert.equal(result.allowOneTime, false);
    assert.equal(result.defaultPurchaseType, 'subscription');
  });

  it('allows one-time purchase when option 0 is present', () => {
    const payload = {
      productType: 'bundle',
      productId: 117,
      sku: 'coffee-bundle',
      currencyFormat: '$%s',
      isFirstOptionNoPlan: true,
      regularPrices: {
        productType: 'bundle',
        options: {
          0: { finalPrice: { amount: 110 } },
          10: { finalPrice: { amount: 55, aw_period: 'Month' } },
        },
      },
    };

    const result = mapStorefrontPayloadToEligibility(payload, 'coffee-bundle', { externalId: '117' }, null);

    assert.equal(result.allowOneTime, true);
    assert.equal(result.defaultPurchaseType, 'one_time');
  });
});
