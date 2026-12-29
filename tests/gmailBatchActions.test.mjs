import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/services/gMailApiBatchFetch.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function createBatchApi() {
  const module = { exports: {} };
  const requests = [];
  const fetch = async (url, options) => {
    requests.push({ url, ...options });
    const indices = [...options.body.matchAll(/Content-ID: <item-(\d+)>/g)].map(match => Number(match[1]));
    const boundary = 'reply-boundary';
    const body = indices.reverse().map(index => [
      `--${boundary}`,
      'Content-Type: application/http',
      `Content-ID: <response-item-${index}>`,
      '',
      `HTTP/1.1 ${requests.length === 1 && index === 1 ? '403 Forbidden' : '200 OK'}`,
      '',
      '{}',
      '',
    ].join('\r\n')).join('') + `--${boundary}--\r\n`;
    return { ok: true, status: 200, headers: { get: () => `multipart/mixed; boundary="${boundary}"` }, text: async () => body };
  };
  const mockRequire = name => name === './gAuthApi' ? { getAuthedUser: async () => ({ accessToken: 'test' }) } : require(name);
  vm.runInNewContext(code, { exports: module.exports, module, require: mockRequire, fetch, setTimeout, TextEncoder });
  return { api: module.exports, requests };
}

test('moves threads in batches and maps mixed results to their original IDs', async () => {
  const { api, requests } = createBatchApi();
  const ids = Array.from({ length: 51 }, (_, index) => `thread-${index}`);
  const results = [];
  await api.gmailApiMoveThreads(ids, 'source', 'target-é', chunk => results.push(...chunk));

  assert.equal(requests.length, 2);
  assert.equal((requests[0].body.match(/Content-ID: <item-/g) ?? []).length, 50);
  assert.equal((requests[1].body.match(/Content-ID: <item-/g) ?? []).length, 1);
  const payload = JSON.stringify({ removeLabelIds: ['source'], addLabelIds: ['target-é'] });
  assert.match(requests[0].body, /POST \/gmail\/v1\/users\/me\/threads\/thread-0\/modify/);
  assert.ok(requests[0].body.includes(`Content-Length: ${Buffer.byteLength(payload)}\r\n\r\n${payload}\r\n`));
  assert.equal(results.length, 51);
  assert.equal(results[1].id, 'thread-1');
  assert.equal(results[1].success, false);
  assert.equal(results.filter(result => result.success).length, 50);
});

test('trash batches retain their bodyless thread requests', async () => {
  const { api, requests } = createBatchApi();
  const results = [];
  await api.gmailApiTrashThreads(['thread/1'], chunk => results.push(...chunk));
  assert.match(requests[0].body, /POST \/gmail\/v1\/users\/me\/threads\/thread%2F1\/trash\r\nContent-Length: 0/);
  assert.equal(results[0].success, true);
});
