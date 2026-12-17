const fs = require('node:fs');
const path = require('node:path');
const data = require('./plan.cjs');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
function scene(image, cove = 'crescent.png') {
  const [x, y, w, h] = data.cove;
  const crop =
    'left:' +
    (x * 100) / data.width +
    '%;top:' +
    (y * 100) / data.height +
    '%;width:' +
    (w * 100) / data.width +
    '%;height:' +
    (h * 100) / data.height +
    '%';
  return read('scene.html')
    .replace('__CROP__', crop)
    .replace('__DATA__', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
    .replace('__IMAGE__', () => image)
    .replace('__COVE__', () => cove)
    .replace('__STYLE__', () => read('plan.css'))
    .replace('__SCRIPT__', () => read('view.js'));
}
function page(image, cove) {
  return (
    '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>섬 배치 시안 · 다이노파크</title>' +
    '<style>body{margin:0;background:#092638;}main{max-width:1816px;margin:0 auto}</style></head><body><main>' +
    scene(image, cove) +
    '</main></body></html>'
  );
}
module.exports = { scene, page };
