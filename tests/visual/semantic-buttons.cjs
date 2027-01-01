// Read-only representative button captures. Only local UI selections/dialogs
// change; mutation requests remain blocked by the parent isolated audit.
const assert = require('node:assert/strict');
const path = require('node:path');
exports.capture = async ({
  page,
  device,
  width,
  state,
  out,
  evidence,
  userId,
  filter,
}) => {
  const web = 'http://127.0.0.1:3000';
  const finalRefinement = /final-corrections-(after|recheck)/.test(out);
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({
      content: 'nextjs-portal { visibility:hidden!important }',
    });
    await page.screenshot({ path: path.join(out, `${device}-${name}.png`) });
    evidence.pages.push({ device, state, name, url: page.url() });
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      footers: document.querySelectorAll('.site-footer').length,
      footerPosition: document.querySelector('.site-footer')
        ? getComputedStyle(document.querySelector('.site-footer')).position
        : null,
      headerPosition: document.querySelector('header')
        ? getComputedStyle(document.querySelector('header')).position
        : null,
    }));
    assert.equal(layout.overflow, false, name + ': horizontal overflow');
    assert.ok(layout.footers <= 1, name + ': duplicate footer');
    assert.notEqual(layout.footerPosition, 'fixed');
    evidence.checks.push({ device, name, layout });
  };
  const go = async (route) => {
    await page.goto(web + route, {
      waitUntil: 'domcontentloaded',
      timeout: 45000,
    });
    await page.locator('main:not([aria-busy="true"])').last().waitFor();
  };
  const check = async (control, variant) => {
    await control.waitFor();
    assert.equal(await control.getAttribute('data-variant'), variant);
    const colors = await control.evaluate((e) => {
      const s = getComputedStyle(e);
      return {
        background: s.backgroundColor,
        color: s.color,
        border: s.borderColor,
        radius: s.borderRadius,
        height: e.getBoundingClientRect().height,
      };
    });
    evidence.checks.push({
      device,
      state,
      variant,
      label: await control.innerText(),
      ...colors,
    });
    return colors;
  };
  const attempt = async (name, action) => {
    if (filter && !filter.includes(name)) return;
    try {
      await action();
      console.log('PASS semantic buttons', device, state, name);
    } catch (error) {
      evidence.pages.push({ device, state, name, failure: error.message });
      console.log(
        'FAILED semantic buttons',
        device,
        state,
        name,
        error.message,
      );
      await snap(name + '-failure').catch(() => {});
    }
  };
  if (state === 'anonymous') {
    await attempt('final-controls', async () => {
      for (const [route, name] of [
        ['/discover', 'discover-default'],
        ['/discover?yearFrom=2000&page=2', 'discover-filtered'],
        ['/search?q=Alien&page=2', 'search-results'],
      ]) {
        await go(route);
        const pagination = page.getByRole('navigation', {
          name: 'Movie result pages',
        });
        await pagination.waitFor({ timeout: 45000 });
        if (name.startsWith('discover')) {
          const reset = page.getByRole('button', {
            name: 'Reset',
            exact: true,
          });
          assert.equal(await reset.isEnabled(), name === 'discover-filtered');
          const colors = await check(reset, 'secondary');
          if (finalRefinement) {
            assert.equal(
              colors.color,
              name === 'discover-filtered'
                ? 'rgb(215, 175, 137)'
                : 'rgb(167, 168, 172)',
            );
            assert.equal(
              colors.background,
              name === 'discover-filtered'
                ? 'rgba(215, 175, 137, 0.04)'
                : 'rgb(28, 30, 34)',
            );
          }
          evidence.checks.push({
            device,
            name,
            resetEnabled: await reset.isEnabled(),
            reset: colors,
          });
          await snap(name + '-reset');
        }
        const goButton = pagination.getByRole('button', {
          name: 'Go',
          exact: true,
        });
        assert.equal(await goButton.isEnabled(), true);
        evidence.checks.push({
          device,
          name,
          goEnabled: true,
          go: await check(
            goButton,
            await goButton.getAttribute('data-variant'),
          ),
        });
        if (finalRefinement) {
          const colors = await check(goButton, 'primary');
          assert.equal(colors.background, 'rgb(215, 175, 137)');
          assert.equal(colors.color, 'rgb(16, 17, 19)');
          if (width >= 768) {
            const current = pagination
              .locator('[aria-current="page"]:visible')
              .first();
            assert.equal(
              (await check(current, 'selected')).background,
              'rgb(215, 175, 137)',
            );
          }
        }
        await pagination.scrollIntoViewIfNeeded();
        await page
          .locator('.site-footer img')
          .evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
        await snap(name + '-pagination-footer');
      }
      for (const [route, name] of [
        ['/', 'home'],
        ['/search', 'search-short'],
      ]) {
        await go(route);
        if (route === '/')
          await page.waitForFunction(
            () => !document.querySelector('main section[aria-busy="true"]'),
          );
        await page.locator('.site-footer').scrollIntoViewIfNeeded();
        await page
          .locator('.site-footer img')
          .evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
        await snap(name + '-footer');
        if (finalRefinement) {
          const footer = await page.locator('.footer-inner').evaluate((e) => {
            const s = getComputedStyle(e);
            return {
              columns: s.gridTemplateColumns.split(' ').length,
              children: e.children.length,
              divider: s.borderTopWidth,
              closingDivider: getComputedStyle(
                e.querySelector('.footer-bottom'),
              ).borderTopWidth,
              position: getComputedStyle(e.parentElement).position,
              bottom: e.parentElement.getBoundingClientRect().bottom,
              viewport: innerHeight,
            };
          });
          assert.equal(footer.children, 3);
          assert.equal(footer.columns, width >= 1024 ? 3 : 1);
          assert.equal(footer.divider, '1px');
          assert.equal(footer.closingDivider, '0px');
          assert.notEqual(footer.position, 'fixed');
          assert.ok(Math.abs(footer.bottom - footer.viewport) <= 1);
          evidence.checks.push({ device, name, footer });
        }
      }
    });
    await attempt('search', async () => {
      await go('/search');
      const search = page.getByRole('button', { name: 'Search', exact: true });
      const colors = await check(search, 'primary');
      assert.equal(colors.background, 'rgb(215, 175, 137)');
      assert.equal(colors.color, 'rgb(16, 17, 19)');
      await search.focus();
      await snap('search-primary');
    });
    await attempt('discover-pagination', async () => {
      await go('/discover?page=2');
      await page
        .getByText('Loading films…', { exact: true })
        .waitFor({ state: 'hidden', timeout: 45000 });
      await check(
        page.getByRole('button', { name: 'Reset', exact: true }),
        'secondary',
      );
      await snap('discover-secondary');
      const pagination = page.getByRole('navigation', {
        name: 'Movie result pages',
      });
      await pagination.scrollIntoViewIfNeeded();
      await check(
        pagination.getByRole('button', { name: 'Go', exact: true }),
        'primary',
      );
      const inputColor = await pagination
        .locator('input[type="number"]')
        .evaluate((e) => getComputedStyle(e).borderColor);
      const goColor = await pagination
        .getByRole('button', { name: 'Go', exact: true })
        .evaluate((e) => ({
          border: getComputedStyle(e).borderColor,
          color: getComputedStyle(e).color,
        }));
      assert.notEqual(goColor.border, inputColor);
      assert.equal(goColor.color, 'rgb(16, 17, 19)');
      if (width >= 768)
        await check(
          pagination.locator('[aria-current="page"]:visible').first(),
          'selected',
        );
      await snap('pagination-selected');
    });
    await attempt('homepage', async () => {
      await go('/');
      await page
        .locator('.cinema-hero.hero-carousel')
        .waitFor({ timeout: 45000 });
      assert.equal(
        await page
          .locator('.cinema-hero [data-slot="button"]:visible')
          .first()
          .getAttribute('data-variant'),
        'primary',
      );
      await snap('home-primary');
      const genre = page.locator('#genres button[aria-pressed]').first();
      await genre.click();
      assert.equal(await genre.getAttribute('aria-pressed'), 'true');
      await check(genre, 'secondary');
      await snap('home-genre-selected');
    });
    await attempt('authentication', async () => {
      await go('/login');
      const submit = page.locator('form button[type="submit"]:visible').first();
      await check(submit, 'primary');
      await snap('auth-primary-branded');
    });
    return;
  }
  await attempt('final-cards', async () => {
    for (const [route, name] of [
      ['/discover', 'discover'],
      ['/library', 'library'],
      ['/', 'home'],
    ]) {
      await go(route);
      if (route === '/library')
        await page.getByRole('heading', { name: /^Watchlist/ }).waitFor();
      const actions = page
        .locator('[role="group"][aria-label="Collections for Inception"]')
        .first();
      const group = (await actions.count())
        ? actions
        : page
            .locator('[role="group"][aria-label^="Collections for "]')
            .first();
      const watch = group.locator('button[data-collection]').first();
      await watch.waitFor({ timeout: 45000 });
      await page.waitForFunction(() => {
        const buttons = [
          ...document.querySelectorAll(
            '[role="group"][aria-label^="Collections for "] button[data-collection]',
          ),
        ];
        return buttons.some((e) => !e.disabled);
      });
      await watch.scrollIntoViewIfNeeded();
      await watch.focus();
      const geometry = await group.locator('button').evaluateAll((buttons) =>
        buttons.slice(0, 2).map((e) => {
          const s = getComputedStyle(e),
            p = getComputedStyle(e, '::before'),
            r = e.getBoundingClientRect();
          return {
            label: e.getAttribute('aria-label'),
            pressed: e.getAttribute('aria-pressed'),
            disabled: e.disabled,
            width: r.width,
            height: r.height,
            border: s.borderWidth,
            background: s.backgroundColor,
            color: s.color,
            ring: p.borderWidth,
            surface: p.backgroundColor,
            iconFill: getComputedStyle(e.querySelector('svg')).fill,
            outline: s.outlineStyle,
          };
        }),
      );
      evidence.checks.push({ device, name, cardActions: geometry });
      if (finalRefinement) {
        assert.equal(geometry.length, 2);
        assert.ok(
          geometry.every(
            (e) =>
              e.width === 44 &&
              e.height === 44 &&
              e.border === '0px' &&
              e.ring === '0px',
          ),
        );
        assert.equal(geometry[0].surface, geometry[1].surface);
        assert.equal(geometry[0].outline, 'solid');
        if (route === '/library') {
          assert.equal(geometry[0].pressed, 'true');
          assert.equal(geometry[0].color, 'rgb(215, 175, 137)');
          assert.equal(geometry[0].iconFill, 'rgb(215, 175, 137)');
        }
      }
      await snap(name + '-card-focus');
      await watch.evaluate((e) => e.blur());
      await watch.hover();
      await snap(name + '-card-actions');
    }
  });
  await attempt('for-you', async () => {
    await go('/for-you');
    await page
      .getByRole('heading', { name: 'Finding your next film.', exact: true })
      .waitFor({ state: 'hidden', timeout: 45000 });
    await check(
      page.getByRole('link', { name: 'Explore film', exact: true }),
      'primary',
    );
    await check(
      page.getByRole('button', { name: 'New Selection', exact: true }),
      'secondary',
    );
    const backdrop = page
      .locator(
        'section[aria-label="Browse recommendations"] img[loading="eager"]',
      )
      .first();
    if (await backdrop.count())
      await backdrop.evaluate((image) => image.decode());
    await snap('for-you-hierarchy');
  });
  await attempt('movie-journal', async () => {
    await go('/movies/27205');
    await page.locator('main h1').waitFor();
    const journal = page.getByRole('button', {
      name: 'Your review',
      exact: true,
    });
    await journal.waitFor();
    await check(journal, 'secondary');
    await snap('movie-secondary');
    const rating = page.getByRole('button', {
      name: /Your rating for .*Edit rating/,
    });
    await rating.click();
    await page.getByRole('menu').waitFor();
    await snap('journal-rating-selected');
    await page.keyboard.press('Escape');
    await journal.click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('button', { name: 'Edit review', exact: true })
      .click();
    await check(
      dialog.getByRole('button', { name: 'Save review', exact: true }),
      'primary',
    );
    await check(
      dialog.getByRole('button', { name: 'Delete review', exact: true }),
      'destructive-ghost',
    );
    await snap('journal-editor');
    await dialog
      .getByRole('button', { name: 'Delete review', exact: true })
      .click();
    await check(
      dialog.getByRole('button', { name: 'Delete review', exact: true }),
      'destructive',
    );
    await snap('journal-destructive');
    await dialog
      .getByRole('button', { name: 'Keep review', exact: true })
      .click();
    await dialog
      .getByRole('button', { name: 'Close review', exact: true })
      .click();
  });
  await attempt('library', async () => {
    await go('/library');
    const clear = page.getByRole('button', {
      name: 'Clear collection',
      exact: true,
    });
    await clear.waitFor();
    await check(clear, 'destructive-ghost');
    await snap('library-actions');
    await clear.click();
    const dialog = page.getByRole('dialog');
    await check(
      dialog.locator('button[data-variant="destructive"]'),
      'destructive',
    );
    await check(
      dialog.getByRole('button', { name: 'Cancel', exact: true }),
      'secondary',
    );
    await snap('library-confirmation');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  });
  await attempt('account', async () => {
    await go('/settings/account');
    const remove = page.getByRole('button', {
      name: 'Delete account',
      exact: true,
    });
    await check(remove, 'destructive-ghost');
    await snap('account-actions');
    await remove.click();
    const dialog = page.getByRole('dialog');
    await check(
      dialog.getByRole('button', { name: 'Delete my account', exact: true }),
      'destructive',
    );
    await snap('account-confirmation');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  });
  await attempt('moderation', async () => {
    try {
      process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = userId;
      await go('/community/moderation');
      const queues = page.getByRole('group', { name: 'Moderation queues' });
      await queues.waitFor();
      await page
        .getByText('Nothing to review here.', { exact: true })
        .waitFor();
      const selected = queues.locator('button[aria-pressed="true"]');
      await check(selected, 'secondary');
      await snap('moderation-selected');
    } finally {
      delete process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
    }
  });
  if (device === 'desktop')
    await attempt('state-matrix', async () => {
      await page.evaluate(() => {
        const template = document.querySelector(
          '[data-slot="button"][data-semantic]',
        );
        const overlay = document.createElement('section');
        overlay.id = 'semantic-button-evidence';
        overlay.style.cssText =
          'position:absolute;inset:0 0 auto;z-index:99999;min-height:100vh;padding:44px;background:#101113;color:#f4f2ee;font:14px Inter Variable,sans-serif';
        const title = document.createElement('h1');
        title.textContent = 'FRAME — Shared Button semantic states';
        title.style.cssText = 'font-size:28px;margin-bottom:28px';
        overlay.append(title);
        const grid = document.createElement('div');
        grid.style.cssText =
          'display:grid;grid-template-columns:160px repeat(3,220px);gap:18px;align-items:center';
        for (const heading of ['Variant', 'Default', 'Disabled', 'Loading']) {
          const label = document.createElement('strong');
          label.textContent = heading;
          grid.append(label);
        }
        for (const variant of [
          'primary',
          'secondary',
          'ghost',
          'link',
          'selected',
          'destructive',
          'destructive-ghost',
        ]) {
          const label = document.createElement('span');
          label.textContent = variant;
          grid.append(label);
          for (const state of ['default', 'disabled', 'loading']) {
            const button = template.cloneNode(false);
            button.replaceChildren();
            button.removeAttribute('id');
            button.removeAttribute('aria-pressed');
            button.removeAttribute('aria-describedby');
            button.className = template.className;
            button.style.cssText =
              'min-height:44px;padding:0 20px;border-radius:8px';
            button.type = 'button';
            button.setAttribute('data-variant', variant);
            button.setAttribute('aria-label', variant + ' ' + state);
            button.textContent = state === 'loading' ? 'Saving…' : 'Action';
            button.disabled = state !== 'default';
            if (state === 'loading') button.setAttribute('aria-busy', 'true');
            else button.removeAttribute('aria-busy');
            grid.append(button);
          }
        }
        overlay.append(grid);
        document.body.append(overlay);
        scrollTo(0, 0);
      });
      const primary = page.getByRole('button', {
        name: 'primary default',
        exact: true,
      });
      await primary.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      const outline = await primary.evaluate(
        (e) => getComputedStyle(e).outlineStyle,
      );
      assert.notEqual(outline, 'none');
      await snap('semantic-state-matrix');
      const normal = await primary.evaluate(
        (e) => getComputedStyle(e).backgroundColor,
      );
      await primary.hover();
      const hover = await primary.evaluate(
        (e) => getComputedStyle(e).backgroundColor,
      );
      assert.notEqual(hover, normal);
      const box = await primary.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      const pressed = await primary.evaluate((e) => getComputedStyle(e).filter);
      assert.notEqual(pressed, 'none');
      await snap('semantic-hover-pressed');
      await page.mouse.move(0, 0);
      await page.mouse.up();
      const secondary = page.getByRole('button', {
        name: 'secondary default',
        exact: true,
      });
      const secondaryBefore = await secondary.boundingBox();
      const secondaryNormal = await secondary.evaluate(
        (e) => getComputedStyle(e).backgroundColor,
      );
      await secondary.hover();
      const secondaryHover = await secondary.evaluate(
        (e) => getComputedStyle(e).backgroundColor,
      );
      assert.notEqual(secondaryNormal, secondaryHover);
      assert.deepEqual(await secondary.boundingBox(), secondaryBefore);
      await secondary.focus();
      assert.deepEqual(await secondary.boundingBox(), secondaryBefore);
      const disabled = await page
        .locator('#semantic-button-evidence button:disabled')
        .evaluateAll((buttons) =>
          buttons.map((e) => ({
            variant: e.dataset.variant,
            color: getComputedStyle(e).color,
            background: getComputedStyle(e).backgroundColor,
            opacity: getComputedStyle(e).opacity,
          })),
        );
      assert.ok(
        disabled.every(
          (e) => e.color === 'rgb(167, 168, 172)' && e.opacity === '1',
        ),
      );
      assert.ok(
        disabled
          .filter((e) =>
            ['primary', 'secondary', 'selected', 'destructive'].includes(
              e.variant,
            ),
          )
          .every((e) => e.background === 'rgb(28, 30, 34)'),
      );
      evidence.checks.push({
        device,
        secondaryNormal,
        secondaryHover,
        noLayoutShift: true,
        disabled,
      });
      await page.mouse.move(0, 0);
      assert.equal(
        await page
          .getByRole('button', { name: 'primary loading', exact: true })
          .isDisabled(),
        true,
      );
      const contrast = await page
        .locator('#semantic-button-evidence button:not(:disabled)')
        .evaluateAll((buttons) => {
          const rgba = (color) => color.match(/[\d.]+/g).map(Number);
          const luminance = (rgb) =>
            rgb
              .map((v) => {
                v /= 255;
                return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
              })
              .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          return buttons.map((button) => {
            const style = getComputedStyle(button),
              raw = rgba(style.backgroundColor),
              foreground = rgba(style.color),
              alpha = raw[3] ?? 1;
            const background = raw
              .slice(0, 3)
              .map((v, i) => v * alpha + [16, 17, 19][i] * (1 - alpha));
            const a = luminance(background),
              b = luminance(foreground);
            return {
              variant: button.dataset.variant,
              ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
            };
          });
        });
      assert.ok(
        contrast.every((item) => item.ratio >= 4.5),
        JSON.stringify(contrast),
      );
      evidence.checks.push({
        device,
        stateMatrix: 'PASS',
        normal,
        hover,
        pressed,
        outline,
        contrast,
        loadingDisabled: true,
      });
    });
};
