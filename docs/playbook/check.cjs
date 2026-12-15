const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const root = path.join(__dirname, 'dist');
const local = pathToFileURL(path.join(root, 'index.html')).href;
const base = process.argv[2] || local;
const data = JSON.parse(
  fs.readFileSync(path.join(root, 'book.js'), 'utf8').slice('window.BOOK='.length),
);
const routes = [
  'home',
  'book',
  'task',
  'dino',
  'building',
  'tech',
  'areas',
  'figures',
  'art',
  'saved',
];
for (const [name, key] of Object.entries({
  doc: 'docs',
  dino: 'dinosaurs',
  building: 'buildings',
  tech: 'tech',
  figures: 'figures',
  areas: 'areas',
  art: 'artbook',
  task: 'tasks',
})) {
  const items = Object.values(data[key]);
  const ids = new Set(items.map((o) => o.id || o.line));
  assert.equal(items.length, ids.size);
  for (const o of items) {
    routes.push(name + '/' + (o.id || o.line));
    for (const f of [o.preview, o.img, o.prompt, o.raw, ...(o.directions || [])].filter(Boolean))
      assert(fs.statSync(path.join(root, f)).size > 0, f);
    if (o.sections)
      for (const s of o.sections)
        for (const [, id, i] of s.html.matchAll(/href="#doc\/([^/"]+)(?:\/(\d+))?"/g))
          assert(data.docs[id]?.sections[i || 0], id);
  }
}
async function test() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 825 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    await page.goto(base);
    await page.locator('.hero').waitFor({ timeout: 5000 });
    await page.click('.quickitem.dino');
    await page.fill('#filter', '파라사우롤로푸스');
    assert.equal(await page.locator('.card').count(), 2);
    await page.click('.card:first-child');
    await page.click('[data-view$="03-back.png"]');
    assert.match(await page.getAttribute('#large img', 'src'), /03-back/);
    await page.click('[data-do=save]');
    await page.reload();
    await page.click('.navgroup a[href="#saved"]');
    await page.click('main .row');
    await page.waitForSelector('#large');
    assert.equal(await page.innerText('main h1'), '파라사우롤로푸스');
    await page.click('[data-do=save]');
    await page.keyboard.press('Control+k');
    await page.fill('#query', '정문');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#level1');
    await page.selectOption('#level0', '1');
    await page.selectOption('#level1', '2');
    const planned = data.buildings.find((o) => o.label === '정문').upgrade.levels[1][1];
    assert.equal(await page.innerText('#sum b:first-child'), planned.toLocaleString('ko-KR'));
    await page.click('.navgroup a[href="#task"]');
    await page.click('[data-filter="미완료"]');
    assert.equal(
      await page.locator('#listing .row').count(),
      data.tasks.filter((t) => !t.done).length,
    );
    await page.click('.navgroup a[href="#book"]');
    await page.click('a[href="#doc/game-design"]');
    await page.click('.toc a[href="#doc/game-design/4"]');
    await page.waitForURL('**/#doc/game-design/4');
    await page.waitForSelector('.toc .here[href="#doc/game-design/4"]');
    assert((await page.locator('#s4').boundingBox()).y >= 70);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('[data-do=menu]');
    await page.click('#side a[href="#home"]');
    await page.waitForSelector('.hero');
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 846 });
      const failed = await page.evaluate((routes) => {
        const failures = [];
        for (const route of routes) {
          try {
            history.replaceState(null, '', '#' + route);
            render();
            if (document.body.scrollWidth > innerWidth + 1 || !document.querySelector('main h1'))
              failures.push([route, document.body.scrollWidth]);
            if (
              /undefined|\[object Object\]|NaN/.test(document.querySelector('main').innerText) &&
              !route.startsWith('doc/') &&
              !route.startsWith('task/')
            )
              failures.push([route, 'invalid text']);
          } catch (e) {
            failures.push([route, e.message]);
          }
        }
        return failures;
      }, routes);
      console.log(width, routes.length, 'pages', failed.length, 'issues', failed.slice(0, 12));
      if (failed.length) errors.push(...failed.slice(0, 12));
    }
    await page.goto(local + '#dino/parasaurolophus');
    await page.waitForSelector('#large');
    assert(
      (await page.locator('#large img').evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth;
      })) > 500,
    );
    assert.deepEqual(errors.slice(0, 25), []);
    console.log('Interactions and offline document passed');
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
