// The local server: serves the pages, keeps the company, and tells the page
// what is happening. It listens on this computer only.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hub } from './hub.js';
import { detect } from './engines.js';
import { githubStatus, githubRepos } from './github.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 2e6) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

/** Sub-folders of a folder, for picking where the code is. Hidden ones are left out. */
function listFolders(dir) {
  const at = path.resolve(dir || os.homedir());
  let names = [];
  try { names = fs.readdirSync(at, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules').map((d) => d.name).sort((a, b) => a.localeCompare(b)); } catch { /* cannot read it */ }
  return { path: at, parent: path.dirname(at) === at ? null : path.dirname(at), git: fs.existsSync(path.join(at, '.git')),
    folders: names.slice(0, 300).map((name) => ({ name, path: path.join(at, name), git: fs.existsSync(path.join(at, name, '.git')) })) };
}

/** Projects under version control near here: a short list to pick from without browsing. */
function findRepos(start) {
  const found = new Map();
  const look = (dir, depth) => {
    if (found.size >= 40) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((d) => d.name === '.git')) { let when = 0; try { when = fs.statSync(path.join(dir, '.git')).mtimeMs; } catch { /* no date */ } found.set(dir, when); return; }
    if (depth <= 0) return;
    for (const d of entries) if (d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules') look(path.join(dir, d.name), depth - 1);
  };
  for (const dir of new Set([start, path.dirname(start), os.homedir()])) look(dir, dir === os.homedir() ? 2 : 1);
  return [...found].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([p]) => ({ name: path.basename(p), path: p }));
}

export async function start({ port = 4747, data = path.join(os.homedir(), '.cubicle'), cwd = process.cwd() } = {}) {
  const hub = new Hub(data);
  hub.setDetected(await detect());
  const company = new Proxy({}, { get: (_, key) => { const c = hub.current, v = c[key]; return typeof v === 'function' ? v.bind(c) : v; }, set: (_, key, value) => { hub.current[key] = value; return true; } }); // whichever company is open
  const streams = new Set();
  setInterval(() => hub.tick(), 20000).unref(); // the day goes on in every company, whether or not anyone is looking
  const tell = (event) => { const line = `data: ${JSON.stringify(event)}\n\n`; for (const res of streams) res.write(line); };
  const whole = () => ({ ...company.state(), companyId: hub.open, companies: hub.list() });
  hub.on('state', () => tell({ type: 'state', state: whole() }));
  hub.on('entry', (id, entry) => tell({ type: 'entry', id, entry }));

  const POST = {
    '/api/detect': async () => { hub.setDetected(await detect()); company.changed(); },
    '/api/companies/open': (b) => hub.show(b.id),
    '/api/companies/new': () => hub.fresh(),
    '/api/companies/back': () => hub.back(),
    '/api/company': (b) => company.create(b),
    '/api/company/update': (b) => company.updateCompany(b),
    '/api/hire': (b) => company.hire(b),
    '/api/staff/update': (b) => company.update(b.id, b),
    '/api/staff/fire': (b) => company.fire(b.id),
    '/api/staff/send': (b) => company.send(b.id, b.text),
    '/api/staff/read': (b) => company.read(b.id),
    '/api/staff/decide': (b) => company.decide(b.id, b.pending, b.decision),
    '/api/staff/stop': (b) => company.stop(b.id),
    '/api/staff/merge': (b) => company.merge(b.id),
    '/api/staff/resolve': (b) => company.resolve(b.id),
    '/api/staff/present': (b) => company.askDeck(b.id),
    '/api/meeting/show': (b) => company.startShow(b.deck),
    '/api/meeting/start': (b) => company.startMeeting(b),
    '/api/meeting/slide': (b) => company.slide(b.step),
    '/api/meeting/say': (b) => company.sayInRoom(b.text, b.to),
    '/api/staff/played': (b) => company.played(b),
    '/api/staff/afresh': (b) => company.afresh(b.id),
    '/api/staff/forget': (b) => company.forget(b.id, Number(b.at)),
    '/api/staff/check': (b) => { company.check(b.id); }, // answers at once: the result arrives with the state
    '/api/tasks/add': (b) => company.addTask(b),
    '/api/tasks/move': (b) => company.moveTask(b),
    '/api/settings': (b) => company.setSettings(b),
    '/api/handbook': (b) => company.setHandbook(b.text),
    '/api/handbook/ask': (b) => company.askHandbook(b.id),
    '/api/meeting/end': () => company.endMeeting(),
  };

  const server = http.createServer(async (req, res) => {
    // Only this computer's own pages may talk to the company: no other site, no other machine.
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!hosts.includes(req.headers.host)) { res.writeHead(403).end(); return; }
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
    const where = decodeURIComponent(url.pathname);

    if (where.startsWith('/api/')) {
      try {
        if (req.method === 'GET' && where === '/api/state') return json(res, 200, { ...company.snapshot(), companyId: hub.open, companies: hub.list() });
        if (req.method === 'GET' && where === '/api/github') { // the founder's projects on GitHub, and which of them already has a company
          const status = await githubStatus();
          const repos = status.ready ? await githubRepos(url.searchParams.get('fresh') === '1') : [];
          return json(res, 200, { ...status, repos: repos.map((r) => { const c = hub.holder(null, { github: r.id }); return { ...r, company: c ? { id: c.hubId, name: c.data.company.name } : null }; }) });
        }
        if (req.method === 'GET' && where === '/api/folders') return json(res, 200, listFolders(url.searchParams.get('path')));
        if (req.method === 'GET' && where === '/api/staff/diff') return json(res, 200, await company.diff(url.searchParams.get('id'), url.searchParams.get('path')));
        if (req.method === 'GET' && where === '/api/repos') return json(res, 200, { repos: findRepos(cwd) });
        if (req.method === 'GET' && where === '/api/events') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write('retry: 2000\n\n');
          streams.add(res);
          req.on('close', () => streams.delete(res));
          return;
        }
        if (req.method === 'POST' && POST[where]) {
          const origin = req.headers.origin;
          if (!/^application\/json/.test(req.headers['content-type'] || '') || (origin && !hosts.includes(origin.replace(/^https?:\/\//, '')))) { res.writeHead(403).end(); return; }
          const result = await POST[where](await readBody(req));
          return json(res, 200, { ok: true, id: typeof result === 'string' ? result : undefined });
        }
        return json(res, 404, { error: 'not found' });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    if (where === '/' || where === '/web' || where === '/web/') { res.writeHead(302, { Location: '/web/home.html' }).end(); return; } // the first screen; the pages name their files relative to their own folder
    let file = where.endsWith('/') ? where + 'index.html' : where;
    file = path.join(ROOT, file);
    // only the app: the landing page is for people who do not have Cubicle yet, it lives on the web, not in here
    const allowed = file.startsWith(path.join(ROOT, 'web') + path.sep);
    if (!allowed || !TYPES[path.extname(file)]) { res.writeHead(404).end('Not found'); return; }
    fs.readFile(file, (err, body) => {
      if (err) { res.writeHead(404).end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' }).end(body);
    });
  });

  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  port = server.address().port; // port 0 means "any free one": this is the one it got
  return { server, company: hub.current, hub, port, data };
}
