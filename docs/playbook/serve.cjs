const fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path');
const { execFile } = require('node:child_process');
const { sourceRevision, watchSources } = require('./freshness.cjs');
const root = path.resolve(__dirname, 'dist');
const stamp = path.join(root, 'revision.txt');
let status = { state: 'building', revision: '' };
let running = false;
let pending, failed, timer;

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(checkSources, 650);
}

function publishedRevision() {
  const files = [
    'index.html',
    'island-plan.html',
    'park-levels.html',
    'ecosystem.html',
    'ecosystem-odds.csv',
    'ecosystem-species.csv',
    'ecosystem-missions.csv',
    'art/island-plan.png',
    'art/island-crescent.png',
    'book.js',
    'reader.js',
    'app.js',
    'live-update.js',
    'style.css',
    'revision.txt',
  ];
  if (!files.every((name) => fs.existsSync(path.join(root, name)))) return '';
  return fs.readFileSync(stamp, 'utf8').trim();
}

function checkSources() {
  if (running) return;
  let wanted;
  try {
    const revision = publishedRevision();
    wanted = sourceRevision();
    if (revision === wanted) {
      failed = pending = undefined;
      status = { state: 'ready', revision };
      return;
    }
    // A bad edit must not start a build loop. Retry on the next source change.
    if (failed === wanted && status.state === 'error') return;
    status = { state: 'building', revision: revision || status.revision };
  } catch (error) {
    status = { state: 'error', revision: status.revision, message: error.message };
    return;
  }
  // Wait for two identical inventories to avoid copying a partially saved chapter.
  if (pending !== wanted) {
    pending = wanted;
    schedule();
    return;
  }
  pending = undefined;
  running = true;
  execFile(process.execPath, [path.join(__dirname, 'build.cjs')], (error, stdout, stderr) => {
    running = false;
    // Do not loop if an older build exits successfully without publishing
    // a matching revision. A valid result clears this guard below.
    failed = wanted;
    const message = error
      ? stderr.trim().split('\n')[0] || error.message
      : '생성한 웹 플레이북과 원본의 갱신 정보가 일치하지 않습니다.';
    status = { state: 'error', revision: status.revision, message };
    // A second save during generation may already supersede this build.
    checkSources();
    if (status.state === 'error') console.error(stderr || status.message);
    else if (stdout.trim()) console.log(stdout.trim());
  });
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};
const server = http.createServer((req, res) => {
  let name;
  try {
    name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (name === '/__playbook/status' && ['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(status));
    return;
  }
  if ((name === '/' || name === '/index.html') && !fs.existsSync(path.join(root, 'index.html'))) {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      '<html lang="ko"><meta http-equiv="refresh" content="3"><title>다이노파크 플레이북</title>' +
        (status.state === 'error'
          ? '플레이북을 만들지 못했습니다. 서버에서 오류를 확인하세요.'
          : '다이노파크 플레이북을 준비하고 있습니다.') +
        '</html>',
    );
    return;
  }
  const file = path.resolve(root, '.' + (name === '/' ? '/index.html' : name));
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    !file.startsWith(root + path.sep) ||
    file.includes('\0') ||
    !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': types[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  if (req.method === 'HEAD') res.end();
  else
    fs.createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
});
server.listen(Number(process.env.PORT || 62175), '127.0.0.1', () => {
  watchSources(schedule);
  checkSources();
  setInterval(checkSources, 15000);
  console.log('http://127.0.0.1:' + server.address().port + '/');
});
