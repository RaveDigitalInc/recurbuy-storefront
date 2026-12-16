import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detailsForOrderItem,
  detailsForProductRows,
  detailsFromOrderItem,
  detailsFromSubscriptionOptionText,
  formatOrderSubscriptionOptionLabel,
  rememberSubscriptionSnapshot,
  snapshotSubscriptionDetailsBySku,
} from '../src/order-subscription-details.js';

describe('detailsFromOrderItem', () => {
  it('returns null for one-time lines', () => {
    assert.equal(detailsFromOrderItem({ sku: 'bag', price: { value: 3.2, currency: 'USD' } }), null);
    assert.equal(detailsFromOrderItem({
      sku: 'bag',
      selectedOptions: [{ label: 'Subscription', value: 'One-time' }],
    }), null);
  });

  it('maps Magento selectedOptions Daily plan to mini-cart facts', () => {
    const details = detailsFromOrderItem({
      sku: '24-WB01',
      price: { value: 3.2, currency: 'USD' },
      selectedOptions: [{ label: 'Subscription', value: 'Daily [#6]' }],
    });

    assert.equal(details.purchaseType, 'subscription');
    assert.equal(details.planId, '6');
    assert.equal(details.planLabel, 'Daily');
    assert.deepEqual(details.period, { value: 1, unit: 'day' });
    assert.deepEqual(details.price, { value: 3.2, currency: 'USD' });
  });

  it('reads Adobe configurableOptions record and optionLabel pairs', () => {
    const fromRecord = detailsFromOrderItem({
      productSku: 'coffee-bag',
      price: { value: 50, currency: 'USD' },
      configurableOptions: { Subscription: 'Monthly [#4]' },
    });
    assert.equal(fromRecord.planId, '4');
    assert.equal(fromRecord.planLabel, 'Monthly');

    const fromPair = detailsFromOrderItem({
      sku: 'coffee-bag',
      selectedOptions: [{ optionLabel: 'Subscription', valueLabel: 'Monthly [#4]' }],
    });
    assert.equal(fromPair.planId, '4');
    assert.equal(fromPair.planLabel, 'Monthly');
  });

  it('prefers recurbuy quote bag period and unit over option text', () => {
    const details = detailsFromOrderItem({
      sku: 'luna',
      recurbuy: {
        optionId: '12',
        planLabel: 'Every 2 Weeks',
        period: { value: 2, unit: 'week' },
        planUnit: { value: 9.5, currency: 'USD' },
        startDate: '2026-12-09',
        endsLabel: 'Cancel Anytime',
      },
      selectedOptions: [{ label: 'Subscription', value: 'test3 [#6]' }],
    });

    assert.equal(details.planId, '12');
    assert.deepEqual(details.period, { value: 2, unit: 'week' });
    assert.deepEqual(details.price, { value: 9.5, currency: 'USD' });
    assert.equal(details.startDate, '2026-12-09');
  });
});

describe('rememberSubscriptionSnapshot', () => {
  it('keeps the last snapshot after the cart is cleared on place-order', () => {
    const filled = rememberSubscriptionSnapshot(new Map(), {
      items: [{
        sku: '24-WB01',
        recurbuy: {
          optionId: '6',
          planLabel: 'Daily',
          period: { value: 1, unit: 'day' },
          planUnit: { value: 3.2, currency: 'USD' },
        },
      }],
    });
    assert.equal(filled.get('24-WB01').planId, '6');

    const afterClear = rememberSubscriptionSnapshot(filled, { items: [] });
    assert.equal(afterClear.get('24-WB01').planId, '6');
  });

  it('clears the snapshot when a live cart has no RecurBuy lines', () => {
    const prev = snapshotSubscriptionDetailsBySku([{
      sku: '24-WB01',
      recurbuy: { optionId: '6', period: { value: 1, unit: 'day' } },
    }]);
    const next = rememberSubscriptionSnapshot(prev, { items: [{ sku: 'REGULAR' }] });
    assert.equal(next.size, 0);
  });
});

