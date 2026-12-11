import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CUSTOMER_CONTEXT,
  CUSTOMER_EMBED_PATH,
  CUSTOMER_READY,
  CUSTOMER_RESIZE,
  CUSTOMER_UNAUTHENTICATED,
  PANEL_EMBED_STORAGE,
  customerEmbedUrl,
  customerPanelOrigin,
  readPanelEmbedOrigin,
} from '../src/customer-iframe-protocol.js';
import { HOST_THEME_PROPS, collectHostTheme } from '../src/customer-theme.js';

describe('customer iframe host', () => {
  it('builds /dist/storefront/index.html from the panel storefront URL without query tokens', () => {
    assert.equal(
      customerEmbedUrl('https://panel.example.com/'),
      'https://panel.example.com/dist/storefront/index.html',
    );
    assert.equal(CUSTOMER_EMBED_PATH, '/dist/storefront/index.html');
    assert.equal(
      customerPanelOrigin('https://panel.example.com/app'),
      'https://panel.example.com',
    );
    assert.doesNotMatch(customerEmbedUrl('https://panel.example.com'), /token=/i);
  });

  it('reads rb-panel origin for local Vite and keeps it in sessionStorage', () => {
    /** @type {Record<string, string>} */
    const bag = {};
    const storage = {
      getItem(key) {
        return Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : null;
      },
      setItem(key, value) {
        bag[key] = String(value);
      },
    };

    assert.equal(
      readPanelEmbedOrigin('?rb-panel=http://127.0.0.1:5174/', storage),
      'http://127.0.0.1:5174',
    );
    assert.equal(bag[PANEL_EMBED_STORAGE], 'http://127.0.0.1:5174');
    assert.equal(readPanelEmbedOrigin('', storage), 'http://127.0.0.1:5174');
    assert.equal(readPanelEmbedOrigin('?rb-panel=javascript:alert(1)', storage), 'http://127.0.0.1:5174');
    assert.equal(readPanelEmbedOrigin('?rb-panel=not-a-url', storage), 'http://127.0.0.1:5174');
  });

  it('uses the panel handshake message types', () => {
    assert.equal(CUSTOMER_READY, 'recurbuy-customer-ready');
    assert.equal(CUSTOMER_CONTEXT, 'recurbuy-customer-context');
    assert.equal(CUSTOMER_RESIZE, 'recurbuy-customer-resize');
    assert.equal(CUSTOMER_UNAUTHENTICATED, 'recurbuy-customer-unauthenticated');
  });

  it('collects no host theme outside a document', () => {
    assert.equal(typeof collectHostTheme, 'function');
    assert.ok(HOST_THEME_PROPS.includes('--color-brand-700'));
    assert.ok(HOST_THEME_PROPS.includes('--type-base-font-family'));
    assert.equal(HOST_THEME_PROPS.includes('--type-body-2-default-font'), false);
    assert.deepEqual(collectHostTheme(), {});
  });
});
