import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBilibiliEmbedUrl, BilibiliPlayback } from '../public/bilibili-player.js';

test('buildBilibiliEmbedUrl formats bvid, cid, page, danmaku, and autoplay cleanly', () => {
  const url = buildBilibiliEmbedUrl({ bvid: 'BV1RT4y1Y71F', cid: 759605143, page: 1 });
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://player.bilibili.com/player.html');
  assert.equal(parsed.searchParams.get('bvid'), 'BV1RT4y1Y71F');
  assert.equal(parsed.searchParams.get('cid'), '759605143');
  assert.equal(parsed.searchParams.get('p'), '1');
  assert.equal(parsed.searchParams.get('danmaku'), '0');
  assert.equal(parsed.searchParams.get('autoplay'), '0');
  assert.equal(parsed.searchParams.get('muted'), '0');

  const multi = buildBilibiliEmbedUrl({ bvid: 'BV1Fh411s7ps', cid: 847686412, page: 2 }, { autoplay: true, danmaku: true });
  const parsedMulti = new URL(multi);
  assert.equal(parsedMulti.searchParams.get('p'), '2');
  assert.equal(parsedMulti.searchParams.get('autoplay'), '1');
  assert.equal(parsedMulti.searchParams.get('danmaku'), '1');

  assert.throws(() => buildBilibiliEmbedUrl({ bvid: 'not-a-bvid' }), /Invalid Bilibili video ID/);
});

function domFixture(t) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const slot = {
    children: [],
    replaceChildren(...nodes) {
      this.children = nodes;
    },
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'bilibili-slot' ? slot : null;
    },
    createElement(tag) {
      const attrs = {};
      return {
        tagName: tag.toUpperCase(),
        dataset: {},
        attrs,
        setAttribute(k, v) {
          attrs[k] = v;
        },
      };
    },
  };
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else delete globalThis.document;
  });
  return slot;
}

test('BilibiliPlayback mounts iframe with no-referrer and reports ready on load', (t) => {
  const slot = domFixture(t);
  const messages = [];
  const playback = new BilibiliPlayback('bilibili-slot', (m) => messages.push(m));
  playback.load({ videoId: 'BV1RT4y1Y71F', bvid: 'BV1RT4y1Y71F', cid: 759605143, page: 1 }, true);
  assert.equal(slot.children.length, 1);
  const iframe = slot.children[0];
  assert.equal(iframe.id, 'bilibili-player');
  assert.equal(iframe.attrs.referrerpolicy, 'no-referrer');
  assert.match(iframe.src, /bvid=BV1RT4y1Y71F/);
  assert.match(iframe.src, /cid=759605143/);
  assert.match(iframe.src, /autoplay=1/);
  assert.match(iframe.src, /muted=0/);
  assert.equal(playback.ready, false);

  iframe.onload();
  assert.equal(playback.ready, true);
  assert.match(messages.at(-1), /Loaded in Bilibili player/);

  playback.unload();
  assert.equal(slot.children.length, 0);
  assert.equal(playback.loaded, false);
  playback.destroy();
});

test('stale Bilibili iframe callbacks cannot mutate newer loads or unloaded state', (t) => {
  const slot = domFixture(t);
  const messages = [];
  const playback = new BilibiliPlayback('bilibili-slot', (m) => messages.push(m));
  playback.load({ videoId: 'BV1RT4y1Y71F', bvid: 'BV1RT4y1Y71F', cid: 759605143, page: 1 });
  const firstIframe = slot.children[0];

  playback.unload();
  const count = messages.length;
  firstIframe.onload();
  firstIframe.onerror();
  assert.equal(playback.ready, false);
  assert.equal(playback.failed, false);
  assert.equal(messages.length, count);
  playback.destroy();
});

test('slow Bilibili iframe load warns at 8s and times out at 20s, and retry reloads cleanly', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slot = domFixture(t);
  const messages = [];
  const playback = new BilibiliPlayback('bilibili-slot', (m) => messages.push(m));
  playback.load({ videoId: 'BV1RT4y1Y71F', bvid: 'BV1RT4y1Y71F', cid: 759605143, page: 1 });

  t.mock.timers.tick(8000);
  assert.equal(playback.failed, false);
  assert.match(messages.at(-1), /Still connecting/);

  t.mock.timers.tick(12000);
  assert.equal(playback.failed, true);
  assert.match(messages.at(-1), /not responded/);

  playback.retry();
  assert.equal(playback.failed, false);
  slot.children[0].onload();
  assert.equal(playback.ready, true);
  playback.destroy();
});
