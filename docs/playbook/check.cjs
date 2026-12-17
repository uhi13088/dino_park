const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const { sourceRevision } = require('./freshness.cjs');
const root = path.join(__dirname, 'dist');
const local = pathToFileURL(path.join(root, 'index.html')).href;
const base = process.argv[2] || local;
const data = JSON.parse(
  fs.readFileSync(path.join(root, 'book.js'), 'utf8').slice('window.BOOK='.length),
);
assert.equal(data.revision, sourceRevision(), '웹북 원본이 변경됐습니다. 다시 생성하세요.');
assert.equal(fs.readFileSync(path.join(root, 'revision.txt'), 'utf8').trim(), data.revision);
assert.equal(data.leaders.length, 8);
assert.equal(data.figures.length, 50);
assert.equal(data.tech.flatMap((tech) => tech.ranks).length, 239);

const currentFiles = fs
  .readdirSync(path.join(__dirname, '../current'))
  .filter((name) => name.endsWith('.md'))
  .map((name) => 'docs/current/' + name)
  .sort();
assert.deepEqual(
  Object.values(data.docs)
    .map((doc) => doc.file)
    .filter((file) => file.startsWith('docs/current/'))
    .sort(),
  currentFiles,
);
for (const key of ['clay-3d', 'clay-facilities', 'clay-para', 'clay-wildwood'])
  assert(data.docs[key]?.sections.length, key);
const clay = data.docs['clay-3d'].sections.map((section) => section.html).join('');
for (const image of ['live-park.png', 'live-gate.png']) {
  assert(clay.includes('href="art/' + image + '"'), image);
  assert(fs.statSync(path.join(root, 'art', image)).size > 0, image);
}

// Reconstruct the targets from the published HTML. A dangling entry in the
// name index must fail even when its owner chapter is still present.
const { topics, anchors } = data.guide;
assert.equal(topics.length, 275);
const targets = new Map();
const links = [];
const pictures = new Set();
for (const { id, html } of topics) {
  for (const name of [id, ...Array.from(html.matchAll(/\sid="([^"]+)"/g), (m) => m[1])]) {
    assert(!targets.has(name), '중복된 위치 ' + name);
    targets.set(name, id);
  }
  for (const [, attribute, target] of html.matchAll(/\b(href|src)="([^"]+)"/g)) {
    if (attribute === 'href' && target.startsWith('#guide/')) {
      links.push([id, target.slice(7)]);
    } else {
      if (attribute === 'href' && /^#(dino|building)\//.test(target)) {
        const [group, key] = target.slice(1).split('/');
        const source = group === 'dino' ? data.dinosaurs : data.buildings;
        assert(
          source.some((o) => o.id === key && o.directions?.length === 4),
          target,
        );
        continue;
      }
      if (target.startsWith('ecosystem.html#fixed-')) {
        const id = target.slice('ecosystem.html#fixed-'.length);
        assert(data.areas.some((a) => a.targets.some((t) => t.spotId === id)), target);
        assert.equal(attribute, 'href');
        assert(fs.statSync(path.join(root, 'ecosystem.html')).size > 0);
        continue;
      }
      if (['island-plan.html', 'island-plan.html#branch', 'ecosystem.html'].includes(target)) {
        assert.equal(attribute, 'href');
        assert(fs.statSync(path.join(root, target.split('#')[0])).size > 0);
        continue;
      }
      assert.match(target, /^art\/[\w/-]+\.(png|webp)$/i);
      if (attribute === 'src') pictures.add(target);
      assert(fs.statSync(path.join(root, target)).size > 0, target);
    }
  }
}
assert.deepEqual(anchors, Object.fromEntries(targets));
const branchGuide = topics.find(({ id }) => id === anchors['park-branch'])?.html;
assert(branchGuide?.includes('부지만 매입') && branchGuide.includes('지점 재개장'));
const island = require('../proposals/island-masterplan/plan.cjs');
const branchSample = island.parcels.find((p) => p.name === '층층 암릉 7');
for (const vehicle of Object.values(island.branch.vehicles)) {
  const total = branchSample.price + branchSample.road.cost + vehicle.price;
  assert(branchGuide.includes(vehicle.name + ' ' + vehicle.seats + '석 구매'));
  assert(branchGuide.includes(total.toLocaleString('ko-KR') + '골드'));
  assert(branchGuide.includes('왕복당 ' + vehicle.goldPerTrip + '골드'));
}
assert(!topics.some(({ html }) => html.includes('새 지점은 기획 중')));
for (const [from, target] of links) assert(targets.has(target), from + ' → ' + target);
for (const item of [...data.dinosaurs, ...data.buildings.filter((o) => o.img), ...data.areas]) {
  assert(pictures.has(item.preview), '본문에 빠진 그림 ' + item.id);
}
for (const item of data.buildings.filter((o) => o.img)) {
  assert(item.img.endsWith('/design.png'));
  assert(!fs.existsSync(path.join(root, 'art', item.id, 'sheet.png')), '비교용 옛 그림 ' + item.id);
}
for (const relative of [
  'guide/image1.png',
  'art/banner.webp',
  'art/coast-concept.png',
  'art/park.webp',
  'shoreline.html',
]) {
  assert(!fs.existsSync(path.join(root, relative)), relative);
}
for (const [file, source] of [
  ['art/park.png', 'guide/crescent-bay.png'],
  ['art/island.webp', '../../apps/client/public/assets/environment/park-island-terrain.webp'],
  ['art/overworld.webp', '../../apps/client/public/assets/exploration/maps/overworld.webp'],
  ...data.areas.map((area) => [
    area.preview,
    '../../apps/client/public/assets/exploration/maps/' + area.id + '.webp',
  ]),
]) {
  assert(pictures.has(file));
  assert(
    fs.readFileSync(path.join(root, file)).equals(fs.readFileSync(path.join(__dirname, source))),
    file,
  );
}

