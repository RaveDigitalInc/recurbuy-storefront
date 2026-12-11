import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  fetchStorefrontJson,
  readStorefrontErrorMessage,
} from '../src/adapters/storefront-json.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('readStorefrontErrorMessage', () => {
  it('prefers the API message field', async () => {
    const response = jsonResponse(422, { message: 'Plan mismatch.' });
    assert.equal(await readStorefrontErrorMessage(response), 'Plan mismatch.');
  });

  it('falls back to HTTP status when the body has no message', async () => {
    const response = jsonResponse(500, { error: true });
    assert.equal(
      await readStorefrontErrorMessage(response),
      'Storefront API returned status 500.',
    );
  });
});

describe('fetchStorefrontJson', () => {
  it('returns JSON on OK and always omits credentials', async () => {
    let seen;
    globalThis.fetch = async (url, init) => {
      seen = { url, init };
      return jsonResponse(200, { isAllowed: false });
    };

    const payload = await fetchStorefrontJson(
      'https://panel.example.com/api/recurbuy/storefront/checkout/nearest',
      { method: 'GET', headers: { Accept: 'application/json' } },
    );

    assert.deepEqual(payload, { isAllowed: false });
    assert.equal(seen.url, 'https://panel.example.com/api/recurbuy/storefront/checkout/nearest');
    assert.equal(seen.init.method, 'GET');
    assert.equal(seen.init.credentials, 'omit');
  });

  it('soft reads return null on non-OK (update-list / GET nearest)', async () => {
    globalThis.fetch = async () => jsonResponse(401, { message: 'Unauthenticated.' });
    assert.equal(
      await fetchStorefrontJson('https://panel.example.com/x', { method: 'POST' }, { soft: true }),
      null,
    );
  });

  it('soft reads return null on network failure', async () => {
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    assert.equal(
      await fetchStorefrontJson('https://panel.example.com/x', {}, { soft: true }),
      null,
    );
  });

  it('writes throw the API message (add-to-subscription / POST nearest)', async () => {
    globalThis.fetch = async () => jsonResponse(422, { message: 'Plan mismatch.' });
    await assert.rejects(
      () => fetchStorefrontJson('https://panel.example.com/x', { method: 'POST' }),
      { message: 'Plan mismatch.' },
    );
  });

  it('writes throw a status fallback when the error body has no message', async () => {
    globalThis.fetch = async () => jsonResponse(500, {});
    await assert.rejects(
      () => fetchStorefrontJson('https://panel.example.com/x', { method: 'POST' }),
      { message: 'Storefront API returned status 500.' },
    );
  });
});
