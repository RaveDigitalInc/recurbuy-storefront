import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADD_TO_NEAREST_LABEL,
  buildNearestButtonMarkup,
  buildNearestShortcutMarkup,
  buildNearestTotalRowMarkup,
  cartItemCount,
  dropinCartId,
  isCartUiMutation,
  isNearestButtonVisible,
  nearestRedirectHref,
  nearestSuccessHtml,
  resolveNearestConfirmCopy,
  resolveNearestSuccessHtml,
  shouldFetchCheckoutNearest,
  shouldRepaintCartUi,
} from '../src/cart-add-to-nearest.js';

describe('shouldFetchCheckoutNearest', () => {
  it('skips guests even when the cart has items', () => {
    assert.equal(shouldFetchCheckoutNearest({
      hasShopperToken: false,
      itemCount: 2,
    }), false);
  });

  it('skips an empty logged-in cart', () => {
    assert.equal(shouldFetchCheckoutNearest({
      hasShopperToken: true,
      itemCount: 0,
    }), false);
  });

  it('fetches for a logged-in non-empty cart without RecurBuy lines', () => {
    assert.equal(shouldFetchCheckoutNearest({
      hasShopperToken: true,
      itemCount: 1,
    }), true);
  });
});

describe('isNearestButtonVisible', () => {
  it('hides when isAllowed is false', () => {
    assert.equal(isNearestButtonVisible({
      isAllowed: false,
      subscriptionTotal: '$89.00',
    }), false);
  });

  it('hides when the GET failed (null)', () => {
    assert.equal(isNearestButtonVisible(null), false);
  });

  it('shows on a one-off-only cart when isAllowed is true', () => {
    assert.equal(isNearestButtonVisible({
      isAllowed: true,
      subscriptionTotal: '$12.00',
      profileId: 59,
    }), true);
  });
});

describe('shouldRepaintCartUi', () => {
  it('repaints a logged-in one-off cart so nearest can mount in mini-cart', () => {
    assert.equal(shouldRepaintCartUi({
      hasShopperToken: true,
      itemCount: 1,
      hasRecurbuyLines: false,
    }), true);
  });

  it('still repaints RecurBuy carts for guests (line details only)', () => {
    assert.equal(shouldRepaintCartUi({
      hasShopperToken: false,
      itemCount: 1,
      hasRecurbuyLines: true,
    }), true);
  });

  it('does not schedule extra paints for an empty guest cart', () => {
    assert.equal(shouldRepaintCartUi({
      hasShopperToken: false,
      itemCount: 0,
      hasRecurbuyLines: false,
    }), false);
  });
});

describe('cartItemCount', () => {
  it('prefers items length over totalQuantity', () => {
    assert.equal(cartItemCount({ items: [{ uid: 'a' }, { uid: 'b' }], totalQuantity: 9 }), 2);
  });

  it('falls back to totalQuantity when items are empty', () => {
    assert.equal(cartItemCount({ items: [], totalQuantity: 3 }), 3);
  });
});

describe('nearestSuccessHtml', () => {
  it('uses the Magento nearest success identifier html', () => {
    assert.equal(nearestSuccessHtml([{
      identifier: 'awSarp2NearestProfileUpdateSuccessMessage',
      html: 'You successfully added the products to your next subscription delivery.',
    }]), 'You successfully added the products to your next subscription delivery.');
  });
});

describe('resolveNearestSuccessHtml', () => {
  it('falls back to storefront.php flash_nearest_success', () => {
    const html = resolveNearestSuccessHtml({ profileId: 59, messages: [] });
    assert.equal(
      html,
      'You successfully added the products to your next subscription delivery. You can review and edit it in <a href="/customer/subscriptions#rb/detail/59">My account</a>.',
    );
  });
});

describe('dropinCartId', () => {
  it('reads the drop-in cart id for GET checkout/nearest', () => {
    assert.equal(dropinCartId({ id: ' mask-1 ' }), 'mask-1');
    assert.equal(dropinCartId({ cartId: '42' }), '42');
    assert.equal(dropinCartId({ id: 99 }), '');
  });
});

describe('isCartUiMutation', () => {
  it('repaints when the order summary replaces its children', () => {
    const summary = {
      nodeType: 1,
      closest(selector) {
        return selector.includes('cart__order-summary') ? summary : null;
      },
    };
    assert.equal(isCartUiMutation([{
      addedNodes: [{ nodeType: 3 }],
      removedNodes: [],
      target: summary,
    }]), true);
  });

  it('ignores unrelated nodes', () => {
    assert.equal(isCartUiMutation([{
      addedNodes: [{ nodeType: 3 }],
      removedNodes: [],
      target: { nodeType: 1, closest: () => null },
    }]), false);
  });

  it('ignores mini-cart See Details disclosure mutations', () => {
    const disclosure = {
      nodeType: 1,
      closest(selector) {
        return selector.includes('cart-subscription-details') ? disclosure : null;
      },
    };
    assert.equal(isCartUiMutation([{
      addedNodes: [{ nodeType: 1, closest: disclosure.closest.bind(disclosure) }],
      removedNodes: [],
      target: disclosure,
    }]), false);
  });

  it('ignores in-line mini-cart mutations so See Details does not rebuild the row', () => {
    const item = {
      nodeType: 1,
      closest(selector) {
        return selector.includes('dropin-cart-item') ? item : null;
      },
    };
    assert.equal(isCartUiMutation([{
      addedNodes: [{ nodeType: 3 }],
      removedNodes: [],
      target: item,
    }]), false);
  });
});

describe('nearestRedirectHref', () => {
  it('sends the shopper to the subscription detail hash', () => {
    assert.equal(nearestRedirectHref(59), '/customer/subscriptions#rb/detail/59');
  });
});

describe('buildNearestShortcutMarkup', () => {
  it('renders the Magento button label next to subscriptionTotal', () => {
    const html = buildNearestShortcutMarkup({
      isAllowed: true,
      subscriptionTotal: '$89.00',
    });
    assert.ok(html.includes(ADD_TO_NEAREST_LABEL));
    assert.ok(html.includes('$89.00'));
    assert.ok(html.includes('Subscription Subtotal'));
    assert.ok(html.includes('type="button"'));
    assert.equal(html.includes('dropin-button--primary'), false);
  });
});

describe('buildNearestButtonMarkup', () => {
  it('matches Checkout size (medium) without primary fill', () => {
    const html = buildNearestButtonMarkup();
    assert.ok(html.includes(ADD_TO_NEAREST_LABEL));
    assert.ok(html.includes('dropin-button--medium'));
    assert.equal(html.includes('dropin-button--primary'), false);
  });
});

describe('buildNearestTotalRowMarkup', () => {
  it('includes the Magento hint on Subscription Subtotal', () => {
    const html = buildNearestTotalRowMarkup({ subscriptionTotal: '$5.00' });
    assert.ok(html.includes('Subscription Subtotal'));
    assert.ok(html.includes('$5.00'));
    assert.ok(html.includes('excluding tax and shipping'));
  });
});

describe('resolveNearestConfirmCopy', () => {
  it('uses Magento confirm copy when payment_date is missing', () => {
    const copy = resolveNearestConfirmCopy({ isAllowed: true });
    assert.equal(copy.title, 'Add to nearest subscription?');
    assert.ok(copy.message.includes('nearest subscription'));
  });

  it('names the next payment date when GET nearest includes it', () => {
    const copy = resolveNearestConfirmCopy({ paymentDate: 'Dec 19, 2026' });
    assert.ok(copy.message.includes('Dec 19, 2026'));
  });
});
