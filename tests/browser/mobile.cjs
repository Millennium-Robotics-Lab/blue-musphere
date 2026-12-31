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
  await testIosSafariAndPwaSupport(browser, devices);
  await testIosMediaSessionAndPassageSeek(browser, devices);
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
      } else {
        // iOS ignores HTMLMediaElement.volume even in landscape; keep the non-functional volume slider hidden.
        assert.equal(await page.locator('#volume').count(), 0, 'Volume slider must stay hidden on iOS landscape');
        // Landscape audio dock must stay a slim single horizontal row so map & inspector keep vertical room.
        assert.ok(dock.height <= 60, `Landscape dock should be slim single-row (got ${dock.height}px)`);
      }
      const sheet = await page.locator('#inspector').boundingBox();
      const legend = await page.locator('.composer-key').boundingBox();
      const zoom = await page.locator('.map-tools').boundingBox();
      assert.ok(zoom.width > zoom.height, `Map navigation toolbar must stay horizontal at ${width}x${height}`);
      if (width === 402) {
        const selected = await page.locator('.selected-label').boundingBox();
        assert.ok(selected && selected.y + selected.height <= legend.y, 'Keep Theme 374 visible above the legend');
      }
      if (width > height) {
        const headerCapsules = await page.locator('header > .hud-surface').evaluateAll(els =>
          els.map(el => el.getBoundingClientRect().toJSON()),
        );
        assert.equal(headerCapsules.length, 3, 'Landscape header should host Left, MapTools, and Right capsules');
        for (let i = 1; i < headerCapsules.length; i++) {
          assert.ok(
            headerCapsules[i - 1].right <= headerCapsules[i].left + 1,
            `Landscape header capsules overlapped at ${width}x${height}: ${JSON.stringify(headerCapsules)}`,
          );
        }
        assert.ok(sheet.y >= Math.max(...headerCapsules.map(r => r.bottom)) - 1, 'Landscape inspector must clear header');
      }
      assert.ok(sheet.y + sheet.height <= dock.y, 'Player must not cover the track panel');
      assert.ok(legend.y + legend.height <= (width > height ? dock.y : sheet.y),
        'Composer colors must remain above the player and portrait panel');
      assert.ok(zoom.y + zoom.height <= dock.y, 'Player must not cover map controls');
    }
    await page.setViewportSize({ width: 393, height: 659 });
    const toolsOpen = await page.locator('.map-tools').boundingBox();
    await page.locator('#close-details').tap();
    const toolsClosed = await page.locator('.map-tools').boundingBox();
    assert.ok(toolsClosed.width > toolsClosed.height, 'Map navigation toolbar must stay horizontal when inspector closes');
    assert.ok(
      Math.abs(toolsOpen.x - toolsClosed.x) <= 1 && Math.abs(toolsOpen.y - toolsClosed.y) <= 1 &&
      Math.abs(toolsOpen.width - toolsClosed.width) <= 1 && Math.abs(toolsOpen.height - toolsClosed.height) <= 1,
      `Map navigation toolbar must not jump or flip orientation when toggling inspector: ${JSON.stringify({ toolsOpen, toolsClosed })}`,
    );
    await page.locator('.composer-legend summary').tap();
    assert.ok(await page.locator('.composer-legend').evaluate(el => el.open));
    await page.locator('#library-toggle').tap();
    const library = await page.locator('#library-drawer').boundingBox();
    const trackList = await page.locator('#track-list').boundingBox();
    const dock = await page.locator('footer.player').boundingBox();
    assert.ok(library.y + library.height <= dock.y, 'Player must not cover the last library result');
    assert.ok(
      trackList.height / library.height >= 0.62,
      `Library search results should occupy most of the drawer height (${Math.round(trackList.height)}/${Math.round(library.height)})`,
    );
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

