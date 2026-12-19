import { firstChoice, newWindow } from './policy-traffic-windows';

test('전시 2~200곳의 597개 구간에서 소규모 표본과 실제 저조, 회복을 구별한다', () => {
  for (let count = 2; count <= 200; count++) {
    const n = Math.max(100, 20 * count);
    const expected = n / count;
    const w = newWindow(0);
    const low = Math.floor(expected * 0.6);
    const quota = Math.ceil(expected * 0.85 - 1e-9) - low;
    const feed = (visits: number) => {
      for (let i = 0; i < n; i++) {
        firstChoice(w, i, 1 / count, true, 1 / count, i < visits, false, true);
        if (i === n - 2) expect(w.n).toBe(n - 1);
      }
      expect(w.last?.expected).toBeCloseTo(expected);
    };
    feed(low);
    expect(w.status).toBe('low');
    expect(w.quota).toBe(0);
    feed(low);
    expect(w.status).toBe('direct');
    expect(w.quota).toBe(quota);
    feed(low + quota);
    expect(w.status).toBe('recovered');
    expect(w.quota).toBe(0);
  }
});
