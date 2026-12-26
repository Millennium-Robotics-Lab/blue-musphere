const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');

let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(
    process.env.PLAYWRIGHT_PACKAGE || path.join(os.homedir(), '.agents/skills/playwright-skill/node_modules/playwright'),
  );
}

const { chromium } = playwright;

async function selectRadixOption(page, triggerSelector, optionText) {
  await page.locator(triggerSelector).click();
  await page.getByRole('option', { name: optionText }).click();
}

(async () => {
  const browser = await chromium.launch({
    headless: process.env.HEADED !== '1',
    executablePath: process.env.BROWSER_EXECUTABLE || '/usr/bin/google-chrome',
  });
  try {
    await require('./mobile.cjs')(browser, playwright.devices);
    const retry = await browser.newPage();
    const melodyURL = new URL('?view=melody#ba-bgm-034-original', process.env.TARGET_URL || 'http://127.0.0.1:4321/');
    await retry.route('**/melody-layout.json', route => route.fulfill({ status: 503 }), { times: 1 });
    await retry.goto(melodyURL.href);
    await retry.getByText(/Melody data unavailable/).waitFor();
    assert.equal(new URL(retry.url()).searchParams.has('view'), false);
    await retry.locator('#map[aria-label^="Music"]').waitFor();
    await selectRadixOption(retry, '#view', 'Melody similarity');
    await retry.locator('#map[aria-label^="Melody"]').waitFor();
    assert.equal(new URL(retry.url()).hash, melodyURL.hash);
    await retry.reload();
    await retry.locator('#map[aria-label^="Melody"]').waitFor();
    await retry.close();
    await require('./arrangements.cjs')(browser);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      ...(process.env.RECORD_DIR
        ? { recordVideo: { dir: process.env.RECORD_DIR, size: { width: 1440, height: 1000 } } }
        : {}),
    });
    // Issue #2: zoom around each end of Aoharu Band Arrange → RE Aoharu.
    const mapPage = await context.newPage();
    await mapPage.emulateMedia({ reducedMotion: 'reduce' });
    await mapPage.goto(new URL('#ba-bgm-152-original', process.env.TARGET_URL || 'http://127.0.0.1:4321/').href);
    await mapPage.waitForSelector('.selected-label');
    for (const [focus, other] of [['152', '059'], ['059', '152']]) {
      await mapPage.locator('#fit').click();
      const marker = (id) => mapPage.locator(`.single-point[data-track-id="ba-bgm-${id}-original"]`);
      const box = await marker(focus).boundingBox();
      await mapPage.locator('#map').dispatchEvent('wheel', {
        clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, deltaY: -1400,
      });
      assert.equal(await marker(other).count(), 0, 'The opposite endpoint must be offscreen');
      const visible = await marker(focus).boundingBox();
      const end = focus === '152' ? 1 : 2;
      const attached = await mapPage.locator('.neighbor-ray').evaluateAll((lines, { visible, end }) =>
        lines.some(line => Math.hypot(
          line.getAttribute('x' + end) - visible.x - visible.width / 2,
          line.getAttribute('y' + end) - visible.y - visible.height / 2,
        ) < 1), { visible, end });
      assert.ok(attached, 'Connection must reach its visible endpoint');
      assert.equal(await mapPage.locator('.neighbor-ray').count(), 4, 'Zoom must preserve all four relations');
    }
    // Theme 292 must stay attached to Theme 377 below the label area, beside the player.
    await mapPage.evaluate(() => { location.hash = 'ba-bgm-377-original'; });
    await mapPage.reload();
    await mapPage.waitForSelector('.selected-label[data-track-id="ba-bgm-377-original"]');
    const theme292 = mapPage.locator('.single-point[data-track-id="ba-bgm-292-original"]');
    for (let theme = 0; theme < 2; theme++) {
      await mapPage.locator('#fit').click();
      const start = await theme292.boundingBox();
      // For a 4x zoom, solve end = 4 * start - 3 * pointer.
      await mapPage.locator('#map').dispatchEvent('wheel', {
        clientX: (4 * (start.x + start.width / 2) - 180) / 3,
        clientY: (4 * (start.y + start.height / 2) - 960) / 3,
        deltaY: -Math.log(4) / 0.0015,
      });
      const ray = mapPage.locator('.neighbor-ray').first();
      const x = Number(await ray.getAttribute('x2'));
      const y = Number(await ray.getAttribute('y2'));
      assert.ok(y > 928 && y < 1000, 'Endpoint must be in the bottom 72 pixels');
      assert.equal(await theme292.count(), 1, 'Theme 292 must remain visible beside the player');
      const marker = await theme292.boundingBox();
      assert.ok(Math.hypot(marker.x + marker.width / 2 - x, marker.y + marker.height / 2 - y) < 1);
      assert.ok(await mapPage.locator('.neighbor-ring').evaluateAll((rings, { x, y }) =>
        rings.some(ring => {
          const rect = ring.getBoundingClientRect();
          return Math.hypot(rect.x + rect.width / 2 - x, rect.y + rect.height / 2 - y) < 1;
        }), { x, y }), 'The neighbor ring must follow the marker');
      await mapPage.locator('#theme-toggle').click();
    }
    await mapPage.close();

    const page = await context.newPage();
    const errors = [];

    let apiRequests = 0;
    await page.route('https://www.youtube.com/iframe_api', (route) => {
      if (++apiRequests === 1) return route.abort('connectionreset');
      return route.fulfill({
        contentType: 'text/javascript',
        body: `
          window.YT={Player:class{
            constructor(id,options){this.options=options;this.time=0;this.state=5;this.iframe=document.createElement('iframe');this.iframe.id=id;this.iframe.src='about:blank';document.getElementById(id).replaceWith(this.iframe);window.testPlayer=this;setTimeout(()=>options.events.onReady({target:this}),10);}
            getIframe(){return this.iframe}setVolume(v){this.volume=v}getDuration(){return 140}getCurrentTime(){return this.time}seekTo(t){this.time=t}
            cueVideoById(id){this.iframe.dataset.videoId=id;this.time=0;this.change(5)}loadVideoById(id){this.cueVideoById(id);this.playVideo()}
            playVideo(){this.time=.5;this.change(1)}pauseVideo(){this.change(2)}stopVideo(){this.change(0)}clearVideo(){delete this.iframe.dataset.videoId}destroy(){this.iframe.remove()}
            change(state){this.state=state;this.options.events.onStateChange({data:state})}
          }};window.onYouTubeIframeAPIReady();
        `,
      });
    });

    await page.route('https://player.bilibili.com/**', (route) => {
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><body style="margin:0;background:#111;color:#fff">Bilibili mock player</body></html>',
      });
    });

    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(process.env.TARGET_URL || 'http://127.0.0.1:4321/');
    await page.waitForSelector('.data-bin');
    assert.equal(await page.locator('#view').textContent(), 'Music similarity');
    const { isCanonicalRecording } = await import('../../public/recording-aliases.js');
    const library = await page.evaluate(() => fetch('/library.json').then(r => r.json()));
    const expectedCount = library.tracks.filter(t => isCanonicalRecording(t.id)).length;
    await page.locator('#fit').click();
    assert.equal(await page.locator('.single-point').count(), expectedCount, 'The sky opens with individual songs');
    assert.equal(await page.locator('#grouping-toggle').count(), 0, 'Hexagon grouping control must be removed');
    assert.equal(await page.locator('.bin-cell').count(), 0);
    const cameraScale = () => page.locator('#map').evaluate(el => JSON.parse(el.dataset.camera).transform.k);
    const initialScale = await cameraScale();
    await page.keyboard.press('=');
    assert.ok(await cameraScale() > initialScale);
    await page.keyboard.press('-');
    assert.ok(Math.abs(await cameraScale() - initialScale) < 0.001);
    await page.keyboard.press('c');
    assert.ok(await cameraScale() > initialScale);
    await page.keyboard.press('0');
    assert.equal(await cameraScale(), initialScale);
    const composerColors = new Map();
    for (const point of await page.locator('.single-point').evaluateAll(points => points.map(p => ({ id: p.dataset.trackId, color: getComputedStyle(p).fill })))) {
      const composer = library.tracks.find(t => t.id === point.id).composer;
      if (composerColors.has(composer)) assert.equal(point.color, composerColors.get(composer));
      composerColors.set(composer, point.color);
    }
    assert.equal(new Set(composerColors.values()).size, composerColors.size, 'Each composer has a distinct color');
    const selectedStar = page.locator('.single-point[data-track-id="ba-bgm-001-original"]');
    const starBefore = await selectedStar.boundingBox();
    const ringBefore = await page.locator('.selected-ring').boundingBox();
    await page.locator('#zoom-in').click();
    const starAfter = await selectedStar.boundingBox();
    const ringAfter = await page.locator('.selected-ring').boundingBox();
    assert.ok(Math.abs(starAfter.width / starBefore.width - Math.pow(1.5, 0.35)) < 0.01, 'Stars must grow gently with zoom');
    assert.ok(Math.abs(ringAfter.width / ringBefore.width - starAfter.width / starBefore.width) < 0.01, 'Selection rings must grow with stars');
    await page.locator('#zoom-out').click();
    const starRestored = await selectedStar.boundingBox();
    assert.ok(Math.abs(starRestored.width - starBefore.width) < 0.01, 'Zooming out must restore star size');
    assert.equal(await page.getByText('A sky full of music.', { exact: true }).count(), 0);
    assert.equal(await selectedStar.evaluate(el => el.tagName.toLowerCase()), 'path', 'Stars must have pointed silhouettes');
    for (let step = 0; step < 5; step++) await page.locator('#zoom-in').click();
    const visibleStars = await page.locator('.single-point').count();
    assert.ok(visibleStars > 10, 'The zoomed view must contain a meaningful sample of songs');
    assert.ok(await page.locator('.track-label').count() >= visibleStars * 0.7, 'Most songs in a zoomed view must retain labels');
    assert.ok((await page.locator('.single-point').first().boundingBox()).width < 40, 'Zoomed stars must remain compact');
    await page.locator('#fit').click();
    const fitZoom = JSON.parse(await page.locator('#map').getAttribute('data-camera')).transform.k;
    for (let step = 0; step < 12; step++) await page.locator('#zoom-out').click();
    const minZoomActual = JSON.parse(await page.locator('#map').getAttribute('data-camera')).transform.k;
    assert.ok(minZoomActual >= fitZoom * 0.6, `Min zoom collapsed too far (${minZoomActual} vs fit ${fitZoom})`);
    for (let step = 0; step < 20; step++) await page.locator('#zoom-in').click();
    const maxZoomActual = JSON.parse(await page.locator('#map').getAttribute('data-camera')).transform.k;
    assert.ok(maxZoomActual <= 24, `Max zoom expanded too far (${maxZoomActual})`);
    assert.ok((await page.locator('.single-point').first().boundingBox()).width < 40, 'Max-zoomed stars must remain compact');
    await page.locator('#fit').click();
    assert.equal(await page.locator('.single-point').count(), expectedCount);
    assert.equal(await page.locator('.bin-cell').count(), 0);

    await page.screenshot({ path: '/tmp/blue-musphere-music.png' });

    // Verify canvas-first layout & hidden-by-default overlays
    const canvasCoverage = await page.evaluate(() => {
      const rect = document.querySelector('#map').getBoundingClientRect();
      return {
        widthRatio: rect.width / window.innerWidth,
        heightRatio: rect.height / window.innerHeight,
        libraryHidden: document.querySelector('#library-drawer').getAttribute('aria-hidden') === 'true',
        inspectorHidden: document.querySelector('#inspector').getAttribute('aria-hidden') === 'true',
      };
    });
    assert.ok(canvasCoverage.widthRatio >= 0.99 && canvasCoverage.heightRatio >= 0.99, 'Canvas must span viewport');
    assert.equal(canvasCoverage.libraryHidden, true, 'Library drawer must be hidden by default');
    assert.equal(canvasCoverage.inspectorHidden, true, 'Inspector panel must be hidden by default');

    // Verify Dark Mode toggle & persistence
    const initialDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    await page.locator('#theme-toggle').click();
    const toggledDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    assert.equal(toggledDark, !initialDark, 'Theme toggle must switch light/dark class');
    assert.equal(
      await page.evaluate(() => localStorage.getItem('musphere-theme')),
      toggledDark ? 'dark' : 'light',
    );

    await page.waitForSelector(toggledDark ? '.sky-backdrop' : '.node-rim');
    assert.equal(await page.locator('.sky-backdrop').count(), toggledDark ? 1 : 0);
    assert.equal(await page.locator('.node-rim').count(), toggledDark ? 0 : expectedCount);

    // Zoom in so strict pan bounds still have ample travel for the 40-frame pan test
    await page.locator('#zoom-in').click();
    await page.locator('#zoom-in').click();

    // 40-frame pan + small wheel reversal + finer zoom test
    const result = await page.evaluate(async () => {
      const svg = document.querySelector('#map');
      const svgRect = svg.getBoundingClientRect();
      const camera = () => JSON.parse(svg.dataset.camera);
      const read = () => {
        const c = camera();
        const rect = svg.getBoundingClientRect();
        return {
          camera: c,
          bins: new Map(
            [...document.querySelectorAll('.data-bin')].map((n) => {
              const r = n.getBoundingClientRect();
              return [
                n.dataset.memberIds.split('|').sort().join('|'),
                { node: n, x: r.x - rect.x + r.width / 2, y: r.y - rect.y + r.height / 2 },
              ];
            }),
          ),
          labels: new Map(
            [...document.querySelectorAll('.track-label')].map((n) => [
              n.dataset.trackId,
              { node: n, x: Number(n.getAttribute('x')), y: Number(n.getAttribute('y')) },
            ]),
          ),
        };
      };
      const check = (condition, message) => {
        if (!condition) throw new Error(message);
      };
      const delay = (ms) => new Promise((r) => setTimeout(r, ms));
      const start = read();
      let frames = 0;
      let cellsChecked = 0;
      let labelsChecked = 0;
      const x = svgRect.x + svgRect.width * 0.45;
      const y = svgRect.y + svgRect.height * 0.75;
      const emit = (type, cx, cy, buttons) => {
        const e = new PointerEvent(type, {
          bubbles: true,
          pointerId: 71,
          pointerType: 'mouse',
          isPrimary: true,
          clientX: cx,
          clientY: cy,
          button: 0,
          buttons,
        });
        (type === 'pointerdown' ? svg : window).dispatchEvent(e);
      };

      const paths = [
        [10, 6],
        [-120, 60],
        [160, -85],
        [-80, -60],
        [0, 0],
      ];
      let from = [0, 0];
      for (const target of paths) {
        emit('pointerdown', x + from[0], y + from[1], 1);
        for (let step = 1; step <= 8; step++) {
          const dx = from[0] + ((target[0] - from[0]) * step) / 8;
          const dy = from[1] + ((target[1] - from[1]) * step) / 8;
          emit('pointermove', x + dx, y + dy, 1);
          const now = read();
          frames++;
          const active = Math.hypot(dx - from[0], dy - from[1]) > 4;
          const expectedX = active ? dx : from[0];
          const expectedY = active ? dy : from[1];
          check(
            Math.abs(now.camera.transform.x - start.camera.transform.x - expectedX) < 0.2 &&
              Math.abs(now.camera.transform.y - start.camera.transform.y - expectedY) < 0.2,
            'Pointer motion did not produce the expected camera motion',
          );
          for (const [key, b] of start.bins) {
            if (
              b.x < 120 ||
              b.x > svgRect.width - 120 ||
              b.y < 140 ||
              b.y > svgRect.height - 140 ||
              b.x + expectedX < 80 ||
              b.x + expectedX > svgRect.width - 60 ||
              b.y + expectedY < 100 ||
              b.y + expectedY > svgRect.height - 100
            ) {
              continue;
            }
            const later = now.bins.get(key);
            check(later, `Cell membership changed during pan: ${key}`);
            check(later.node === b.node, 'An interior cell DOM node was replaced');
            check(
              Math.abs(later.x - b.x - expectedX) < 0.2 && Math.abs(later.y - b.y - expectedY) < 0.2,
              'Cell did not move with the camera',
            );
            cellsChecked++;
          }
          for (const [id, label] of start.labels) {
            const later = now.labels.get(id);
            if (!later) continue;
            check(later.node === label.node, 'A visible title DOM node was replaced');
            check(
              Math.abs(later.x - label.x - expectedX) < 0.2 && Math.abs(later.y - label.y - expectedY) < 0.2,
              'A title jumped relative to its recording',
            );
            labelsChecked++;
          }
          await delay(25);
        }
        emit('pointerup', x + target[0], y + target[1], 0);
        from = target;
      }

      const layer = svg.querySelector('.ambient-labels');
      const opacity = () => Number(getComputedStyle(layer).opacity);
      check(opacity() === 1, 'Panning must leave labels visible');
      const beforeZoom = read();
      for (const delta of [-8, -8, 8, 8]) {
        svg.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX: svgRect.x + svgRect.width / 2,
            clientY: svgRect.y + svgRect.height / 2,
            deltaY: delta,
          }),
        );
        const now = read();
        check(now.camera.level === beforeZoom.camera.level, 'Tiny wheel reversal changed resolution');
        for (const [key, bin] of beforeZoom.bins) {
          if (bin.x < 120 || bin.x > svgRect.width - 120 || bin.y < 140 || bin.y > svgRect.height - 140) continue;
          check(now.bins.get(key)?.node === bin.node, 'Small zoom regrouped or recreated an interior cell');
        }
        await delay(60);
        check(opacity() === 1, 'Slow wheel input must leave labels visible');
      }

      const oldLevel = camera().level;
      const initialScale = camera().transform.k;
      svg.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: svgRect.x + svgRect.width / 2,
          clientY: svgRect.y + svgRect.height / 2,
          deltaY: -600,
        }),
      );
      check(camera().transform.k === initialScale, 'Wheel input must animate instead of jumping immediately');
      const scales = [];
      let hidden = false;
      const started = performance.now();
      while (performance.now() - started < 450) {
        await new Promise(requestAnimationFrame);
        scales.push(camera().transform.k);
        if (opacity() === 0) hidden = true;
      }
      check(hidden, 'Fast zoom must hide ordinary labels');
      const finalScale = scales.at(-1);
      check(finalScale > initialScale, 'Wheel zoom failed to advance');
      check(scales.some(k => k > initialScale && k < finalScale), 'Wheel zoom must show intermediate scales');
      check(scales.every((k, i) => i === 0 || k >= scales[i - 1]), 'Zoom-in must not overshoot or reverse');
      check(camera().level > oldLevel, 'Meaningful zoom failed to reveal a finer bin resolution');

      // Two notches before the next frame must accumulate into one target.
      for (let i = 0; i < 2; i++) {
        svg.dispatchEvent(new WheelEvent('wheel', {
          bubbles: true, cancelable: true,
          clientX: svgRect.x + svgRect.width / 2,
          clientY: svgRect.y + svgRect.height / 2,
          deltaY: 100,
        }));
      }
      await delay(800);
      check(opacity() === 1 && layer.childElementCount > 0, 'Labels must return after zoom settles');
      check(Math.abs(camera().transform.k / finalScale - Math.exp(-0.3)) < 0.001,
        'Zoom-out must accumulate wheel notches and settle at the requested scale');

      return {
        panFrames: frames,
        stableCellChecks: cellsChecked,
        stableLabelChecks: labelsChecked,
        smallZoomReversals: 4,
        finerZoomLevel: camera().level,
      };
    });

    await page.locator('#fit').click();
    const total = await page
      .locator('.data-bin')
      .evaluateAll((nodes) => nodes.reduce((sum, n) => sum + Number(n.dataset.count), 0));
    assert.equal(total, expectedCount, 'Fit must retain every referenced recording');

    // Click an individual star directly -> plays -> auto-opens inspector + transport
    const star = page.locator('.data-bin:not(:has(.single-point[data-track-id="ba-bgm-001-original"]))').first();
    const memberId = await star.getAttribute('data-member-ids');
    await star.click({ force: true });
    await page.waitForFunction(() => window.testPlayer?.state === 1);
    assert.equal(await page.locator('#inspector').getAttribute('aria-hidden'), 'false');

    const inventory = await (await page.request.get(new URL('/youtube-sources.json', page.url()).href)).json();
    const matched = inventory.tracks.find((t) => t.trackId === memberId);
    const musicLayout = await (await page.request.get(new URL('/music-layout.json', page.url()).href)).json();
    const musicRecord = musicLayout.tracks.find(t => t.trackId === memberId);
    assert.deepEqual(await page.locator('#neighbors .neighbor').evaluateAll(nodes => nodes.map(n => n.dataset.trackId)),
      musicRecord.neighbors.filter(n => n.score >= .6).slice(0, 4).map(n => n.trackId), 'Listening panel must use MusicCoCa neighbors');
    assert.equal(await page.locator('#youtube-player').getAttribute('data-video-id'), matched.selectedSource.videoId);

    // Space toggles playback on map
    await page.locator('#map').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.testPlayer?.state === 2);

    // Clicking a track label selects and plays
    const title = page.locator('.track-label:not(.selected-label)').first();
    const titleId = await title.getAttribute('data-track-id');
    await title.click();
    await page.waitForFunction(() => window.testPlayer?.state === 1);
    assert.equal(
      await page.locator('#youtube-player').getAttribute('data-video-id'),
      inventory.tracks.find((t) => t.trackId === titleId).selectedSource.videoId,
    );

    // Verify persistent player element & transport controls
    const player = await page.locator('#youtube-player').elementHandle();
    assert.equal(await page.locator('#detail-play').count(), 0, 'The panel must not duplicate the Play button');
    assert.equal(await page.locator('footer.player #play').count(), 1);
    await page.locator('#play').click();
    assert.equal(await page.evaluate(() => window.testPlayer.state), 2);
    await page.locator('#play').click();
    assert.equal(await page.evaluate(() => window.testPlayer.state), 1);

    await page.keyboard.press('k');
    assert.equal(await page.evaluate(() => window.testPlayer.state), 2);
    await page.keyboard.press('k');
    assert.equal(await page.evaluate(() => window.testPlayer.state), 1);
    await page.keyboard.press('l');
    assert.equal(await page.locator('#loop').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('a');
    assert.equal(await page.locator('#autoplay').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#loop').getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('a');
    await page.keyboard.press('n');
    assert.notEqual(await page.evaluate(() => location.hash), '#' + titleId);
    await page.keyboard.press('p');
    assert.equal(await page.evaluate(() => location.hash), '#' + titleId);

    // Seek via Radix slider
    const seekBox = await page.locator('#seek').boundingBox();
    await page.mouse.click(seekBox.x + seekBox.width * 0.5, seekBox.y + seekBox.height / 2);
    assert.ok(Math.abs((await page.evaluate(() => window.testPlayer.time)) - 70) < 6);

    // Volume via Radix slider
    const volBox = await page.locator('#volume').boundingBox();
    await page.mouse.click(volBox.x + volBox.width * 0.4, volBox.y + volBox.height / 2);
    assert.ok(Math.abs((await page.evaluate(() => window.testPlayer.volume)) - 40) < 10);

    // Auto-play waits for the full track, then follows playable music neighbors.
    await page.clock.install();
    assert.equal(await page.locator('#autoplay').getAttribute('aria-pressed'), 'false');
    await page.locator('#autoplay').click();
    const autoplayStart = await page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
    await page.clock.runFor(26000);
    assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), autoplayStart,
      'Auto-play must not skip after the 25-second preview interval');
    await page.evaluate(() => window.testPlayer.change(0));
    await page.waitForFunction(id => decodeURIComponent(location.hash.slice(1)) !== id, autoplayStart);
    const autoplayNext = await page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
    assert.ok(musicLayout.tracks.find(t => t.trackId === autoplayStart).neighbors.some(n => n.trackId === autoplayNext),
      'Auto-play must select a music neighbor');
    assert.equal(await page.evaluate(() => window.testPlayer.state), 1, 'The next track must start playing');

    await page.locator('#loop').click();
    assert.equal(await page.locator('#autoplay').getAttribute('aria-pressed'), 'false');
    await page.locator('#autoplay').click();
    assert.equal(await page.locator('#loop').getAttribute('aria-pressed'), 'false');
    await page.locator('#autopilot').click();
    assert.equal(await page.locator('#autoplay').getAttribute('aria-pressed'), 'false');
    await page.locator('#autoplay').click();
    assert.equal(await page.locator('#autopilot').getAttribute('aria-pressed'), 'false');
    await page.clock.runFor(26000);
    assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), autoplayNext,
      'Enabling auto-play must cancel an existing preview timer');
    await page.locator('#autoplay').click();
    await page.evaluate(() => window.testPlayer.change(0));
    await page.clock.runFor(100);
    assert.equal(await page.evaluate(() => decodeURIComponent(location.hash.slice(1))), autoplayNext,
      'Disabling auto-play must leave the track stopped at its end');
    await page.locator('#play').click();
    await page.clock.resume();

    // Save track & open library drawer via button
    await page.locator('#save').click();
    await page.locator('#library-toggle').click();
    await page.waitForTimeout(220);
    await page.locator('#saved-tab').click();
    assert.equal(await page.locator('#track-list .track-row').count(), 1);
    await page.locator('#all-tab').click();

    // Related-only source check (Theme 10027)
    await page.locator('#search').fill('Theme 10027');
    await page.locator('#track-list .track-row').first().click();
    assert.equal(await page.locator('#youtube-player').getAttribute('data-video-id'), null);
    const related = inventory.tracks.find((t) => t.trackId === 'ba-bgm-10027-original').candidates[0];
    await selectRadixOption(page, '#source-choice', new RegExp(related.channel));
    assert.match(await page.locator('#source-kind').textContent(), /related version/);
    await page.locator('#map').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => window.testPlayer.state), 1);

    // An embed refusal offers both an external link and a session-resetting retry without silently changing sources.
    const sourceBeforeFailure = await page.locator('#youtube-player').getAttribute('data-video-id');
    await page.evaluate(() => window.testPlayer.options.events.onError({ data: 150 }));
    assert.match(await page.locator('#playback-status').textContent(), /refused embedded/);
    assert.equal(await page.locator('#retry-source').count(), 1);
    assert.equal(await page.locator('#youtube-link').textContent(), 'Open on YouTube');
    assert.equal(await page.locator('#youtube-player').getAttribute('data-video-id'), sourceBeforeFailure);
    await page.evaluate(() => window.testPlayer.options.events.onAutoplayBlocked());
    assert.match(await page.locator('#playback-status').textContent(), /blocked by the browser/);
    assert.equal(
      await page.evaluate((el) => el === document.querySelector('#youtube-player'), player),
      true,
      'Source changes must retain the iframe',
    );
    await page.evaluate(() => window.testPlayer.options.events.onError({ data: 150 }));
    await page.locator('#retry-source').click();
    await page.waitForFunction(() => window.testPlayer?.state === 1);
    assert.equal(await page.locator('#youtube-player').getAttribute('data-video-id'), sourceBeforeFailure);
    assert.equal(
      await page.evaluate((el) => el !== document.querySelector('#youtube-player'), player),
      true,
      'Retrying after an embed error must create a fresh iframe session',
    );

    // HIGH-VELOCITY has an official album alternative and retains the reported upload.
    await page.locator('#search').fill('HIGH-VELOCITY');
    await page.locator('#track-list .track-row[data-track-id="ba-bgm-175-original"]').click();
    assert.equal(await page.locator('#youtube-player').getAttribute('data-video-id'), 'SBkrFQkPif4');
    assert.match(await page.locator('#source-kind').textContent(), /Official: Aiobahn/);
    await selectRadixOption(page, '#source-choice', /Community: MO2/);
    assert.equal(await page.locator('#youtube-player').getAttribute('data-video-id'), 'm9S5xxWQmhg');

    await page.locator('#autoplay').click();
    await page.evaluate(() => window.testPlayer.change(0));
    await page.waitForFunction(() => document.querySelector('#autoplay').getAttribute('aria-pressed') === 'false');
    assert.match(await page.locator('#notice').textContent(), /No similar recording/,
      'A filter with no playable neighbors must stop auto-play instead of choosing unrelated music');

    // Switch to Bilibili play source, verify iframe embed URL/size/source choice/persistence, then restore YouTube
    const biliInventory = await (await page.request.get(new URL('/bilibili-sources.json', page.url()).href)).json();
    const biliHighVel = biliInventory.tracks.find((t) => t.trackId === 'ba-bgm-175-original');
    await page.locator('#provider-bilibili').click();
    assert.equal(await page.locator('#provider-bilibili').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#autoplay').isDisabled(), true, 'Bilibili cannot report track endings');
    assert.equal(await page.evaluate(() => localStorage.getItem('musphere-provider')), 'bilibili');
    await page.locator('#bilibili-player').waitFor({ state: 'visible' });
    const biliSrc = await page.locator('#bilibili-player').getAttribute('src');
    assert.ok(biliSrc.includes(`bvid=${biliHighVel.selectedSource.bvid}`), 'Bilibili iframe must load matched bvid');
    assert.ok(biliSrc.includes(`cid=${biliHighVel.selectedSource.cid}`), 'Bilibili iframe must include cid');
    assert.ok(biliSrc.includes('autoplay=1'), 'Switching to Bilibili must request autoplay');
    assert.ok(biliSrc.includes('muted=0'), 'Bilibili embed must request unmuted playback');
    assert.equal(await page.locator('#bilibili-player').getAttribute('referrerpolicy'), 'no-referrer');
    assert.match(await page.locator('#player-artist').textContent(), /^Bilibili · /);
    assert.equal(await page.locator('#bilibili-transport-note').isVisible(), true);
    const biliBox = await page.locator('#bilibili-player').boundingBox();
    assert.ok(biliBox && biliBox.width >= 200 && biliBox.height >= 200, 'Bilibili player must be >=200x200');
    assert.equal(await page.locator('#youtube-link').textContent(), 'Bilibili');
    if (biliHighVel.candidates.length >= 2) {
      const alt = biliHighVel.candidates[1];
      await selectRadixOption(page, '#source-choice', new RegExp(alt.channel));
      const altSrc = await page.locator('#bilibili-player').getAttribute('src');
      assert.ok(altSrc.includes(`bvid=${alt.bvid}`), 'Switching Bilibili source must update iframe bvid');
    }
    await page.locator('#provider-youtube').click();
    assert.equal(await page.locator('#bilibili-player').count(), 0, 'Switching back to YouTube must unload Bilibili iframe');
    assert.equal(await page.evaluate(() => localStorage.getItem('musphere-provider')), 'youtube');
    assert.equal(await page.locator('#youtube-player').isVisible(), true);

    // Composer filter (Radix Select)
    await page.locator('#search').fill('');
    await selectRadixOption(page, '#composer', /^Mitsukiyo$/);
    assert.ok((await page.locator('#track-list .track-row').count()) > 0);
    await selectRadixOption(page, '#composer', 'All credits');
    await page.locator('#close-library').click();

    // Switching layouts must preserve the selection and replace recommendations.
    const beforeView = new URL(page.url()).hash;
    const melodyData = await page.evaluate(() => fetch('/melody-layout.json').then(r => r.json()));
    const melodyRow = melodyData.tracks.find(t => t.id === beforeView.slice(1));
    await page.locator('#view').click();
    assert.equal(await page.getByRole('option', { name: 'Game context (researching)' }).getAttribute('aria-disabled'), 'true');
    await page.getByRole('option', { name: 'Melody similarity' }).click();
    await page.locator('#map[aria-label^="Melody"]').waitFor();
    assert.equal(new URL(page.url()).hash, beforeView);
    assert.equal(new URL(page.url()).searchParams.get('view'), 'melody');
    const scores = new Map();
    for (const [i, score] of [...melodyRow.melody.matches, ...melodyRow.arrangement.matches]) {
      if (score >= .6) scores.set(i, Math.max(scores.get(i) ?? 0, score));
    }
    const expectedMelodies = [...scores].sort(([i,a],[j,b]) => b - a ||
      melodyData.tracks[i].id.localeCompare(melodyData.tracks[j].id)).slice(0,8);
    assert.deepEqual(await page.locator('#neighbors .neighbor').evaluateAll(ns => ns.map(n => n.dataset.trackId)),
      expectedMelodies.map(([i]) => melodyData.tracks[i].id));
    assert.equal(await page.locator('#neighbors [title="Relative alignment score"]').count(),
      melodyRow.melody.matches.filter(([,score]) => score >= .6).length);
    await page.locator('#view').click();
    assert.equal(await page.getByRole('option', { name: /Measured properties/ }).count(), 0);
    await page.getByRole('option', { name: 'Music similarity', exact: true }).click();
    await page.locator('#map[aria-label^="Music"]').waitFor();
    assert.equal(new URL(page.url()).hash, beforeView);
    assert.equal(await page.locator('#neighbors [title="Cosine similarity"]').count(), 4);
    await page.locator('#fit').click();
    assert.equal(
      await page.locator('.data-bin').evaluateAll((ns) => ns.reduce((s, n) => s + Number(n.dataset.count), 0)),
      expectedCount,
    );

    // Search navigation moves focus without playing until Enter.
    await page.keyboard.press('/');
    await page.locator('#search').waitFor({ state: 'visible' });
    const beforeSearch = await page.evaluate(() => location.hash);
    await page.keyboard.type('hello');
    assert.equal(await page.locator('#search').inputValue(), 'hello');
    assert.equal(await page.locator('#loop').getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('.track-row:focus strong').textContent(), 'Hello to Halo');
    assert.equal(await page.evaluate(() => location.hash), beforeSearch);
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.locator('#search:focus').count(), 1);
    await page.keyboard.press('ArrowDown');
    const hello = await page.locator('.track-row:focus').getAttribute('data-track-id');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => location.hash), '#' + hello);
    await page.keyboard.press('/');
    await page.locator('#search').fill('');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.ok(await page.locator('.track-row').nth(1).evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');

    // Dialogs & Fullscreen via More menu
    for (const id of ['about', 'method']) {
      await page.locator('#more-menu').click();
      await page.locator('#' + id + '-button').click();
      const dialog = page.locator('#' + id);
      await dialog.waitFor({ state: 'visible' });
      assert.match(await dialog.innerText(), id === 'about' ? /About Blue Musphere/ : /Toggle auto-play/);
      const scale = await cameraScale();
      await page.keyboard.press('=');
      assert.equal(await cameraScale(), scale);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
    await page.locator('#more-menu').click();
    await page.locator('#audit-button').click();
    await page.locator('#audit').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');

    await page.screenshot({ path: '/tmp/blue-musphere-desktop.png' });

    // Responsive check across desktop/tablet/mobile portrait & landscape widths with unobstructed >=200x200 player
    for (const [width, height] of [
      [900, 844],
      [700, 844],
      [430, 932],
      [393, 690],
      [390, 844],
      [375, 667],
      [320, 844],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(140);
      const dimensions = await page.locator('#youtube-player').boundingBox();
      assert.ok(
        dimensions && dimensions.width >= 200 && dimensions.height >= 200,
        `Player must remain >=200x200 at ${width}x${height} (got ${JSON.stringify(dimensions)})`,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
        `Viewport ${width}x${height} must not overflow horizontally`,
      );
      assert.equal(await page.locator('#fit').isVisible(), true, `#fit must be visible at ${width}x${height}`);
      if (width < 768 && height > 500) {
        const sheetBox = await page.locator('#inspector').boundingBox();
        const tools = await page.locator('.map-tools').boundingBox();
        assert.ok(tools.y + tools.height <= sheetBox.y, 'The split panel must not cover zoom controls');
        assert.ok(sheetBox && sheetBox.y >= 240, `Mobile split sheet must leave visible sky at ${width}x${height} (y=${sheetBox?.y})`);
        assert.equal(await page.locator('footer.player').getAttribute('aria-hidden'), 'true', `TransportDock must not duplicate mobile sheet at ${width}x${height}`);
      }
    }

    await page.screenshot({ path: '/tmp/blue-musphere-mobile.png' });
    assert.ok(apiRequests >= 2, 'Player must recover after the first API request fails');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ...result, canvasCoverage, darkModeTested: true, pageErrors: errors }, null, 2));

    const video = page.video();
    await context.close();
    if (video) console.log('Motion recording:', await video.path());
  } finally {
    await browser.close();
  }
})();
