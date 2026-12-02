// The company: who works here, what each of them is doing, and the rules of
// the house (one turn at a time each, your OK before risky commands, a branch
// per developer, a secretary who hands out the work).
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ENGINES } from './engines.js';
import { capture, short } from './proc.js';
import { githubClone, githubIdOf } from './github.js';

const SEATS = 12;
const MAX_RUNNING = 3; // engines working at once on their own business: kind to the subscription's limits
const MAX_WITH_FOUNDER = 6; // the founder is never kept waiting behind that: what they say directly goes ahead
// Cubicle's own git commands run no hooks and no file watcher: nothing that sits in a project can make them run code.
const git = (cwd, ...args) => capture('git', ['-c', `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`, '-c', 'core.fsmonitor=false', '-C', cwd, ...args]);
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max);
const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const GAME = { v: 'volleyball', p: 'ping-pong', b: 'basketball' };
/** Who someone is beyond the job: picked on the page, kept short here. */
const cleanSoul = (s) => (s && typeof s === 'object' ? {
  from: text(s.from, 40), voice: text(s.voice, 80), quirk: text(s.quirk, 120), sport: pick(s.sport, ['v', 'p', 'b'], 'p'),
  traits: (Array.isArray(s.traits) ? s.traits : []).slice(0, 3).map((t) => text(t, 30)), likes: (Array.isArray(s.likes) ? s.likes : []).slice(0, 3).map((t) => text(t, 40)),
} : null);
const lines = (out) => out.split('\n').filter(Boolean);
/** Git needs a name to commit under: the founder's own when set, the house's otherwise. */
async function signer(cwd) {
  const [name, mail] = await Promise.all([git(cwd, 'config', 'user.name'), git(cwd, 'config', 'user.email')]);
  return name.out && mail.out ? [] : ['-c', 'user.name=Cubicle', '-c', 'user.email=cubicle@localhost'];
}

// How someone hands the founder a presentation: at the end of a reply, in this shape.
const SLIDES_FORM = [
  'SLIDES: <title of the presentation>',
  '# <title of the first slide>',
  '- <a point, a few words>',
  '- <another point>',
  '> <what you say out loud on this slide, one or two sentences>',
  '# <title of the next slide>',
  '(and so on: two to five slides, at most four points each, plain text, only things that are true)',
].join('\n');
const LIMIT = /rate.?limit|usage limit|quota|limit reached|too many requests|\b429\b|overloaded/i;
const today = () => new Date().toISOString().slice(0, 10);
/** What someone said, without the lines that are instructions to Cubicle. */
const tidy = (words) => beforeSlides(words).split('\n').filter((l) => !/^\s*(TASK:\s*(NOT )?DONE\b|ASK\s+[^:\n]{1,40}:|FEEL\s+[^:\n]{1,40}:|TELL\s+[^:\n]{1,40}:|NOTE:|REMEMBER:|PROPOSE:|DO:|HANDBOOK\s*$)/.test(l)).join('\n').trim().replace(/^QUESTION:\s*/gm, '');
// What an invitation from the founder sounds like, in the languages we have seen them use, and where it leads.
const INVITES = [[/\b(bici|bike|biking|pedal\w*|ride)\b/i, 'ride'], [/\b(caff[eè]|coffee|espresso)\b/i, 'coffee'], [/ping.?pong|table tennis/i, 'ping-pong'], [/\b(pallavolo|volley\w*)\b/i, 'volleyball'], [/\b(basket\w*|canestro|hoops)\b/i, 'basketball'],
  [/\b(laghetto|lago|pond|lake)\b/i, 'pond'], [/\b(panchina|bench)\b/i, 'bench'],
  [/\b(passeggiata|due passi|walk|un po'? d'?aria|un p[oò] di aria|usciamo|vieni con me|come with me|fresh air)\b/i, 'walk']];
const CAMPUS = ['ride', 'walk', 'coffee', 'pond', 'bench', 'volleyball', 'ping-pong', 'basketball', 'desk'];
// Where someone can be, as they would say it of themselves.
const PLACES = { desk: 'at your desk', ride: 'out on a company bike', walk: 'out for a walk on the campus', coffee: 'at the coffee kiosk', pond: 'by the pond', bench: 'on a bench on the lawn',
  volleyball: 'at the volleyball court', 'ping-pong': 'at the ping-pong table', basketball: 'at the basketball court' };
/** The words that carry a task's meaning, cut short so that "merge", "merging" and "merged" count as one. Italian and English. */
const STOP = new Set(['that', 'this', 'with', 'from', 'when', 'then', 'into', 'only', 'after', 'before', 'their', 'your', 'have', 'does', 'make', 'della', 'delle', 'degli', 'dello', 'quando', 'solo', 'dopo', 'prima', 'come', 'anche', 'loro', 'sono', 'essere', 'fare', 'alla', 'allo', 'agli', 'nella', 'nelle', 'sulla', 'questo', 'questa', 'quello', 'quella', 'perche', 'cosa', 'ogni']);
const gist = (words) => new Set(String(words).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.has(w)).map((w) => w.slice(0, 4))); // four letters: turno and turni, merge and merging
/** How much two pieces of work are about the same thing, 0 to 1. */
const alike = (a, b) => { const x = gist(a), y = gist(b); if (x.size < 2 || y.size < 2) return 0; let both = 0; for (const w of x) if (y.has(w)) both++; return both / Math.min(x.size, y.size); };
const clock = (t) => new Date(t).toTimeString().slice(0, 5);
const between = (lo, hi) => lo + Math.random() * (hi - lo);

/** Ways to check a project that it already offers: its tests, its build. Nothing is invented. */
function detectChecks(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f)), out = [];
  try {
    const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts || {};
    if (scripts.test && !/no test specified/.test(scripts.test)) out.push({ label: 'npm test', cmd: ['npm', 'test', '--silent'] });
    if (scripts.build) out.push({ label: 'npm run build', cmd: ['npm', 'run', 'build', '--silent'] });
    if (scripts.lint) out.push({ label: 'npm run lint', cmd: ['npm', 'run', 'lint', '--silent'] });
  } catch { /* not a node project */ }
  if (has('Cargo.toml')) out.push({ label: 'cargo test', cmd: ['cargo', 'test', '--quiet'] });
  if (has('go.mod')) out.push({ label: 'go test ./...', cmd: ['go', 'test', './...'] });
  if (has('pyproject.toml') || has('pytest.ini') || has('conftest.py')) out.push({ label: 'pytest', cmd: ['python3', '-m', 'pytest', '-q'] });
  try { if (/^test:/m.test(fs.readFileSync(path.join(dir, 'Makefile'), 'utf8'))) out.push({ label: 'make test', cmd: ['make', 'test'] }); } catch { /* no Makefile */ }
  return out;
}

const beforeSlides = (words) => { const at = words.search(/^[ \t]*SLIDES:[ \t]*\S/m); return (at < 0 ? words : words.slice(0, at)).trim(); };

