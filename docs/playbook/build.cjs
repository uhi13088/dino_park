const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
process.chdir(path.resolve(__dirname, '../..'));
const catalog = require('./catalog.cjs');
const extractDocs = require('./markdown.cjs');
const read = (f) => fs.readFileSync(f, 'utf8');
const json = (f) => JSON.parse(read(f));
const out = 'docs/playbook/.stage/',
  dist = 'docs/playbook/dist/';
const dest = (f) => {
  fs.mkdirSync(path.dirname(out + f), { recursive: true });
  return out + f;
};
const files = {};
function copy(file, name) {
  fs.copyFileSync(file, dest(name));
  files[file] = name;
  return name;
}
function thumb(file, name, size) {
  const old = dist + name;
  if (fs.existsSync(old) && fs.statSync(old).mtimeMs > fs.statSync(file).mtimeMs)
    fs.copyFileSync(old, dest(name));
  else execFileSync('magick', [file, '-thumbnail', size + '>', '-quality', '91', dest(name)]);
  return name;
}
const current = (name) => read('docs/current/' + name + '.md');
function rows(source, header) {
  const start = source.split('\n').findIndex((s) => s.startsWith('| ' + header + ' |'));
  assert(start >= 0, header);
  const lines = source.split('\n').slice(start + 2),
    result = [];
  for (const line of lines) {
    if (!line.startsWith('|')) break;
    result.push(
      line
        .slice(1, -1)
        .split('|')
        .map((s) => s.trim().replaceAll('**', '')),
    );
  }
  return result;
}
const art = 'docs/assets/reference/tripo/',
  game = 'apps/client/public/assets/',
  proposal = 'docs/proposals/';
