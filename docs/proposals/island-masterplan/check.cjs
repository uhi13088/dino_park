// Exercise the built web book, including all mission choices and every parcel.
const { chromium } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
const data = require('./plan.cjs');

async function test() {
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(
      pathToFileURL(path.resolve(__dirname, '../../playbook/dist/island-plan.html')).href,
    );
    const size = await page.evaluate(async () =>
      Promise.all(
        [...document.images].map(async (img) => {
          await img.decode();
          return [img.naturalWidth, img.naturalHeight];
        }),
      ),
    );
    assert.deepEqual(size, [[data.width, data.height], data.cove.slice(2).map((n) => n * 3)]);
    for (const width of [320, 390, 540, 680, 736, 844, 1400]) {
      await page.setViewportSize({ width, height: 900 });
      const report = await page.evaluate(
        ({ areas, parcels, branch, checkAll }) => {
          const root = document.querySelector('#dino-isle');
          const find = (q) => root.querySelector(q);
          const tap = (key) => find('.modes [data-mode="' + key + '"]').click();
          const select = (key, v) => {
            const list = find('[data-select="' + key + '"]');
            list.value = v;
            list.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const requireText = (selector, str) => {
            if (!find(selector).textContent.includes(str)) throw Error('Missing ' + str);
          };
          const missed = [];
          function bounds(name) {
            if (root.scrollWidth > root.clientWidth + 1) missed.push(name + ' overflow');
            const frame = find('.map-frame').getBoundingClientRect();
            for (const p of root.querySelectorAll('.labels button,.dim,.road-label')) {
              const r = p.getBoundingClientRect();
              if (
                r.left < frame.left - 1 ||
                r.right > frame.right + 1 ||
                r.top < frame.top - 1 ||
                r.bottom > frame.bottom + 1
              )
                missed.push(name + ' clipped ' + p.textContent);
            }
          }
          tap('main');
          bounds('overview');
          find('.pin.start').click();
          bounds('scale');
          requireText('.below', '20 × 20');
          tap('spots');
          bounds('spots');
          let choices = 0;
          for (const a of areas) {
            find('.pin[data-area="' + a.id + '"]').click();
            bounds(a.id);
            if (root.querySelectorAll('.spot-pin').length !== 8) throw Error(a.id);
            if (checkAll)
              for (const [i, s] of a.spots.entries()) {
                find('.spot-pin[data-spot="' + i + '"]').click();
                requireText('.read b', s.name);
                for (const [j, m] of s.targets.entries()) {
                  if (j) select('goal', j);
                  requireText('.read', m.reward);
                  requireText('.read', m.condition);
                  requireText('.read', m.gold.toLocaleString('ko-KR') + '골드');
                  requireText('.read', m.fuel ? '연료 ' + m.fuel : '연료 없음');
                  choices++;
                }
              }
            find('.action[data-mode="spots"]').click();
          }
          tap('land');
          bounds('plots');
          if (root.querySelectorAll('.parcel').length !== parcels.length)
            throw Error('parcel count');
          const ps = new Map(parcels.map((p) => [p.id, p]));
          for (const p of checkAll ? parcels : parcels.slice(0, 1)) {
            select('plot', p.id);
            requireText('.read b', p.name);
            const total = p.route.reduce((s, id) => s + ps.get(id).price, 0);
            requireText(
              '.read',
              p.route.length + '필지 · ' + total.toLocaleString('ko-KR') + '골드',
            );
          }
          bounds('route');
          const action = (selector) => {
            const button = find(selector);
            if (!button || button.disabled) throw Error('Unavailable ' + selector);
            button.click();
          };
          const stage = (name) => action('[data-advance="' + name + '"]');
          tap('land');
          action('[data-expansion="branch"]');
          const sampleId = find('[data-select="plot"]').value;
          const sample = ps.get(sampleId);
          requireText('.labels', '본점');
          requireText('.labels', sample.name);
          requireText('.trial-status', '층층 암릉 7');
          requireText('.trial-status', '쓴 금액 0골드');
          const money = (n) => n.toLocaleString('ko-KR') + '골드';
          const { jeep, bus } = branch.vehicles;
          requireText('[data-expansion="branch"]', 'Lv.' + branch.unlockLevel);
          for (const vehicle of [jeep, bus])
            requireText('.trial-status', vehicle.name + ' ' + money(vehicle.price));
          if (checkAll) {
            for (const p of parcels) {
              select('plot', p.id);
              if (!p.road) {
                requireText('.below', '맞닿아');
                if (find('[data-advance]') || find('.link-road')) throw Error(p.id);
                continue;
              }
              requireText('.estimate', money(p.price));
              requireText('.estimate', money(p.road.cost));
              requireText('.estimate', p.road.length + '칸');
              if (!find('.link-road') || find('.parcel[fill="#ffe064"]'))
                throw Error('Branch road charged as a parcel ' + p.id);
            }
            select('plot', sampleId);
          }
          stage('offer');
          requireText('.trial-status', '쓴 금액 ' + money(sample.price));
          requireText('.trial-status', '부지 보유');
          requireText('[data-select="plot"] option:checked', '보유');
          action('[data-expansion="main"]');
          requireText('.read', '14필지 · 196,000골드');
          action('[data-expansion="branch"]');
          select('plot', parcels.find((p) => p.road && p.id !== sampleId).id);
          requireText('.trial-status', '쓴 금액 0골드');
          select('plot', sampleId);
          stage('owned');
          const spent = '쓴 금액 ' + money(sample.price + sample.road.cost);
          requireText('.trial-status', spent);
          requireText('.trial-status', '공사 중');
          requireText('.trial-status', '3시간 14분');
          if (!find('.link-road[stroke-dasharray]')) throw Error('Missing road preview');
          stage('building');
          requireText('.trial-status', '완공 · 미개장');
          requireText('.trial-status', '0명');
          if (find('.link-road[stroke-dasharray]') || !find('[data-advance="ready"]:disabled'))
            throw Error('Unexpected opening before dispatch');
          bounds('branch ready');
          requireText('[data-vehicle="jeep"]', money(jeep.price));
          requireText('[data-vehicle="bus"]', money(bus.price));
          requireText('[data-vehicle="jeep"]', '1명부터 출발');
          requireText('[data-vehicle="bus"]', '3명부터 출발');
          action('[data-vehicle="jeep"]');
          if (!find('[data-advance="ready"]:disabled')) throw Error('Opening without a path');
          action('[data-connect]');
          requireText('.trial-status', '관람길 연결 완료');
          requireText('.trial-status', '차량 구매 누계 ' + money(jeep.price));
          stage('ready');
          requireText('.trial-status', '개장 중');
          requireText('.trial-status', '지프');
          requireText('.trial-status', '운행비 누계 ' + money(jeep.goldPerTrip));
          requireText('.trial-status', '왕복 6분 52초');
          requireText('.trial-status', '약 35석');
          stage('open');
          requireText('.trial-status', '손님 귀환 중');
          if (find('[data-vehicle]')) throw Error('Vehicle change before passengers return');
          stage('returning');
          requireText('.trial-status', '귀환 완료');
          action('[data-vehicle="bus"]');
          action('[data-vehicle="jeep"]');
          requireText('.trial-status', '차량 구매 누계 ' + money(jeep.price + bus.price));
          action('[data-vehicle="bus"]');
          stage('closed');
          requireText('.trial-status', '단체버스');
          requireText('.trial-status', '약 105석');
          requireText('.trial-status', '운행비 누계 ' + money(jeep.goldPerTrip + bus.goldPerTrip));
          requireText(
            '.trial-status',
            '총지출 ' +
              money(
                sample.price +
                  sample.road.cost +
                  jeep.price +
                  bus.price +
                  jeep.goldPerTrip +
                  bus.goldPerTrip,
              ),
          );
          requireText('.trial-status', spent);
          bounds('branch open');
          action('[data-reset]');
          requireText('.trial-status', '쓴 금액 0골드');
          return { missed, choices };
        },
        { areas: data.areas, parcels: data.parcels, branch: data.branch, checkAll: width === 736 },
      );
      assert.deepEqual(report.missed, [], String(width) + 'px ' + report.missed.join(', '));
      if (width === 736)
        console.log(
          report.choices,
          'spot/mission choices,',
          data.parcels.length,
          'parcel comparisons, branch opening and reopening',
        );
    }
    assert.deepEqual(errors, []);
    console.log('Island plan layout checks passed at 7 widths');
  } finally {
    await b.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