async function testIosSafariAndPwaSupport(browser, devices) {
  const base = process.env.TARGET_URL || 'http://127.0.0.1:4321/';
  const context = await browser.newContext({
    ...devices['iPhone 16 Pro'],
    viewport: { width: 402, height: 874 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  try {
    // Simulate iPhone Safari lacking fullscreen API and running with a controllable visualViewport.
    await page.addInitScript(() => {
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => false });
      Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: undefined });
      const listeners = { resize: new Set(), scroll: new Set() };
      const vv = {
        width: window.innerWidth,
        height: window.innerHeight,
        offsetTop: 0,
        offsetLeft: 0,
        pageTop: 0,
        pageLeft: 0,
        scale: 1,
        addEventListener(type, fn) { listeners[type]?.add(fn); },
        removeEventListener(type, fn) { listeners[type]?.delete(fn); },
      };
      Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
      window.__setVisualViewportHeight = (height) => {
        vv.width = window.innerWidth;
        vv.height = height;
        for (const fn of listeners.resize) fn(new Event('resize'));
      };
    });

    await page.goto(base);
    await page.waitForSelector('.track-label');

    // Verify apple-touch-icon, manifest, and format-detection metadata.
    const headInfo = await page.evaluate(async () => {
      const touchIcon = document.querySelector('link[rel="apple-touch-icon"]');
      const manifest = document.querySelector('link[rel="manifest"]');
      const format = document.querySelector('meta[name="format-detection"]')?.getAttribute('content');
      const iconRes = touchIcon ? await fetch(touchIcon.href) : null;
      const manifestRes = manifest ? await fetch(manifest.href) : null;
      return {
        iconSizes: touchIcon?.getAttribute('sizes'),
        iconStatus: iconRes?.status,
        iconType: iconRes?.headers.get('content-type'),
        manifestStatus: manifestRes?.status,
        format,
      };
    });
    assert.equal(headInfo.iconSizes, '180x180');
    assert.equal(headInfo.iconStatus, 200);
    assert.equal(headInfo.iconType, 'image/png');
    assert.equal(headInfo.manifestStatus, 200);
    assert.equal(headInfo.format, 'telephone=no');

    // Fullscreen menu item must be hidden on iPhone Safari where Fullscreen API is unavailable.
    await page.locator('#more-menu').tap();
    await page.locator('#about-button').waitFor();
    assert.equal(await page.locator('#fullscreen').count(), 0, 'Fullscreen option must be hidden when unsupported');
    await page.keyboard.press('Escape');
    await page.keyboard.press('f');

    // Safari gesturestart/gesturechange over #map must be prevented so pinch doesn't zoom the page.
    const gesturesPrevented = await page.evaluate(() => {
      const map = document.querySelector('#map');
      const start = new Event('gesturestart', { bubbles: true, cancelable: true });
      const change = new Event('gesturechange', { bubbles: true, cancelable: true });
      map.dispatchEvent(start);
      map.dispatchEvent(change);
      return { start: start.defaultPrevented, change: change.defaultPrevented };
    });
    assert.deepEqual(gesturesPrevented, { start: true, change: true });

    // Tapping Library on a touch device must NOT auto-focus #search (avoids popping up iOS keyboard).
    await page.locator('#library-toggle').tap();
    await page.waitForFunction(() => document.querySelector('#close-library').getBoundingClientRect().left > 0);
    const libraryCheck = await page.evaluate(() => {
      const search = document.querySelector('#search');
      const list = document.querySelector('#track-list');
      const btn = document.querySelector('#library-toggle');
      return {
        searchFocused: document.activeElement === search,
        searchFontSize: parseFloat(getComputedStyle(search).fontSize),
        searchUserSelect: getComputedStyle(search).userSelect,
        enterKeyHint: search.getAttribute('enterkeyhint'),
        autocorrect: search.getAttribute('autocorrect'),
        listOverscroll: getComputedStyle(list).overscrollBehavior,
        buttonTouchAction: getComputedStyle(btn).touchAction,
      };
    });
    assert.equal(libraryCheck.searchFocused, false, 'Touch opening Library must not auto-focus search input');
    assert.ok(libraryCheck.searchFontSize >= 16, 'Mobile search input must stay >= 16px to prevent iOS zoom');
    assert.equal(libraryCheck.searchUserSelect, 'text');
    assert.equal(libraryCheck.enterKeyHint, 'search');
    assert.equal(libraryCheck.autocorrect, 'off');
    assert.equal(libraryCheck.listOverscroll, 'contain');
    assert.equal(libraryCheck.buttonTouchAction, 'manipulation');

    // Shrinking visualViewport (iOS software keyboard) must lift #library-drawer above the keyboard.
    await page.evaluate(() => window.__setVisualViewportHeight(520));
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim() === '354px');
    const drawerWithKeyboard = await page.locator('#library-drawer').boundingBox();
    assert.ok(
      drawerWithKeyboard.y + drawerWithKeyboard.height <= 520,
      `Library drawer must stay above keyboard: ${JSON.stringify(drawerWithKeyboard)}`,
    );
    await page.evaluate(() => window.__setVisualViewportHeight(874));
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim() === '0px');

    // Pressing `/` shortcut must still open Library and focus #search (e.g. hardware keyboard on iPad).
    await page.locator('#close-library').tap();
    await page.waitForFunction(() => document.querySelector('#library-drawer').getAttribute('aria-hidden') === 'true');
    await page.keyboard.press('/');
    await page.waitForFunction(() => document.activeElement === document.querySelector('#search'));
    await page.locator('#close-library').tap();

    // Landscape safe areas must keep track labels inside left/right safe insets.
    await page.setViewportSize({ width: 852, height: 393 });
    await page.addStyleTag({ content: ':root { --safe-left: 59px; --safe-right: 59px; --safe-bottom: 21px; }' });
    await page.setViewportSize({ width: 851, height: 393 });
    await page.setViewportSize({ width: 852, height: 393 });
    const landscapeBounds = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.track-label')].map(el => el.getBoundingClientRect());
      return {
        count: labels.length,
        minLeft: Math.min(...labels.map(r => r.left)),
        maxRight: Math.max(...labels.map(r => r.right)),
      };
    });
    assert.ok(landscapeBounds.count > 0);
    assert.ok(landscapeBounds.minLeft >= 59, `Landscape labels overlapped left safe area: ${JSON.stringify(landscapeBounds)}`);
    assert.ok(landscapeBounds.maxRight <= 852 - 59, `Landscape labels overlapped right safe area: ${JSON.stringify(landscapeBounds)}`);

    // Verify standalone display-mode CSS rules exist for iOS 26 top blur clearance and 100vh bottom chin fix.
    const standaloneCss = await page.evaluate(() => {
      const rules = [...document.styleSheets].flatMap(s => {
        try { return [...s.cssRules]; } catch { return []; }
      });
      const standaloneRules = rules
        .filter(r => r.conditionText && r.conditionText.includes('display-mode: standalone'))
        .map(r => r.cssText)
        .join('\n');
      return {
        hasStandaloneRule: standaloneRules.length > 0,
        sets100vh: standaloneRules.includes('100vh'),
        clearsTopBlur: standaloneRules.includes('--hud-top'),
      };
    });
    assert.deepEqual(standaloneCss, { hasStandaloneRule: true, sets100vh: true, clearsTopBlur: true });

    // Standalone Home Screen mode must also hide the fullscreen menu item even if fullscreenEnabled is true.
    const standalonePage = await context.newPage();
    try {
      await standalonePage.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
        Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
        HTMLElement.prototype.requestFullscreen = async () => {};
      });
      await standalonePage.goto(base);
      await standalonePage.waitForSelector('.track-label');
      await standalonePage.locator('#more-menu').tap();
      await standalonePage.locator('#about-button').waitFor();
      assert.equal(await standalonePage.locator('#fullscreen').count(), 0, 'Fullscreen option must be hidden in standalone mode');
    } finally {
      await standalonePage.close();
    }

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

