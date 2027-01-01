import assert from 'node:assert/strict';
import test from 'node:test';
import { getFaviconCandidates, getFaviconDomains } from '../src/helpers/faviconDomains.ts';

test('tries the sender domain then its registrable domain', () => {
  assert.deepEqual(getFaviconDomains('newsletters.wired.com'), ['newsletters.wired.com', 'wired.com']);
  assert.deepEqual(getFaviconDomains('Mail.Example.CO.UK'), ['mail.example.co.uk', 'example.co.uk']);
  assert.deepEqual(getFaviconDomains('foo.user.github.io'), ['foo.user.github.io', 'user.github.io']);
  assert.deepEqual(getFaviconDomains('wired.com'), ['wired.com']);
  assert.deepEqual(getFaviconDomains('bad/domain.com'), []);
});

test('uses only the HTTPS unsubscribe hostname after sender candidates', () => {
  assert.deepEqual(
    getFaviconCandidates('redditmail.com', '<mailto:unsubscribe@example.com>, <https://www.reddit.com/mail/unsubscribe/private-token?secret=123>'),
    ['redditmail.com', 'www.reddit.com', 'reddit.com'],
  );
  assert.deepEqual(getFaviconCandidates('news.example.com', '<https://www.example.com/unsubscribe>'), ['news.example.com', 'example.com', 'www.example.com']);
  assert.deepEqual(getFaviconCandidates('example.com', '<mailto:leave@example.com>, <http://other.com/>'), ['example.com']);
  assert.deepEqual(getFaviconCandidates('example.com', '<https://>, <not a URL>'), ['example.com']);
});
