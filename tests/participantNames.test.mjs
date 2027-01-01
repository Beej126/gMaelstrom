import assert from 'node:assert/strict';
import test from 'node:test';
import { formatParticipantAddress, normalizeParticipantName } from '../src/helpers/participantNames.ts';

test('shows the domain prefix for configured usernames on any domain', () => {
  const names = ['info', 'return'];
  assert.equal(formatParticipantAddress('return@amazon.com', names), 'return@amazon');
  assert.equal(formatParticipantAddress('INFO@kohortho.com', names), 'INFO@kohortho');
  assert.equal(formatParticipantAddress('info@another.org', names), 'info@another');
  assert.equal(formatParticipantAddress('person@amazon.com', names), 'person');
  assert.equal(formatParticipantAddress('info@company.co.uk', names), 'info@company.co');
});

test('normalizes usernames and rejects email addresses or spaces', () => {
  assert.equal(normalizeParticipantName(' Info '), 'info');
  assert.equal(normalizeParticipantName('info@example.com'), null);
  assert.equal(normalizeParticipantName('two words'), null);
  assert.equal(normalizeParticipantName(''), null);
});