async function testIosMediaSessionAndPassageSeek(browser, devices) {
  const base = process.env.TARGET_URL || 'http://127.0.0.1:4321/';
  const live = 'ba-bgm-variant-abd2cff12b0a5d15-original';
  const original = 'ba-bgm-077-original';
  const context = await browser.newContext({
    ...devices['iPhone 16 Pro'],
    viewport: { width: 402, height: 812 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  try {
    await page.route('**/listen-local/sources.json', route => route.fulfill({
      json: {
        version: 1,
        tracks: [live, original].map(id => ({
          trackId: id,
          selectedSource: { videoId: id, url: '/listen-local/audio/' + id, channel: 'Original audio' },
          candidates: [],
        })),
      },
    }));
    await page.addInitScript(() => {
      // Simulate iOS Safari media element: readyState resets to 0 on src change and setting currentTime throws before metadata.
      const state = new WeakMap();
      const getState = (el) => {
        let s = state.get(el);
        if (!s) {
          s = { src: '', readyState: 0, currentTime: 0, duration: NaN, paused: true, playbackRate: 1 };
          state.set(el, s);
        }
        return s;
      };
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        configurable: true,
        get() { return getState(this).src; },
        set(v) {
          const s = getState(this);
          s.src = String(v);
          s.readyState = 0;
          s.currentTime = 0;
          s.duration = NaN;
        },
      });
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
        configurable: true,
        get() { return getState(this).readyState; },
      });
      Object.defineProperty(HTMLMediaElement.prototype, 'duration', {
        configurable: true,
        get() { return getState(this).duration; },
      });
      Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
        configurable: true,
        get() { return getState(this).paused; },
      });
      Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
        configurable: true,
        get() { return getState(this).currentTime; },
        set(v) {
          const s = getState(this);
          if (s.readyState < 1) {
            throw new DOMException('Invalid state before loadedmetadata', 'InvalidStateError');
          }
          s.currentTime = Number(v);
        },
      });
      HTMLMediaElement.prototype.play = async function () {
        const s = getState(this);
        s.paused = false;
        this.dispatchEvent(new Event('play'));
        this.dispatchEvent(new Event('playing'));
      };
      HTMLMediaElement.prototype.pause = function () {
        const s = getState(this);
        if (!s.paused) {
          s.paused = true;
          this.dispatchEvent(new Event('pause'));
        }
      };
      window.__emitAudioMetadata = (duration = 120) => {
        const el = document.querySelector('audio');
        const s = getState(el);
        s.readyState = 1;
        s.duration = duration;
        el.dispatchEvent(new Event('loadedmetadata'));
      };

      // Capture MediaSession action handlers and position state updates.
      window.__msHandlers = {};
      window.__msPositions = [];
      const ms = navigator.mediaSession;
      if (ms) {
        const origSetAction = ms.setActionHandler.bind(ms);
        ms.setActionHandler = (action, handler) => {
          window.__msHandlers[action] = handler;
          try { origSetAction(action, handler); } catch {}
        };
        const origSetPosition = ms.setPositionState ? ms.setPositionState.bind(ms) : null;
        ms.setPositionState = (pos) => {
          window.__msPositions.push(pos ? { ...pos } : null);
          try { origSetPosition?.(pos); } catch {}
        };
      }
    });

    await page.goto(new URL('listen-local/?view=melody#' + live, base).href);
    await page.locator('#map[aria-label^="Melody"]').waitFor();
    await page.locator('#inspector-toggle').tap();
    await page.getByRole('button', { name: 'Expand track details' }).tap();

    // Verify MediaSession metadata & registered handlers.
    const initialMs = await page.evaluate(() => ({
      title: navigator.mediaSession?.metadata?.title,
      artist: navigator.mediaSession?.metadata?.artist,
      artwork: navigator.mediaSession?.metadata?.artwork?.map(a => a.src) ?? [],
      actions: Object.keys(window.__msHandlers).filter(k => typeof window.__msHandlers[k] === 'function').sort(),
    }));
    assert.equal(initialMs.title, 'Burning love');
    assert.ok(initialMs.artist && initialMs.artist.length > 0);
    assert.ok(initialMs.artwork.some(src => src.endsWith('/apple-touch-icon.png')));
    assert.ok(initialMs.artwork.some(src => src.endsWith('/icon-512.png')));
    assert.deepEqual(initialMs.actions, ['nexttrack', 'pause', 'play', 'previoustrack', 'seekto']);

    // Tap Match passage jump while readyState === 0; seek must queue without throwing and apply on loadedmetadata.
    await page.locator('#neighbors').getByRole('button', { name: /Play Burning love \(77\) from/ }).tap();
    await page.waitForURL(u => u.hash === '#' + original);
    assert.equal(await page.locator('audio').evaluate(el => el.currentTime), 0, 'Before metadata, iOS audio remains at 0');
    await page.evaluate(() => window.__emitAudioMetadata(135));
    const afterMeta = await page.evaluate(() => ({
      currentTime: document.querySelector('audio').currentTime,
      playbackState: navigator.mediaSession?.playbackState,
      lastPosition: window.__msPositions.filter(Boolean).at(-1),
    }));
    assert.equal(afterMeta.currentTime, 0.4, 'Pending passage seek must apply once loadedmetadata fires');
    assert.equal(afterMeta.playbackState, 'playing');
    assert.deepEqual(afterMeta.lastPosition, { duration: 135, playbackRate: 1, position: 0.4 });

    // Lock Screen seekto, pause, play, nexttrack, previoustrack handlers must drive LocalPlayback cleanly.
    await page.evaluate(() => window.__msHandlers.seekto({ seekTime: 42.5 }));
    assert.equal(await page.locator('audio').evaluate(el => el.currentTime), 42.5);
    assert.equal((await page.evaluate(() => window.__msPositions.filter(Boolean).at(-1))).position, 42.5);

    await page.evaluate(() => window.__msHandlers.pause());
    assert.equal(await page.evaluate(() => navigator.mediaSession?.playbackState), 'paused');

    await page.evaluate(() => window.__msHandlers.play());
    assert.equal(await page.evaluate(() => navigator.mediaSession?.playbackState), 'playing');

    await page.evaluate(() => window.__msHandlers.nexttrack());
    await page.waitForURL(u => u.hash === '#' + live);
    await page.evaluate(() => window.__msHandlers.previoustrack());
    await page.waitForURL(u => u.hash === '#' + original);

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
