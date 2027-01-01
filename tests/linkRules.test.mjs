import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { cleanRedirectLink, validateLinkRules } from '../src/helpers/linkRules.ts';

const defaults = JSON.parse(readFileSync(new URL('../src/defaultLinkRules.json', import.meta.url), 'utf8'));

test('unwraps Reddit email links and removes encoded query and tracking suffix', () => {
  const link = 'https://click.redditmail.com/CL0/https:%2F%2Fwww.reddit.com%2Fr%2Fvintagecomputing%2Fcomments%2F1ywmgdw%2Fi_found_this_while_cleaning_my_room_dont_know%2F%3F%2524deep_link=true%26utm_content=post_title/1/tracking';
  assert.equal(cleanRedirectLink(link, defaults), 'https://www.reddit.com/r/vintagecomputing/comments/1ywmgdw/i_found_this_while_cleaning_my_room_dont_know/');
});

test('leaves unmatched, malformed, and non-http destinations unchanged', () => {
  assert.equal(cleanRedirectLink('https://example.com/', defaults), 'https://example.com/');
  assert.equal(cleanRedirectLink('https://example.com/%XX', [{ name: 'bad', pattern: '^https://example.com/(.*)$' }]), 'https://example.com/%XX');
  assert.equal(cleanRedirectLink('javascript:alert(1)', [{ name: 'bad', pattern: '^(.*)$' }]), 'javascript:alert(1)');
  assert.equal(validateLinkRules([{ name: 'bad', pattern: '[' }]), false);
  assert.equal(validateLinkRules([]), true);
});