function sheet(id, kind) {
  const folder = art + (kind === 'building' ? 'buildings/' : '') + id + '/';
  const base = 'art/' + id + '/';
  const img = copy(folder + 'sheet.png', base + 'sheet.png');
  const preview =
    kind === 'building'
      ? thumb(folder + 'design.png', base + 'thumb.webp', '560x380')
      : copy(art + '012-083/preview/' + id + '.webp', base + 'thumb.webp');
  const prompt = copy(folder + 'prompt.txt', base + 'prompt.txt');
  const directions = ['01-front', '02-left', '03-back', '04-right'].map((view) =>
    copy(folder + view + '.png', base + view + '.png'),
  );
  return { img, preview, prompt, directions };
}
async function build() {
  fs.rmSync(out, { recursive: true, force: true });
  const acquisition = current('dinosaur-acquisition-tables');
  const recipeSection = acquisition.split('## 합성 결과')[1];
  const recipes = rows(recipeSection, recipeSection.match(/\| (.*?) \|/)[1]);
  const welfare = rows(current('habitat-welfare'), '공룡');
  const species = catalog('dinosaurs').DINOSAUR_DATA;
  const dinosaurs = rows(acquisition, '종').map((r, i) => {
    const entry = species.find((d) => d.nameKo === r[0]);
    assert(entry, r[0]);
    const space = welfare.find((w) => w[0] === r[0]);
    assert(space, r[0]);
    return {
      ...entry,
      no: String(i + 1).padStart(3, '0'),
      route: r,
      space,
      recipe: recipes.find((v) => v[0] === r[0])?.[1],
      ...sheet(entry.id, 'dino'),
    };
  });
  const upgrades = JSON.parse(
    execFileSync('python3', ['-B', 'docs/playbook/levels.py'], { encoding: 'utf8' }),
  );
  const b = catalog('buildings');
  const catalogBuildings = [...b.BUILDING_DATA, b.DINOSAUR_RIDE_BUILDING];
  const buildings = [];
  for (const folder of ['001-025', '026-051']) {
    for (const [, no, name, id, group] of read(art + 'buildings/' + folder + '/README.md').matchAll(
      /^\| (\d{3}|S01) \| \[([^\]]+)\]\(\.\.\/([^/]+)\/sheet.png\) \| ([^|]+)/gm,
    )) {
      const entry = catalogBuildings.find((v) => v.id === id);
      assert(entry, id);
      buildings.push({ ...entry, no, label: name, group: group.trim(), ...sheet(id, 'building') });
    }
  }
  for (const entry of catalogBuildings.filter((e) => !buildings.some((v) => v.id === e.id))) {
    const image = game + 'buildings/' + entry.id + '.webp';
    buildings.push({
      ...entry,
      label: entry.nameKo,
      group: '장식',
      preview: fs.existsSync(image) ? copy(image, 'art/' + entry.id + '.webp') : null,
    });
  }
  for (const u of upgrades) {
    let entry = buildings.find((e) => e.nameKo === u.name);
    if (!entry) {
      entry = { id: 'plan-' + u.code, label: u.name, group: '서식지' };
      buildings.push(entry);
    }
    entry.upgrade = u;
  }
  const roles = current('buildings').split('| 기준 ID | 시설 | 운영 방식 | 역할과 도입 |').slice(1);
  for (const part of roles) {
    for (const line of part.trim().split('\n').slice(1)) {
      if (!line.startsWith('|')) break;
      const [id, , mode, role] = line
        .slice(1, -1)
        .split('|')
        .map((v) =>
          v
            .trim()
            .replaceAll(String.fromCharCode(96), '')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'),
        );
      const o = buildings.find((o) => o.id === id);
      if (o) Object.assign(o, { mode, role });
    }
  }
  const para = process.env.PARA_STUDIO;
  if (para)
    dinosaurs.find((o) => o.id === 'parasaurolophus').studio = copy(para, 'para-studio.html');
  const research = json('packages/game-data/src/research/progression.generated.json');
  const tech = research.technology.map((t) => ({ ...t, effect: research.effectText[t.id] }));
  const figures = json('docs/guidebook/editorial/figures.json').content.figures;
  const map = (id) => copy(game + 'exploration/maps/' + id + '.webp', 'art/' + id + '.webp');
  map('overworld');
  const areas = current('exploration-spots')
    .split(/^### /m)
    .slice(1)
    .map((section, i) => {
      const name = section.split('\n')[0].trim();
      const id = {
        초원: 'grassland',
        해안: 'coast',
        '깊은 바다': 'deep-sea',
        사막: 'desert',
        절벽: 'cliffs',
        '화석 계곡': 'fossil-valley',
        '원시 습지': 'primal-swamp',
        '버려진 연구소': 'abandoned-lab',
        '광물 동굴': 'mineral-cave',
        '변이 분화구': 'mutation-crater',
      }[name];
      assert(id, name);
      return {
        id,
        name,
        group: i < 5 ? '공룡 발견' : '재료 채집',
        spots: rows(section, '스팟'),
        preview: map(id),
      };
    });
  const artbook = [];
  function add(name, file, title, group) {
    const img = copy(file, 'art/' + name + path.extname(file));
    artbook.push({
      id: name,
      img,
      preview: thumb(file, 'art/' + name + '-sm.webp', '540x360'),
      title,
      group,
    });
  }
  add(
    'coast-concept',
    proposal + 'crescent-bay-entrance/shoreline-concept.png',
    '초승달 만 정문과 선착장',
    '배경 시안',
  );
  add('fence', art + 'environment/park-perimeter-fence/sheet.png', '파크 외곽 담장', '환경 시트');
  add('path', art + 'environment/park-visitor-path/sheet.png', '관람객 산책로', '환경 시트');
  add('park', proposal + 'island-renewal/park.png', '성장한 파크 전경', '구조 검토안');
  add('island', proposal + 'island-renewal/island.png', '시작 파크 전경', '구조 검토안');
  for (const [name, title] of [
    ['character', '공룡 조형과 색채'],
    ['landscape', '파크와 시설'],
    ['stegosaurus-character', '스테고사우루스'],
  ])
    add(name, 'docs/assets/reference/' + name + '-direction.webp', title, '아트 방향');
  for (const [key, title] of Object.entries({
    overview: '전체',
    ops: '운영',
    care: '사육',
    exp: '탐험',
    gene: '유전',
  }))
    add(
      'tree-' + key,
      'docs/visuals/research-tree-v06/research-tree-' + key + '.png',
      title + ' 연구 트리',
      '연구 도식',
    );
  for (const name of ['wildwood', 'shoreline'])
    copy(proposal + 'crescent-bay-entrance/' + name + '-3d.html', name + '.html');
  for (const f of ['book', 'explore', 'gold', 'wood', 'stone', 'metal', 'figures', 'build'])
    copy(game + 'ui/park-hud/' + f + '.webp', 'art/' + f + '.webp');
  thumb(proposal + 'island-renewal/park.png', 'art/banner.webp', '1750x1000');
  for (const ext of ['pdf', 'docx'])
    copy('docs/guidebook/output/dino-park-guidebook.' + ext, 'guidebook.' + ext);
  const { docs, tasks } = await extractDocs(copy, files);
  const book = {
    docs,
    tasks,
    dinosaurs,
    buildings,
    areas,
    tech,
    figures,
    artbook,
    version: json('docs/guidebook/manifest.json').book_version.split('-')[0],
    date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
  };
  const counts = [
    dinosaurs.length,
    dinosaurs.filter((d) => d.recipe).length,
    buildings.filter((d) => d.img).length,
    upgrades.flatMap((u) => u.levels).length,
    tech.flatMap((t) => t.ranks).length,
    areas.flatMap((a) => a.spots).length,
    figures.flatMap((f) => f.levels).length,
  ];
  console.log(
    '공룡, 합성식, 건물 시트, 강화 단계, 연구 단계, 스팟, 위인 단계',
    counts,
    '작업',
    tasks.length,
    '문서',
    Object.keys(docs).length,
  );
  assert.deepEqual(counts, [83, 15, 52, 625, 239, 80, 500]);
  for (const f of ['index.html', 'app.js', 'style.css']) copy('docs/playbook/' + f, f);
  fs.writeFileSync(out + 'book.js', 'window.BOOK=' + JSON.stringify(book));
  fs.rmSync(dist, { recursive: true, force: true });
  fs.renameSync(out, dist);
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
