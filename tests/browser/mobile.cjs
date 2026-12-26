const assert = require('node:assert/strict');

async function checkTouchTargets(page, selector) {
  const targets = await page.locator(selector).evaluateAll(elements =>
    elements.map(el => {
      const { width, height, left, right } = el.getBoundingClientRect();
      return { name: el.id || el.getAttribute('aria-label'), width, height, left, right };
    }),
  );
  assert.ok(targets.length > 0);
  for (const target of targets) {
    assert.ok(target.width >= 44 && target.height >= 44, JSON.stringify(target));
    assert.ok(target.left >= 0 && target.right <= page.viewportSize().width, JSON.stringify(target));
  }
}

module.exports = async function testMobile(browser, devices) {
  await testAudioDock(browser, devices);
  const page = await browser.newPage({
    ...devices['iPhone 16'],
    reducedMotion: 'reduce',
  });
  try {
    const embeds = [];
    await page.route('https://player.bilibili.com/**', route => {
      embeds.push(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: '<html></html>' });
    });
    await page.addInitScript(() => localStorage.setItem('musphere-provider', 'bilibili'));
    await page.goto(new URL('#ba-bgm-151-original', process.env.TARGET_URL || 'http://127.0.0.1:4321/').href);
    await page.waitForSelector('.selected-label');
    await page.locator('#inspector-toggle').tap();
    await page.getByRole('button', { name: 'Expand track details' }).tap();
    await page.locator('#source-choice').tap();
    await page.getByRole('option', { name: /P160/ }).tap();
    // Issue #1: the mobile iframe can fire load with a completely blank document.
    assert.deepEqual(embeds, [], 'Mobile Bilibili must avoid the broken embedded player');
    const link = page.getByRole('link', { name: /Open on Bilibili/ });
    const destination = 'https://www.bilibili.com/video/BV1Fh411s7ps/?p=160';
    assert.equal(await link.getAttribute('href'), destination);
    await page.context().route('https://www.bilibili.com/**', route =>
      route.fulfill({ contentType: 'text/html', body: '<title>Bilibili</title>' }),
    );
    const opened = page.waitForEvent('popup');
    await link.tap();
    const popup = await opened;
    await popup.waitForURL(destination);
    await popup.close();
    assert.doesNotMatch(await page.locator('#playback-status').innerText(), /Loaded|Ready/);
    await checkTouchTargets(page, '#source-choice, #inspector a[href*="bilibili.com/video"]');
    await page.getByRole('button', { name: 'Collapse track details' }).tap();
    assert.ok(await link.isVisible());

    // Issue #3: check rendered sizes, including the narrowest supported portrait width.
    for (const [width, height] of [[393, 659], [393, 852], [402, 690], [320, 568], [852, 393]]) {
      await page.setViewportSize({ width, height });
      await page.locator(`#inspector[data-layout="${width > height ? 'landscape' : 'mobile'}"]`).waitFor();
      await checkTouchTargets(page, 'header button:visible, .map-tools button, .track-header button, #inspector [role=group] button');
      assert.ok(await link.isVisible());
    }
    await page.setViewportSize({ width: 393, height: 852 });
    await page.locator('#close-details').tap();
    await page.locator('#library-toggle').tap();
    await page.waitForFunction(() => document.querySelector('#close-library').getBoundingClientRect().left > 0);
    await checkTouchTargets(page, '#close-library, #composer, #all-tab, #saved-tab, #shuffle');
  } finally {
    await page.close();
  }
};

async function testAudioDock(browser, devices) {
  const page = await browser.newPage({
    ...devices['iPhone 16 Pro'],
    viewport: { width: 402, height: 812 },
    reducedMotion: 'reduce',
  });
  try {
    // Exercise the separate original-audio layout without requiring any local recordings.
    const id = 'ba-bgm-374-original';
    await page.route('**/listen-local/sources.json', route => route.fulfill({
      json: {
        version: 1,
        tracks: [{
          trackId: id,
          selectedSource: { videoId: id, url: '/listen-local/audio/374', channel: 'Original audio' },
          candidates: [],
        }],
      },
    }));
    await page.addInitScript(() => {
      Object.defineProperty(HTMLMediaElement.prototype, 'src', { writable: true, value: '' });
      HTMLMediaElement.prototype.play = async function () {
        this.dispatchEvent(new Event('play'));
        this.dispatchEvent(new Event('playing'));
      };
    });
    await page.goto(new URL('listen-local/#' + id, process.env.TARGET_URL || 'http://127.0.0.1:4321/').href);
    await page.addStyleTag({ content: ':root { --safe-bottom: 34px }' });
    await page.locator('#player-title').waitFor();
    await page.locator('#inspector-toggle').tap();
    await page.locator('#play').tap();
    await page.locator('#autoplay').tap();
    assert.match(await page.locator('#playback-status').innerText(), /Auto-play similar music is on/);
    assert.equal(await page.locator('#autoplay').getAttribute('aria-pressed'), 'true');

    for (const [width, height] of [[402, 812], [393, 659], [320, 568], [852, 393]]) {
      await page.setViewportSize({ width, height });
      await page.locator(`#inspector[data-layout="${width > height ? 'landscape' : 'mobile'}"]`).waitFor();
      const dock = await page.locator('footer.player').boundingBox();
      const controls = await page.locator('footer.player button:visible, #seek').evaluateAll(els =>
        els.map(el => ({ id: el.id, ...el.getBoundingClientRect().toJSON() })),
      );
      for (const control of controls) {
        assert.ok(control.left >= dock.x && control.right <= dock.x + dock.width &&
          control.top >= dock.y && control.bottom <= dock.y + dock.height,
          `${control.id} outside player at ${width}px`);
      }
      await checkTouchTargets(page, 'footer.player button:visible');
      if (width < 640) {
        const seek = await page.locator('#seek').boundingBox();
        assert.ok(seek.width >= dock.width - 100, 'Use the full second row for playback progress');
      }
      const sheet = await page.locator('#inspector').boundingBox();
      const legend = await page.locator('.composer-key').boundingBox();
      const zoom = await page.locator('.map-tools').boundingBox();
      if (width === 402) {
        const selected = await page.locator('.selected-label').boundingBox();
        assert.ok(selected && selected.y + selected.height <= legend.y, 'Keep Theme 374 visible above the legend');
      }
      assert.ok(sheet.y + sheet.height <= dock.y, 'Player must not cover the track panel');
      assert.ok(legend.y + legend.height <= (width > height ? dock.y : sheet.y),
        'Composer colors must remain above the player and portrait panel');
      assert.ok(zoom.y + zoom.height <= dock.y, 'Player must not cover map controls');
    }
    await page.setViewportSize({ width: 393, height: 659 });
    await page.locator('#close-details').tap();
    await page.locator('.composer-legend summary').tap();
    assert.ok(await page.locator('.composer-legend').evaluate(el => el.open));
    await page.locator('#library-toggle').tap();
    const library = await page.locator('#library-drawer').boundingBox();
    const dock = await page.locator('footer.player').boundingBox();
    assert.ok(library.y + library.height <= dock.y, 'Player must not cover the last library result');
  } finally {
    await page.close();
  }
}
