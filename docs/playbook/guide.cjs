const fs = require('node:fs');
const assert = require('node:assert/strict');
const { html: parser } = require('prettier/plugins/html').parsers;

// Each section is a reading unit. Fragment ids also power bookmarks and the name index.
module.exports = function readGuide(data, published) {
  const assets = new Set([...Object.values(published), ...data.buildings.map((b) => b.preview)]);
  const catalogLinks = new Set([
    'island-plan.html',
    'island-plan.html#branch',
    'ecosystem.html',
    ...data.areas.flatMap((a) => a.targets.map((t) => 'ecosystem.html#fixed-' + t.spotId)),
    ...data.dinosaurs.map((d) => '#dino/' + d.id),
    ...data.buildings.map((b) => '#building/' + b.id),
  ]);
  const illustrate = require('./guide-media.cjs')(data);
  const tables = require('./guide-tables.cjs')(data);
  const dir = 'docs/playbook/guide/';
  const topics = [],
    anchors = Object.create(null),
    links = [],
    media = new Set();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.html'))
    .sort();
  const allowed = new Set(
    'details summary span p strong em h2 h3 ul ol li a figure figcaption img div table thead tbody tr th td br code'.split(
      ' ',
    ),
  );
  for (const file of files) {
    assert.match(file, /^(\d\d|index)\.html$/);
    const chapter = file === 'index.html' ? '12' : file === '00.html' ? '' : file.slice(0, 2);
    const source = illustrate(file, tables.render(fs.readFileSync(dir + file, 'utf8')));
    const root = parser.parse(source, {});
    const elements = (node) =>
      node.children.filter((c) => c.kind !== 'comment' && !(c.kind === 'text' && !c.value.trim()));
    function anchor(id, owner) {
      assert.match(id, /^[\w-]+$/);
      assert(!Object.hasOwn(anchors, id), file + ' 중복된 위치 ' + id);
      anchors[id] = owner;
    }
    function inspect(node, owner) {
      if (node.kind === 'text' || node.kind === 'comment') return;
      assert(allowed.has(node.name), file + ' 지원하지 않는 태그 ' + node.name);
      for (const { name, value } of node.attrs) {
        assert.match(name, /^(id|class|scope|href|src|alt|loading|target|rel|colspan|rowspan)$/);
        if (name === 'id') anchor(value, owner);
        if (name === 'href' && value.startsWith('#guide/')) links.push([file, value.slice(7)]);
        else if (name === 'href' && catalogLinks.has(value)) continue;
        else if (name === 'href' || name === 'src') {
          assert(
            assets.has(value) && /^art\/[\w/-]+\.(png|webp)$/.test(value),
            file + ' 에셋 누락 ' + value,
          );
          media.add(value);
        }
      }
      for (const child of node.children) inspect(child, owner);
    }
    for (const section of elements(root)) {
      assert.equal(section.name, 'section', file);
      const id = section.attrs.find((a) => a.name === 'id')?.value;
      anchor(id, id);
      const [head, ...body] = elements(section);
      assert(head?.name === 'h1' && body.length, file + ' 제목 또는 본문 누락 ' + id);
      assert(
        head.children.every((n) => n.kind === 'text'),
        file + ' 제목은 텍스트만 사용하세요',
      );
      const title = head.children
        .map((n) => n.value)
        .join('')
        .trim()
        .replaceAll('&amp;', '&')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>');
      assert(title, id);
      for (const node of body) inspect(node, id);
      const html = source
        .slice(head.sourceSpan.end.offset, section.endSourceSpan.start.offset)
        .trim();
      topics.push({ id, chapter, title, html });
    }
  }
  tables.verify();
  for (const [file, id] of links) assert(anchors[id], file + ' 끊어진 링크 ' + id);
  for (const id of ['cover', 'quick', 'index', 'help', 'start', 'harbor', 'growth', 'missions'])
    assert(anchors[id] === id, '필수 안내 누락 ' + id);
  for (let i = 1; i <= 12; i++) {
    const id = String(i).padStart(2, '0');
    assert(
      topics.some((t) => t.chapter === id && t.id === id),
      '장 누락 ' + id,
    );
  }

  console.log(
    '플레이 가이드',
    topics.length,
    '개 항목, 본문 링크',
    links.length,
    '개, 그림',
    media.size,
    '개',
  );
  return { topics, anchors };
};
