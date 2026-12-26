const assert = require('node:assert/strict');

module.exports = async function testArrangements(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const live = 'ba-bgm-variant-abd2cff12b0a5d15-original';
  const original = 'ba-bgm-077-original';
  const base = process.env.TARGET_URL || 'http://127.0.0.1:4321/';
  const url = new URL('listen-local/?view=melody#' + live, base);
  const changeMinimum = async value => {
    await page.locator('#minimum-score').click();
    await page.getByRole('option', { name: value, exact: true }).click();
  };
  // Test switching and seeking without depending on local audio in CI.
  await page.route('**/listen-local/sources.json', route => route.fulfill({
    json: { tracks: [live, original].map(id => ({
      trackId: id, selectedSource: { videoId: id, url: '/listen-local/audio/' + id, channel: 'Original audio' },
    })) },
  }));
  await page.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { writable: true, value: '' });
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { writable: true, value: 0 });
    HTMLMediaElement.prototype.play = async function () { this.dispatchEvent(new Event('play')); };
  });
  try {
    await page.goto(url.href);
    await page.locator('#map[aria-label^="Melody"]').waitFor();
    await page.locator('#inspector-toggle').click();
    const list = page.locator('#neighbors .neighbor');
    const rays = page.locator('.neighbor-ray');
    const lead = page.locator('#neighbors [title="Relative alignment score"]');
    const harmony = page.locator('#neighbors [title="Chroma alignment score"]');
    const ids = () => list.evaluateAll(nodes => nodes.map(el => el.dataset.trackId));
    const open = async (id, view = 'melody') => {
      await page.goto('about:blank');
      await page.goto(new URL('listen-local/?view=' + view + '#' + id, base).href);
      await page.locator('#map[aria-label^="Melody"]').waitFor();
      if (!await page.locator('#minimum-score').isVisible()) await page.locator('#inspector-toggle').click();
      await page.locator('#minimum-score').waitFor();
    };
    // Live and original recordings only have an arrangement match at 0.60.
    await harmony.waitFor();
    assert.deepEqual(await ids(), [original]);
    assert.match(await page.locator('#neighbors').innerText(), /Same catalog entry/);
    assert.deepEqual(await harmony.allTextContents(), ['0.759']);
    assert.equal(await lead.count(), 0);
    await rays.waitFor();
    assert.equal(await rays.getAttribute('data-target'), original);
    assert.notEqual(await rays.evaluate(el => getComputedStyle(el).strokeDasharray), 'none');
    await changeMinimum('0.80');
    await rays.waitFor({ state: 'detached' });
    assert.deepEqual(await ids(), []);
    assert.match(await page.locator('#neighbors').innerText(), /No matches at or above 0.80/);
    await changeMinimum('0.60');
    await page.locator('#neighbors').getByRole('button', { name: /Play Burning love \(77\) from/ }).click();
    await page.waitForURL(u => u.hash === '#' + original);
    assert.equal(await page.locator('audio').evaluate(el => el.currentTime), .4);
    assert.deepEqual(await ids(), [live]);
    await page.keyboard.press('n');
    await page.waitForURL(u => u.hash === '#' + live);

    await open(live, 'arrangement');
    assert.equal(new URL(page.url()).searchParams.get('view'), 'melody');
    assert.equal(new URL(page.url()).hash, '#' + live);
    assert.deepEqual(await ids(), [original]);
    await page.locator('#view').click();
    assert.equal(await page.getByRole('option', { name: 'Arrangements' }).count(), 0);
    await page.keyboard.press('Escape');

    // Constant Moderato has two dual matches, two harmony-only, and one lead-only.
    await open('ba-bgm-001-original');
    assert.deepEqual(await ids(), [
      'ba-bgm-variant-af564df03c792404-original', 'ba-bgm-variant-5ef209f811b801cf-original',
      'ba-bgm-087-original', 'ba-bgm-variant-a29b5055f2bea468-original', 'ba-bgm-153-original',
    ]);
    await page.waitForFunction(() => document.querySelectorAll('.neighbor-ray').length === 7);
    const lines = await rays.evaluateAll(nodes => nodes.map(n => [n.dataset.method, getComputedStyle(n).strokeDasharray, n.x1.baseVal.value, n.y1.baseVal.value]));
    assert.equal(lines.filter(([m,d]) => m === 'melody' && d === 'none').length, 3);
    assert.equal(lines.filter(([m,d]) => m === 'arrangement' && d !== 'none').length, 4);
    assert.notDeepEqual(lines[0].slice(2), lines[1].slice(2));
    assert.equal(await page.locator('.map-link').count(), 2);
    await changeMinimum('0.80');
    assert.deepEqual(await harmony.allTextContents(), ['0.847']);
    assert.deepEqual(await lead.allTextContents(), ['0.817']);
    assert.equal(await list.count(), 2);
    await changeMinimum('0.60');

    await open('ba-bgm-179-original');
    assert.equal(await list.count(), 2);
    assert.deepEqual(await lead.allTextContents(), ['0.913', '0.906']);
    assert.deepEqual(await harmony.allTextContents(), ['0.944', '0.943']);
    await changeMinimum('0.40');
    assert.equal(await list.count(), 8);
    assert.ok((await lead.allTextContents()).includes('0.453'));
    await page.reload();
    await page.locator('#map[aria-label^="Melody"]').waitFor();
    await page.locator('#inspector-toggle').click();
    await page.locator('#minimum-score').filter({ hasText: '0.40' }).waitFor();
    assert.equal(await list.count(), 8);
  } finally {
    await page.close();
  }
};
