import assert from 'node:assert/strict';
import test from 'node:test';
import { createMessageFaviconCache, getRecipientDisplays, resolveMessageFavicon } from '../src/helpers/messageFavicon.ts';

const makeMessage = () => ({ id: 'message-1', payload: { headers: [
  { name: 'From', value: 'Reddit <noreply@redditmail.com>' },
  { name: 'List-Unsubscribe', value: '<https://www.reddit.com/unsubscribe>' },
] } });

test('shares one message favicon lookup across list and detail models', async () => {
  const register = createMessageFaviconCache();
  const listMessage = register(makeMessage());
  const detailMessage = register(makeMessage());
  assert.equal(listMessage.favicon, detailMessage.favicon);
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(url);
    return { ok: url.includes('www.reddit.com'), status: url.includes('www.reddit.com') ? 200 : 404, headers: new Headers({ 'content-type': 'image/png' }) };
  };
  try {
    const [first, second] = await Promise.all([resolveMessageFavicon(listMessage.favicon), resolveMessageFavicon(detailMessage.favicon)]);
    assert.equal(first, second);
    assert.match(first, /www\.reddit\.com/);
    assert.equal(requested.length, 2);
    await resolveMessageFavicon(detailMessage.favicon);
    assert.equal(requested.length, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('keeps each recipient and shares favicon records by recipient domain', () => {
  const header = '"Smith, Alex" <alex@Example.com>, second@example.com, third@other.org';
  assert.deepEqual(getRecipientDisplays(header), [
    { text: '"Smith, Alex" alex@Example.com', domain: 'example.com' },
    { text: 'second@example.com', domain: 'example.com' },
    { text: 'third@other.org', domain: 'other.org' },
  ]);
  const register = createMessageFaviconCache();
  const message = makeMessage();
  message.payload.headers.push({ name: 'To', value: header });
  const first = register(message);
  const second = register(message);
  assert.equal(first.recipientFavicons['example.com'], second.recipientFavicons['example.com']);
  assert.deepEqual(first.recipientFavicons['other.org'].domains, ['other.org']);
});

test('invalidates favicon metadata when the message domains change', () => {
  const register = createMessageFaviconCache();
  const original = register(makeMessage());
  const changed = makeMessage();
  changed.payload.headers[0].value = 'Somebody <info@example.com>';
  const updated = register(changed);
  assert.notEqual(original.favicon, updated.favicon);
  assert.equal(updated.favicon.domains[0], 'example.com');
});
