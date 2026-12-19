const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
process.chdir(path.resolve(__dirname, '../..'));
const { game: data, policySlots, personnel, technologies, scoutTargets, rides } = require('./catalog-data.cjs');
const extractDocs = require('./markdown.cjs');
const read = (f) => fs.readFileSync(f, 'utf8');
const json = (f) => JSON.parse(read(f));
const { sourceRevision } = require('./freshness.cjs');
const revision = sourceRevision();
const out = 'docs/playbook/.stage/' + process.pid + '/',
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
const thumbHashes = {};
const previousThumbs = fs.existsSync(dist + 'thumbs.json') ? json(dist + 'thumbs.json') : {};
function thumb(file, name, size) {
  const old = dist + name;
  const digest = createHash('sha256').update(fs.readFileSync(file)).update(size).digest('hex');
  thumbHashes[name] = digest;
  if (previousThumbs[name] === digest && fs.existsSync(old)) fs.copyFileSync(old, dest(name));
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
  // Building comparison sheets include the retired model. Only publish the
  // approved clay render and its four matching views from the production set.
  const primary = kind === 'building' ? 'design.png' : 'sheet.png';
  const img = copy(folder + primary, base + primary);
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
  const species = data.DINOSAUR_DATA;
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
      ride: data.getRideSpecies(entry.id)?.ticketGold,
      ...sheet(entry.id, 'dino'),
    };
  });
  const upgrades = JSON.parse(
    execFileSync('python3', ['-B', 'docs/playbook/levels.py'], { encoding: 'utf8' }),
  );
  const catalogBuildings = [...data.BUILDING_DATA, data.DINOSAUR_RIDE_BUILDING];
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
    buildings.push({ ...entry, label: entry.nameKo, group: '장식', preview: null });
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
  const para = 'docs/assets/source/clay-3d/para/';
  const esbuild = require('node:module').createRequire(
    require.resolve('vite/package.json', { paths: ['apps/client'] }),
  )('esbuild');
  const viewer = esbuild.buildSync({
    bundle: true,
    entryPoints: [para + 'src/viewer.js'],
    nodePaths: [path.resolve('apps/client/node_modules')],
    minify: true,
    write: false,
  }).outputFiles[0].text;
  const binary = (file) => fs.readFileSync(para + file).toString('base64');
  const html = read(para + 'src/viewer-template.html')
    .replace('__BINARY__', binary('model/Para-Detail.glb'))
    .replace('__STAGE__', binary('checks/base.glb'))
    .replace(
      '__SCRIPT__',
      () => '/* ' + read('apps/client/node_modules/three/LICENSE') + ' */' + viewer,
    );
  fs.writeFileSync(dest('para-studio.html'), html);
  dinosaurs.find((o) => o.id === 'parasaurolophus').studio = 'para-studio.html';
  const tech = technologies();
  const { leaders, figures, figureRules } = personnel(
    current,
    rows,
    json('docs/playbook/guide/figures.json'),
  );
  const map = (id) => copy(game + 'exploration/maps/' + id + '.webp', 'art/' + id + '.webp');
  map('overworld');
  // Training and research also have subheadings before the regional tables.
  const areaTables = current('exploration-spots').split(/^## 공룡 발견 지역\s*$/m)[1];
  assert(areaTables, '공룡 발견 지역');
  const areas = areaTables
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
      const spots = rows(section, '스팟');
      return {
        id,
        name,
        group: i < 5 ? '공룡 발견' : '재료 채집',
        spots,
        targets: scoutTargets(id, spots),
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
  add('park', 'docs/playbook/guide/crescent-bay.png', '초승달 만 · 실제 파크', '파크 지도');
  add('island', game + 'environment/park-island-terrain.webp', '섬 전체 지형', '파크 지도');
  add('fence', art + 'environment/park-perimeter-fence/sheet.png', '파크 외곽 담장', '환경 시트');
  add('path', art + 'environment/park-visitor-path/sheet.png', '관람객 산책로', '환경 시트');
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
  copy(proposal + 'crescent-bay-entrance/wildwood-3d.html', 'wildwood.html');
  const islandPlan = require('../proposals/island-masterplan/render.cjs');
  const islandArt = copy(proposal + 'island-masterplan/island.png', 'art/island-plan.png');
  const islandBay = copy(proposal + 'island-masterplan/crescent.png', 'art/island-crescent.png');
  fs.writeFileSync(dest('island-plan.html'), islandPlan.page(islandArt, islandBay));
  require('../proposals/ecosystem/build.cjs').publish(dest, islandArt, islandBay);
  const hud = (id) => copy(game + 'ui/park-hud/' + id + '.webp', 'art/' + id + '.webp');
  for (const f of ['book', 'explore', 'gold', 'wood', 'stone', 'metal', 'figures', 'build']) hud(f);
  for (const leader of leaders) leader.preview = hud(leader.id);
  for (const name of ['live-park.png', 'live-gate.png'])
    copy('docs/handoff/2026-12-16-clay-3d/screens/' + name, 'art/' + name);
  const levelProposal = require('../proposals/leader-specialties/levels.cjs');
  fs.writeFileSync(dest('park-levels.html'), levelProposal(leaders, rows, policySlots));
  const guide = require('./guide.cjs')(
    { tech, figures, leaders, buildings, current, rows, dinosaurs, areas },
    files,
  );
  const { docs, tasks } = await extractDocs(copy, files);
  const book = {
    docs,
    tasks,
    dinosaurs,
    buildings,
    areas,
    tech,
    figures,
    figureRules,
    leaders,
    rides,
    artbook,
    guide,
    revision,
    version: '0.6',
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
  for (const f of ['index.html', 'reader.js', 'app.js', 'style.css', 'live-update.js'])
    copy('docs/playbook/' + f, f);
  fs.writeFileSync(out + 'thumbs.json', JSON.stringify(thumbHashes));
  fs.writeFileSync(out + 'book.js', 'window.BOOK=' + JSON.stringify(book));
  fs.writeFileSync(out + 'revision.txt', revision);
  assert.equal(sourceRevision(), revision, '원본이 변경됐습니다. 다시 생성하세요.');
  const previous = 'docs/playbook/.stage/previous-' + process.pid;
  if (fs.existsSync(dist)) fs.renameSync(dist, previous);
  try {
    fs.renameSync(out, dist);
  } catch (error) {
    if (fs.existsSync(previous)) fs.renameSync(previous, dist);
    throw error;
  }
  fs.rmSync(previous, { recursive: true, force: true });
}
build().catch((e) => {
  fs.rmSync(out, { recursive: true, force: true });
  console.error(e);
  process.exitCode = 1;
});
