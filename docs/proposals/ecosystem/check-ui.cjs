// Run node docs/proposals/ecosystem/check-ui.cjs after building the web book.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('@playwright/test');
const { areas, animals, current, scenarios, slots } = require('./model.cjs');
const odds = require('./odds.cjs');

async function check() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto(
      pathToFileURL(path.resolve(__dirname, '../../playbook/dist/ecosystem.html')).href,
    );
    const find = (selector) => page.locator(selector);
    const tap = (selector) => find(selector).click();
    async function tab(id) {
      await tap(`nav [data-tab="${id}"]`);
      assert(await find('#' + id).isVisible(), id);
    }
    async function fits(label) {
      const [width, content] = await page.evaluate(() => [
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
      ]);
      assert(content <= width + 1, `${label} overflows at ${width}px (${content}px)`);
    }
    async function table(spot, rates) {
      assert((await find('#name h2').innerText()).includes(spot.name), spot.id);
      const rows = await find('#results .result').evaluateAll((els) =>
        els.map((el) => [
          el.querySelector('.animal strong').innerText,
          el.querySelector('.rate b').innerText,
          el.classList.contains('locked'),
        ]),
      );
      assert.deepEqual(
        rows,
        spot.ids.map((id, i) => [animals[id].name, rates[i] / 100 + '%', !rates[i]]),
        spot.id,
      );
      assert.match(
        await find('#results .sum').innerText(),
        rates.some(Boolean) ? /100%/ : /후보 없음 · 결제 전 파견 중지/,
      );
    }

    await tab('field');
    await tap('[data-skill="3"]');
    await tap('[data-stage="3"]');
    let visited = 0;
    for (const area of areas) {
      await tap(`#areas [data-area="${area.id}"]`);
      assert.equal(await find('#pins [data-spot]').count(), 8, area.id);
      for (const spot of area.spots) {
        await tap(`#places [data-spot="${spot.id}"]`);
        assert.equal(await find('#pins [aria-pressed="true"]').getAttribute('data-spot'), spot.id);
        await table(
          spot,
          slots[spot.stars - 1].map((row) => row[2]),
        );
        await fits(spot.id);
        visited++;
      }
    }
    assert.equal(visited, 40);

    const canyonId = 'submarine-canyon';
    const sea = areas.find((a) => a.spots.some((s) => s.id === canyonId));
    const canyon = sea.spots.find((s) => s.id === canyonId);
    await tap(`#areas [data-area="${sea.id}"]`);
    await tap(`#pins [data-spot="${canyonId}"]`);
    await tap('[data-skill="1"]');
    await tap('[data-stage="0"]');
    await table(canyon, [5882, 4118, 0, 0, 0, 0, 0, 0, 0, 0]);
    await tap('[data-skill="3"]');
    await tap('[data-stage="3"]');
    const full = [3000, 2100, 1400, 1000, 800, 600, 400, 300, 250, 150];
    await table(canyon, full);
    await find('#focus').selectOption('9');
    await table(canyon, odds(slots[2], 3, 3, [], 9));
    assert.equal(await find('.chosen .rate b').innerText(), '10%');
    assert(
      (await find('#name .fee').innerText()).includes(Math.ceil(canyon.minutes * 1.25) + '분'),
    );
    await tap('#eligibility summary');
    await find('[data-access="helicoprion"]').uncheck();
    await table(canyon, odds(slots[2], 3, 3, [9]));
    assert.equal(await find('#focus').inputValue(), '-1');
    assert.equal(await find('#focus option[value="9"]').count(), 0);
    await fits('eligibility');
    await tap('#clear');
    await table(canyon, full);
    await tap('[data-skill="1"]');
    await tap('[data-stage="0"]');
    for (const id of canyon.ids.slice(0, 2)) await find(`[data-access="${id}"]`).uncheck();
    await table(canyon, Array(10).fill(0));
    assert.equal(await find('#focus').count(), 0);
    await tap('#clear');

    await tab('list');
    const names = () => find('#roster article > div:first-child > b').allTextContents();
    const all = Object.values(animals);
    assert.equal(await find('#roster article').count(), 200);
    assert.deepEqual(new Set(await names()), new Set(all.map((d) => d.name)));
    await find('#origin').selectOption('new');
    assert.equal(await find('#roster article').count(), 132);
    assert.deepEqual(
      new Set(await names()),
      new Set(all.filter((d) => !d.existing).map((d) => d.name)),
    );
    await find('#query').fill('HELICOPRION');
    assert.deepEqual(await names(), [animals.helicoprion.name]);
    await find('#origin').selectOption('');
    await find('#query').fill(canyon.name);
    assert.deepEqual(new Set(await names()), new Set(canyon.ids.map((id) => animals[id].name)));
    await find('#query').fill(animals.tylosaurus.name);
    assert.deepEqual(await names(), [animals.tylosaurus.name]);
    await tap(`#roster [data-spot="${canyonId}"]`);
    await table(canyon, full);
    await tab('list');
    await find('#query').fill('');
    await tab('growth');
    assert.deepEqual(
      await find('#growthRows tbody tr').evaluateAll((rows) =>
        rows.map((row) =>
          [...row.querySelectorAll('td')].map((cell) => parseInt(cell.innerText, 10)),
        ),
      ),
      scenarios.map((s) => [s.available, ...s.region, s.count]),
    );

    await tab('fixed');
    const selected = new Set();
    for (const area of current) {
      await find('#fixedArea').selectOption(area.id);
      for (const spot of area.spots) {
        await find('#fixedSpot').selectOption(spot.id);
        assert.equal(await find('#fixedSpot').inputValue(), spot.id);
        const missions = await find('#missions article').allTextContents();
        assert.equal(missions.length, spot.targets.length, spot.id);
        for (const [i, target] of spot.targets.entries()) {
          assert(missions[i].includes(target.title), spot.id + ' ' + target.title);
          assert(missions[i].includes(target.reward), spot.id + ' ' + target.reward);
        }
        await fits(spot.id);
        selected.add(spot.id);
      }
    }
    assert.equal(selected.size, 80);
    for (const [width, height] of [
      [320, 640],
      [390, 844],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      for (const id of ['field', 'list', 'growth', 'fixed']) {
        await tab(id);
        await fits(id);
      }
    }
    await page.goto(
      pathToFileURL(path.resolve(__dirname, '../../playbook/dist/ecosystem.html')).href +
        '#fixed-dry-riverbed',
    );
    await page.reload();
    assert.equal(await find('#fixedSpot').inputValue(), 'dry-riverbed');
    const unlock = await find('#missions .unlock').first().innerText();
    for (const text of [
      '해금 조건',
      '공통 진행',
      '첫 스테고케라톱스 수령',
      '이 종에 필요한 연구',
      'DNA 연구소 Lv.5',
      '일반 육식 원종 조사 Lv.2',
    ])
      assert(unlock.includes(text), text);
    for (const [spotId, lab, name] of [
      ['reed-channel', 6, '노토사우루스'],
      ['offshore-reef', 8, '크로노사우루스'],
    ]) {
      await page.goto(
        pathToFileURL(path.resolve(__dirname, '../../playbook/dist/ecosystem.html')).href +
          '#fixed-' + spotId,
      );
      await page.reload();
      assert.equal(await find('#fixedSpot').inputValue(), spotId);
      const missions = await find('#missions').innerText();
      assert(missions.includes(name) && missions.includes('DNA 연구소 Lv.' + lab), spotId);
    }
    assert.deepEqual(errors, []);
    console.log(
      'Ecosystem UI passed: 40 discovery spots, canyon tracking and eligibility, ' +
        '200 species (132 new), 80 fixed spots, 3 mobile viewports.',
    );
  } finally {
    await browser.close();
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
