import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADD_TO_NEAREST_LABEL,
  ADD_TO_SUBSCRIPTION_LABEL,
  SUBSCRIPTION_SUBTOTAL_LABEL,
  FLASH_ADD_TO_SUBSCRIPTION_SUCCESS,
  PROFILE_PICKER_ADD_LABEL,
  PROFILE_PICKER_TITLE,
  FLASH_NEAREST_SUCCESS,
  interpolateStorefrontCopy,
} from '../src/storefront-copy.js';

describe('storefront copy', () => {
  it('uses storefront button titles', () => {
    assert.equal(ADD_TO_SUBSCRIPTION_LABEL, 'Add to Subscription');
    assert.equal(PROFILE_PICKER_TITLE, 'Subscriptions');
    assert.equal(PROFILE_PICKER_ADD_LABEL, 'Add');
    assert.equal(ADD_TO_NEAREST_LABEL, 'Add to Nearest Subscription');
    assert.equal(SUBSCRIPTION_SUBTOTAL_LABEL, 'Subscription Subtotal');
  });

  it('matches RecurBuy lang/en/storefront.php flash templates', () => {
    assert.equal(
      FLASH_ADD_TO_SUBSCRIPTION_SUCCESS,
      'You successfully added the product to your <a href=":url">#:label</a> subscription.',
    );
    assert.equal(
      FLASH_NEAREST_SUCCESS,
      'You successfully added the products to your next subscription delivery. You can review and edit it in <a href=":url">My account</a>.',
    );
  });

  it('interpolates Laravel :placeholders', () => {
    assert.equal(
      interpolateStorefrontCopy(FLASH_ADD_TO_SUBSCRIPTION_SUCCESS, {
        url: '/customer/subscriptions#rb/detail/59',
        label: 'SUB-000000059',
      }),
      'You successfully added the product to your <a href="/customer/subscriptions#rb/detail/59">#SUB-000000059</a> subscription.',
    );
  });
});
