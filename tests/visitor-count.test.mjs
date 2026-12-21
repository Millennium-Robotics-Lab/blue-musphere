import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const script = readFileSync(new URL('../scripts/visitor-count.js', import.meta.url), 'utf8');
const pages = 'https://millennium-robotics-lab.github.io';
const tunnel = 'https://example-123.trycloudflare.com';

async function load({ audio = false, origin = pages, navigator = {}, endpoint = tunnel } = {}) {
  const requests = [];
  const window = {};
  window.top = window;
  await vm.runInNewContext(script, {
    window, location: { origin }, navigator, AbortSignal,
    document: { getElementById: id => audio && id === 'local-audio-sources' },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (!endpoint) throw new Error('offline');
      return { ok: true, text: async () => endpoint };
    },
  });
  return requests;
}

test('only count the two fixed Pages paths, without credentials or referrer', async () => {
  for (const audio of [true, false]) {
    const requests = await load({ audio });
    assert.equal(requests.length, 2);
    assert.equal(requests[1].url, tunnel + '/count?p=/blue-musphere/' + (audio ? 'listen-local/' : ''));
    for (const { options } of requests) {
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.redirect, 'error');
    }
  }
});

test('skip local builds and privacy opt-outs, tolerate missing or invalid tunnels', async () => {
  assert.equal((await load({ origin: 'http://localhost:4321' })).length, 0);
  assert.equal((await load({ navigator: { doNotTrack: '1' } })).length, 0);
  assert.equal((await load({ navigator: { globalPrivacyControl: true } })).length, 0);
  for (const endpoint of [null, tunnel + '.invalid', tunnel + '/other', 'http://example.trycloudflare.com']) {
    assert.equal((await load({ endpoint })).length, 1);
  }
});
