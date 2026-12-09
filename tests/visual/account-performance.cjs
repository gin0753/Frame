// Production-build lab comparison. Uses only the account smoke's disposable user.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { expect } = require('@playwright/test');

function observe() {
  const data = (window.__accountLab = {
    events: [],
    tasks: [],
    shifts: [],
    frames: [],
    gpu: [],
    pending: new Map(),
  });
  for (const type of ['event', 'longtask', 'layout-shift']) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (type === 'event' && e.interactionId)
          data.events.push({
            start: e.startTime,
            duration: e.duration,
            name: e.name,
          });
        if (type === 'longtask')
          data.tasks.push({ start: e.startTime, duration: e.duration });
        if (type === 'layout-shift')
          data.shifts.push({
            start: e.startTime,
            value: e.value,
            recent: e.hadRecentInput,
          });
      }
    }).observe({
      type,
      buffered: true,
      ...(type === 'event' ? { durationThreshold: 16 } : {}),
    });
  }
  const request = requestAnimationFrame.bind(window),
    cancel = cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => {
    const id = request((now) => {
      data.pending.delete(id);
      data.activeCallback = fn;
      try {
        fn(now);
      } finally {
        data.activeCallback = null;
      }
    });
    data.pending.set(id, fn);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    data.pending.delete(id);
    cancel(id);
  };
  function labCadence(now) {
    data.frames.push(now);
    request(labCadence);
  }
  request(labCadence);
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    const gl = getContext.call(this, kind, ...args);
    if (!gl || kind !== 'webgl2' || gl.__accountLab) return gl;
    gl.__accountLab = true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const record = {
      draws: [],
      live: 0,
      canvas: this,
      callbacks: new Set(),
      renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
    };
    data.gpu.push(record);
    const draw = gl.drawArrays.bind(gl);
    gl.drawArrays = (...values) => {
      record.draws.push(performance.now());
      if (data.activeCallback) record.callbacks.add(data.activeCallback);
      return draw(...values);
    };
    for (const type of ['Buffer', 'Program', 'Shader', 'VertexArray']) {
      const create = gl['create' + type].bind(gl),
        remove = gl['delete' + type].bind(gl);
      const live = new Set();
      gl['create' + type] = (...values) => {
        const object = create(...values);
        if (object) {
          live.add(object);
          record.live++;
        }
        return object;
      };
      gl['delete' + type] = (object) => {
        if (live.delete(object)) record.live--;
        return remove(object);
      };
    }
    return gl;
  };
}
const percentile = (items, fraction) => {
  const sorted = [...items].sort((a, b) => a - b);
  return sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]
    : 0;
};
function intervals(times) {
  return times.slice(1).map((time, i) => time - times[i]);
}
function cls(shifts) {
  let start = 0,
    previous = 0,
    value = 0,
    maximum = 0;
  for (const shift of shifts.filter((s) => !s.recent)) {
    if (shift.start - previous > 1000 || shift.start - start > 5000) {
      start = shift.start;
      value = 0;
    }
    value += shift.value;
    previous = shift.start;
    maximum = Math.max(maximum, value);
  }
  return maximum;
}
module.exports = async function accountPerformance({
  browser,
  context,
  origin,
  evidence,
}) {
  const lab = await browser.newContext({
    storageState: await context.storageState(),
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'no-preference',
  });
  await lab.addInitScript(observe);
  const page = await lab.newPage();
  const results = [],
    safeguards = [];
  const layer = page.locator('[data-status][data-running]');
  try {
    for (const route of process.env.FRAME_ACCOUNT_LIFECYCLE_ONLY === 'true'
      ? []
      : ['/profile', '/settings/account']) {
      for (let repeat = 0; repeat < 3; repeat++) {
        for (const mode of repeat % 2
          ? ['static', 'aurora']
          : ['aurora', 'static']) {
          await page.goto(origin + route, { waitUntil: 'networkidle' });
          await expect(layer).toHaveAttribute('data-status', 'ready');
          if (mode === 'static')
            await page
              .getByRole('button', { name: 'Background motion', exact: true })
              .click();
          await expect(layer).toHaveAttribute(
            'data-status',
            mode === 'static' ? 'static' : 'ready',
          );
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(3000);
          const started = await page.evaluate(() => performance.now());
          await page.getByRole('button', { name: 'Edit', exact: true }).click();
          const field = page.getByRole('textbox', {
            name: 'Display name',
            exact: true,
          });
          await field.fill('Alex Morgan');
          await field.pressSequentially(' Draft', { delay: 35 });
          await page
            .getByRole('button', { name: 'Cancel', exact: true })
            .click();
          await page.getByRole('button', { name: 'Edit', exact: true }).click();
          await field.fill('Alex Morgan ' + (repeat + 1));
          await page.getByRole('button', { name: 'Save changes' }).click();
          await expect(
            page.getByRole('heading', {
              name: 'Alex Morgan ' + (repeat + 1),
              exact: true,
            }),
          ).toBeVisible();
          await page.mouse.wheel(0, 180);
          await page.waitForTimeout(500);
          await page.mouse.wheel(0, -180);
          await page.waitForTimeout(500);
          if (route.includes('settings')) {
            await page
              .getByRole('button', { name: 'Change password', exact: true })
              .click();
            await expect(layer).toHaveAttribute('data-running', 'false');
            await page
              .getByLabel('New password', { exact: true })
              .pressSequentially('synthetic draft', { delay: 35 });
            await page
              .getByRole('button', { name: 'Cancel', exact: true })
              .click();
          }
          const elapsed = await page.evaluate(
            (start) => performance.now() - start,
            started,
          );
          await page.waitForTimeout(Math.max(0, 16000 - elapsed));
          const raw = await page.evaluate((start) => {
            const d = window.__accountLab;
            return {
              duration: performance.now() - start,
              events: d.events.filter((e) => e.start >= start),
              tasks: d.tasks.filter((e) => e.start >= start),
              shifts: d.shifts,
              frames: d.frames.filter((t) => t >= start),
              gpu: d.gpu.map((g) => ({
                renderer: g.renderer,
                draws: g.draws.filter((t) => t >= start),
                live: g.live,
                connected: g.canvas.isConnected,
              })),
              pendingRendererFrames: [...d.pending.values()].filter(
                (callback) => d.gpu.some((g) => g.callbacks.has(callback)),
              ).length,
            };
          }, started);
          const drawTimes = raw.gpu
            .flatMap((g) => g.draws)
            .sort((a, b) => a - b);
          const frameIntervals = intervals(raw.frames),
            drawIntervals = intervals(drawTimes);
          const result = {
            route,
            repeat,
            mode,
            durationMs: raw.duration,
            renderer: raw.gpu[0]?.renderer,
            eventTimingSamples: raw.events.length,
            eventLatencyP95Ms: percentile(
              raw.events.map((e) => e.duration),
              0.95,
            ),
            eventLatencyMaxMs: Math.max(
              0,
              ...raw.events.map((e) => e.duration),
            ),
            longTaskCount: raw.tasks.length,
            longTaskTotalMs: raw.tasks.reduce((sum, e) => sum + e.duration, 0),
            longestTaskMs: Math.max(0, ...raw.tasks.map((e) => e.duration)),
            cls: cls(raw.shifts),
            rafIntervalP50Ms: percentile(frameIntervals, 0.5),
            rafIntervalP95Ms: percentile(frameIntervals, 0.95),
            drawSubmissions: drawTimes.length,
            drawIntervalP50Ms: percentile(drawIntervals, 0.5),
            drawIntervalP95Ms: percentile(drawIntervals, 0.95),
            pendingRendererFrames: raw.pendingRendererFrames,
          };
          results.push(result);
          assert.ok(result.cls <= 0.1, 'CLS acceptance');
          assert.ok(
            result.pendingRendererFrames <= 1,
            'No duplicate renderer loops',
          );
          if (mode === 'aurora') {
            await expect(layer).toHaveAttribute('data-status', 'ready');
            assert.ok(drawTimes.length > 100, 'Actual shader submissions');
          } else
            assert.equal(
              drawTimes.length,
              0,
              'Static performs no shader submissions',
            );
          console.log('Production account lab: ' + JSON.stringify(result));
        }
      }
    }
    // Lifecycle checks use the same actual production component, not a mock renderer.
    await page.goto(origin + '/settings/account');
    await expect(layer).toHaveAttribute('data-status', 'ready');
    await page
      .getByRole('button', { name: 'Change password', exact: true })
      .click();
    await expect(layer).toHaveAttribute('data-running', 'false');
    const draws = () =>
      page.evaluate(() =>
        window.__accountLab.gpu.reduce((sum, g) => sum + g.draws.length, 0),
      );
    await page.waitForTimeout(200);
    let count = await draws();
    await page.waitForTimeout(500);
    assert.equal(await draws(), count);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(layer).toHaveAttribute('data-running', 'true');
    safeguards.push('Password dialog stops and resumes GPU draws');
    const foreground = await lab.newPage();
    await foreground.goto(origin + '/login');
    await foreground.bringToFront();
    // Browser window/tab activation is recorded, never relabel synthetic visibility as actual.
    const hidden = await page.evaluate(() => document.hidden);
    if (hidden) {
      await expect(layer).toHaveAttribute('data-running', 'false');
      safeguards.push('Actual tab hiding pauses rendering');
    } else
      safeguards.push(
        'Headless tab activation did not produce document.hidden; actual tab hiding unverified',
      );
    await foreground.close();
    await page.bringToFront();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(layer.locator('canvas')).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(layer).toHaveAttribute('data-status', 'ready');
    safeguards.push(
      'Live reduced-motion preference disposes and recreates renderer',
    );
    await page.setViewportSize({ width: 390, height: 400 });
    await page.evaluate(() =>
      scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect(layer).toHaveAttribute('data-running', 'false');
    await page.waitForTimeout(200);
    count = await draws();
    await page.waitForTimeout(500);
    assert.equal(await draws(), count);
    await page.evaluate(() => scrollTo(0, 0));
    await expect(layer).toHaveAttribute('data-running', 'true');
    safeguards.push('Offscreen scroll pauses and resumes');
    await page.evaluate(() =>
      document
        .querySelector('[data-status] canvas')
        .getContext('webgl2')
        .getExtension('WEBGL_lose_context')
        .loseContext(),
    );
    await expect(layer.locator('canvas')).toHaveCount(0);
    safeguards.push('Actual context loss falls back');
    await page.goto(origin + '/profile');
    await expect(layer).toHaveAttribute('data-status', 'ready');
    await page.goto(origin + '/login');
    await page.waitForTimeout(300);
    // Document navigation replaces the JS realm; use a same-document route transition for disposal evidence.
    await page.goto(origin + '/profile');
    await expect(layer).toHaveAttribute('data-status', 'ready');
    await page
      .getByRole('navigation', { name: 'Personal navigation' })
      .getByRole('link', { name: 'Account settings', exact: true })
      .click();
    await expect(page).toHaveURL(origin + '/settings/account');
    await page.waitForTimeout(500);
    const retired = await page.evaluate(() =>
      window.__accountLab.gpu
        .filter((g) => !g.canvas.isConnected)
        .map((g) => g.live),
    );
    assert.ok(
      retired.length && retired.every((live) => live === 0),
      'Disposed GPU resources after client navigation',
    );
    safeguards.push(
      'Client navigation deletes all tracked Aurora GPU resources',
    );
    fs.writeFileSync(
      path.join(
        evidence,
        process.env.FRAME_ACCOUNT_LIFECYCLE_ONLY === 'true'
          ? 'lifecycle.json'
          : 'performance.json',
      ),
      JSON.stringify(
        {
          definitions: {
            environment:
              'Chrome production build, 1440x900 DPR1, no CPU/network throttle, same disposable password user',
            repetitions:
              '3 per mode per route; alternating mode order; 3s warm-up then 16s measured workload',
            latency:
              'Browser Event Timing duration (>=16ms reporting threshold), laboratory only; not field INP',
            cadence:
              'RAF scheduling and actual WebGL draw submission intervals; not verified display FPS',
            cls: 'Maximum non-recent-input 1s-gap/5s session window',
          },
          browser: browser.version(),
          results,
          safeguards,
        },
        null,
        2,
      ),
    );
    return { results, safeguards };
  } finally {
    await lab.close();
  }
};
// Reuse the same instrumentation for focused failure/lifecycle diagnostics.
module.exports.observe = observe;