const routes = [
  'home',
  'guide',
  'guide/camera',
  'guide/clay',
  'guide/after50',
  'guide/maps',
  'guide/facilities',
  ...topics.map((topic) => 'guide/' + topic.id),
  'book',
  'task',
  'dino',
  'building',
  'tech',
  'areas',
  'leaders',
  'figures',
  'art',
  'saved',
];
for (const [name, key] of Object.entries({
  doc: 'docs',
  dino: 'dinosaurs',
  building: 'buildings',
  tech: 'tech',
  leaders: 'leaders',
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

async function checkGuide(page) {
  await page.click('.navgroup a[href="#guide"]');
  await page.waitForSelector('.guide-shortcuts');
  assert.equal(await page.locator('main .chapter').count(), 12);
  await page.click('.guide-shortcuts a[href="#guide/start"]');
  await page.waitForSelector('.toc .here[href="#guide/start"]');
  assert.equal(await page.innerText('main h1'), topics.find((t) => t.id === 'start').title);
  await page.click('#side a[href="#guide/index"]');
  await page.fill('#index-search', 'GF-004');
  assert.equal(await page.innerText('#index-count'), '1건');
  const match = page.locator('.guide-index tr:not([hidden]) td a');
  const href = await match.getAttribute('href');
  const anchor = href.slice('#guide/'.length);
  const mia = data.figures.find((f) => f.id === 'GF-004').name;
  assert.equal(topics.find((t) => t.id === anchors[anchor]).title, mia);
  await match.click();
  await page.getByRole('heading', { level: 1, name: mia, exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, href);
  // The global search should also find names pointing inside another topic.
  await page.keyboard.press('Control+k');
  await page.fill('#query', '가로·세로 관람길');
  const term = page.locator('#results a[href^="#guide/"]').filter({ hasText: '이름 색인' }).first();
  const destination = await term.getAttribute('href');
  await term.click();
  await page.waitForSelector('#finder', { state: 'hidden' });
  const fragment = destination.slice('#guide/'.length);
  await page.waitForSelector('.guide-body #' + fragment, { state: 'attached' });
  assert.equal(new URL(page.url()).hash, destination);

  await page.click('#side a[href="#art"]');
  await page.waitForSelector('a[href="wildwood.html"]');
  await page.waitForSelector('a[href="island-plan.html"]');
  for (const [list, id, text] of [
    ['leaders', 'mateo', '공룡별 체험권'],
    ['figures', 'GF-004', '레벨별 효과와 훈련비'],
    ['tech', 'ops-entry', '연구 GP'],
  ]) {
    await page.click('.navgroup a[href="#' + list + '"]');
    await page.click('#listing a[href="#' + list + '/' + id + '"]');
    await page.waitForSelector('main .details');
    const entry = data[list].find((o) => o.id === id);
    assert.equal(await page.innerText('main h1'), entry.name);
    assert((await page.innerText('main')).includes(text), list + '/' + id);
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
    assert.equal(await page.evaluate(() => window.BOOK.revision), data.revision);
    assert.equal(await page.locator('main .chapter').count(), 12);
    assert.equal(await page.locator('.chapter-nav a').count(), 12);
    await page.click('.guide-shortcuts a[href="#guide/maps"]');
    await page.waitForSelector('main img[src="art/park.png"]');
    await page.waitForSelector('main a[href="island-plan.html"]');
    const branch = page.locator('main a[href="island-plan.html#branch"]').first();
    const [preview] = await Promise.all([page.waitForEvent('popup'), branch.click()]);
    await preview.locator('[data-advance="offer"]').waitFor({ timeout: 5000 });
    assert((await preview.locator('.trial-status').innerText()).includes('차량 별도 구매'));
    await preview.close();
    assert(
      await page.locator('main img[src="art/park.png"]').evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth > 1000;
      }),
    );
    await page.locator('main a[href="#guide/park-branch"]').first().click();
    await page.waitForSelector('#park-branch', { state: 'attached' });
    assert((await page.locator('main').innerText()).includes('부지만 매입'));
    await page.click('.brand');
    await page.click('.guide-shortcuts a[href="#guide/facilities"]');
    await page.waitForSelector('#facilities', { state: 'attached' });
    assert.equal(await page.locator('.facility-plates a').count(), 52);
    await page.click('.facility-plates a[href="#building/visitor-viewing-platform"]');
    await page.waitForSelector('.angles');
    assert.equal(await page.locator('.angles a').count(), 4);
    await page.click('.brand');
    await page.click('.guide-shortcuts a[href="#dino"]');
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
    await page.waitForURL(/#doc\/game-design\/4$/);
    await page.waitForSelector('.toc .here[href="#doc/game-design/4"]');
    assert((await page.locator('#s4').boundingBox()).y >= 70);
    await checkGuide(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('[data-do=menu]');
    await page.click('#side .brand');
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
            if (route.startsWith('guide/')) {
              const fragment = route.slice('guide/'.length);
              const owner = window.BOOK.guide.anchors[fragment];
              const topic = window.BOOK.guide.topics.find((t) => t.id === owner);
              if (fragment !== owner && !document.getElementById(fragment))
                failures.push([route, 'missing fragment']);
              if (
                !document.querySelector('main .guide-body') ||
                document.querySelector('main h1')?.textContent !== topic.title
              )
                failures.push([route, 'missing guide topic']);
            }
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
    assert.equal(await page.evaluate(() => window.BOOK.revision), data.revision);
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
