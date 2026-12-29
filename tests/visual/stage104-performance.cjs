// Controlled local laboratory samples, not field Web Vitals or certification.
// Reuses the supplied server. No response/image mocks or production changes.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const origin = process.env.FRAME_LAB_ORIGIN || 'http://127.0.0.1:3000';
const mode = process.env.FRAME_LAB_MODE || 'development';
const out = path.resolve('tmp/10.4-' + mode);
fs.mkdirSync(out, { recursive: true });
const report = {
  mode,
  origin,
  methodology:
    'Chromium, DPR1, normal motion, no CPU/network throttle; fresh browser context per navigation; server routes primed outside samples; 3-second post-DOMContentLoaded observation window. Input observations group Event Timing by interactionId and retain per-category results. Real provider/artwork variability remains.',
  samples: [],
  input: [],
  failures: [],
};
function observe() {
  const data = (window.__stage104 = {
    lcp: [],
    events: [],
    tasks: [],
    supported: PerformanceObserver.supportedEntryTypes,
  });
  window.__stage104Drain = [];
  for (const type of ['largest-contentful-paint', 'event', 'longtask']) {
    if (!data.supported.includes(type)) continue;
    const append = (entries) => {
      for (const e of entries) {
        if (type === 'largest-contentful-paint')
          data.lcp.push({
            start: e.startTime,
            load: e.loadTime,
            render: e.renderTime,
            size: e.size,
            url: e.url,
            element: e.element?.outerHTML.slice(0, 400),
          });
        if (type === 'event' && e.interactionId)
          data.events.push({
            start: e.startTime,
            duration: e.duration,
            processingStart: e.processingStart,
            processingEnd: e.processingEnd,
            name: e.name,
            id: e.interactionId,
          });
        if (type === 'longtask')
          data.tasks.push({ start: e.startTime, duration: e.duration });
      }
    };
    const observer = new PerformanceObserver((list) =>
      append(list.getEntries()),
    );
    observer.observe({
      type,
      buffered: true,
      ...(type === 'event' ? { durationThreshold: 16 } : {}),
    });
    window.__stage104Drain.push(() => append(observer.takeRecords()));
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const save = () =>
  fs.writeFileSync(
    path.join(out, 'evidence.json'),
    JSON.stringify(report, null, 2),
  );
async function main() {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    report.browser = browser.version();
    // Prime route compilation/server runtime, not a browser cache.
    for (const route of [
      '/',
      '/search?q=Alien',
      '/discover?genreId=18&sort=rated',
    ]) {
      const r = await fetch(origin + route, {
        signal: AbortSignal.timeout(60000),
      });
      await r.arrayBuffer();
    }
    for (const width of [1440, 390]) {
      for (const route of [
        '/',
        '/search?q=Alien',
        '/discover?genreId=18&sort=rated',
      ]) {
        for (let index = 0; index < 3; index++) {
          const context = await browser.newContext({
            viewport: { width, height: 900 },
            deviceScaleFactor: 1,
            reducedMotion: 'no-preference',
            serviceWorkers: 'block',
          });
          const page = await context.newPage();
          const sample = {
            width,
            route,
            index,
            errors: [],
            failedRequests: [],
          };
          try {
            await page.addInitScript(observe);
            page.on('pageerror', (e) =>
              sample.errors.push(e.message.slice(0, 300)),
            );
            page.on('requestfailed', (r) =>
              sample.failedRequests.push({
                host: new URL(r.url()).host,
                path: new URL(r.url()).pathname,
                reason: r.failure()?.errorText,
              }),
            );
            const response = await page.goto(origin + route, {
              waitUntil: 'domcontentloaded',
              timeout: 60000,
            });
            sample.status = response.status();
            await page.waitForTimeout(3000);
            sample.raw = await page.evaluate(() => {
              window.__stage104Drain.forEach((fn) => fn());
              const navigation = performance.getEntriesByType('navigation')[0];
              const resources = performance
                .getEntriesByType('resource')
                .map((e) => ({
                  name: e.name,
                  type: e.initiatorType,
                  start: e.startTime,
                  duration: e.duration,
                  responseEnd: e.responseEnd,
                  transfer: e.transferSize,
                  encoded: e.encodedBodySize,
                }));
              const canvas = document.querySelector('canvas');
              const gl = canvas?.getContext('webgl2');
              const ext = gl?.getExtension('WEBGL_debug_renderer_info');
              return {
                ...window.__stage104,
                navigation: {
                  ttfb: navigation.responseStart,
                  responseEnd: navigation.responseEnd,
                  domContentLoaded: navigation.domContentLoadedEventEnd,
                },
                resources,
                images: [...document.images].map((i) => ({
                  src: i.currentSrc,
                  complete: i.complete,
                  width: i.naturalWidth,
                  loading: i.loading,
                  priority: i.fetchPriority,
                })),
                headings: [...document.querySelectorAll('h1,h2')].map(
                  (e) => e.textContent,
                ),
                renderer: ext
                  ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
                  : null,
              };
            });
            sample.lcp = sample.raw.lcp.at(-1) || null;
            sample.scriptRequests = sample.raw.resources.filter(
              (r) => r.type === 'script',
            ).length;
            sample.scriptEncodedBytes = sample.raw.resources
              .filter((r) => r.type === 'script')
              .reduce((n, r) => n + r.encoded, 0);
            if (index === 0)
              await page.screenshot({
                path: path.join(
                  out,
                  `${width}-${route === '/' ? 'home' : route.startsWith('/search') ? 'search' : 'discover'}.png`,
                ),
              });
            console.log(
              'SAMPLE',
              JSON.stringify({
                width,
                route,
                index,
                ttfb: sample.raw.navigation.ttfb,
                lcp: sample.lcp?.start,
                element: sample.lcp?.element?.slice(0, 90),
                scripts: sample.scriptRequests,
              }),
            );
          } catch (error) {
            sample.failure = error.message.slice(0, 500);
            report.failures.push({
              width,
              route,
              index,
              failure: sample.failure,
            });
          } finally {
            report.samples.push(sample);
            await context.close();
            save();
          }
        }
      }
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: 'no-preference',
      });
      try {
        const page = await context.newPage();
        await page.addInitScript(observe);
        await page.goto(origin, {
          waitUntil: 'domcontentloaded',
          timeout: 60000,
        });
        await page
          .getByRole('button', { name: 'Drama', exact: true })
          .waitFor({ timeout: 15000 });
        await page
          .getByRole('button', { name: 'Pause featured films', exact: true })
          .click({ timeout: 15000 });
        const actions = [];
        async function action(category, work) {
          const start = await page.evaluate(() => performance.now());
          await work();
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              ),
          );
          await sleep(220);
          actions.push({
            category,
            start,
            end: await page.evaluate(() => performance.now()),
          });
        }
        for (let i = 0; i < 30; i++)
          await action('genre', () =>
            page
              .getByRole('button', {
                name: i % 2 ? 'Comedy' : 'Drama',
                exact: true,
              })
              .click(),
          );
        for (let i = 0; i < 6; i++) {
          await action('disclosure', () =>
            page.getByText('View selected films', { exact: false }).click(),
          );
          await action('dot', () =>
            page
              .getByRole('button', {
                name: new RegExp(`^Show featured film ${i % 2 ? 1 : 2} of`),
              })
              .click(),
          );
          await action('rail', () =>
            page
              .getByRole('button', {
                name: i % 2 ? 'Previous Trending Now' : 'Next Trending Now',
                exact: true,
              })
              .click(),
          );
          if (width < 768) {
            await action('mobile-menu', () =>
              page
                .getByRole('button', { name: 'Open navigation', exact: true })
                .click(),
            );
            await action('menu-escape', () => page.keyboard.press('Escape'));
          }
        }
        await sleep(300);
        const raw = await page.evaluate(() => {
          window.__stage104Drain.forEach((fn) => fn());
          return window.__stage104;
        });
        const categories = {};
        for (const category of [...new Set(actions.map((a) => a.category))]) {
          const windows = actions.filter((a) => a.category === category);
          const durations = windows.map((a) => {
            const interactions = new Map();
            for (const e of raw.events.filter(
              (e) => e.start >= a.start && e.start <= a.end,
            ))
              interactions.set(
                e.id,
                Math.max(e.duration, interactions.get(e.id) || 0),
              );
            return {
              ...a,
              interactions: [...interactions.values()],
              events: raw.events.filter(
                (e) => e.start >= a.start && e.start <= a.end,
              ),
              longtasks: raw.tasks.filter(
                (e) => e.start + e.duration >= a.start && e.start <= a.end,
              ),
            };
          });
          const values = durations
            .flatMap((d) => d.interactions)
            .sort((a, b) => a - b);
          categories[category] = {
            actions: windows.length,
            reportedInteractions: values.length,
            below16msOrUnreportedActions: durations.filter(
              (d) => !d.interactions.length,
            ).length,
            p95ReportedMs: values[Math.ceil(values.length * 0.95) - 1] ?? null,
            maxReportedMs: values.at(-1) ?? null,
            durations,
          };
        }
        report.input.push({ width, categories, raw });
        console.log(
          'INPUT',
          width,
          JSON.stringify(
            Object.fromEntries(
              Object.entries(categories).map(([k, v]) => [
                k,
                {
                  p95: v.p95ReportedMs,
                  max: v.maxReportedMs,
                  n: v.reportedInteractions,
                },
              ]),
            ),
          ),
        );
      } catch (error) {
        report.failures.push({ width, input: error.message.slice(0, 500) });
      } finally {
        await context.close();
        save();
      }
    }
  } catch (error) {
    report.failures.push({ fatal: error.message.slice(0, 500) });
    process.exitCode = 1;
  } finally {
    await browser?.close();
    save();
    console.log(
      'RESULT',
      JSON.stringify({
        samples: report.samples.length,
        input: report.input.length,
        failures: report.failures,
      }),
    );
  }
}
main();
