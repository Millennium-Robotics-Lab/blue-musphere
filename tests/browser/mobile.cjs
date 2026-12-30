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
  await testHomeScreenThemeAndTouchDrag(browser, devices);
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

async function testHomeScreenThemeAndTouchDrag(browser, devices) {
  const context = await browser.newContext({
    ...devices['iPhone 16 Pro'],
    viewport: { width: 402, height: 874 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    await page.goto(process.env.TARGET_URL || 'http://127.0.0.1:4321/');
    await page.waitForSelector('.track-label');

    // Issue #6: iOS Home Screen web apps need translucent full-bleed status bar + dynamic theme chrome.
    const meta = await page.evaluate(() => ({
      capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content'),
      statusBar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content'),
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      htmlBg: getComputedStyle(document.documentElement).backgroundColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      dark: document.documentElement.classList.contains('dark'),
    }));
    assert.equal(meta.capable, 'yes');
    assert.equal(meta.statusBar, 'black-translucent');
    assert.equal(meta.dark, true);
    assert.equal(meta.themeColor, '#071630');
    assert.equal(meta.htmlBg, 'rgb(7, 22, 48)');
    assert.equal(meta.bodyBg, 'rgb(7, 22, 48)');

    // Toggling theme must replace the theme-color meta node and update root/body backgrounds.
    await page.evaluate(() => { window._initialThemeMeta = document.querySelector('meta[name="theme-color"]'); });
    await page.locator('#theme-toggle').tap();
    await page.waitForFunction(() => getComputedStyle(document.documentElement).backgroundColor === 'rgb(49, 100, 164)');
    const lightState = await page.evaluate(() => {
      const currentMeta = document.querySelector('meta[name="theme-color"]');
      return {
        replaced: currentMeta !== window._initialThemeMeta,
        themeColor: currentMeta?.getAttribute('content'),
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    assert.equal(lightState.replaced, true, 'Switching to light mode must replace theme-color meta for WebKit');
    assert.equal(lightState.themeColor, '#3164a4');
    assert.equal(lightState.htmlBg, 'rgb(49, 100, 164)');
    assert.equal(lightState.bodyBg, 'rgb(49, 100, 164)');

    await page.evaluate(() => { window._lightThemeMeta = document.querySelector('meta[name="theme-color"]'); });
    await page.locator('#theme-toggle').tap();
    await page.waitForFunction(() => getComputedStyle(document.documentElement).backgroundColor === 'rgb(7, 22, 48)');
    const darkAgain = await page.evaluate(() => {
      const currentMeta = document.querySelector('meta[name="theme-color"]');
      return {
        replaced: currentMeta !== window._lightThemeMeta,
        themeColor: currentMeta?.getAttribute('content'),
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    assert.equal(darkAgain.replaced, true, 'Switching back to dark mode must replace theme-color meta for WebKit');
    assert.equal(darkAgain.themeColor, '#071630');
    assert.equal(darkAgain.htmlBg, 'rgb(7, 22, 48)');
    assert.equal(darkAgain.bodyBg, 'rgb(7, 22, 48)');

    // Simulate iPhone standalone safe-area-inset-top; canvas must stay full-bleed while labels stay below header.
    await page.addStyleTag({ content: ':root { --safe-top: 62px; --safe-bottom: 34px; }' });
    await page.setViewportSize({ width: 402, height: 873 });
    await page.setViewportSize({ width: 402, height: 874 });
    const safeLayout = await page.evaluate(() => {
      const wrap = document.querySelector('#map-wrap').getBoundingClientRect();
      const header = document.querySelector('header').getBoundingClientRect();
      const minLabelTop = Math.min(...[...document.querySelectorAll('.track-label')].map(el => el.getBoundingClientRect().top));
      return { wrapTop: wrap.top, headerBottom: header.bottom, minLabelTop };
    });
    assert.equal(safeLayout.wrapTop, 0, 'Map surface must extend behind the translucent status bar');
    assert.ok(safeLayout.headerBottom > 100, 'Header must respect safe-area-inset-top');
    assert.ok(safeLayout.minLabelTop >= safeLayout.headerBottom, 'Track labels must stay clear of the top HUD');

    // Issue #7: Touch-dragging starting on a star label or star marker must pan continuously without selecting.
    await page.locator('#zoom-in').tap();
    await page.locator('#zoom-in').tap();
    const getCamera = () => page.evaluate(() => JSON.parse(document.querySelector('#map').dataset.camera).transform);
    const touchDrag = async (startX, startY, dx, dy, id) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y: startY, id }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: startX + (dx * i) / 10, y: startY + (dy * i) / 10, id }],
        });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(30);
    };

    const label = page.locator('.track-label:not(.selected-label)').first();
    const labelId = await label.getAttribute('data-track-id');
    const labelBox = await label.boundingBox();
    const camBeforeLabel = await getCamera();
    await touchDrag(labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2, 70, 50, 1);
    const camAfterLabel = await getCamera();
    assert.ok(
      Math.hypot(camAfterLabel.x - camBeforeLabel.x, camAfterLabel.y - camBeforeLabel.y) > 45,
      `Touch-drag starting on star label stalled: ${JSON.stringify({ camBeforeLabel, camAfterLabel })}`,
    );
    assert.equal(await page.locator('#inspector').getAttribute('aria-hidden'), 'true', 'Dragging a label must not open track details');

    // Touch-drag starting on a star hit-target must also pan smoothly.
    const starBox = await page.locator(`.single-point[data-track-id="${labelId}"]`).boundingBox();
    const camBeforeStar = await getCamera();
    await touchDrag(starBox.x + starBox.width / 2, starBox.y + starBox.height / 2, -60, -45, 2);
    const camAfterStar = await getCamera();
    assert.ok(
      Math.hypot(camAfterStar.x - camBeforeStar.x, camAfterStar.y - camBeforeStar.y) > 40,
      `Touch-drag starting on star marker stalled: ${JSON.stringify({ camBeforeStar, camAfterStar })}`,
    );

    // Tapping a star label must still select that track.
    const tapTarget = page.locator('.track-label:not(.selected-label)').first();
    const tapTrackId = await tapTarget.getAttribute('data-track-id');
    await tapTarget.tap();
    await page.locator(`.selected-label[data-track-id="${tapTrackId}"]`).waitFor();
  } finally {
    await context.close();
  }
}