describe('detailsForProductRows', () => {
  it('paints only subscription SKUs in a mixed order', () => {
    const items = [
      { sku: 'REGULAR', price: { value: 10, currency: 'USD' } },
      {
        sku: '24-WB01',
        price: { value: 3.2, currency: 'USD' },
        selectedOptions: [{ label: 'Subscription', value: 'Daily [#6]' }],
      },
    ];
    const jobs = detailsForProductRows(items, new Map(), [
      { sku: 'REGULAR' },
      { sku: '24-WB01' },
    ]);
    assert.equal(jobs[0], null);
    assert.equal(jobs[1].purchaseType, 'subscription');
    assert.equal(jobs[1].planLabel, 'Daily');
  });

  it('uses the cart snapshot when order items omit RecurBuy bags', () => {
    const snapshot = snapshotSubscriptionDetailsBySku([{
      sku: '24-WB01',
      recurbuy: {
        optionId: '6',
        planLabel: 'Daily',
        period: { value: 1, unit: 'day' },
        planUnit: { value: 3.2, currency: 'USD' },
      },
    }]);
    const jobs = detailsForProductRows(
      [{ sku: '24-WB01' }],
      snapshot,
      [{ sku: '24-WB01' }],
    );
    assert.equal(jobs[0].price.value, 3.2);
    assert.deepEqual(jobs[0].period, { value: 1, unit: 'day' });
  });

  it('matches a single confirmation row without a SKU', () => {
    const item = {
      sku: 'luna',
      selectedOptions: [{ label: 'Subscription', value: 'test3 [#6]' }],
      price: { value: 8, currency: 'USD' },
    };
    const jobs = detailsForProductRows([item], new Map(), [{ sku: '' }]);
    assert.equal(detailsForOrderItem(item).planId, '6');
    assert.equal(jobs[0].planId, '6');
  });

  it('paints only the subscription line when the same SKU is also one-time', () => {
    const items = [
      { sku: 'coffee-bag', productSku: 'coffee-bag', price: { value: 100, currency: 'USD' } },
      {
        sku: 'coffee-bag',
        productSku: 'coffee-bag',
        price: { value: 50, currency: 'USD' },
        selectedOptions: [{ label: 'Subscription', value: 'Monthly [#4]' }],
      },
    ];
    const jobs = detailsForProductRows(items, new Map(), [
      { sku: 'coffee-bag' },
      { sku: 'coffee-bag' },
    ]);
    assert.equal(jobs[0], null);
    assert.equal(jobs[1].purchaseType, 'subscription');
    assert.equal(jobs[1].planLabel, 'Monthly');
    assert.equal(jobs[1].planId, '4');
  });

  it('does not copy a subscription snapshot onto a one-time sibling of the same SKU', () => {
    const snapshot = snapshotSubscriptionDetailsBySku([{
      sku: 'coffee-bag',
      recurbuy: { optionId: '4', planLabel: 'Monthly', period: { value: 1, unit: 'month' } },
    }]);
    const items = [
      { sku: 'coffee-bag' },
      {
        sku: 'coffee-bag',
        selectedOptions: [{ label: 'Subscription', value: 'Monthly [#4]' }],
      },
    ];
    const jobs = detailsForProductRows(items, snapshot, [
      { sku: 'coffee-bag' },
      { sku: 'coffee-bag' },
    ]);
    assert.equal(jobs[0], null);
    assert.equal(jobs[1].planId, '4');
  });

  it('reads Magento additional_options on account order items', () => {
    const details = detailsFromOrderItem({
      productSku: 'coffee-bag',
      additional_options: [{ label: 'Subscription', value: 'Monthly [#4]' }],
    });
    assert.equal(details.planId, '4');
    assert.equal(details.planLabel, 'Monthly');
  });
});

describe('formatOrderSubscriptionOptionLabel', () => {
  it('matches Magento sales-item copy', () => {
    assert.equal(
      formatOrderSubscriptionOptionLabel({
        purchaseType: 'subscription',
        planLabel: 'Monthly',
        planId: '4',
      }),
      'Subscription: Monthly [#4]',
    );
  });
});

describe('detailsFromSubscriptionOptionText', () => {
  it('parses Magento option text from the product row', () => {
    const details = detailsFromSubscriptionOptionText('Subscription: Monthly [#4]');
    assert.equal(details.planId, '4');
    assert.equal(details.planLabel, 'Monthly');
  });
});