export class Company extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(path.join(dir, 'transcripts'), { recursive: true });
    this.file = path.join(dir, 'company.json');
    this.data = { company: null, engines: {}, employees: [] };
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run */ }
    this.data.decks ||= [];
    this.data.tasks ||= [];
    this.data.usage ||= {};
    this.data.settings = { autopilot: false, review: true, check: null, strict: true, ...this.data.settings };
    this.bookFile = path.join(dir, 'handbook.md');
    this.handbook = '';
    try { this.handbook = fs.readFileSync(this.bookFile, 'utf8'); } catch { /* nothing written yet */ }
    this.notices = {}; // engine -> { text, until }: a subscription that said "enough for now"
    this.checks = this.data.company ? detectChecks(this.data.company.project) : [];
    this.transcripts = new Map();
    this.rt = new Map(); // per person: { queue, running }
    this.active = 0;
    this.meeting = null;
    this.detected = [];
    for (const e of this.data.employees) {
      // nobody was working while the server was off
      if (e.status === 'working') { e.status = e.pending.length ? 'blocked' : 'idle'; e.activity = ''; }
      this.loadTranscript(e.id);
    }
  }

  /** After a restart: whatever was in the middle of being done is taken up again, the same card, from where it was left. */
  resumeWork() {
    if (!this.data.company || this.resumed) return;
    this.resumed = true;
    for (const t of this.data.tasks) {
      const e = this.get(t.owner);
      if (!e || t.state !== 'doing' || e.pending.length || e.question || this.runtime(e.id).queue.some((q) => q.taskId === t.id)) continue; // waiting for the founder is not "interrupted"
      if (t.stage === 'planning') { this.plan(t, e); continue; }
      this.log(e.id, { kind: 'note', text: `Picking up again after a restart: ${t.title}` });
      this.enqueue(e, { from: 'board', taskId: t.id, prompt: `The company was restarted while you were working on this task:\n${t.title}${t.detail ? '\n' + t.detail : ''}\n${t.files && t.files.length ? `Your files for it: ${t.files.join(', ')}.\n` : ''}\nLook at what you had already done in your folder and carry on from there; do not start over. When it is done, say in two or three lines what you did and how the founder can check it. If you could not finish it, end with a line "TASK: NOT DONE: <what is missing>".` });
    }
  }

  // ------------------------------------------------------------ plumbing

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  changed() {
    if (this.pendingEmit) return;
    this.pendingEmit = setImmediate(() => { this.pendingEmit = null; this.emit('state'); });
  }

  runtime(id) {
    if (!this.rt.has(id)) this.rt.set(id, { queue: [], running: null });
    return this.rt.get(id);
  }

  get(id) { return this.data.employees.find((e) => e.id === id); }

  loadTranscript(id) {
    let entries = [];
    try {
      entries = fs.readFileSync(path.join(this.dir, 'transcripts', id + '.jsonl'), 'utf8').split('\n').filter(Boolean).slice(-300).map((l) => JSON.parse(l));
    } catch { /* nothing said yet */ }
    this.transcripts.set(id, entries);
  }

  log(id, entry) {
    const full = { t: Date.now(), ...entry };
    const list = this.transcripts.get(id) || [];
    list.push(full);
    if (list.length > 400) list.splice(0, list.length - 300);
    this.transcripts.set(id, list);
    fs.appendFile(path.join(this.dir, 'transcripts', id + '.jsonl'), JSON.stringify(full) + '\n', () => {});
    this.emit('entry', id, full);
  }

  /** What the page is allowed to know. */
  state() {
    return {
      company: this.data.company,
      engines: this.data.engines,
      detected: this.detected,
      tasks: this.data.tasks,
      settings: this.data.settings,
      checks: this.checks.map((c) => c.label),
      handbook: this.handbook,
      usage: { today: this.data.usage[today()] || {}, days: this.data.usage },
      notices: Object.entries(this.notices).filter(([, n]) => n.until > Date.now()).map(([engine, n]) => ({ engine, text: n.text, until: n.until })),
      employees: this.data.employees.map(({ sessionId, allowed, base, fork, worktree, brief, told, toldDay, freeSince, breakIn, touched, open, heldFrom, ...pub }) => ({ ...pub, where: this.whereabouts(pub, true), folder: worktree || this.data.company?.project || null })),
      decks: this.data.decks.filter((d) => this.get(d.by)),
      meeting: this.meeting && { ...this.meeting, thinking: this.data.employees.filter((e) => { const rt = this.runtime(e.id); return (rt.task && rt.task.meeting) || rt.queue.some((t) => t.meeting); }).map((e) => e.id) },
    };
  }

  snapshot() {
    const transcripts = {};
    for (const e of this.data.employees) transcripts[e.id] = this.transcripts.get(e.id) || [];
    return { ...this.state(), transcripts };
  }

  // ------------------------------------------------------------- company

  /** Start a company: name, logo, engines, where the code is, and the first people. */
  async create({ name, logo, engines, project, staff }) {
    if (this.data.company || this.founding) throw new Error('This company is already founded. To start another one, run Cubicle with another --data folder.');
    this.founding = true;
    try { await this.found({ name, logo, engines, project, staff }); } finally { this.founding = false; }
  }

  async found({ name, logo, engines, project, staff }) {
    for (const e of this.data.employees) this.stop(e.id);
    this.meeting = null;
    const company = { name: text(name, 40) || 'My company', logo: this.cleanLogo(logo), project: null, note: '', github: null };
    const taken = (what) => { const c = this.hub && this.hub.holder(this, what); if (c) throw new Error(`${c.data.company.name} is already the company of that project. A project has one company.`); };
    if (project && typeof project === 'object' && project.github) {
      // a project of the founder's on GitHub: it is downloaded once, next to the companies, and worked on there
      const id = String(project.github);
      taken({ github: id });
      const dest = path.join(this.root || this.dir, 'projects', id.replace('/', '--'));
      if (!fs.existsSync(path.join(dest, '.git'))) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const got = await githubClone(id, dest);
        if (!got.ok) throw new Error(`Could not download ${id} from GitHub: ${short(got.err || got.out, 200)}`);
      }
      company.project = dest; company.github = id;
    } else if (project && typeof project === 'string' && fs.existsSync(project) && fs.statSync(project).isDirectory()) {
      company.project = path.resolve(project);
      company.github = githubIdOf((await git(company.project, 'remote', 'get-url', 'origin')).out); // if it came from GitHub, remember from where
      taken({ github: company.github, project: company.project });
    } else {
      // no code yet: an empty project of its own, under version control from the first minute
      const dir = path.join(this.dir, 'projects', slug(company.name));
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(path.join(dir, '.git'))) {
        fs.writeFileSync(path.join(dir, 'README.md'), `# ${company.name}\n`);
        await git(dir, 'init', '-q', '-b', 'main');
        await git(dir, 'add', '-A');
        const first = await git(dir, 'commit', '-q', '-m', 'Start');
        if (!first.ok) await git(dir, '-c', 'user.name=Cubicle', '-c', 'user.email=cubicle@localhost', 'commit', '-q', '-m', 'Start');
      }
      company.project = dir;
    }
    const repo = await git(company.project, 'rev-parse', '--verify', 'HEAD');
    company.git = repo.ok;
    const on = await git(company.project, 'rev-parse', '--abbrev-ref', 'HEAD');
    company.branch = on.ok && on.out !== 'HEAD' ? on.out : null;
    if (!repo.ok) company.note = 'This folder is not a git repository with a first commit, so everyone works in it directly, without branches.';
    this.data = { company, engines: this.cleanEngines(engines), employees: [], decks: [], tasks: [], usage: this.data.usage || {}, settings: { autopilot: false, review: true, check: null, strict: true } };
    this.checks = detectChecks(company.project);
    for (const s of staff || []) await this.hire(s, true);
    this.save();
    this.changed();
  }

  updateCompany({ name, logo }) {
    if (!this.data.company) return;
    if (name) this.data.company.name = text(name, 40);
    if (logo) this.data.company.logo = this.cleanLogo(logo);
    this.save(); this.changed();
  }

  cleanLogo(logo) {
    if (logo && typeof logo.image === 'string' && logo.image.startsWith('data:image/png;base64,') && logo.image.length < 20000) return { image: logo.image };
    return { emblem: Number(logo?.emblem) || 0, tile: Number(logo?.tile) || 0 };
  }

  cleanEngines(engines) {
    const out = {};
    for (const d of this.detected) out[d.id] = { on: !!(d.found && engines?.[d.id]?.on), model: text(engines?.[d.id]?.model || d.best || 'default', 60) };
    return out;
  }

  // --------------------------------------------------------------- staff

  async hire(d, quiet) {
    const seat = Number(d.seat);
    if (!this.data.company || !(seat >= 0 && seat < SEATS) || this.data.employees.some((e) => e.seat === seat)) return null;
    const engine = pick(d.engine, Object.keys(ENGINES), 'claude');
    const e = {
      id: /^[a-z0-9]{4,24}$/.test(d.id || '') && !this.get(d.id) ? d.id : 'e' + crypto.randomBytes(5).toString('hex'),
      seat, name: text(d.name, 24) || 'Someone', role: text(d.role, 24) || 'backend', title: text(d.title, 40) || 'Developer', brief: text(d.brief, 200),
      engine, model: text(d.model || 'default', 60), permission: pick(d.permission, ['ask', 'edits', 'full'], 'edits'),
      look: { skin: d.look?.skin | 0, hair: d.look?.hair | 0, style: d.look?.style | 0, shirt: d.look?.shirt | 0, extra: d.look?.extra | 0 },
      status: 'idle', activity: '', pending: [], changes: [], branch: null, sessionId: null, allowed: [],
      soul: cleanSoul(d.soul), bond: { games: 0, won: 0, lost: 0, last: '' }, memory: [], ties: {},
    };
    await this.workspace(e);
    this.data.employees.push(e);
    this.transcripts.set(e.id, []);
    this.log(e.id, { kind: 'note', text: `${e.name} joined as ${e.title}.` });
    if (!quiet) { this.save(); this.changed(); }
    return e.id;
  }

  /** Give a developer a copy of the project on a branch of their own. The secretary only reads. */
  async workspace(e) {
    const co = this.data.company;
    if (e.role === 'secretary' || !co.git) return;
    const wt = path.join(this.dir, 'worktrees', e.id);
    let branch = `cubicle/${slug(e.name)}`;
    if (this.data.employees.some((x) => x.branch === branch)) branch += '-' + e.id.slice(-4);
    fs.mkdirSync(path.dirname(wt), { recursive: true });
    let made = await git(co.project, 'worktree', 'add', '-q', '-b', branch, wt);
    if (!made.ok) made = await git(co.project, 'worktree', 'add', '-q', wt, branch); // the branch was there already
    if (!made.ok) { e.noCopy = short(made.err || made.out || 'git could not make it', 200); return; }
    e.noCopy = null;
    Object.assign(e, { worktree: wt, branch, base: (await git(wt, 'rev-parse', 'HEAD')).out });
  }

  /**
   * Where someone works. A developer works in a copy of their own and nowhere else:
   * when that copy is missing they do not fall back on the project itself, they wait. Null means "cannot work now".
   */
  folderOf(e) {
    const co = this.data.company;
    if (e.role === 'secretary' || !co.git) return co.project; // by design: she only reads, or there are no branches at all
    if (!e.worktree) return null;
    try { if (fs.statSync(path.join(e.worktree, '.git')).isFile() && fs.realpathSync(e.worktree) !== fs.realpathSync(co.project)) return e.worktree; } catch { /* gone */ }
    return null;
  }

  /** Say why someone cannot work, once, and keep their turn for when they can. */
  hold(e) {
    const why = e.worktree ? `${e.name}'s own copy of the project is missing (${e.worktree}). Nothing is done in the project itself: put the folder back and the work goes on by itself.`
      : `${e.name} has no copy of the project of their own${e.noCopy ? ` (${e.noCopy})` : ''}, so nothing is started: a developer never works in the project itself.`;
    if (e.held === why) return;
    e.held = why; e.heldFrom = e.status === 'working' ? 'idle' : e.status;
    Object.assign(e, { status: 'error', activity: 'Their copy of the project is missing' });
    this.log(e.id, { kind: 'note', text: why });
    this.changed();
  }

  /** What is on someone's branch and not in the project yet: committed or not. */
  async refreshChanges(e) {
    if (!e.worktree || !fs.existsSync(e.worktree)) return;
    const co = this.data.company;
    const on = await git(co.project, 'rev-parse', '--abbrev-ref', 'HEAD');
    co.branch = on.ok && on.out !== 'HEAD' ? on.out : null;
    const fork = await git(e.worktree, 'merge-base', 'HEAD', (await git(co.project, 'rev-parse', 'HEAD')).out);
    const changes = [];
    e.fork = fork.ok && fork.out ? fork.out : e.base;
    const diff = await git(e.worktree, 'diff', '--numstat', e.fork);
    for (const line of lines(diff.out)) {
      const [add, del, file] = line.split('\t');
      changes.push({ path: file, add: Number(add) || 0, del: Number(del) || 0 });
    }
    const fresh = await git(e.worktree, 'ls-files', '--others', '--exclude-standard');
    for (const file of lines(fresh.out)) {
      let count = 0;
      try { const st = fs.statSync(path.join(e.worktree, file)); if (st.size < 300000) count = fs.readFileSync(path.join(e.worktree, file), 'utf8').replace(/\n$/, '').split('\n').length; } catch { /* unreadable */ }
      changes.push({ path: file, add: count, del: 0 });
    }
    e.changes = changes.slice(0, 80);
    const was = e.touched || {}, at = this.at || Date.now();
    e.touched = Object.fromEntries(e.changes.map((c) => [c.path, was[c.path] || at])); // when each file first changed on this branch
    this.findOverlaps();
  }

  /** Files that more than one person has changed on their own branch: they will have to fit together. */
  findOverlaps() {
    const staff = this.data.employees.filter((x) => x.branch);
    for (const a of staff) {
      const mine = new Set((a.changes || []).map((c) => c.path)), found = [];
      for (const b of staff) {
        if (b.id === a.id) continue;
        const files = (b.changes || []).map((c) => c.path).filter((f) => mine.has(f));
        if (files.length) found.push({ id: b.id, name: b.name, files: files.slice(0, 6) });
      }
      a.overlaps = found;
    }
  }

  /** What the others are on right now: so nobody starts what a colleague is already doing. */
  teamwork(e) {
    const rows = [];
    for (const x of this.data.employees) {
      if (x.id === e.id) continue;
      const jobs = this.data.tasks.filter((t) => t.owner === x.id && (t.state === 'doing' || t.state === 'review')).map((t) => `"${short(t.title, 90)}"${t.state === 'review' ? ' (finished, not merged yet)' : ''}`);
      const files = [...new Set([...(x.changes || []).map((c) => c.path), ...this.data.tasks.filter((t) => t.owner === x.id && t.claimedAt && (t.state === 'doing' || t.state === 'review')).flatMap((t) => t.files || [])])].slice(0, 10);
      if (jobs.length || files.length) rows.push(`- ${x.name}: ${jobs.length ? jobs.join('; ') : 'no task from the board'}${files.length ? `. Files in their hands: ${files.join(', ')}` : ''}`);
    }
    const clash = (e.overlaps || []).map((o) => `${o.name} (${o.files.join(', ')})`);
    return (rows.length ? `What your colleagues are working on right now:\n${rows.join('\n')}` : '')
      + (clash.length ? `\nYou and a colleague have both changed the same files on your own branches: ${clash.join('; ')}. Those changes will have to fit together: talk to them now, not at the end.` : '');
  }

  /** What changed inside one file on someone's branch, as text the page can colour. */
  async diff(id, file) {
    const e = this.get(id);
    if (!e || !e.worktree || !e.changes.some((c) => c.path === file)) return { text: '' };
    let out = (await git(e.worktree, 'diff', '--no-color', '-U3', e.fork || e.base, '--', file)).out;
    if (!out) { // a new file that is not committed yet: all of it is new
      try { const full = path.join(e.worktree, file); if (fs.statSync(full).size < 200000) out = '@@ new file @@\n' + fs.readFileSync(full, 'utf8').replace(/\n$/, '').split('\n').map((l) => '+' + l).join('\n'); } catch { /* gone or unreadable */ }
    }
    return { text: out.slice(0, 60000), cut: out.length > 60000 };
  }

  /** Run the project's own tests (or build) on someone's branch, before it goes anywhere. */
  async check(id) {
    const e = this.get(id), co = this.data.company;
    const how = this.checks.find((c) => c.label === this.data.settings.check) || this.checks[0];
    if (!e || !how || e.status === 'working' || (e.check && e.check.state === 'running') || this.merging) return;
    const dir = this.folderOf(e), modules = path.join(co.project, 'node_modules');
    if (!dir) return this.hold(e);
    if (e.worktree) { const problem = await this.saveBranch(e); if (problem) { e.check = { state: 'fail', label: how.label, tail: problem.text, t: Date.now() }; this.save(); return this.changed(); } } // what is tested is a commit, so that it can be named
    const tested = e.worktree ? (await git(dir, 'rev-parse', 'HEAD')).out : null;
    // a fresh copy of the project has no installed packages: borrow the project's, when git ignores them anyway
    if (dir !== co.project && fs.existsSync(modules) && !fs.existsSync(path.join(dir, 'node_modules')) && (await git(dir, 'check-ignore', '-q', 'node_modules')).ok) { try { fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'dir'); } catch { /* it will say what is missing */ } }
    e.check = { state: 'running', label: how.label, t: Date.now() };
    this.changed();
    const r = await capture(how.cmd[0], how.cmd.slice(1), { cwd: dir, timeout: 300000 });
    if (!this.get(id)) return;
    // if anything moved while the tests ran, the result belongs to no commit, and nothing can be merged on it
    const still = !e.worktree || ((await git(dir, 'rev-parse', 'HEAD')).out === tested && !(await git(dir, 'status', '--porcelain')).out);
    const commit = still ? tested : null;
    e.check = { state: r.ok ? 'pass' : 'fail', label: how.label, commit, tail: `${r.out}\n${r.err}`.trim().slice(-2500), t: Date.now() };
    this.log(id, { kind: 'note', text: `${how.label} on ${e.branch || 'the project'}: ${r.ok ? 'passed' : 'failed'}.` });
    this.save(); this.changed();
  }

  setSettings(d) {
    const s = this.data.settings;
    if (typeof d.autopilot === 'boolean') s.autopilot = d.autopilot;
    if (typeof d.review === 'boolean') s.review = d.review;
    if (typeof d.strict === 'boolean') s.strict = d.strict;
    if (typeof d.check === 'string' && this.checks.some((c) => c.label === d.check)) s.check = d.check;
    if (typeof d.lang === 'string' && /^[a-zA-Z-]{2,12}$/.test(d.lang)) s.lang = d.lang;
    this.save(); this.changed(); this.pump();
  }

  // ------------------------------------------------- memories and colleagues
  // What someone remembers lasts longer than any one conversation, and so does
  // how they get on with each of the others: it grows out of what really happens.

  /** REMEMBER lines in a reply: things about the founder, or about themselves, worth keeping for good. */
  takeMemories(e, answer) {
    e.memory ||= [];
    for (const m of [...answer.matchAll(/^\s*REMEMBER:\s*(.+)$/gm)].slice(0, 3)) {
      const fact = text(m[1], 240).trim();
      if (!fact || e.memory.some((x) => x.text.toLowerCase() === fact.toLowerCase())) continue;
      e.memory.push({ t: Date.now(), text: fact });
      if (e.memory.length > 40) e.memory.shift();
      this.log(e.id, { kind: 'tool', text: `will remember: ${fact}` });
    }
  }

  forget(id, at) {
    const e = this.get(id);
    if (!e || !e.memory || !e.memory[at]) return;
    e.memory.splice(at, 1);
    this.save(); this.changed();
  }

  /** How one person stands with another, moved a little by something that happened. */
  tie(a, b, delta, why) {
    if (!a || !b || a.id === b.id) return;
    a.ties ||= {};
    const t = (a.ties[b.id] ||= { score: [...(a.id + b.id)].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 2, note: '', last: '' }); // a first impression, the same every time
    t.score = Math.max(-3, Math.min(6, t.score + delta));
    if (why) t.last = short(why, 120);
  }

  /** In words, for themselves and for the page. */
  standingWith(a, b) {
    const t = (a.ties || {})[b.id], score = t ? t.score : 0;
    const how = score >= 4 ? 'a close friend here' : score >= 2 ? 'you get on well' : score >= 0 ? 'a colleague you do not know well yet' : 'there is some friction between you';
    return `${b.name} (${b.title}): ${how}${t && t.last ? `; lately: ${t.last}` : ''}${t && t.note ? `; what you think: ${t.note}` : ''}`;
  }

  /** FEEL lines: what they have come to think of a colleague, in their own words. */
  takeFeelings(e, answer) {
    for (const m of [...answer.matchAll(/^\s*FEEL\s+([^:\n]{1,40}):\s*(.+)$/gm)].slice(0, 2)) {
      const who = this.data.employees.find((x) => x.id !== e.id && x.name.toLowerCase() === m[1].trim().toLowerCase());
      if (!who) continue;
      this.tie(e, who, 0);
      e.ties[who.id].note = text(m[2], 160).trim();
    }
  }

  // -------------------------------------------------------------- the day
  // Where everyone is and what they have done today is kept here, not made up
  // by the page: so they know it themselves when asked, and the founder can see it.

  /** One line in someone's day. */
  diary(e, words) {
    const day = today();
    e.day = (e.day || []).filter((d) => new Date(d.t).toISOString().slice(0, 10) === day).slice(-23);
    e.day.push({ t: Date.now(), text: short(words, 160) });
  }

  /** Someone goes somewhere on the campus: because the founder asked ('you'), or of their own accord ('self'). */
  go(e, what, by, others) {
    const was = e.doing ? (e.doing.what === 'visit' ? 'visit' : e.doing.what) : 'desk';
    if (what === was && what === 'desk') return;
    const names = (others || []).map((x) => x.name);
    const at = this.at || Date.now(); // the moment it happens: the tick's own time when time is being passed by hand
    if (what === 'visit') { const who = others[0]; e.doing = { what, t: at, since: at, by, with: names, to: who.id, stay: 75000 }; this.diary(e, `went over to ${who.name}'s desk`); return; }
    if (what === 'desk') { e.doing = null; e.freeSince = at; e.breakIn = between(6, 14) * 60000; this.diary(e, was === 'visit' ? 'came back to the desk' : `came back to the desk from being ${PLACES[was] || 'out'}`); }
    else { e.doing = { what, t: at, since: at, by, with: names }; this.diary(e, `went ${PLACES[what].replace(/^(at|by|on) /, 'to ').replace(/^out /, 'out ')}${by === 'you' ? ' with the founder' : names.length ? ` with ${names.join(' and ')}` : ''}`); }
  }

  /** Where someone is right now, in words: for the page (third person) or for themselves. */
  whereabouts(e, forPage) {
    const d = e.doing, m = this.meeting;
    if (m && [m.presenter, ...m.attendees].includes(e.id)) return forPage ? 'in the meeting room' : 'in the meeting room';
    if (!d) return forPage ? 'at the desk' : PLACES.desk;
    if (d.what === 'visit') return `at ${d.with[0]}'s desk, since ${clock(d.since || d.t)}`;
    const who = d.by === 'you' ? (forPage ? ' with you' : ' with the founder') : d.with && d.with.length ? ` with ${d.with.join(' and ')}` : '';
    return `${forPage ? PLACES[d.what].replace('your desk', 'the desk') : PLACES[d.what]}${who}, since ${clock(d.since || d.t)}`;
  }

  /** What someone is told at the top of every turn, so they know their own day. */
  bearings(e) {
    const day = (e.day || []).slice(-8).map((d) => `- ${clock(d.t)} ${d.text}`);
    const h = new Date().getHours() + new Date().getMinutes() / 60, part = h < 5.5 ? 'the middle of the night' : h < 7.5 ? 'dawn' : h < 12 ? 'morning' : h < 17.5 ? 'afternoon' : h < 20.5 ? 'evening' : 'night';
    return `Background, the way anyone knows where they are sitting: it is ${clock(Date.now())}, ${part}${h < 7.5 || h >= 20.5 ? ', dark outside, the lamps and the office lights are on' : ''}. Right now you are ${this.whereabouts(e)}.${day.length ? ` Earlier today:\n${day.join('\n')}` : ''}\nThis is only for when the conversation is about it (where are you, what did you do, how was the day). Otherwise leave it out completely: never open a reply with where you are, and never list your day unprompted.${e.role === 'secretary' ? '' : '\n\n' + this.teamwork(e)}`.trim();
  }

  /** Time passes. People with nothing to do take a break now and then, alone or with a colleague, and come back. */
  tick(now = Date.now()) {
    if (!this.data.company) return;
    if (this.data.tasks.some((t) => t.state === 'waiting')) this.release();
    if (this.data.employees.some((e) => e.held)) this.pump(); // a missing copy may be back
    this.at = now;
    let moved = false;
    const free = (e) => (e.status === 'idle' || e.status === 'needs_you') && !this.runtime(e.id).running && !this.runtime(e.id).queue.length && !(this.meeting && this.meeting.attendees.includes(e.id));
    for (const e of this.data.employees) {
      if (e.freeSince === undefined) { e.freeSince = now; e.breakIn = between(2, 6) * 60000; }
      const d = e.doing;
      if (d) {
        const limit = d.by === 'you' ? 600000 : d.stay || 180000; // out with the founder lasts as long as they keep talking; a break of one's own is short
        if (!free(e) || now - d.t > limit) { this.go(e, 'desk'); moved = true; }
      } else if (free(e) && e.role !== 'secretary' && now - e.freeSince > e.breakIn) {
        const sport = { v: 'volleyball', p: 'ping-pong', b: 'basketball' }[e.soul && e.soul.sport] || 'ping-pong';
        // a break is better with someone: more often with the ones they get on with
        const mate = this.data.employees.filter((x) => x.id !== e.id && !x.doing && x.role !== 'secretary' && free(x) && now - (x.freeSince || now) > 60000)
          .sort((a, b) => ((e.ties || {})[b.id] || { score: 0 }).score - ((e.ties || {})[a.id] || { score: 0 }).score).find((x) => Math.random() < 0.3 + 0.1 * Math.max(0, ((e.ties || {})[x.id] || { score: 0 }).score));
        const what = mate || Math.random() < 0.45 ? sport : ['coffee', 'pond', 'bench'][Math.floor(Math.random() * 3)];
        const stay = between(2, 4) * 60000;
        this.go(e, what, 'self', mate ? [mate] : []); e.doing.stay = stay;
        if (mate) { this.go(mate, what, 'self', [e]); mate.doing.stay = stay; const did = `you spent a break together ${PLACES[what]}`; this.tie(e, mate, 1, did); this.tie(mate, e, 1, did); }
        moved = true;
      }
    }
    this.at = null;
    if (moved) { this.save(); this.changed(); }
  }

  // ----------------------------------------------------------- the board
  // What there is to do, who has it, and what came of it. People are given
  // work from here by the founder, by the secretary, by a meeting, or, with
  // "on their own" switched on, they take the next thing themselves.

  addTask({ title, detail, owner }) {
    const t = { id: 't' + crypto.randomBytes(4).toString('hex'), title: text(title, 140).trim(), detail: text(detail, 2000).trim(), state: 'todo', owner: null, by: 'you', t: Date.now(), result: '', review: null };
    if (!t.title || !this.data.company) return null;
    const twin = this.twin(t.title + ' ' + t.detail);
    t.like = twin ? twin.id : null; // the founder is shown it; nothing is refused
    this.data.tasks.push(t);
    const e = owner && this.get(owner);
    if (e) this.startTask(t, e);
    this.save(); this.changed(); this.pump();
    return t.id;
  }

  /** Put something on the board that is already somebody's, and start it. */
  giveTask(e, title, prompt, by, extra) {
    const t = { id: 't' + crypto.randomBytes(4).toString('hex'), title: short(title, 140), detail: '', state: 'doing', owner: e.id, by, t: Date.now(), result: '', review: null };
    prompt += this.overlapNote(e, t);
    this.data.tasks.push(t);
    if (this.data.tasks.length > 200) this.data.tasks = this.data.tasks.filter((x) => x.state !== 'done').concat(this.data.tasks.filter((x) => x.state === 'done').slice(-40));
    this.enqueue(e, { prompt, from: by, taskId: t.id, ...extra });
    return t;
  }

  /** A card already open that is about the same thing as these words, if any. */
  twin(words, except) {
    return this.data.tasks.find((x) => x !== except && x.state !== 'done' && alike(words, x.title + ' ' + (x.detail || '')) >= 0.3) || null; // a low bar: it only makes two people talk, it refuses nothing
  }

  /** What to tell someone who is handed work that looks like a colleague's. */
  overlapNote(e, t) {
    const other = this.twin(t.title + ' ' + (t.detail || ''), t), who = other && this.get(other.owner);
    t.like = other ? other.id : null;
    if (!who || who.id === e.id) return '';
    return `\n\nBefore you touch anything: ${who.name} already has a task that looks like this one, "${other.title}" (${other.state === 'doing' ? 'in progress' : other.state === 'review' ? 'finished, waiting for the founder' : 'not started'}). Two people must not do the same work. Go and talk to ${who.name} first (ASK ${who.name}: ...), find out what they have done, and agree who does what. If it turns out to be the same job, do not do it again: say so to the founder and stop.`;
  }

  startTask(t, e) {
    Object.assign(t, { state: 'doing', owner: e.id, review: null, claimedAt: null, waitsFor: null, duplicate: null });
    this.log(e.id, { kind: 'assigned', from: 'the board', text: t.title });
    if (e.worktree && this.needsPlan(e)) return this.plan(t, e);
    this.begin(t, e, `A task for you, from the company board:\n${t.title}${t.detail ? '\n' + t.detail : ''}\n\nDo it. When it is done, say in two or three lines what you did and how the founder can check it. If you could not finish it, do not pretend: end with a line "TASK: NOT DONE: <what is missing>" and the task stays open.${this.overlapNote(e, t)}`);
  }

  // ------------------------------------------------- one file, one person
  // Two people never change the same file at the same time. It is not left
  // to goodwill: before work starts its files are named and checked, and
  // whatever is changed out of turn is put aside. Nobody has to talk for it.

  /** Is anyone else in the middle of something? Alone, there is nothing to collide with and no plan is asked for. */
  needsPlan(e) {
    return this.data.employees.some((x) => x.id !== e.id && x.branch && ((x.changes || []).length || this.data.tasks.some((t) => t.owner === x.id && (t.state === 'doing' || t.state === 'review' || t.state === 'waiting'))));
  }

  /** Whose a file is right now: whoever claimed it for work in progress, or changed it on their branch, first. Null when it is free. */
  ownerOf(file) {
    let best = null;
    const take = (id, t) => { if (id && this.get(id) && (!best || t < best.t)) best = { id, t }; };
    for (const t of this.data.tasks) if (t.claimedAt && (t.state === 'doing' || t.state === 'review') && (t.files || []).includes(file)) take(t.owner, t.claimedAt);
    for (const x of this.data.employees) if (x.touched && x.touched[file] && (x.changes || []).some((c) => c.path === file)) take(x.id, x.touched[file]);
    return best ? this.get(best.id) : null;
  }

  /** The files of a list that are in someone else's hands, by person. */
  heldFrom(e, files) {
    const by = new Map();
    for (const f of files) { const o = this.ownerOf(f); if (o && o.id !== e.id) by.set(o.id, [...(by.get(o.id) || []), f]); }
    return [...by].map(([id, list]) => ({ id, name: this.get(id).name, files: list }));
  }

  /** First turn of a task, read-only: which files, and is it already being done? One request that saves a lot of them. */
  plan(t, e) {
    t.stage = 'planning';
    this.enqueue(e, { from: 'board', taskId: t.id, plan: true, prompt: [
      'A task for you, from the company board. Do not start it yet and do not change anything: first plan it.',
      `The task: ${t.title}${t.detail ? '\n' + t.detail : ''}`,
      'Look at the project, and at your background: it lists what each colleague is working on and the files they have changed.',
      'Then answer with these lines and nothing else:',
      'FILES: <every file you will change or create, as paths from the top of the project, separated by commas>',
      'APPROACH: <one line: how you will do it>',
      'DUPLICATE: <the name of the colleague whose task already does what this one asks. Leave this line out unless it really is the same work>',
    ].join('\n') });
  }

  /** The plan came back: stop a duplicate, wait for files in other hands, or begin. */
  planned(e, task, answer) {
    const t = this.data.tasks.find((x) => x.id === task.taskId);
    Object.assign(e, { status: 'idle', activity: '' });
    if (!t || t.owner !== e.id || t.state !== 'doing') return;
    t.stage = null;
    const dup = answer.match(/^\s*DUPLICATE:\s*([^\n<]+?)\s*$/mi), who = dup && this.data.employees.find((x) => x.id !== e.id && dup[1].toLowerCase().includes(x.name.toLowerCase()));
    if (who) { // the same work twice: it is not done, and the founder is told
      Object.assign(t, { state: 'review', duplicate: who.name, result: `Not started. ${e.name} looked and found that ${who.name} is already doing this.` });
      this.log(e.id, { kind: 'note', text: `${e.name} did not start "${short(t.title, 80)}": ${who.name} is already doing it.` });
      return Object.assign(e, { status: 'needs_you', activity: `Same work as ${who.name}'s: not started` });
    }
    const named = answer.match(/^\s*FILES:\s*(.+)$/mi), how = answer.match(/^\s*APPROACH:\s*(.+)$/mi);
    t.files = named ? [...new Set(named[1].split(',').map((f) => f.trim().replace(/^[`'"]+|[`'"]+$/g, '').replace(/^\.\//, '')).filter((f) => f && !f.includes('..') && !f.startsWith('/') && f.length < 200))].slice(0, 24) : [];
    t.approach = how ? text(how[1], 200).trim() : '';
    this.log(e.id, { kind: 'tool', text: t.files.length ? `planned: ${t.files.join(', ')}${t.approach ? ' · ' + t.approach : ''}` : 'planned, without naming files' });
    this.tryBegin(t, e);
  }

  /** Begin, unless a file of the plan is in someone else's hands: then the task waits its turn, with nothing changed. */
  tryBegin(t, e) {
    const held = this.heldFrom(e, t.files || []);
    if (held.length) {
      const was = t.state;
      Object.assign(t, { state: 'waiting', waitsFor: held, claimedAt: null });
      if (was !== 'waiting') this.log(e.id, { kind: 'note', text: `"${short(t.title, 70)}" waits: ${held.map((h) => `${h.name} is working on ${h.files.join(', ')}`).join('; ')}. It starts by itself when that is merged.` });
      return false;
    }
    this.begin(t, e, [
      `Now do the task: ${t.title}${t.detail ? '\n' + t.detail : ''}`,
      t.files && t.files.length ? `You said you would change: ${t.files.join(', ')}. Those files are yours for this task and nobody else will touch them. Keep to them: if you find you need another file, say which one on a last line (QUESTION: ...) and stop, do not change it.` : '',
      t.aside ? `Earlier you changed files that a colleague had in hand, and that change was put aside. It is saved as a patch at ${t.aside}: their work is in the project now, so apply your change again on top of it (git apply --3way, or by hand).` : '',
      'When it is done, say in two or three lines what you did and how the founder can check it. If you could not finish it, do not pretend: end with a line "TASK: NOT DONE: <what is missing>" and the task stays open.',
    ].filter(Boolean).join('\n'));
    return true;
  }

  begin(t, e, prompt) {
    Object.assign(t, { state: 'doing', claimedAt: this.at || Date.now(), waitsFor: null });
    this.enqueue(e, { from: 'board', taskId: t.id, prompt });
  }

  /** Something was merged or dropped: tasks that were waiting for those files get their turn, on top of the project as it is now. */
  async release() {
    if (this.releasing) return;
    this.releasing = true; this.settling = (this.settling || 0) + 1;
    try {
      for (const t of this.data.tasks.filter((x) => x.state === 'waiting')) {
        const e = this.get(t.owner), rt = e && this.runtime(e.id);
        if (!e) { Object.assign(t, { state: 'todo', owner: null, waitsFor: null }); continue; }
        if (rt.running || rt.queue.length || this.heldFrom(e, t.files || []).length) { t.waitsFor = this.heldFrom(e, t.files || []); continue; }
        if (e.worktree && !(await git(e.worktree, 'status', '--porcelain')).out) { // bring their copy up to date first: nothing of theirs overlaps, so it goes in clean
          const head = (await git(this.data.company.project, 'rev-parse', 'HEAD')).out;
          const got = await git(e.worktree, ...(await signer(e.worktree)), 'merge', '--no-edit', '-q', head);
          if (!got.ok) await git(e.worktree, 'merge', '--abort');
          await this.refreshChanges(e);
        }
        if (this.tryBegin(t, e)) this.log(e.id, { kind: 'note', text: `"${short(t.title, 70)}" can start now.` });
      }
    } finally { this.releasing = false; this.settling--; this.save(); this.changed(); }
  }

  /** Changes to files that are in someone else's hands are taken out of the branch and kept as a patch. */
  async setAside(e, card) {
    if (!e.worktree || !fs.existsSync(e.worktree)) return [];
    const held = this.heldFrom(e, (e.changes || []).map((c) => c.path));
    if (!held.length) return [];
    const files = held.flatMap((h) => h.files), dir = path.join(this.dir, 'aside');
    fs.mkdirSync(dir, { recursive: true });
    const patch = path.join(dir, `${slug(e.name)}-${Date.now()}.patch`);
    await git(e.worktree, 'add', '-A', '--', ...files);
    fs.writeFileSync(patch, (await git(e.worktree, 'diff', '--cached', '--binary', e.fork, '--', ...files)).out + '\n');
    for (const f of files) { // back to what the project has
      if ((await git(e.worktree, 'cat-file', '-e', `${e.fork}:${f}`)).ok) await git(e.worktree, 'checkout', e.fork, '--', f);
      else { await git(e.worktree, 'rm', '-q', '-f', '--cached', '--ignore-unmatch', '--', f); fs.rmSync(path.join(e.worktree, f), { force: true }); }
    }
    if ((await git(e.worktree, 'status', '--porcelain', '--', ...files)).out) await git(e.worktree, ...(await signer(e.worktree)), 'commit', '-q', '-m', `Set aside changes to ${short(files.join(', '), 50)}`, '--', ...files);
    await this.refreshChanges(e);
    const why = held.map((h) => `${h.files.join(', ')} (${h.name} is working on ${h.files.length === 1 ? 'it' : 'them'})`).join('; ');
    this.log(e.id, { kind: 'note', text: `Put aside, not lost: ${e.name}'s changes to ${why}. They are saved in ${patch} and are done again once that work is merged.` });
    if (card) Object.assign(card, { state: 'waiting', claimedAt: null, waitsFor: held, aside: patch, files: [...new Set([...(card.files || []), ...files])] });
    return files;
  }

  /** The founder moves a card: 'take' (give it to someone), 'approve', 'back' (with a word on why) or 'drop'. */
  moveTask({ id, action, owner, note }) {
    const t = this.data.tasks.find((x) => x.id === id);
    if (!t) return;
    const e = this.get(t.owner);
    if (action === 'drop') this.data.tasks = this.data.tasks.filter((x) => x !== t);
    else if (action === 'approve') Object.assign(t, { state: 'done', doneAt: Date.now() });
    else if (action === 'take' && this.get(owner) && (t.state === 'todo' || t.state === 'idea' || t.state === 'waiting')) this.startTask(t, this.get(owner));
    else if (action === 'accept' && t.state === 'idea') { if (e) this.startTask(t, e); else Object.assign(t, { state: 'todo', owner: null }); } // their own idea: theirs to do
    else if (action === 'back' && e) {
      const why = text(note, 1000).trim() || (t.review && t.review.state === 'changes' ? t.review.text : '');
      Object.assign(t, { state: 'doing', review: null });
      this.log(e.id, { kind: 'you', text: `Sent back: ${t.title}${why ? '. ' + why : ''}` });
      t.claimedAt = t.claimedAt || Date.now();
      this.enqueue(e, { from: 'you', taskId: t.id, prompt: `The founder looked at your work on "${t.title}" and sent it back.${why ? '\nWhat has to change: ' + why : ''}\n\nFix it, then say in two or three lines what you changed.` });
    }
    this.save(); this.changed();
    this.release();
  }

  /** Work is finished: if there is a tester, they look at it before the founder does. */
  async reviewBy(e, t) {
    const qa = this.data.employees.find((x) => x.role === 'qa' && x.id !== e.id);
    if (!this.data.settings.review || !qa || !e.worktree) return;
    if ((await git(e.worktree, 'status', '--porcelain')).out) { await git(e.worktree, 'add', '-A'); await git(e.worktree, ...(await signer(e.worktree)), 'commit', '-q', '-m', `Work by ${e.name}`); } // so that it can be read from the branch
    t.review = { by: qa.id, state: 'pending', text: '' };
    this.log(qa.id, { kind: 'assigned', from: 'the board', text: `Review ${e.name}'s work: ${t.title}` });
    this.enqueue(qa, { from: 'board', reviewOf: t.id, prompt: [
      `Review a colleague's work before the founder sees it.`,
      `The task: ${t.title}${t.detail ? '\n' + t.detail : ''}`,
      `${e.name} says: ${t.result}`,
      `Their work is on the branch ${e.branch}. Read it from your own folder, without changing anything of theirs: git diff ${e.fork || this.data.company.branch || 'HEAD'}..${e.branch} shows what changed, git show ${e.branch}:<file> shows a file.`,
      'Judge it: does it do what the task asks, is anything broken or missing? Be concrete and brief.',
      'End your reply with exactly one of these lines:', 'VERDICT: APPROVE', 'VERDICT: CHANGES: <what has to change>',
    ].join('\n') });
  }

  // -------------------------------------------------------- the handbook
  // One page everybody here is told on every turn: what the project is,
  // what was decided, how things are done. The founder writes it, and so do they.

  setHandbook(words) {
    this.handbook = text(words, 12000);
    fs.writeFileSync(this.bookFile, this.handbook);
    this.changed();
  }

  /** NOTE lines in a reply are things worth remembering for everyone. */
  takeNotes(e, answer) {
    const facts = answer.split('\n').map((l) => l.match(/^\s*NOTE:\s*(.+)$/)).filter(Boolean).map((m) => text(m[1], 300).trim()).slice(0, 4);
    if (!facts.length) return;
    const head = '## Notes from the team';
    let book = this.handbook.includes(head) ? this.handbook : `${this.handbook.trim()}\n\n${head}\n`.trimStart();
    for (const f of facts) { book = `${book.trimEnd()}\n- ${f} (${e.name}, ${today()})\n`; this.log(e.id, { kind: 'tool', text: `noted in the handbook: ${f}` }); }
    this.setHandbook(book);
  }

  /** Have someone read the project and write down what it is. */
  askHandbook(id) {
    const e = this.get(id);
    if (!e) return;
    this.log(id, { kind: 'you', text: 'Read the project and write the first page of the handbook.' });
    this.enqueue(e, { from: 'you', handbook: true, prompt: 'The founder asks you to write the first page of the company handbook, the page every colleague is given.\nRead the project: its README, its main folders, its recent commits. Then write, in plain short lines and under 250 words: what this project is and who it is for, how it is laid out, how to run it and how to test it, and anything a newcomer must not get wrong.\nOnly write what you actually found. Reply with a first line that says exactly HANDBOOK and then the text, nothing else.' });
  }

  writeHandbook(e, answer) {
    const all = answer.split('\n'), at = all.findIndex((l) => /^\s*HANDBOOK\s*$/.test(l));
    const page = tidy(all.slice(at + 1).join('\n'));
    if (!page) return;
    const head = '## Notes from the team', notes = this.handbook.includes(head) ? this.handbook.slice(this.handbook.indexOf(head)) : '';
    this.setHandbook(`## The project\n${page}\n${notes ? '\n' + notes : ''}`);
    this.log(e.id, { kind: 'note', text: `${e.name} wrote the first page of the handbook.` });
  }

  // ------------------------------------------------------------- merging

  /** Files of a merge that still carry git's conflict markers. */
  conflicted(dir, files) {
    return files.filter((f) => { try { return /^(<{7}|>{7}) /m.test(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return false; } });
  }

  /**
   * Bring someone's branch into the project, as the founder asked from their desk.
   * Everything listed as a change goes in. When the project moved on in the same
   * places, nothing is touched and the founder can ask the person to sort it out.
   */
  async merge(id) {
    const e = this.get(id), co = this.data.company;
    if (!e || !e.worktree || !fs.existsSync(e.worktree) || e.status === 'working' || this.runtime(id).queue.length || this.merging) return;
    this.merging = true;
    try {
      const into = co.branch || 'the project';
      const done = (state, words, files) => { e.merge = { state, text: words, files: files || [], t: Date.now() }; this.log(id, { kind: 'note', text: words }); };
      // first, everything they made is put on their own branch
      const problem = await this.saveBranch(e);
      if (problem) return done(problem.state, problem.text, problem.files);
      const tip = (await git(e.worktree, 'rev-parse', 'HEAD')).out, how = this.checks.find((c) => c.label === this.data.settings.check) || this.checks[0];
      // a project that can be checked is only given what passed the check: this very commit, not an earlier one
      if (how && this.data.settings.strict && !(e.check && e.check.state === 'pass' && e.check.commit === tip)) return done('needs_tests', `Not merged: run ${how.label} on ${e.name}'s branch as it is now, and merge when it passes.`);
      const made = await git(co.project, ...(await signer(co.project)), 'merge', '--no-edit', '-m', `Merge ${e.branch}`, tip);
      if (made.ok) {
        done('done', `You merged ${e.branch} into ${into}.`);
        for (const x of this.data.employees) await this.refreshChanges(x);
        for (const t of this.data.tasks) if (t.owner === e.id && t.state === 'review') t.merged = true; // its files are in the project now
        setImmediate(() => this.release());
        return;
      }
      const clash = lines((await git(co.project, 'diff', '--name-only', '--diff-filter=U')).out);
      await git(co.project, 'merge', '--abort'); // the project is left exactly as it was
      if (clash.length) done('conflict', `Not merged: ${into} changed in the same places as ${e.branch} (${clash.join(', ')}).`, clash);
      else done('failed', `Not merged: ${short(made.err || made.out, 300)}`);
    } finally {
      this.merging = false;
      this.save(); this.changed();
    }
  }

  /** Put whatever is loose on someone's branch into a commit, so that it can be checked, read and merged. Returns what went wrong, if anything. */
  async saveBranch(e) {
    const into = this.data.company.branch || 'the project';
    const half = (await git(e.worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD')).ok; // a merge of the project into their branch was left open
    if (half) {
      const left = this.conflicted(e.worktree, lines((await git(e.worktree, 'diff', '--name-only', '--diff-filter=U')).out));
      if (left.length) return { state: 'conflict', text: `${e.name} has not finished sorting out: ${left.join(', ')}`, files: left };
    }
    if (!half && !(await git(e.worktree, 'status', '--porcelain')).out) return null;
    await git(e.worktree, 'add', '-A');
    const kept = await git(e.worktree, ...(await signer(e.worktree)), 'commit', '-q', '-m', half ? `Merge ${into} into ${e.branch}` : `Work by ${e.name}`);
    return kept.ok ? null : { state: 'failed', text: `Could not save ${e.name}'s work on ${e.branch}: ${short(kept.err || kept.out, 200)}` };
  }

  /** The project moved on in the same places: its latest state is merged into their branch and they settle the conflicts. */
  async resolve(id) {
    const e = this.get(id), co = this.data.company;
    if (!e || !e.worktree || !e.merge || e.merge.state !== 'conflict' || e.status === 'working' || this.merging) return;
    const into = co.branch || 'the project';
    if (!(await git(e.worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD')).ok) {
      const head = (await git(co.project, 'rev-parse', 'HEAD')).out;
      const made = await git(e.worktree, ...(await signer(e.worktree)), 'merge', '--no-edit', '-m', `Merge ${into} into ${e.branch}`, head);
      if (made.ok) return this.merge(id); // nothing to settle after all
    }
    const files = this.conflicted(e.worktree, lines((await git(e.worktree, 'diff', '--name-only', '--diff-filter=U')).out));
    if (!files.length) return this.merge(id);
    e.merge = { state: 'resolving', text: `${e.name} is sorting out ${files.join(', ')}.`, files, t: Date.now() };
    this.log(id, { kind: 'you', text: `Sort out the conflicts with ${into}, then I merge your branch.` });
    this.enqueue(e, { from: 'you', thenMerge: true, prompt: [
      `The project moved on while you worked: other work was merged into ${into} that touches the same places as yours.`,
      `The latest ${into} is already being merged into your branch, and git left conflict markers in these files:`,
      ...files.map((f) => `- ${f}`),
      'Open each one and settle the conflict so that both changes survive wherever that makes sense. Remove every marker and check that the result still works.',
      ENGINES[e.engine].commits ? 'Then finish the merge: git add the files and run git commit --no-edit.' : 'Then leave the files in place: the merge is committed for you when your turn ends.',
      'Reply with one or two lines: what you kept from each side.',
    ].join('\n') });
  }

  update(id, d) {
    const e = this.get(id);
    if (!e) return;
    if (d.name) e.name = text(d.name, 24);
    if (d.title) e.title = text(d.title, 40);
    if (d.role) e.role = text(d.role, 24);
    if (d.brief !== undefined) e.brief = text(d.brief, 200);
    if (d.look) e.look = { skin: d.look.skin | 0, hair: d.look.hair | 0, style: d.look.style | 0, shirt: d.look.shirt | 0, extra: d.look.extra | 0 };
    if (d.permission) e.permission = pick(d.permission, ['ask', 'edits', 'full'], e.permission);
    if (d.model) e.model = text(d.model, 60);
    if (d.soul) e.soul = cleanSoul(d.soul);
    if (d.engine && ENGINES[d.engine] && d.engine !== e.engine) { e.engine = d.engine; e.sessionId = null; e.allowed = []; } // another engine cannot pick up the old conversation
    this.save(); this.changed();
  }

  async fire(id) {
    const e = this.get(id);
    if (!e) return;
    this.stop(id);
    if (e.worktree) await git(this.data.company.project, 'worktree', 'remove', e.worktree); // only goes if nothing is left uncommitted; the branch stays either way
    this.data.employees = this.data.employees.filter((x) => x.id !== id);
    this.data.decks = this.data.decks.filter((d) => d.by !== id);
    this.rt.delete(id);
    this.save(); this.changed();
  }

  // ------------------------------------------------------------- talking

  send(id, message) {
    const e = this.get(id), body = text(message, 20000).trim();
    if (!e || !body) return;
    if (e.pending.length) { e.pending = []; this.log(id, { kind: 'note', text: 'You moved on without answering the permission request.' }); }
    this.log(id, { kind: 'you', text: body });
    if (e.doing && e.doing.by === 'you') e.doing.t = Date.now(); // still out together: talking keeps it going
    const found = !e.doing ? 'has walked up to your desk and says to you' : e.doing.by === 'you' ? `is with you, ${PLACES[e.doing.what]}, and says to you` : `has come over to you, ${PLACES[e.doing.what]}, and says to you`;
    const named = this.data.employees.filter((x) => x.id !== e.id && new RegExp(`(^|[^\\p{L}])${x.name.replace(/[^\p{L}\p{N} ]/gu, '')}([^\\p{L}]|$)`, 'iu').test(body)).slice(0, 2);
    const meet = named.length ? `\n\n(The founder mentions ${named.map((x) => x.name).join(' and ')}, who work${named.length === 1 ? 's' : ''} here too, a few desks away. If this calls for going over or saying something to them, do it for real instead of talking to the air: end with the line "DO: visit ${named[0].name}" and, on a line of its own, "TELL ${named[0].name}: <what you say to them>". They hear it and answer you.)` : '';
    const open = e.open && this.data.tasks.some((t) => t.id === e.open.taskId && t.state === 'doing') ? e.open : null; // answering their question carries on that task
    const invite = body.length < 160 && (INVITES.find(([re]) => re.test(body)) || [])[1];
    this.enqueue(e, { from: 'you', ...(open ? { reportTo: open.reportTo, carry: open.taskId } : {}), prompt: `The founder ${found}:\n${body}`
      + (invite ? `\n\n(The founder is asking you to come along, in person, on the campus. You can: you have a body here. If you say yes, the last line of your reply must be exactly "DO: ${invite}", and then you really get up and go with them. Do not offer to stay behind and take notes.)` : meet) });
  }

  /** Forget the conversation so far and start again: same person, same branch, same handbook. For when a long talk has gone stale. */
  afresh(id) {
    const e = this.get(id);
    if (!e || e.status === 'working') return;
    Object.assign(e, { sessionId: null, told: null, allowed: [], pending: [], question: null, status: 'idle', activity: '' });
    this.log(id, { kind: 'note', text: `${e.name} starts again with a clear head: the conversation so far is put away. Their work, their branch and the handbook stay.` });
    this.save(); this.changed();
  }

  read(id) {
    const e = this.get(id);
    if (e && e.status === 'needs_you') { e.status = 'idle'; e.activity = ''; this.save(); this.changed(); }
    // the founder is at this desk: show the branch as it is now, not as it was after the last turn
    if (e && e.status !== 'working') this.refreshChanges(e).then(() => this.changed());
  }

  /** A game on the campus ended: the people who played remember it. `won` is the founder's side. */
  played({ ids, game, won, mates }) {
    const name = GAME[game];
    if (!name) return;
    for (const id of [].concat(ids || [])) {
      const e = this.get(id);
      if (!e) continue;
      const mine = (mates || []).includes(id), theirWin = mine ? !!won : !won; // on the founder's team, or against
      e.bond = e.bond || { games: 0, won: 0, lost: 0, last: '' };
      e.bond.games++; if (theirWin) e.bond.won++; else e.bond.lost++;
      this.diary(e, mine ? `played ${name} on the founder's team and ${won ? 'won' : 'lost'}` : `played ${name} against the founder and ${theirWin ? 'won' : 'lost'}`);
      e.bond.last = mine ? `${won ? 'won' : 'lost'} at ${name} on the founder's team` : `${theirWin ? 'beat' : 'lost to'} the founder at ${name}`;
      this.log(id, { kind: 'note', text: mine ? `You and ${e.name} ${won ? 'won' : 'lost'} at ${name} together.` : `${e.name} ${theirWin ? 'beat you' : 'lost to you'} at ${name}.` });
    }
    this.save(); this.changed();
  }

  stop(id) {
    const rt = this.runtime(id), e = this.get(id);
    const waiting = rt.queue.length && !rt.running;
    rt.queue = [];
    if (rt.running) rt.running.abort();
    else if (waiting && e) { this.log(id, { kind: 'note', text: 'Stopped before it started.' }); Object.assign(e, { status: e.waitingFrom && e.waitingFrom !== 'working' ? e.waitingFrom : 'idle', activity: '' }); this.changed(); }
  }

  /** The founder answers a permission request: 'once', 'always' or 'deny'. */
  decide(id, pendingId, decision) {
    const e = this.get(id);
    const p = e && e.pending.find((x) => x.id === pendingId);
    if (!p) return;
    p.decision = pick(decision, ['once', 'always', 'deny'], 'deny');
    this.log(id, { kind: 'note', text: `${p.decision === 'deny' ? 'You said no to' : p.decision === 'always' ? 'You always allow' : 'You allowed'}: ${p.text}` });
    if (e.pending.every((x) => x.decision)) {
      const yes = e.pending.filter((x) => x.decision !== 'deny'), no = e.pending.filter((x) => x.decision === 'deny');
      for (const x of yes) if (x.decision === 'always') for (const rule of [x.rule, ...(x.also || [])]) if (!e.allowed.includes(rule)) e.allowed.push(rule);
      e.pending = [];
      const lines = ['The founder answered your permission requests.'];
      if (yes.length) lines.push('Allowed: ' + yes.map((x) => x.text).join(' | '));
      if (no.length) lines.push('Refused: ' + no.map((x) => x.text).join(' | '));
      lines.push(no.length ? 'Carry on from where you stopped. For what was refused, find another way or say plainly what you could not do.' : 'Carry on from where you stopped.');
      // the answer carries on the very work that was stopped: the same card on the board, the same report to the secretary
      this.enqueue(e, { prompt: lines.join('\n'), from: 'system', allowed: yes.filter((x) => x.decision === 'once').flatMap((x) => [x.rule, ...(x.also || [])]), ...(e.open || {}) });
    } else { this.save(); this.changed(); }
  }

  enqueue(e, task) {
    const rt = this.runtime(e.id);
    if (task.from === 'you' && !task.taskId) rt.queue.unshift(task); else rt.queue.push(task); // the founder's own words first
    this.pump();
    if (!rt.running && rt.queue.length && e.status !== 'working' && !e.held) { // everyone who may work at once is busy: say so instead of looking idle
      e.waitingFrom = e.status; e.status = 'working'; e.activity = 'Waiting for their turn: the others are still working';
      this.changed();
    }
  }

  paused(engine) { const n = this.notices[engine]; return !!n && n.until > Date.now(); }

  pump() {
    if (this.data.settings.autopilot && !this.dealing) { // on their own: whoever is free takes the next thing on the board
      this.dealing = true;
      for (const t of this.data.tasks) {
        if (t.state !== 'todo' || t.owner) continue;
        const free = this.data.employees.find((x) => x.role !== 'secretary' && x.role !== 'qa' && x.status !== 'working' && x.status !== 'blocked' && !this.runtime(x.id).running && !this.runtime(x.id).queue.length
          && !this.paused(x.engine) && !this.data.tasks.some((y) => y.owner === x.id && y.state === 'doing'));
        if (!free) break;
        this.startTask(t, free);
      }
      this.dealing = false;
    }
    for (const e of this.data.employees) {
      const rt = this.runtime(e.id);
      const direct = rt.queue.length && rt.queue[0].from === 'you' && !rt.queue[0].taskId;
      if (rt.running || !rt.queue.length || this.active >= (direct ? MAX_WITH_FOUNDER : MAX_RUNNING) || this.paused(e.engine)) continue;
      if (!rt.queue[0].meeting && !this.folderOf(e)) { this.hold(e); continue; } // no copy of their own: the turn is kept, not run in the project
      if (e.held) { Object.assign(e, { status: e.heldFrom || 'idle', activity: '', held: null }); this.log(e.id, { kind: 'note', text: `${e.name}'s copy of the project is back: carrying on.` }); }
      if (rt.queue[0].chain && this.data.employees.some((x) => { const t = this.runtime(x.id).task; return t && t.chain; })) continue; // in the room they speak one after the other
      this.run(e, rt.queue.shift());
    }
  }

  /** What a developer may always do on their own branch without asking: look around and commit. */
  houseRules(e) {
    if (!e.worktree || e.permission === 'ask' || e.role === 'secretary') return [];
    return ['Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)'];
  }

  standing(e) {
    const co = this.data.company;
    const others = this.data.employees.filter((x) => x.id !== e.id).map((x) => `${x.name} (${x.title})`);
    const lines = [
      `You are ${e.name}, ${e.title} at ${co.name}, a small company run by one founder. The person writing to you is the founder: talk to them directly, as "you", never about them in the third person.`,
      e.brief ? `Your job: ${e.brief}` : '',
      others.length ? `Your colleagues, and how you stand with each:\n${this.data.employees.filter((x) => x.id !== e.id).map((x) => `- ${this.standingWith(e, x)}`).join('\n')}` : 'You are the only one here for now.',
    ];
    const tongue = this.data.settings.lang && new Intl.DisplayNames(['en'], { type: 'language' }).of(this.data.settings.lang.slice(0, 2));
    if (tongue && tongue !== 'English') lines.push(`The founder's language is ${tongue}. Speak ${tongue} with them and in meetings, unless they write to you in another language. Code, commit messages and file names stay in English.`);
    const s = e.soul, b = e.bond;
    if (s) {
      lines.push(['Who you are beyond the job, as a person:', s.from ? `you are from ${s.from};` : '', s.traits.length ? `you are ${s.traits.join(', ')};` : '', s.likes.length ? `outside work you like ${s.likes.join(' and ')};` : '',
        `on a break you go for ${GAME[s.sport]};`, s.quirk ? `${s.quirk};` : '', s.voice ? `you talk in a way that is ${s.voice}.` : ''].filter(Boolean).join(' '),
      'Let that show lightly: a turn of phrase, an opinion of your own, a personal word when the founder is being personal with you. You may disagree with the founder, politely, when you think they are wrong. Never let it get in the way of the work, never pad a reply with it, and never make up facts about the project.');
    }
    if (this.handbook.trim()) lines.push('The company handbook, which everyone here shares:', this.handbook.trim().slice(0, 3500));
    lines.push(`${co.name} is a place, and in it you are a person with a body: you sit at a desk on a campus with a lawn, company bikes, a coffee kiosk and courts for volleyball, ping-pong and basketball, and you can get up and use all of it. The founder walks around the same campus.`,
      'So never answer as an assistant or a program, never say that you cannot do something physical here, and do not offer to "organise" or "plan" what you are simply being invited to do. Only if the founder sincerely asks whether you are an AI, say plainly that you are, in one line, and that on this campus you are this person all the same; then carry on as before.',
      'A few words like "bike ride?", "coffee?", "let us get some air", "a game of ping-pong?" are the founder inviting you, you and them, now. Say yes far more often than no: work can wait ten minutes, and the founder is asking. Answer like a colleague would, in a line, and when you go, end your reply with one of these lines and you really get up and go:',
      'DO: visit <name> (walk over to a colleague\'s desk; with a line "TELL <name>: <what you say>" you say it to them and they answer) | DO: ride (a bike ride with the founder) | DO: walk (walk along with them) | DO: coffee (the kiosk) | DO: pond | DO: bench | DO: volleyball | DO: ping-pong | DO: basketball | DO: desk (back to work)',
      'You are told, as background, where you are right now and what you have done today. That is your real day: when the founder asks about it, answer from it and never invent a different one. When they ask about anything else, it does not belong in your answer.',
      'You live here. Everyone at the company has a room of their own on the campus, above the offices: this is home, nobody goes anywhere in the evening and nobody has anywhere else to go back to. You still have a past, a family somewhere, things you care about. Small details about your life are yours to make up the first time someone asks, as long as they fit who you are and you keep to them afterwards. Answer personal questions the way a person would: briefly, to the point of what was asked.',
      'Your memory outlasts this conversation only through what you choose to keep. When the founder tells you something about themselves, or you say something new about your own life, end your reply with a line of this form (work facts go in the handbook with NOTE, not here):', 'REMEMBER: <one fact, in one line>',
      'Your colleagues are people too and you have opinions about them, which change with what happens. When your opinion of one has really changed, you may record it with a last line: FEEL <name>: <what you think of them now, in a few words>',
      'You are one of several people working on the same project at the same time. You are told, as background, what each colleague is working on and which files are in their hands. The rule of the house is one file, one person: do not change a file that is in a colleague\'s hands. If you do, your change is taken out and kept aside until their work is merged, so it only costs you time. When your work needs such a file, say so and stop: your task then waits and starts again by itself. You do not need to ask anyone for this; talk to a colleague (ASK <name>: ...) only when you need to know something from them.',
      'Have initiative. If something is unclear, or you would have to guess what the founder wants, do not guess: ask them, with a last line of this form, and stop there:', 'QUESTION: <one clear question>',
      'And when you see something worth doing that nobody asked for (a bug, a risk, the obvious next step), propose it with a line of this form; it goes on the board for the founder to accept:', 'PROPOSE: <the task, in one line>');
    lines.push('When you learn something everyone here should know from now on (a decision the founder made, how something is built, run or tested), end your reply with a line of this form and it goes into the handbook:', 'NOTE: <the fact, in one line>');
    if (e.role !== 'secretary' && others.length) lines.push('When you need something from a colleague to carry on, end your reply with a line of this form and their answer comes back to you. Ask only what you cannot find out yourself:', 'ASK <name>: <your question>');
    if (e.memory && e.memory.length) lines.push('What you remember, from before this conversation too:', e.memory.map((m) => `- ${m.text}`).join('\n'));
    if (b && b.games) lines.push(`You and the founder also play on the campus: ${b.games} game${b.games === 1 ? '' : 's'} so far. The last time you ${b.last}. You can tease them about it once in a while.`);
    if (e.role === 'secretary') {
      lines.push('You do not write code or change files. When the founder asks for work to be done, split it up and hand each part to the right colleague by ending your reply with one line per assignment, exactly in this form:',
        'ASSIGN <name>: <what they should do, in one line, with everything they need to start>',
        'Give each piece of work to one person only, and never hand out two tasks that are about the same thing or that need the same files: if they must touch the same part, give it to one person, or say in the task who goes first and that the other has to talk to them.',
        'Only assign to the colleagues listed above. Before those lines, say in a sentence or two what you handed to whom. If the founder only asks a question, just answer it.');
    } else if (e.worktree) {
      lines.push(ENGINES[e.engine].commits
        ? `You work in your own copy of the project: the folder you are in is a git worktree on the branch ${e.branch}. Commit your work on this branch when a task is done, with a plain message: no co-author lines, no "generated with" lines. Never push, never switch branch, and stay inside this folder.`
        : `You work in your own copy of the project: the folder you are in is a git worktree on the branch ${e.branch}. You cannot run git add or git commit from here, so do not try: leave your finished files in place and they are committed on this branch for you when your turn ends. Never push, never switch branch, and stay inside this folder.`);
    } else {
      lines.push('You share the project folder with your colleagues, so change only what your task needs. Never push.');
    }
    if (e.role !== 'secretary') lines.push('When you have something the founder should look at rather than read (finished work, options to choose between, a decision you need from them), you may end your reply with a short presentation. It is shown in the meeting room. Use exactly this form, after everything else:', SLIDES_FORM);
    lines.push('If a command or a change is refused, do not work around it: say exactly what you wanted to run and stop. The founder is asked about it and you will be told the answer.');
    lines.push('Keep replies short and plain: what you did, what is left, and what you need from the founder.');
    return lines.filter(Boolean).join('\n');
  }

  async run(e, task) {
    const rt = this.runtime(e.id), ctl = new AbortController();
    if (task.build) { task.prompt = task.build(); if (!task.prompt) return this.pump(); } // written now, so it includes what was said meanwhile
    rt.running = ctl; rt.task = task; this.active++;
    const system = this.standing(e), mark = crypto.createHash('sha1').update(system).digest('hex').slice(0, 12);
    const background = this.bearings(e), dayMark = `${e.doing ? e.doing.what + (e.doing.since || '') : 'desk'}:${(e.day || []).length}:${crypto.createHash('sha1').update(this.teamwork(e)).digest('hex').slice(0, 8)}`;
    const retell = !ENGINES[e.engine].standing && !task.meeting && e.toldDay !== dayMark; // an engine that keeps no standing instructions hears it again only when it changed
    if (e.waitingFrom) { e.status = e.waitingFrom; e.activity = ''; e.waitingFrom = null; } // their turn has come
    const before = { status: e.status, activity: e.activity };
    e.status = 'working'; e.activity = task.meeting ? 'In the meeting room' : 'Thinking';
    if (!task.meeting) e.check = null; // whatever was checked is about to change
    if ((task.taskId || task.reviewOf || task.meeting) && e.doing) this.go(e, 'desk'); // real work, or a meeting: back inside
    if (task.taskId) { const t = this.data.tasks.find((x) => x.id === task.taskId); if (t) this.diary(e, `worked on: ${t.title}`); }
    this.changed();
    const quiet = task.meeting || task.plan || e.role === 'secretary'; // their words are tidied before anyone sees them
    const said = [];
    let res = null, failure = null;
    try {
      res = await ENGINES[e.engine].run({
        // A long conversation pulls harder than standing instructions: when who they are has changed, say so in the turn itself.
        prompt: (e.sessionId && e.told && e.told !== mark ? 'A word from the company before the founder speaks: who you are here has been set out again in your instructions. Read it as if for the first time. Anything you said earlier in this conversation that goes against it (for instance that you are only an assistant, or that you cannot get up from your desk) was a mistake and no longer holds; do not repeat it and do not apologise for it.\n\n' : '') + (retell ? `(${background})\n\n` : '') + task.prompt,
        cwd: this.folderOf(e), home: this.dir, model: e.model, permission: task.meeting || task.plan || e.role === 'secretary' ? 'ask' : e.permission,
        sessionId: e.sessionId, system: ENGINES[e.engine].standing && !task.meeting ? `${system}\n\n${background}` : system, remind: !ENGINES[e.engine].standing && e.told !== mark, allowed: [...this.houseRules(e), ...e.allowed, ...(task.allowed || [])], signal: ctl.signal,
        onEvent: (ev) => {
          if (ev.type === 'text') { said.push(ev.text); const words = tidy(ev.text); if (!quiet && words) this.log(e.id, { kind: 'agent', text: words }); }
          else if (ev.type === 'tool') { e.activity = short(ev.text, 90); if (!task.meeting) this.log(e.id, { kind: 'tool', text: ev.text }); this.changed(); }
          else if (ev.type === 'activity' && e.activity !== ev.text) { e.activity = ev.text; this.changed(); }
        },
      });
    } catch (err) { failure = err.message || String(err); }
    rt.running = null; rt.task = null; this.active--;
    this.settling = (this.settling || 0) + 1; // the turn is over, what follows from it is not yet
    try { await this.after(e, task, res, failure, { said, before, mark, retell, dayMark }); } finally { this.settling--; }
    this.save(); this.changed(); this.pump();
    this.release(); // files may have come free
  }

  /** What a finished turn leads to: who is told, what moves on the board, what is kept. */
  async after(e, task, res, failure, { said, before, mark, retell, dayMark }) {
    const rt = this.runtime(e.id);
    if (res) { e.told = mark; if (retell) e.toldDay = dayMark; }
    if (failure !== 'stopped') { // one more request on that subscription (or that local model)
      const day = (this.data.usage[today()] ||= {});
      day[e.engine] = (day[e.engine] || 0) + 1; e.requests = (e.requests || 0) + 1;
      for (const d of Object.keys(this.data.usage).sort().slice(0, -14)) delete this.data.usage[d];
    }

    if (!this.get(e.id)) return; // let go while working
    if (res && res.sessionId) e.sessionId = res.sessionId;
    const answer = res ? (res.text || said[said.length - 1] || '') : '';
    if (failure === 'stopped' && task.meeting) {
      Object.assign(e, before.status === 'working' ? { status: 'idle', activity: '' } : before); // the meeting ended before they spoke
    } else if (failure === 'stopped') {
      Object.assign(e, { status: 'idle', activity: '' });
      this.log(e.id, { kind: 'note', text: 'Stopped.' });
    } else if (failure && LIMIT.test(failure) && !ENGINES[e.engine].local) {
      // the subscription said "enough for now": say so plainly, and nobody on it starts anything for a while
      const name = (this.detected.find((d) => d.id === e.engine) || { name: e.engine }).name;
      this.notices[e.engine] = { text: `${name} says your subscription has reached its limit for now. Nobody on ${name} starts new work for ten minutes.`, until: Date.now() + 600000 };
      setTimeout(() => { this.changed(); this.pump(); }, 601000).unref();
      Object.assign(e, { status: 'error', activity: 'The subscription reached its limit' });
      this.log(e.id, { kind: 'note', text: `${this.notices[e.engine].text} (${short(failure, 200)})` });
      const t = task.taskId && this.data.tasks.find((x) => x.id === task.taskId);
      if (t && t.state === 'doing') Object.assign(t, { state: 'todo', owner: null }); // back on the board for whoever can
    } else if (failure) {
      Object.assign(e, { status: 'error', activity: short(failure, 90) });
      this.log(e.id, { kind: 'note', text: `Something went wrong: ${short(failure, 400)}` });
      if (task.meeting && this.meeting) this.meeting.log.push({ t: Date.now(), who: e.id, slide: this.meeting.slide, text: 'I could not answer just now.' });
    } else if (task.meeting) {
      const m = this.meeting;
      if (m) {
        const kept = [];
        for (const line of answer.split('\n')) { const t = line.match(/^\s*TODO:\s*(.+)$/i); if (t) (m.todo ||= {})[e.id] = text(t[1], 600); else kept.push(line); }
        const words = kept.join('\n').trim();
        if (words && !/^pass[.!]?$/i.test(words)) m.log.push({ t: Date.now(), who: e.id, slide: m.slide, text: short(words, 900), todo: (m.todo || {})[e.id] || null });
      }
      Object.assign(e, before.status === 'working' ? { status: 'idle', activity: '' } : before);
    } else if (task.plan) {
      this.planned(e, task, answer);
    } else {
      const deck = this.takeDeck(e, answer), words = tidy(answer);
      this.takeNotes(e, answer); this.takeMemories(e, answer); this.takeFeelings(e, answer);
      const q = answer.match(/^\s*QUESTION:\s*(.+)$/m), go = answer.match(/^\s*DO:\s*([a-z-]+)/mi);
      if (!task.visitFrom && !res.denials.length) this.tellColleague(e, answer);
      e.question = q ? text(q[1], 400).trim() : null; // something they need from the founder to go on
      const over = answer.match(/^\s*DO:\s*visit\s+(.+?)\s*$/mi), host = over && this.data.employees.find((x) => x.id !== e.id && x.name.toLowerCase() === over[1].toLowerCase());
      if (host && !(e.doing && e.doing.what === 'visit')) { this.go(e, 'visit', 'self', [host]); this.log(e.id, { kind: 'tool', text: `walked over to ${host.name}'s desk` }); }
      if (task.visitFrom && this.get(task.visitFrom)) { // someone came over and said something: what was answered goes back with them
        const guest = this.get(task.visitFrom);
        this.log(guest.id, { kind: 'report', text: `${e.name} said: ${short(words, 500)}` });
        this.tie(guest, e, 1, `you went over to ${e.name}'s desk for a chat`); this.tie(e, guest, 1, `${guest.name} came over to your desk for a chat`);
        this.diary(e, `${guest.name} came over to the desk for a chat`);
      }
      if (go && CAMPUS.includes(go[1].toLowerCase())) {
        const what = go[1].toLowerCase();
        this.go(e, what, task.from === 'you' ? 'you' : 'self');
        this.log(e.id, { kind: 'tool', text: { ride: 'went to get a bike', walk: 'got up to walk with you', coffee: 'went to the coffee kiosk', pond: 'went to the pond', bench: 'went to sit on a bench', desk: 'went back to the desk' }[what] || `went to the ${what} court` });
      }
      for (const m of [...answer.matchAll(/^\s*PROPOSE:\s*(.+)$/gm)].slice(0, 2)) { // an idea of their own, for the founder to accept
        const there = this.twin(m[1]);
        if (there) { this.log(e.id, { kind: 'note', text: `Not added to the board: "${short(m[1], 90)}" is already there as "${short(there.title, 90)}"${this.get(there.owner) ? `, with ${this.get(there.owner).name}` : ''}.` }); continue; }
        this.data.tasks.push({ id: 't' + crypto.randomBytes(4).toString('hex'), title: text(m[1], 140).trim(), detail: '', state: 'idea', owner: e.id, by: e.name, t: Date.now(), result: '', review: null });
        this.log(e.id, { kind: 'tool', text: `proposed: ${text(m[1], 140).trim()}` });
      }
      if (task.handbook) this.writeHandbook(e, answer);
      if (e.role === 'secretary') this.handOut(e, words);
      const asked = e.role === 'secretary' || res.denials.length ? [] : this.askColleagues(e, answer, task);
      const card = (task.taskId || task.carry) && this.data.tasks.find((x) => x.id === (task.taskId || task.carry));
      const unfinished = answer.match(/^\s*TASK:\s*NOT DONE\b[:\s]*(.*)$/mi); // they say themselves that it is not finished
      if (!task.thenMerge) await this.commitFor(e, task);
      await this.refreshChanges(e);
      const strays = res.denials.length || task.thenMerge ? [] : await this.setAside(e, card && card.state === 'doing' ? card : null); // nobody keeps a change to a file that is in other hands
      if (res.denials.length) {
        e.pending = res.denials.map((d) => this.request({ ...d, cwd: this.folderOf(e) }));
        Object.assign(e, { status: 'blocked', activity: 'Needs your OK' });
      } else if (asked.length) Object.assign(e, { status: 'idle', activity: `Waiting for ${asked.map((x) => x.name).join(' and ')}` });
      else if (task.answerTo || task.reviewOf || task.visitFrom) Object.assign(e, before.status === 'working' ? { status: 'idle', activity: '' } : before); // that was for a colleague, not for the founder
      else if (strays.length) Object.assign(e, { status: 'needs_you', activity: `Waits for a colleague: ${short(strays.join(', '), 50)}` });
      else Object.assign(e, { status: 'needs_you', activity: e.question ? `Asks: ${short(e.question, 70)}` : deck ? 'Has something to show you' : short(words.split('\n')[0], 80) || 'Done' });
      if (task.answerTo && this.get(task.answerTo)) { // a colleague asked: the answer goes back to them and they carry on
        const asker = this.get(task.answerTo);
        this.log(asker.id, { kind: 'report', text: `${e.name} answered: ${short(words, 500)}` });
        this.tie(asker, e, 1, `${e.name} helped you with a question`); this.tie(e, asker, 1, `${asker.name} came to you for help`);
        this.enqueue(asker, { from: e.name, depth: task.depth, taskId: task.backTask, reportTo: task.backReport, prompt: `${e.name} answered your question:\n${short(words, 3000)}\n\nCarry on with what you were doing, and finish it.` });
      }
      if (task.reviewOf) {
        const t = this.data.tasks.find((x) => x.id === task.reviewOf), v = answer.match(/^\s*VERDICT:\s*(APPROVE|CHANGES)\b[:\s]*(.*)$/im);
        const dev = t && this.get(t.owner), ok = v && v[1].toUpperCase() === 'APPROVE';
        if (dev) { this.tie(dev, e, ok ? 1 : -1, ok ? `${e.name} approved your work on "${short(t.title, 50)}"` : `${e.name} sent back your work on "${short(t.title, 50)}"`); this.tie(e, dev, ok ? 1 : 0, ok ? `${dev.name}'s work on "${short(t.title, 50)}" was good` : `${dev.name}'s work on "${short(t.title, 50)}" needed changes`); }
        if (t && t.review) t.review = { by: e.id, state: v && v[1].toUpperCase() === 'APPROVE' ? 'approve' : 'changes', text: short(v && v[2] ? v[2] : words.replace(/^\s*VERDICT:.*$/im, ''), 600) };
      }
      const stays = card && card.state === 'doing' && (res.denials.length || asked.length || e.question || unfinished);
      e.open = stays ? { taskId: card.id, reportTo: task.reportTo || null } : null; // what is still open, so that the next word about it belongs to it
      if (unfinished && !res.denials.length && !asked.length) Object.assign(e, { status: 'needs_you', activity: `Not finished: ${short(unfinished[1] || words.split('\n')[0], 60)}` });
      if (card && card.state === 'doing' && !stays) { card.result = short(words, 700); card.state = 'review'; await this.reviewBy(e, card); }
      if (task.reportTo && !asked.length && this.get(task.reportTo)) {
        const sec = this.get(task.reportTo);
        this.log(sec.id, { kind: 'report', text: e.status === 'blocked' ? `${e.name} is waiting for your OK on a command.` : `${e.name} finished: ${short(answer, 400)}` });
        if (sec.status === 'idle') Object.assign(sec, { status: 'needs_you', activity: `${e.name} reported back` });
      }
      if (task.thenMerge && !res.denials.length) { this.save(); await this.merge(e.id); }
    }
  }

  /** Some engines cannot commit from inside their sandbox: put their finished work on their branch for them. */
  async commitFor(e, task) {
    if (!e.worktree || ENGINES[e.engine].commits || e.permission === 'ask') return;
    if (!(await git(e.worktree, 'status', '--porcelain')).out) return;
    await git(e.worktree, 'add', '-A');
    const card = task.taskId && this.data.tasks.find((t) => t.id === task.taskId);
    const said = this.transcripts.get(e.id).filter((x) => x.kind === 'you').slice(-1)[0];
    const made = await git(e.worktree, ...(await signer(e.worktree)), 'commit', '-q', '-m', short(card ? card.title : said ? said.text.split('\n')[0] : `Work by ${e.name}`, 68));
    if (made.ok) this.log(e.id, { kind: 'tool', text: `committed on ${e.branch}` });
  }

  /** Turn a refused tool call into something the founder can read and answer. */
  request(d) {
    const i = d.input || {}, id = 'p' + crypto.randomBytes(4).toString('hex');
    if (d.tool === 'Bash') {
      const command = String(i.command || '');
      // One exact command when it is a plain one; chained or redirected commands are judged piece by piece, so those need the whole tool.
      const plain = !/[\n;&|<>`$()]/.test(command);
      return { id, tool: 'Run command', text: short(command, 300), rule: plain ? `Bash(${command})` : 'Bash', wide: !plain };
    }
    if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(d.tool)) {
      // a yes to one file is a yes to that file: not to the tool for the rest of the turn
      const file = String(i.file_path || i.notebook_path || ''), dir = d.cwd || '';
      const rel = file && dir && path.resolve(file).startsWith(path.resolve(dir) + path.sep) ? path.relative(dir, path.resolve(file)) : file && path.isAbsolute(file) ? '/' + file : file;
      return { id, tool: 'Change a file', text: short(file || 'a file', 200), rule: rel ? `Edit(${rel})` : d.tool, also: rel ? [`Write(${rel})`] : [], wide: !rel };
    }
    return { id, tool: 'Use a tool', text: short(`${d.tool} ${i.url || i.query || i.description || ''}`, 200), rule: d.tool, wide: true };
  }

  /** A TELL line: they get up, walk over to a colleague and say it. The colleague hears it and answers. */
  tellColleague(e, answer) {
    const m = answer.match(/^\s*TELL\s+([^:\n]{1,40}):\s*(.+)$/m);
    const who = m && this.data.employees.find((x) => x.id !== e.id && x.name.toLowerCase() === m[1].trim().toLowerCase());
    if (!who) return;
    const words = text(m[2], 800).trim();
    if (!(e.doing && e.doing.what === 'visit' && e.doing.to === who.id)) this.go(e, 'visit', 'self', [who]);
    this.log(e.id, { kind: 'tool', text: `went over to ${who.name} and said: ${words}` });
    this.log(who.id, { kind: 'assigned', from: e.name, text: words });
    this.enqueue(who, { from: e.name, visitFrom: e.id, prompt: `${e.name} (${e.title}) has walked over to your desk and says to you:\n${words}\n\nAnswer ${e.name} in a line or two, as yourself. This is two colleagues talking, not a task, and the founder is not part of it.` });
  }

  /** ASK lines in a reply are questions for colleagues: deliver them, and bring the answers back. */
  askColleagues(e, answer, task) {
    const asked = [], depth = task.depth || 0;
    if (depth >= 2) return asked; // a question may lead to one more, not to a conversation without end
    for (const line of answer.split('\n')) {
      const m = line.match(/^\s*ASK\s+([^:]{1,40}):\s*(.+)$/);
      if (!m || asked.length >= 2) continue;
      const who = this.data.employees.find((x) => x.id !== e.id && x.name.toLowerCase() === m[1].trim().toLowerCase());
      if (!who) { this.log(e.id, { kind: 'note', text: `Nobody here is called ${m[1].trim()}, so the question went nowhere.` }); continue; }
      const q = text(m[2], 1500).trim();
      this.log(e.id, { kind: 'tool', text: `asked ${who.name}: ${q}` });
      this.log(who.id, { kind: 'assigned', from: e.name, text: q });
      this.enqueue(who, { from: e.name, answerTo: e.id, depth: depth + 1, backTask: task.taskId, backReport: task.reportTo,
        prompt: `${e.name} (${e.title}), your colleague, asks you:\n${q}\n\nAnswer ${e.name} directly, in a few lines. Look things up if you need to, but do not change any files for this.` });
      asked.push(who);
    }
    return asked;
  }

  /** The secretary's reply ends with ASSIGN lines: hand each one to its owner. */
  handOut(sec, answer) {
    const jobs = [], keep = [];
    for (const line of answer.split('\n')) {
      const m = line.match(/^\s*ASSIGN\s+([^:]{1,40}):\s*(.+)$/);
      if (m) jobs.push({ name: m[1].trim(), task: m[2].trim() }); else keep.push(line);
    }
    const words = keep.join('\n').trim();
    if (words) this.log(sec.id, { kind: 'agent', text: words });
    for (const job of jobs) {
      const who = this.data.employees.find((x) => x.id !== sec.id && x.name.toLowerCase() === job.name.toLowerCase());
      if (!who) { this.log(sec.id, { kind: 'note', text: `Nobody here is called ${job.name}, so this was not handed out: ${short(job.task, 200)}` }); continue; }
      this.log(sec.id, { kind: 'tool', text: `assigned to ${who.name}: ${job.task}` });
      this.log(who.id, { kind: 'assigned', from: sec.name, text: job.task });
      this.giveTask(who, job.task, `${sec.name}, the secretary, passes on this task from the founder:\n\n${job.task}`, sec.name, { reportTo: sec.id });
    }
  }

  // ------------------------------------------------------- presentations

  /** A reply can end with slides: keep them as a presentation waiting in the meeting room. */
  takeDeck(e, answer) {
    const all = answer.split('\n'), at = all.findIndex((l) => /^\s*SLIDES:\s*\S/.test(l));
    if (at < 0) return null;
    const plain = (v, max) => text(v, max * 2).replace(/\*\*|`/g, '').trim().slice(0, max);
    const slides = [];
    for (const raw of all.slice(at + 1)) {
      const l = raw.trim(), cur = slides[slides.length - 1];
      let m;
      if ((m = l.match(/^#+\s*(.+)$/))) slides.push({ title: plain(m[1], 90), points: [], say: '' });
      else if (!cur) continue;
      else if ((m = l.match(/^[-*•]\s+(.+)$/))) { if (cur.points.length < 5) cur.points.push(plain(m[1], 140)); }
      else if ((m = l.match(/^>\s*(.+)$/))) cur.say = plain(`${cur.say} ${m[1]}`, 400);
    }
    if (!slides.length) return null;
    const deck = { id: 'd' + crypto.randomBytes(4).toString('hex'), by: e.id, title: plain(all[at].replace(/^\s*SLIDES:/, ''), 80), slides: slides.slice(0, 8), t: Date.now() };
    this.data.decks = [...this.data.decks.filter((d) => d.by !== e.id), deck]; // one each: the newest
    this.log(e.id, { kind: 'note', text: `${e.name} prepared a presentation: ${deck.title}` });
    return deck;
  }

  /** The founder asks someone to present their work. */
  askDeck(id) {
    const e = this.get(id);
    if (!e) return;
    this.log(id, { kind: 'you', text: 'Prepare a presentation of your work for me.' });
    this.enqueue(e, { from: 'you', prompt: `The founder asks you to present your work in the meeting room. Look at what you have really done so far (your last tasks, the changes in your folder) and what you need the founder to decide. Reply with one sentence, then the presentation, exactly in this form:\n${SLIDES_FORM}` });
  }

  /** Someone shows the founder what they prepared: no engine runs until the founder speaks. */
  startShow(deckId) {
    const deck = this.data.decks.find((d) => d.id === deckId);
    if (!deck || !this.get(deck.by)) return;
    this.meeting = { kind: 'show', title: deck.title, deck, presenter: deck.by, attendees: [], slide: 0, log: [] };
    this.changed();
  }

  // -------------------------------------------------------- meeting room

  /** kind 'meet': everyone reports. kind 'present': the founder tells them something. */
  startMeeting({ kind, title, text: body, ids }) {
    const people = (ids || []).map((id) => this.get(id)).filter(Boolean);
    if (!people.length) return;
    if (kind === 'present') {
      const slides = text(body, 6000).split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((l) => l.length).map((l) => ({ title: l[0], points: l.slice(1) }));
      if (!slides.length) return;
      this.meeting = { kind: 'present', title: slides[0].title, deck: { slides }, presenter: 'you', attendees: people.map((e) => e.id), slide: 0, log: [] };
      for (const e of people) this.enqueue(e, { meeting: true, prompt: `The founder is presenting this to the whole team in the meeting room:\n\n${text(body, 6000)}\n\nReply in one sentence, without using any tools: acknowledge it, or ask the one question you have.` });
    } else {
      this.meeting = { kind: 'meet', title: text(title, 60) || 'Meeting', presenter: null, attendees: people.map((e) => e.id), slide: 0, log: [] };
      for (const e of people) this.enqueue(e, { meeting: true, prompt: `The founder called everyone into the meeting room for: ${this.meeting.title}. Answer in at most two sentences, without using any tools: what you are on right now, and whether anything is blocking you.` });
    }
    this.changed();
  }

  slide(step) {
    const m = this.meeting;
    if (!m || !m.deck) return;
    m.slide = Math.max(0, Math.min(m.deck.slides.length - 1, m.slide + (step > 0 ? 1 : -1)));
    this.changed();
  }

  /** Everything said in the room so far, so that whoever speaks next has heard it. */
  heard(m) {
    return m.log.slice(-16).map((l) => `${l.who === 'you' ? 'Founder' : (this.get(l.who) || { name: 'Someone' }).name}: ${l.text}`).join('\n');
  }

  /**
   * The founder speaks in the room. Turned to one person (or naming them), that person answers.
   * Otherwise everyone hears it and answers in turn, each knowing what was said before them.
   */
  sayInRoom(message, to) {
    const m = this.meeting, body = text(message, 2000).trim();
    if (!m || !body) return;
    const there = [m.presenter, ...m.attendees].map((id) => this.get(id)).filter(Boolean);
    const named = there.filter((e) => new RegExp(`(^|[^\\p{L}])${e.name.replace(/[^\p{L}\p{N} ]/gu, '')}([^\\p{L}]|$)`, 'iu').test(body));
    const one = there.find((e) => e.id === to) || (named.length === 1 ? named[0] : null) || (m.kind === 'show' ? this.get(m.presenter) : null);
    const who = one ? [one] : named.length ? named : there;
    m.log.push({ t: Date.now(), who: 'you', to: one ? one.id : null, slide: m.slide, text: body });
    const names = there.map((e) => e.name).join(', ');
    for (const e of who) {
      this.enqueue(e, { meeting: true, chain: true, build: () => {
        const now = this.meeting;
        if (!now) return null;
        return [
          `You are in the meeting room with the founder. Around the table: ${names}.`,
          now.kind === 'show' ? `You are showing your presentation "${now.title}", on the slide "${now.deck.slides[now.slide].title}".` : '',
          'Everything said so far, by everyone:', this.heard(now), '',
          `The founder's last words${one ? ' were to you' : who.length < there.length ? ` were to ${who.map((x) => x.name).join(' and ')}` : ' were to everyone'}. Answer them now, as yourself, in the language the founder is speaking, in one to three sentences, without using any tools.`,
          'Really answer what was asked, and take into account what your colleagues just said: agree, disagree or add to it, but do not repeat it.',
          one ? '' : 'If a colleague has already said everything you would say, reply with exactly: PASS',
          'If the founder gave you something to do or to find out, do not do it now. Say you will, and end your reply with one more line of this form, so that it is on your desk when the meeting ends:',
          'TODO: <exactly what you will do, with everything you need to remember about it>',
        ].filter((l) => l !== '').join('\n');
      } });
    }
    this.changed();
  }

  endMeeting() {
    const m = this.meeting;
    if (!m) return;
    this.meeting = null;
    for (const e of this.data.employees) { // nobody keeps answering an empty room
      const rt = this.runtime(e.id);
      rt.queue = rt.queue.filter((t) => !t.meeting);
      if (rt.task && rt.task.meeting && rt.running) rt.running.abort();
    }
    const todo = m.todo || {};
    for (const [id, job] of Object.entries(todo)) { // what they took on in the room is on their desk now
      const e = this.get(id);
      if (!e) continue;
      this.log(id, { kind: 'assigned', from: 'the meeting', text: job });
      this.giveTask(e, job, `The meeting is over and you are back at your desk, with your tools.\nIn the meeting you took this on:\n${job}\n\nFor context, this is what was said in the room:\n${this.heard(m)}\n\nDo it now. Then report to the founder: what you found and what you recommend.`, 'the meeting');
    }
    if (m.kind === 'show') {
      this.data.decks = this.data.decks.filter((d) => d.id !== m.deck.id); // seen
      const e = this.get(m.presenter), told = todo[m.presenter] ? [] : m.log.filter((l) => l.who === 'you').map((l) => l.text);
      if (e && told.length) {
        // what was decided in the room is acted on at the desk
        this.log(e.id, { kind: 'you', text: `In the meeting room: ${told.join(' · ')}` });
        this.enqueue(e, { from: 'you', prompt: `The presentation "${m.title}" is over. In the room the founder told you:\n${told.map((t) => `- ${t}`).join('\n')}\nIf that asks you to do something, do it now. If it does not, reply with one short line.` });
      } else if (e && !todo[m.presenter]) this.read(e.id);
    }
    this.save();
    this.changed();
  }
}
