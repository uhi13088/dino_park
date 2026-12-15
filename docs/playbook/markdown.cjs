const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const parser = require('prettier/plugins/markdown').parsers.markdown;
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const plain = (n) => n.value ?? n.alt ?? (n.children || []).map(plain).join('');
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/\s/g, '-');
const tags = {
  paragraph: 'p',
  strong: 'strong',
  emphasis: 'em',
  delete: 'del',
  inlineCode: 'code',
  blockquote: 'blockquote',
};
const read = (f) => fs.readFileSync(f, 'utf8');
module.exports = async function documents(copy, assets) {
  const docs = {},
    byFile = new Map(),
    anchors = {},
    pending = [];
  const groups = {
    '게임과 이야기':
      'game-design production-direction story-and-characters story-progression great-figures',
    '파크 성장과 운영':
      'park-progression park-progression-tables buildings building-upgrade-tables resources-and-production operation-balance balance',
    '공룡과 탐험':
      'dinosaur-acquisition dinosaur-acquisition-tables habitat-welfare dna-and-collection exploration-play exploration-spots',
    '기술과 제작':
      'research-trees research-effects research-effect-tables research-cost-tables followup-content-tables production-and-services',
  };
  async function add(file, group, id = path.basename(file, '.md')) {
    const ast = await parser.parse(read(file), {}),
      sections = [];
    const title = plain(ast.children.find((n) => n.type === 'heading') || {}) || id;
    const doc = (docs[id] = {
      id,
      title,
      file,
      group,
      sections,
      raw: copy(file, 'source/' + id + '.md'),
    });
    byFile.set(file, doc);
    let current,
      custom = '';
    for (const n of ast.children) {
      const anchor = n.type === 'html' && n.value.match(/^<a (?:id|name)="([^"]+)"/);
      if (anchor) {
        custom = anchor[1];
        continue;
      }
      if (n.type === 'heading' || !current) {
        const label = n.type === 'heading' ? plain(n) : title;
        current = { title: label, depth: n.depth || 1, html: '' };
        const url = '#doc/' + id + '/' + sections.length;
        anchors[file + '#' + slug(label)] ??= url;
        if (custom) anchors[file + '#' + custom] = url;
        custom = '';
        sections.push(current);
        if (n.type === 'heading') continue;
      }
      pending.push([file, current, n]);
    }
  }
  for (const [group, names] of Object.entries(groups))
    for (const name of names.split(' ')) await add('docs/current/' + name + '.md', group);
  for (const f of fs.readdirSync('docs/current').filter((f) => f.endsWith('.md')))
    if (!byFile.has('docs/current/' + f)) await add('docs/current/' + f, '추가 기획');
  await add('docs/README.md', '기준과 기록', 'index');
  await add('DESIGN.md', '기준과 기록', 'design');
  await add('TASK.md', '기준과 기록', 'tasks');
  await add('docs/guidebook/sources.md', '기준과 기록', 'sources');
  for (const file of fs.readdirSync('docs/proposals').filter((f) => f.endsWith('.md')))
    await add('docs/proposals/' + file, '검토안');
  await add('docs/proposals/island-renewal/README.md', '검토안', 'island');
  for (const file of fs.readdirSync('docs').filter((f) => /^dino_park_.*\.md$/.test(f)))
    await add('docs/' + file, '초기 자료');
  function render(n, file) {
    const body = () => n.children?.map((c) => render(c, file)).join('') ?? esc(n.value || '');
    const tag = tags[n.type];
    if (tag) return '<' + tag + '>' + body() + '</' + tag + '>';
    switch (n.type) {
      case 'code':
        return '<pre><code>' + esc(n.value) + '</code></pre>';
      case 'list':
        return n.ordered
          ? '<ol start="' + (Number(n.start) || 1) + '">' + body() + '</ol>'
          : '<ul>' + body() + '</ul>';
      case 'listItem':
        return (
          '<li>' +
          (typeof n.checked === 'boolean' ? (n.checked ? '☑ ' : '☐ ') : '') +
          body() +
          '</li>'
        );
      case 'table':
        return (
          '<div class="scroll"><table>' +
          n.children
            .map((row, i) => {
              const cell = i ? 'td' : 'th';
              return (
                '<tr>' +
                row.children
                  .map((c) => '<' + cell + '>' + render(c, file) + '</' + cell + '>')
                  .join('') +
                '</tr>'
              );
            })
            .join('') +
          '</table></div>'
        );
      case 'thematicBreak':
        return '<hr>';
      case 'break':
        return '<br>';
      case 'html':
        return n.value.startsWith('<!--')
          ? ''
          : esc(n.value.replace(/<\/?(details|summary)>/g, ''));
      case 'image':
      case 'link': {
        const [name, hash] = n.url.split('#');
        const target = name ? path.join(path.dirname(file), decodeURI(name)) : file;
        const doc = byFile.get(target);
        const dest = doc
          ? anchors[target + '#' + decodeURI(hash || '')] || '#doc/' + doc.id
          : assets[target];
        const text = n.type === 'image' ? esc(n.alt) : body();
        return dest
          ? '<a href="' + esc(dest) + '">' + text + '</a>'
          : '<span title="' + esc(n.url) + '">' + text + '</span>';
      }
      default:
        return body();
    }
  }
  for (const [file, s, n] of pending) s.html += render(n, file);
  const tasks = [];
  const taskLines = read('TASK.md').split('\n');
  let current;
  for (const [index, line] of taskLines.entries()) {
    if (/^##?#+ /.test(line)) current = null;
    const match = line.match(/^- \[([ xX])\] (.*)/);
    if (match) {
      current = {
        done: match[1] !== ' ',
        title: match[2].replace(/\*\*/g, ''),
        line: index + 1,
        details: '',
      };
      current.id = createHash('sha256').update(current.title).digest('hex').slice(0, 16);
      tasks.push(current);
    } else if (current) current.details += line + '\n';
  }
  for (const t of tasks) {
    const ast = await parser.parse(t.details.trim().replace(/---$/, '').replace(/^  /gm, ''), {});
    t.details = render(ast, 'TASK.md');
  }
  return { docs, tasks };
};
