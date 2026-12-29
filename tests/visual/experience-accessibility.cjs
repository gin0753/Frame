// Stage 10.3: bounded live verification against existing Owner servers only.
// No application/provider mocks, fixture writes, server launch or server shutdown.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const {
  chromium,
  firefox,
  webkit,
  expect: baseExpect,
} = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 20000 });
const root = path.resolve(__dirname, '../..');
const out = path.join(
  root,
  process.env.FRAME_EXPERIENCE_EVIDENCE_DIRECTORY || 'tmp/10.3-after',
);
const web = 'http://127.0.0.1:3000';
const webRequire = createRequire(path.join(root, 'apps/web/package.json'));
const lintRequire = createRequire(webRequire.resolve('eslint-config-next'));
const axeRequire = createRequire(lintRequire.resolve('eslint-plugin-jsx-a11y'));
const report = {
  scope:
    'local browser automation; not physical-device or assistive-technology certification',
  cases: [],
  attempts: [],
  failures: [],
  capabilities: [],
  forcedColors: [],
};
fs.mkdirSync(out, { recursive: true });
const routes = {
  search: '/search?q=Alien&page=2',
  discover: '/discover?genreId=18&yearFrom=1990&sort=rated&page=2',
};
async function results(page, href) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await page.goto(web + href, {
      waitUntil: 'domcontentloaded',
      timeout: 45000,
    });
    const nav = page.getByRole('navigation', { name: 'Movie result pages' });
    const unavailable = await page
      .getByRole('heading', { name: /temporarily|busy/ })
      .count();
    report.attempts.push({
      href,
      attempt,
      status: response.status(),
      unavailable: !!unavailable,
    });
    if (!unavailable) {
      await expect(nav).toBeVisible();
      return;
    }
    // One diagnostic replay for a recorded catalog-unavailable response, never a product retry.
    if (attempt === 2)
      throw new Error(
        'Live catalog unavailable on both recorded attempts: ' + href,
      );
    await page.screenshot({
      path: path.join(
        out,
        'provider-unavailable-' + report.attempts.length + '.png',
      ),
      fullPage: true,
    });
  }
}
async function readyNavigation(page) {
  await page.waitForLoadState('domcontentloaded');
  const nav = page.getByRole('navigation', { name: 'Movie result pages' });
  const unavailable = page.getByRole('heading', { name: /temporarily|busy/ });
  await expect
    .poll(
      async () => (await nav.isVisible()) || (await unavailable.count()) > 0,
    )
    .toBe(true);
  if (await unavailable.count()) {
    report.attempts.push({
      href: new URL(page.url()).pathname + new URL(page.url()).search,
      unavailable: true,
      recovery: 'one activation of existing Try again GET/refresh control',
    });
    await page.screenshot({
      path: path.join(
        out,
        'provider-unavailable-' + report.attempts.length + '.png',
      ),
      fullPage: true,
    });
    await page
      .getByRole('button', { name: 'Try again', exact: true })
      .click({ noWaitAfter: true });
  }
  await expect(nav).toBeVisible();
}
async function pagination(page, javaScriptEnabled, engineName, width) {
  try {
    for (const [kind, href] of Object.entries(routes)) {
      const onlyRoute = process.argv
        .find((value) => value.startsWith('--route='))
        ?.split('=')[1];
      if (onlyRoute && kind !== onlyRoute) continue;
      const label = `${engineName}-${javaScriptEnabled ? 'js' : 'nojs'}-${kind}-${width}`;
      const skip =
        process.argv
          .find((value) => value.startsWith('--skip='))
          ?.slice(7)
          .split(',') || [];
      if (skip.includes(label)) continue;
      await results(page, href);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        label + ' overflow',
      );
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await page.screenshot({
        path: path.join(out, label + '.png'),
        fullPage: true,
      });
      await fs.promises.writeFile(
        path.join(out, label + '-accessibility.txt'),
        await page.locator('main').ariaSnapshot(),
      );
      const nav = page.getByRole('navigation', { name: 'Movie result pages' });
      await nav
        .getByRole('link', { name: 'Next', exact: true })
        .click({ noWaitAfter: true });
      await expect(page).toHaveURL(/page=3(?:&|$)/);
      await readyNavigation(page);
      await page
        .getByRole('navigation', { name: 'Movie result pages' })
        .getByRole('link', { name: 'Previous', exact: true })
        .click({ noWaitAfter: true });
      await expect(page).toHaveURL(/page=2(?:&|$)/);
      await readyNavigation(page);
      const jump = page.getByRole('spinbutton', { name: 'Page', exact: true });
      await expect(jump).toHaveValue('2');
      await jump.fill('4');
      await jump.focus();
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('button', { name: 'Go', exact: true }),
      ).toBeFocused();
      const focus = await page
        .getByRole('button', { name: 'Go', exact: true })
        .evaluate((e) => ({
          style: getComputedStyle(e).outlineStyle,
          width: getComputedStyle(e).outlineWidth,
        }));
      assert.notEqual(focus.style, 'none');
      assert.notEqual(focus.width, '0px');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/page=4(?:&|$)/);
      await readyNavigation(page);
      const params = new URL(page.url()).searchParams;
      for (const [key, value] of new URLSearchParams(href.split('?')[1]))
        if (key !== 'page') assert.equal(params.get(key), value);
      assert.deepEqual(params.getAll('page'), ['4']);
      if (javaScriptEnabled) {
        await page.addScriptTag({ path: axeRequire.resolve('axe-core') });
        const violations = await page.evaluate(async () =>
          (
            await axe.run(document.querySelector('main'), {
              runOnly: {
                type: 'tag',
                values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
              },
            })
          ).violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            targets: v.nodes.map((n) => n.target),
          })),
        );
        report.cases.push({
          label,
          pass: violations.length === 0,
          pagination: [2, 3, 2, 4],
          focus,
          violations,
        });
        assert.deepEqual(violations, [], label + ' accessibility violations');
      } else {
        report.cases.push({
          label,
          pass: true,
          pagination: [2, 3, 2, 4],
          focus,
        });
        if (kind === 'discover') {
          await expect(
            page.getByRole('combobox', { name: 'Genre', exact: true }),
          ).toBeEnabled();
          await page
            .getByRole('combobox', { name: 'Genre', exact: true })
            .selectOption('35');
          await page
            .getByRole('textbox', { name: 'From year', exact: true })
            .fill('2000');
          await page
            .getByRole('button', { name: 'Apply filters', exact: true })
            .click({ noWaitAfter: true });
          await page.waitForURL(/genreId=35/, {
            waitUntil: 'domcontentloaded',
            timeout: 45000,
          });
          await page.waitForLoadState('domcontentloaded');
          const applied = new URL(page.url()).searchParams;
          assert.equal(applied.get('yearFrom'), '2000');
          assert.equal(applied.has('page'), false);
          await expect(
            page.getByRole('combobox', { name: 'Genre', exact: true }),
          ).toHaveValue('35');
          await page
            .getByRole('link', { name: 'Reset filters', exact: true })
            .click({ noWaitAfter: true });
          await page.waitForURL(web + '/discover', {
            waitUntil: 'domcontentloaded',
            timeout: 45000,
          });
          report.cases.push({
            label: label + '-native-filters',
            pass: true,
            applyReset: true,
          });
        }
      }
      console.log('PASS', label);
    }
  } catch (error) {
    const prefix =
      engineName + (javaScriptEnabled ? '-js' : '-nojs') + '-failure';
    await page.screenshot({
      path: path.join(out, prefix + '.png'),
      fullPage: true,
    });
    await fs.promises.writeFile(
      path.join(out, prefix + '.html'),
      await page.content(),
    );
    error.message +=
      '\nURL: ' +
      page.url() +
      '\nVisible: ' +
      (await page.locator('body').innerText()).slice(0, 800);
    throw error;
  }
}
async function extraChromium(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  try {
    const page = await context.newPage();
    if (!process.argv.includes('--enhanced-only')) {
      await results(page, routes.search);
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('link', { name: 'Skip to content', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#main$/);
      // A native fragment target need not become activeElement. The next Tab must
      // start inside main rather than re-entering the shared Header navigation.
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('searchbox', { name: 'Film title', exact: true }),
      ).toBeFocused();
      await expect(page.locator('[data-catalog-atmosphere]')).toHaveAttribute(
        'data-status',
        'static',
      );
      assert.equal(
        await page.locator('[data-catalog-atmosphere] canvas').count(),
        0,
      );
      await page
        .getByRole('button', { name: 'Open navigation', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'Open navigation', exact: true }),
      ).toBeFocused();
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
      }
      report.cases.push({
        label: 'chromium-skip-menu-reduced-motion-reflow',
        pass: true,
        widths: [320, 390, 768, 1440],
        skipNextFocus: 'film-title inside main',
        menuEscapeReturn: true,
        decorativeCanvasCount: 0,
      });
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({
          forcedColors: 'active',
          reducedMotion: 'reduce',
        });
        for (const [kind, href] of Object.entries({
          search: routes.search,
          discover: routes.discover,
          'search-invalid': '/search?q=Alien&page=02',
          'discover-invalid': '/discover?yearFrom=2000&yearTo=1990',
        })) {
          await page.goto(web + href, {
            waitUntil: 'domcontentloaded',
            timeout: 45000,
          });
          assert.equal(
            await page.evaluate(
              () => matchMedia('(forced-colors: active)').matches,
            ),
            true,
          );
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
          );
          const input = page.getByRole('textbox', {
            name: 'From year',
            exact: true,
          });
          if (kind === 'discover-invalid') {
            await expect(input).toHaveAttribute('aria-invalid', 'true');
            await expect(input).toHaveAttribute(
              'aria-describedby',
              'year-help',
            );
            await input.focus();
          } else if (kind.startsWith('search'))
            await page
              .getByRole('searchbox', { name: 'Film title', exact: true })
              .focus();
          await page.screenshot({
            path: path.join(out, `forced-${kind}-${width}.png`),
            fullPage: !kind.includes('invalid') ? false : true,
          });
          report.forcedColors.push({
            kind,
            width,
            active: true,
            noOverflow: true,
            review:
              'emulated palette; screenshots require visual review, not native-theme certification',
          });
        }
      }
    }
    // Enhanced Discover navigation must retain its existing immediate field changes.
    await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(web + '/discover', { waitUntil: 'domcontentloaded' });
    // Wait for an observable client publication before testing enhanced handlers.
    await expect(
      page.getByRole('link', { name: 'Sign in', exact: true }).first(),
    ).toBeVisible();
    const genre = page.getByRole('combobox', { name: 'Genre', exact: true });
    await genre.focus();
    await genre.selectOption('18');
    await expect(page).toHaveURL(/genreId=18/);
    await expect(genre).toBeFocused();
    await page
      .getByRole('combobox', { name: 'Sort', exact: true })
      .selectOption('rated');
    await expect(page).toHaveURL(/sort=rated/);
    await expect(
      page.getByRole('button', { name: 'Apply filters', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page).toHaveURL(web + '/discover');
    report.cases.push({
      label: 'enhanced-discover-sort-reset',
      pass: true,
      genreFocusRetained: true,
    });
  } finally {
    await context.close();
  }
}
(async () => {
  for (const [name, engine, width, revision] of [
    ['chromium', chromium, 1440, null],
    ['firefox', firefox, 768, 'firefox-1538/firefox/firefox.exe'],
    ['webkit', webkit, 390, 'webkit-2336/Playwright.exe'],
  ]) {
    const only = process.argv
      .find((value) => value.startsWith('--engine='))
      ?.split('=')[1];
    if (only && name !== only) continue;
    let browser;
    try {
      const options = { headless: true, timeout: 20000 };
      if (revision && !fs.existsSync(engine.executablePath()))
        options.executablePath = path.join(
          process.env.LOCALAPPDATA,
          'ms-playwright',
          revision,
        );
      browser = await engine.launch(options);
      report.capabilities.push({
        name,
        available: true,
        version: browser.version(),
        installedRevisionFallback: !!options.executablePath,
      });
      for (const javaScriptEnabled of process.argv.includes('--extras-only')
        ? []
        : process.argv.includes('--native-only')
          ? [false]
          : [true, false]) {
        const context = await browser.newContext({
          javaScriptEnabled,
          viewport: { width, height: 1000 },
          reducedMotion: 'reduce',
        });
        try {
          await pagination(
            await context.newPage(),
            javaScriptEnabled,
            name,
            width,
          );
        } finally {
          await context.close();
        }
      }
      if (name === 'chromium' && !process.argv.includes('--no-extras'))
        await extraChromium(browser);
    } catch (error) {
      report.failures.push({
        engine: name,
        message: error.message.slice(0, 1800),
      });
      console.error('FAIL', name, error.message.slice(0, 1800));
      process.exitCode = 1;
    } finally {
      await browser?.close();
      fs.writeFileSync(
        path.join(out, 'evidence.json'),
        JSON.stringify(report, null, 2),
      );
    }
  }
  console.log(
    'RESULT',
    JSON.stringify({
      cases: report.cases.length,
      forcedColors: report.forcedColors.length,
      failures: report.failures,
      capabilities: report.capabilities,
    }),
  );
})();
