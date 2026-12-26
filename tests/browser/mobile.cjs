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
