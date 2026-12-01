import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateConfiguredTotal,
  calculateSubscriptionPrice,
  extractAccsBundleOptions,
  selectionEntriesFromAccsOptionUids,
} from '../src/bundle-price.js';

const b64 = (raw) => Buffer.from(raw, 'utf8').toString('base64');

describe('bundle-price recalculation on option changes', () => {
  it('extracts options when option.id is a base64 UID and recalculates on selection + qty changes', () => {
    const uidOpt1Sel1 = b64('bundle/10/101/1');
    const uidOpt1Sel2 = b64('bundle/10/102/1');
    const uidOpt2Sel1 = b64('bundle/20/201/1');
    const uidOpt2Sel2 = b64('bundle/20/202/2.0000');

    const product = {
      sku: 'bundle-1',
      options: [
        {
          id: b64('bundle/10'),
          items: [
            {
              id: uidOpt1Sel1,
              isDefault: true,
              product: { sku: 's1', price: { final: { amount: 10 }, regular: { amount: 10 } } },
            },
            {
              id: uidOpt1Sel2,
              isDefault: false,
              product: { sku: 's2', price: { final: { amount: 30 }, regular: { amount: 30 } } },
            },
          ],
        },
        {
          id: b64('bundle/20'),
          values: [
            {
              value: uidOpt2Sel1,
              selected: true,
              price: { final: { amount: 5 }, regular: { amount: 5 } },
            },
            {
              value: uidOpt2Sel2,
              selected: false,
              price: 25,
            },
          ],
        },
      ],
    };

    const bundleOptions = extractAccsBundleOptions(product, true);
    assert.equal(bundleOptions.length, 2);
    assert.equal(bundleOptions[0].option_id, 10);
    assert.equal(bundleOptions[1].option_id, 20);

    const optionPlanData = {
      77: { regularPercent: 80 },
    };

    // Default pick: 10*1 + 5*1 = 15 → 80% = 12
    const defaultState = selectionEntriesFromAccsOptionUids([uidOpt1Sel1, uidOpt2Sel1]);
    assert.equal(calculateConfiguredTotal(bundleOptions, defaultState), 15);
    assert.equal(calculateSubscriptionPrice(bundleOptions, defaultState, 77, optionPlanData), 12);

    // Changed pick with higher prices and float qty 2.0000: 30*1 + 25*2 = 80 → 80% = 64
    const changedState = selectionEntriesFromAccsOptionUids([uidOpt1Sel2, uidOpt2Sel2]);
    assert.equal(calculateConfiguredTotal(bundleOptions, changedState), 80);
    assert.equal(calculateSubscriptionPrice(bundleOptions, changedState, 77, optionPlanData), 64);

    // Multi-select checkbox (both selections in option 10): 10*1 + 30*1 + 5*1 = 45 → 80% = 36
    const multiState = selectionEntriesFromAccsOptionUids([uidOpt1Sel1, uidOpt1Sel2, uidOpt2Sel1]);
    assert.equal(calculateConfiguredTotal(bundleOptions, multiState), 45);
    assert.equal(calculateSubscriptionPrice(bundleOptions, multiState, 77, optionPlanData), 36);
  });
});
