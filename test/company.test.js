// The server, end to end, with engines that are scripted instead of real:
// no subscription is touched. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Company } from '../src/company.js';
import { ENGINES } from '../src/engines.js';
import { runLocal } from '../src/local.js';
import { start } from '../src/server.js';
import { capture, runLines } from '../src/proc.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out waiting'); await wait(15); } };
const nameIn = (o) => o.system.match(/You are (\w+)/)[1];

/** A company in a temporary folder whose engines answer from `script(name, prompt, o)`. */
async function company(script, staff) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cubicle-test-'));
  const seen = [];
  const fake = async (o) => { await wait(5); seen.push({ who: nameIn(o), prompt: o.prompt, system: o.system, allowed: o.allowed }); const r = await script(nameIn(o), o.prompt, o); if (r instanceof Error) throw r; const out = { sessionId: 's1', text: '', denials: [], ...(typeof r === 'string' ? { text: r } : r) }; if (out.text) o.onEvent({ type: 'text', text: out.text }); return out; };
  for (const id of Object.keys(ENGINES)) ENGINES[id].run = fake;
  const c = new Company(dir);
  c.detected = [{ id: 'claude', name: 'Claude Code', found: true }, { id: 'codex', name: 'Codex', found: true }];
  await c.create({ name: 'Test Co', logo: {}, engines: {}, project: null, staff: staff || [
    { seat: 0, name: 'Sofia', role: 'secretary', engine: 'claude' }, { seat: 1, name: 'Ada', role: 'backend', engine: 'claude' },
    { seat: 2, name: 'Linus', role: 'frontend', engine: 'codex' }, { seat: 3, name: 'Grace', role: 'qa', engine: 'claude' }] });
  const by = (name) => c.data.employees.find((e) => e.name === name);
  const quiet = () => until(() => !c.settling && c.data.employees.every((e) => !c.runtime(e.id).running && !c.runtime(e.id).queue.length));
  return { c, dir, seen, by, quiet, said: (name) => c.transcripts.get(by(name).id).map((t) => `${t.kind}:${t.text}`) };
}

test('a message gets an answer, and everyone has a branch of their own', async () => {
  const { c, by, quiet, said } = await company((who) => `${who} here.`);
  c.send(by('Ada').id, 'hello');
  await quiet();
  assert.equal(by('Ada').status, 'needs_you');
  assert.ok(said('Ada').includes('agent:Ada here.'));
  assert.equal(by('Ada').branch, 'cubicle/ada');
  assert.equal(by('Sofia').branch, null);
  assert.equal(c.state().usage.today.claude, 1);
});

test('a company is founded once', async () => {
  const { c } = await company(() => 'ok');
  await assert.rejects(() => c.create({ name: 'Another' }), /already founded/);
});

test('a refused command waits for the founder, and carries on when allowed', async () => {
  let turn = 0;
  const { c, by, quiet, seen } = await company(() => (turn++ ? 'done after your OK' : { text: 'I need to run it', denials: [{ tool: 'Bash', input: { command: 'npm run migrate' } }] }));
  c.send(by('Ada').id, 'migrate');
  await quiet();
  const ada = by('Ada');
  assert.equal(ada.status, 'blocked');
  assert.equal(ada.pending[0].rule, 'Bash(npm run migrate)');
  c.decide(ada.id, ada.pending[0].id, 'once');
  await quiet();
  assert.equal(ada.status, 'needs_you');
  assert.match(seen[seen.length - 1].prompt, /Allowed: npm run migrate/);
});

test('stop leaves the person free at once', async () => {
  const { c, by } = await company((who, p, o) => new Promise((res, rej) => { const no = () => rej(new Error('stopped')); if (o.signal.aborted) no(); else o.signal.addEventListener('abort', no); }));
  c.send(by('Ada').id, 'a long job');
  await until(() => by('Ada').status === 'working');
  c.stop(by('Ada').id);
  await until(() => by('Ada').status === 'idle');
});

test('work on a branch can be read, checked and merged; a conflict touches nothing', async () => {
  const { c, by, quiet } = await company(() => 'ok');
  const ada = by('Ada'), linus = by('Linus'), project = c.data.company.project;
  fs.writeFileSync(path.join(ada.worktree, 'README.md'), '# Test Co\nAda was here\n');
  fs.writeFileSync(path.join(ada.worktree, 'new.txt'), 'one\ntwo\n');
  fs.writeFileSync(path.join(linus.worktree, 'README.md'), '# Test Co\nLinus was here\n');
  await c.refreshChanges(ada);
  assert.deepEqual(ada.changes.map((x) => x.path).sort(), ['README.md', 'new.txt']);
  assert.match((await c.diff(ada.id, 'README.md')).text, /\+Ada was here/);
  assert.match((await c.diff(ada.id, 'new.txt')).text, /\+one\n\+two/);
  assert.equal((await c.diff(ada.id, '../../etc/passwd')).text, '');
  await c.merge(ada.id);
  assert.equal(ada.merge.state, 'done');
  assert.match(fs.readFileSync(path.join(project, 'README.md'), 'utf8'), /Ada was here/);
  await c.merge(linus.id);
  assert.equal(linus.merge.state, 'conflict');
  assert.equal((await capture('git', ['-C', project, 'status', '--porcelain'])).out, '');
  await quiet();
});

test('the project\'s own tests run on a branch before it is merged', async () => {
  const { c, by } = await company(() => 'ok');
  const ada = by('Ada');
  assert.deepEqual(c.state().checks, []); // an empty project offers none, and none is invented
  fs.writeFileSync(path.join(ada.worktree, 'Makefile'), 'test:\n\t@echo all good\n');
  c.checks = [{ label: 'make test', cmd: ['make', 'test'] }];
  await c.check(ada.id);
  assert.equal(ada.check.state, 'pass');
  assert.match(ada.check.tail, /all good/);
  fs.writeFileSync(path.join(ada.worktree, 'Makefile'), 'test:\n\t@echo broken; exit 1\n');
  await c.check(ada.id);
  assert.equal(ada.check.state, 'fail');
});

test('the board: a task is done, reviewed by the tester, sent back, approved', async () => {
  let reviews = 0;
  const { c, by, quiet, seen } = await company((who, prompt) => {
    if (/Review a colleague/.test(prompt)) return reviews++ ? 'Fine now.\nVERDICT: APPROVE' : 'The file is empty.\nVERDICT: CHANGES: write the content';
    return `${who} did it.`;
  });
  const id = c.addTask({ title: 'Write the readme', owner: by('Ada').id });
  await quiet();
  const t = c.data.tasks.find((x) => x.id === id);
  assert.equal(t.state, 'review');
  assert.equal(t.result, 'Ada did it.');
  assert.deepEqual({ by: t.review.by, state: t.review.state }, { by: by('Grace').id, state: 'changes' });
  assert.match(t.review.text, /write the content/);
  c.moveTask({ id, action: 'back' });
  await quiet();
  assert.match(seen.find((s) => /sent it back/.test(s.prompt)).prompt, /write the content/);
  assert.equal(t.review.state, 'approve');
  c.moveTask({ id, action: 'approve' });
  assert.equal(t.state, 'done');
});

test('on their own: a free person takes the next thing on the board', async () => {
  const { c, by, quiet } = await company((who) => `${who} did it.`);
  c.data.settings.review = false;
  const a = c.addTask({ title: 'First thing' }), b = c.addTask({ title: 'Second thing' });
  assert.equal(c.data.tasks[0].state, 'todo');
  c.setSettings({ autopilot: true });
  await quiet();
  const owners = [a, b].map((id) => c.data.tasks.find((t) => t.id === id).owner);
  assert.deepEqual(owners.sort(), [by('Ada').id, by('Linus').id].sort()); // never the secretary or the tester
  assert.ok(c.data.tasks.every((t) => t.state === 'review'));
});

test('the secretary hands work out, it shows on the board, and the report comes back', async () => {
  const { c, by, quiet, said } = await company((who) => (who === 'Sofia' ? 'I split it.\nASSIGN Ada: build the API\nASSIGN Nobody: something' : `${who} built it.`));
  c.data.settings.review = false;
  c.send(by('Sofia').id, 'we need an API');
  await quiet();
  assert.ok(said('Sofia').includes('agent:I split it.'));
  assert.ok(said('Sofia').some((l) => /report:Ada finished: Ada built it/.test(l)));
  assert.ok(said('Sofia').some((l) => /Nobody here is called Nobody/.test(l)));
  assert.equal(c.data.tasks[0].title, 'build the API');
  assert.equal(c.data.tasks[0].state, 'review');
});

test('colleagues ask each other, and the answer comes back to the one who asked', async () => {
  const { c, by, quiet, seen, said } = await company((who, prompt) => {
    if (who === 'Ada' && /answered your question/.test(prompt)) return 'Thanks, done with port 8080.';
    if (who === 'Ada') return 'I need one thing.\nASK Linus: which port does the page call?';
    return 'Port 8080.';
  });
  c.send(by('Ada').id, 'wire the API');
  await quiet();
  assert.ok(said('Ada').includes('agent:I need one thing.')); // the ASK line itself is not shown
  assert.ok(said('Ada').some((l) => l === 'tool:asked Linus: which port does the page call?'));
  assert.match(seen.find((s) => s.who === 'Linus').prompt, /your colleague, asks you:\nwhich port/);
  assert.ok(said('Ada').includes('agent:Thanks, done with port 8080.'));
  assert.equal(by('Linus').status, 'idle'); // answering a colleague is not something the founder has to read
  assert.equal(by('Ada').status, 'needs_you');
});

test('the handbook: written by the founder and by the team, and told to everyone', async () => {
  const { c, by, quiet, seen } = await company((who, prompt) => (/first page of the company handbook/.test(prompt) ? 'HANDBOOK\nA tool that counts things.\nRun it with make.' : 'Done.\nNOTE: we deploy on Fridays'));
  c.askHandbook(by('Ada').id);
  await quiet();
  assert.match(c.handbook, /## The project\nA tool that counts things/);
  c.send(by('Linus').id, 'when do we deploy?');
  await quiet();
  assert.match(c.handbook, /- we deploy on Fridays \(Linus, \d{4}-\d\d-\d\d\)/);
  assert.match(c.handbook, /A tool that counts things/);
  c.send(by('Grace').id, 'hello');
  await quiet();
  assert.match(seen[seen.length - 1].system, /we deploy on Fridays/);
  assert.equal(fs.readFileSync(c.bookFile, 'utf8'), c.handbook);
});

test('when the subscription says enough, it is said plainly and nobody on it starts', async () => {
  let n = 0;
  const { c, by, quiet, said } = await company(() => (n++ ? 'ok' : new Error('Claude usage limit reached. Try again later.')));
  c.send(by('Ada').id, 'hello');
  await quiet();
  assert.equal(by('Ada').activity, 'The subscription reached its limit');
  assert.equal(c.state().notices[0].engine, 'claude');
  c.send(by('Grace').id, 'hello'); // also on Claude Code: waits
  await wait(60);
  assert.equal(c.runtime(by('Grace').id).queue.length, 1);
  c.send(by('Linus').id, 'hello'); // on Codex: goes ahead
  await until(() => by('Linus').status === 'needs_you');
  c.notices = {}; c.pump();
  await quiet();
  assert.equal(by('Grace').status, 'needs_you');
  assert.ok(said('Ada').some((l) => /reached its limit/.test(l)));
});

test('a meeting: everyone hears everything, answers in turn, and does what they took on', async () => {
  const { c, by, quiet, seen } = await company((who, prompt) => {
    if (/back at your desk/.test(prompt)) return `${who} checked the build.`;
    if (/meeting room with the founder/.test(prompt)) return who === 'Sofia' ? 'PASS' : `${who}: on it.\nTODO: ${who} checks the build`;
    return `${who} reports.`;
  });
  c.data.settings.review = false;
  const ids = ['Sofia', 'Ada', 'Linus'].map((n) => by(n).id);
  c.startMeeting({ kind: 'meet', title: 'Standup', ids });
  await quiet();
  c.sayInRoom('everybody check the build please');
  await quiet();
  const log = c.meeting.log.map((l) => (l.who === 'you' ? 'you' : c.get(l.who).name));
  assert.deepEqual(log, ['Sofia', 'Ada', 'Linus', 'you', 'Ada', 'Linus']); // Sofia had nothing to add
  assert.match(seen.find((s) => s.who === 'Linus' && /Around the table/.test(s.prompt)).prompt, /Ada: Ada: on it\./); // Linus heard Ada
  c.sayInRoom('Linus, are you sure?');
  await quiet();
  assert.equal(c.meeting.log[c.meeting.log.length - 2].to, by('Linus').id);
  c.endMeeting();
  await quiet();
  assert.deepEqual(c.data.tasks.map((t) => t.state), ['review', 'review']);
  assert.match(c.data.tasks[0].result, /checked the build/);
});

test('a presentation at the end of a reply waits in the meeting room', async () => {
  const { c, by, quiet, said } = await company(() => 'Here it is.\n\nSLIDES: What I did\n# The change\n- one file\n> I changed one file.\n# Next\n- your call\n> Tell me.');
  c.send(by('Ada').id, 'show me');
  await quiet();
  const deck = c.state().decks[0];
  assert.equal(deck.title, 'What I did');
  assert.deepEqual(deck.slides.map((s) => s.title), ['The change', 'Next']);
  assert.ok(said('Ada').includes('agent:Here it is.'));
  c.startShow(deck.id);
  assert.equal(c.meeting.presenter, by('Ada').id);
  c.endMeeting();
  assert.equal(c.state().decks.length, 0);
});

test('a local model works with tools, inside its folder, under the same permissions', async () => {
  const calls = [];
  const replies = [
    { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'notes.txt', content: 'hello' }) } }, { id: 'c2', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: '../../outside.txt' }) } }] },
    { tool_calls: [{ id: 'c3', type: 'function', function: { name: 'run', arguments: JSON.stringify({ command: 'rm -rf build' }) } }] },
    { content: 'never reached' },
  ];
  const server = http.createServer((req, res) => { let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => { calls.push(JSON.parse(body)); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', ...replies[calls.length - 1] } }] })); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cubicle-local-')), cwd = path.join(home, 'work');
  fs.mkdirSync(cwd);
  const events = [];
  const out = await runLocal({ base: `http://127.0.0.1:${server.address().port}`, home, cwd, model: 'm', prompt: 'do it', system: 'You are Ada', permission: 'edits', allowed: ['Bash(git status:*)'], onEvent: (e) => events.push(e) });
  server.closeAllConnections(); server.close();
  assert.equal(fs.readFileSync(path.join(cwd, 'notes.txt'), 'utf8'), 'hello'); // edits are allowed
  assert.equal(calls[1].messages.find((m) => m.tool_call_id === 'c2').content, 'That is outside your folder.');
  assert.deepEqual(out.denials, [{ tool: 'Bash', input: { command: 'rm -rf build' } }]); // a command is the founder's call
  assert.equal(calls.length, 2); // and it stopped there
  assert.ok(events.some((e) => e.type === 'tool' && e.text === 'wrote notes.txt'));
  assert.ok(fs.existsSync(path.join(home, 'local', out.sessionId + '.json'))); // the conversation is kept
});

test('stopping a program that will not quit', async () => {
  const ctl = new AbortController(), t0 = Date.now();
  setTimeout(() => ctl.abort(), 150);
  await assert.rejects(() => runLines('bash', ['-c', 'trap "" TERM; sleep 30'], { cwd: os.tmpdir(), stdin: '', signal: ctl.signal, onLine() {} }), /stopped/);
  assert.ok(Date.now() - t0 < 1000);
});

test('the server only talks to its own page', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cubicle-srv-'));
  const { server, port } = await start({ port: 0, data });
  const ask = (pathname, opts = {}) => new Promise((resolve) => { const req = http.request({ host: '127.0.0.1', port, path: pathname, method: opts.method || 'GET', headers: { Host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ code: res.statusCode, body: b, to: res.headers.location })); }); req.end(opts.body); });
  assert.equal((await ask('/')).to, '/web/home.html');
  assert.equal((await ask('/web/style.css')).code, 200);
  assert.equal((await ask('/package.json')).code, 404);
  assert.equal((await ask('/site/index.html')).code, 404); // the landing page is not part of the app
  assert.equal((await ask('/web/../src/server.js')).code, 404);
  assert.equal((await ask('/api/state', { headers: { Host: 'evil.example' } })).code, 403);
  assert.equal((await ask('/api/hire', { method: 'POST', body: '{}', headers: { 'Content-Type': 'text/plain' } })).code, 403);
  assert.equal((await ask('/api/hire', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' } })).code, 403);
  assert.equal(JSON.parse((await ask('/api/state')).body).company, null);
  server.closeAllConnections(); server.close();
});

test('everyone has a day of their own: they know where they are, and so does the founder', async () => {
  const { c, by, quiet, seen } = await company((who, prompt) => (/laghetto/.test(prompt) ? 'Volentieri.\nDO: pond' : `${who} here.`));
  const ada = by('Ada'), linus = by('Linus'), t0 = Date.now();
  c.tick(t0); // the day starts: everyone at their desk
  assert.equal(c.state().employees.find((e) => e.id === ada.id).where, 'at the desk');
  c.tick(t0 + 20 * 60000); // twenty quiet minutes later, people have gone out, and not the secretary
  assert.ok(ada.doing && linus.doing);
  assert.equal(by('Sofia').doing, undefined);
  assert.match(ada.day[0].text, /^went /);
  c.tick(t0 + 40 * 60000); // and come back
  assert.equal(ada.doing, null);
  assert.match(ada.day[1].text, /came back to the desk/);
  c.send(ada.id, 'andiamo al laghetto?');
  await quiet();
  assert.equal(ada.doing.what, 'pond');
  assert.equal(ada.doing.by, 'you');
  assert.match(c.state().employees.find((e) => e.id === ada.id).where, /^by the pond with you, since \d\d:\d\d$/);
  c.send(ada.id, 'dove sei?');
  await quiet();
  const last = seen[seen.length - 1].prompt, told = seen[seen.length - 1].system;
  assert.match(told, /right now you are by the pond with the founder/i); // she is told her own day, as background
  assert.match(told, /went to the pond with the founder/);
  assert.doesNotMatch(last, /right now you are/i); // and not as part of what the founder said
  assert.match(last, /The founder is with you, by the pond, and says to you:\ndove sei\?/);
  c.addTask({ title: 'Fix the build', owner: ada.id }); // real work brings her back in
  await quiet();
  assert.equal(ada.doing, null);
  assert.ok(ada.day.some((d) => d.text === 'worked on: Fix the build'));
});

test('what they remember and how they get on outlast any one conversation', async () => {
  const { c, by, quiet, seen } = await company((who, prompt) => {
    if (/cane/.test(prompt)) return 'Che bel nome.\nREMEMBER: the founder has a dog called Lupo\nFEEL Linus: quick, but he never writes tests';
    if (/Review a colleague/.test(prompt)) return 'Not yet.\nVERDICT: CHANGES: add a test';
    return `${who} here.`;
  });
  const ada = by('Ada'), linus = by('Linus'), grace = by('Grace');
  c.send(ada.id, 'ho un cane che si chiama Lupo');
  await quiet();
  assert.deepEqual(ada.memory.map((m) => m.text), ['the founder has a dog called Lupo']);
  assert.equal(ada.ties[linus.id].note, 'quick, but he never writes tests');
  c.afresh(ada.id); // the conversation is put away: the memory is not
  c.send(ada.id, 'hello');
  await quiet();
  const told = seen[seen.length - 1].system;
  assert.match(told, /What you remember[^\n]*\n- the founder has a dog called Lupo/);
  assert.match(told, /Linus \(Developer\): [^\n]*what you think: quick, but he never writes tests/);
  assert.match(told, /You live here/);
  c.addTask({ title: 'Wire the API', owner: ada.id }); // the tester sends it back: that leaves a mark
  await quiet();
  assert.ok(ada.ties[grace.id].score <= 0);
  assert.match(ada.ties[grace.id].last, /Grace sent back your work/);
  c.forget(ada.id, 0);
  assert.equal(ada.memory.length, 0);
});

test('told about a colleague, they walk over and talk; the colleague answers', async () => {
  const { c, by, quiet, seen, said } = await company((who, prompt) => {
    if (/walked over to your desk/.test(prompt) && who === 'Linus') return 'Piacere, Ada. Benvenuta.';
    if (who === 'Ada') return 'Vado a salutarlo.\nDO: visit Linus\nTELL Linus: Ciao Linus, piacere, sono Ada.';
    return `${who} here.`;
  });
  const ada = by('Ada'), linus = by('Linus');
  c.send(ada.id, 'è arrivato Linus, conoscilo');
  await quiet();
  assert.match(seen.find((s) => s.who === 'Ada').prompt, /The founder mentions Linus[^)]*DO: visit Linus/);
  assert.deepEqual({ what: ada.doing.what, to: ada.doing.to }, { what: 'visit', to: linus.id });
  assert.match(c.state().employees.find((e) => e.id === ada.id).where, /^at Linus's desk, since/);
  assert.match(seen.find((s) => s.who === 'Linus').prompt, /Ada \(Developer\) has walked over to your desk and says to you:\nCiao Linus, piacere, sono Ada\./);
  assert.ok(said('Ada').includes('agent:Vado a salutarlo.'));
  assert.ok(said('Ada').includes('report:Linus said: Piacere, Ada. Benvenuta.'));
  assert.ok(ada.ties[linus.id].score >= 1 && linus.ties[ada.id].score >= 1);
  assert.equal(linus.status, 'idle'); // two colleagues talking is not something the founder has to read
  c.tick(Date.now() + 2 * 60000); // and after a moment she is back at her own desk
  assert.equal(ada.doing, null);
});

test('GitHub projects become companies, one company per project', async () => {
  const { Hub } = await import('../src/hub.js');
  const { githubStatus, githubRepos, githubIdOf } = await import('../src/github.js');
  // a stand-in for the gh program: it knows two projects and "downloads" them as fresh git folders
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'cubicle-gh-'));
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/bash
if [ "$1 $2" = "api user" ]; then echo octo; exit 0; fi
if [ "$1 $2" = "repo list" ]; then echo '[{"nameWithOwner":"octo/alpha","name":"alpha","description":"First","isPrivate":true,"isFork":false,"isArchived":false,"updatedAt":"2026-11-30T10:00:00Z","url":"https://github.com/octo/alpha"},{"nameWithOwner":"octo/beta","name":"beta","description":null,"isPrivate":false,"isFork":false,"isArchived":false,"updatedAt":"2026-12-01T10:00:00Z","url":"https://github.com/octo/beta"},{"nameWithOwner":"octo/old","name":"old","description":null,"isPrivate":false,"isFork":false,"isArchived":true,"updatedAt":"2020-01-01T10:00:00Z","url":"https://github.com/octo/old"}]'; exit 0; fi
if [ "$1 $2" = "repo clone" ]; then mkdir -p "$4" && cd "$4" && git init -q -b main && echo "# $3" > README.md && git add -A && git -c user.name=t -c user.email=t@t commit -q -m Start && git remote add origin "https://github.com/$3.git"; exit 0; fi
exit 1
`, { mode: 0o755 });
  const oldPath = process.env.PATH;
  process.env.PATH = bin + path.delimiter + oldPath;
  try {
    assert.deepEqual(await githubStatus(), { ready: true, user: 'octo' });
    assert.deepEqual((await githubRepos(true)).map((r) => r.id), ['octo/beta', 'octo/alpha']); // newest first, archived left out
    assert.equal(githubIdOf('git@github.com:octo/alpha.git'), 'octo/alpha');
    assert.equal(githubIdOf('https://gitlab.com/octo/alpha.git'), null);

    for (const id of Object.keys(ENGINES)) ENGINES[id].run = async () => ({ sessionId: 's', text: 'ok', denials: [] });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cubicle-hub-'));
    const hub = new Hub(dir);
    hub.setDetected([{ id: 'claude', name: 'Claude Code', found: true }]);
    assert.deepEqual(hub.list(), []);
    await hub.current.create({ name: 'Alpha Co', logo: {}, engines: {}, project: { github: 'octo/alpha' }, staff: [{ seat: 1, name: 'Ada', role: 'backend' }] });
    const alpha = hub.current;
    assert.equal(alpha.data.company.github, 'octo/alpha');
    assert.ok(fs.existsSync(path.join(alpha.data.company.project, 'README.md'))); // downloaded
    assert.equal(alpha.data.employees[0].branch, 'cubicle/ada'); // and worked on in branches, like any project

    const second = hub.fresh(); // another company
    assert.notEqual(second, 'main');
    await assert.rejects(() => hub.current.create({ name: 'Copy', logo: {}, engines: {}, project: { github: 'octo/alpha' } }), /Alpha Co is already the company of that project/);
    await assert.rejects(() => hub.current.create({ name: 'Copy', logo: {}, engines: {}, project: alpha.data.company.project }), /already the company/); // the same folder, picked by hand
    await hub.current.create({ name: 'Beta Co', logo: {}, engines: {}, project: { github: 'octo/beta' }, staff: [] });
    assert.deepEqual(hub.list().map((c) => `${c.name}:${c.github}:${c.open}`), ['Alpha Co:octo/alpha:false', 'Beta Co:octo/beta:true']);

    hub.show('main');
    assert.equal(hub.current.data.company.name, 'Alpha Co');
    hub.fresh(); hub.back(); // started another one, thought better of it: nothing is left behind
    assert.equal(hub.list().length, 2);
    assert.equal(hub.companies.size, 2);

    const again = new Hub(dir); // and all of it is still there after a restart
    assert.deepEqual(again.list().map((c) => c.name), ['Alpha Co', 'Beta Co']);
    assert.equal(again.current.data.company.name, 'Alpha Co');
  } finally { process.env.PATH = oldPath; }
});

test('when everyone allowed to work at once is busy, the founder still gets through, and whoever waits says so', async () => {
  const gates = [];
  const { c, by, quiet } = await company((who, prompt) => new Promise((res) => gates.push(() => res(`${who} done`))));
  c.data.settings.review = false;
  for (const n of ['Ada', 'Linus', 'Grace']) c.addTask({ title: `Job for ${n}`, owner: by(n).id }); // three at once: that is the limit for work
  await until(() => gates.length === 3);
  const extra = c.hire ? await c.hire({ seat: 5, name: 'Tomas', role: 'fullstack', engine: 'claude' }) : null;
  c.addTask({ title: 'One more job', owner: extra }); // a fourth job has to wait, and shows it
  await wait(30);
  assert.equal(c.get(extra).activity, 'Waiting for their turn: the others are still working');
  assert.equal(gates.length, 3);
  c.send(by('Sofia').id, 'are you there?'); // the founder's own words do not wait behind the work
  await until(() => gates.length === 4);
  assert.equal(by('Sofia').activity, 'Thinking');
  for (let i = 0; i < 6 && (gates.length || c.settling || c.data.employees.some((e) => c.runtime(e.id).running)); i++) { while (gates.length) gates.shift()(); await wait(40); }
  while (gates.length) gates.shift()();
  await quiet();
  assert.equal(by('Sofia').status, 'needs_you');
  assert.equal(c.data.tasks.find((t) => t.title === 'One more job').state, 'review');
});

test('one file, one person: work is planned by its files, waits its turn, and nothing is changed out of turn', async () => {
  const file = (prompt) => (/(Now do the task|The task|company board):\s*Write the release notes/.test(prompt) ? 'notes.md' : 'server.js'); // by the task itself, not by what the background mentions
  const { c, by, quiet, seen, said } = await company((who, prompt, o) => {
    if (/first plan it/.test(prompt)) return /same thing again/.test(prompt) ? 'FILES: server.js\nAPPROACH: as Ada\nDUPLICATE: Ada' : `FILES: ./${file(prompt)}\nAPPROACH: edit it`;
    const at = path.join(o.cwd, file(prompt)); // doing the work: they really write the file, on top of what is there
    fs.writeFileSync(at, (fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : '') + `${who} was here\n`);
    return `${who} did it.`;
  });
  c.data.settings.review = false;
  const ada = by('Ada'), linus = by('Linus'), grace = by('Grace'), card = (title) => c.data.tasks.find((t) => t.title === title);
  const has = (e, f) => fs.existsSync(path.join(e.worktree, f)) && fs.readFileSync(path.join(e.worktree, f), 'utf8');

  c.addTask({ title: 'Make the server start', owner: ada.id }); // nobody else is on anything: no plan is asked for
  await quiet();
  assert.equal(seen.filter((x) => /first plan it/.test(x.prompt)).length, 0);
  assert.equal(c.ownerOf('server.js').id, ada.id);

  c.addTask({ title: 'Make the server log', owner: linus.id }); // needs the file Ada has in hand: it waits, and nothing is touched
  await quiet();
  assert.equal(card('Make the server log').state, 'waiting');
  assert.deepEqual(card('Make the server log').waitsFor.map((w) => [w.name, w.files]), [['Ada', ['server.js']]]);
  assert.equal(has(linus, 'server.js'), false);
  assert.match(seen.find((x) => x.who === 'Linus').system + seen.find((x) => x.who === 'Linus').prompt, /Ada: "Make the server start"[^\n]*Files in their hands: server\.js/);

  c.addTask({ title: 'Write the release notes', owner: linus.id }); // another file: it goes ahead at once, next to the waiting one
  await quiet();
  assert.equal(card('Write the release notes').state, 'review');
  assert.deepEqual(card('Write the release notes').files, ['notes.md']);

  c.addTask({ title: 'Make the server start, the same thing again', owner: grace.id }); // the same work twice is seen for what it is, and not done
  await quiet();
  assert.deepEqual([card('Make the server start, the same thing again').state, card('Make the server start, the same thing again').duplicate], ['review', 'Ada']);
  assert.equal(has(grace, 'server.js'), false);

  c.send(linus.id, 'quickly patch the server too'); // told to, he changes Ada's file anyway: the change is taken out and kept
  await quiet();
  assert.equal(has(linus, 'server.js'), false);
  assert.deepEqual(linus.changes.map((x) => x.path), ['notes.md']);
  const note = said('Linus').find((l) => /Put aside, not lost/.test(l));
  assert.match(fs.readFileSync(note.match(/saved in (\S+\.patch)/)[1], 'utf8'), /\+Linus was here/);
  assert.deepEqual(linus.overlaps, []); // so no two branches ever hold the same file

  await c.merge(ada.id); // Ada's work goes in: the waiting task starts by itself, on top of it
  await wait(50); await quiet();
  assert.equal(card('Make the server log').state, 'review');
  assert.equal(has(linus, 'server.js'), 'Ada was here\nLinus was here\n');
  assert.equal(c.ownerOf('server.js').id, linus.id);
});

// ---- found by the company's own staff while working on Cubicle, and fixed here

test('a developer whose copy of the project is missing waits; nothing is done in the project itself', async () => {
  const { c, by, quiet, seen, said } = await company((who, prompt, o) => { fs.writeFileSync(path.join(o.cwd, 'made.txt'), who); return `${who} did it.`; });
  const ada = by('Ada'), project = c.data.company.project, away = ada.worktree + '.away';
  fs.renameSync(ada.worktree, away); // the folder is gone
  c.send(ada.id, 'make the file');
  await wait(80);
  assert.equal(seen.length, 0); // no engine was started anywhere
  assert.equal(fs.existsSync(path.join(project, 'made.txt')), false);
  assert.deepEqual([ada.status, ada.activity], ['error', 'Their copy of the project is missing']);
  assert.ok(said('Ada').some((l) => /own copy of the project is missing/.test(l)));
  await c.check(ada.id); // the checks do not fall back on the project either
  assert.equal(seen.length, 0);
  fs.renameSync(away, ada.worktree); // back in place: the same turn goes on by itself
  c.tick();
  await quiet();
  assert.equal(fs.readFileSync(path.join(ada.worktree, 'made.txt'), 'utf8'), 'Ada');
  assert.equal(fs.existsSync(path.join(project, 'made.txt')), false);
  assert.equal(ada.status, 'needs_you');
});

test('a task is finished when they say so, and goes on through a question, a permission and a restart', async () => {
  let step = 0;
  const answers = ['Half of it.\nTASK: NOT DONE: the tests are missing', { text: 'I need to write it', denials: [{ tool: 'Edit', input: { file_path: 'FOLDER/tests.js' } }] }, 'All done now.'];
  const { c, dir, by, quiet, seen } = await company((who, prompt, o) => { const a = answers[Math.min(step++, 2)]; return typeof a === 'string' ? a : { ...a, denials: a.denials.map((d) => ({ ...d, input: { file_path: d.input.file_path.replace('FOLDER', o.cwd) } })) }; });
  c.data.settings.review = false;
  const ada = by('Ada'), id = c.addTask({ title: 'Cover the parser', owner: ada.id }), card = () => c.data.tasks.find((t) => t.id === id);
  await quiet();
  assert.equal(card().state, 'doing'); // said not done: the card does not go to review
  assert.match(ada.activity, /^Not finished: the tests are missing/);
  c.send(ada.id, 'then write them'); // the founder's answer belongs to that task
  await quiet();
  assert.equal(ada.status, 'blocked');
  assert.deepEqual([ada.pending[0].rule, ada.pending[0].also, ada.pending[0].wide], ['Edit(tests.js)', ['Write(tests.js)'], false]); // a yes to one file, not to the tool
  c.decide(ada.id, ada.pending[0].id, 'once');
  await quiet();
  assert.deepEqual(seen[seen.length - 1].allowed.filter((r) => /tests\.js/.test(r)), ['Edit(tests.js)', 'Write(tests.js)']);
  assert.equal(card().state, 'review'); // the same card, finished
  assert.equal(card().result, 'All done now.');

  c.moveTask({ id, action: 'approve' }); // nobody else has work in hand now, so the next task starts without a plan
  const second = c.addTask({ title: 'Speed up the parser', owner: by('Linus').id }); // and a restart in the middle of work
  await until(() => c.runtime(by('Linus').id).running);
  c.save();
  const after = new Company(dir); // the server comes back up
  after.detected = c.detected;
  after.resumeWork();
  await until(() => after.data.tasks.find((t) => t.id === second).state === 'review');
  assert.match(seen.filter((s) => s.who === 'Linus').pop().prompt, /The company was restarted while you were working on this task:\nSpeed up the parser/);
});

test('a project that can be checked is only given what passed its tests', async () => {
  const { c, by, quiet } = await company(() => 'ok');
  const ada = by('Ada'), project = c.data.company.project;
  fs.writeFileSync(path.join(project, 'Makefile'), 'test:\n\t@test -f good.txt\n');
  await capture('git', ['-C', project, 'add', '-A']); await capture('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'tests']);
  await capture('git', ['-C', ada.worktree, 'merge', '-q', 'main']);
  c.checks = [{ label: 'make test', cmd: ['make', 'test'] }];
  fs.writeFileSync(path.join(ada.worktree, 'feature.txt'), 'x\n');
  await c.refreshChanges(ada);
  await c.merge(ada.id);
  assert.equal(ada.merge.state, 'needs_tests'); // never checked
  await c.check(ada.id);
  assert.equal(ada.check.state, 'fail');
  await c.merge(ada.id);
  assert.equal(ada.merge.state, 'needs_tests'); // checked and failed
  assert.equal(fs.existsSync(path.join(project, 'feature.txt')), false);
  fs.writeFileSync(path.join(ada.worktree, 'good.txt'), 'x\n');
  await c.check(ada.id);
  assert.equal(ada.check.state, 'pass');
  fs.writeFileSync(path.join(ada.worktree, 'late.txt'), 'slipped in after the check\n');
  await c.merge(ada.id);
  assert.equal(ada.merge.state, 'needs_tests'); // what passed is not what would go in any more
  await c.check(ada.id);
  await c.merge(ada.id);
  assert.equal(ada.merge.state, 'done');
  assert.ok(fs.existsSync(path.join(project, 'late.txt')));
  c.setSettings({ strict: false }); // the founder can still decide otherwise, for the whole company
  fs.rmSync(path.join(ada.worktree, 'good.txt')); await c.refreshChanges(ada);
  await c.merge(ada.id);
  assert.equal(ada.merge.state, 'done');
  await quiet();
});

test('a local model cannot stretch a permission, or follow a link out of its folder', async () => {
  const asked = [
    { name: 'run', arguments: { command: 'git status --short && touch escaped.txt' } }, // looks like a git status, is a shell
    { name: 'run', arguments: { command: 'git status --short' } }, // the real thing
    { name: 'read_file', arguments: { path: 'link/secret.txt' } }, // a link that points outside
    { name: 'write_file', arguments: { path: 'allowed.txt', content: 'yes' } }, { name: 'write_file', arguments: { path: 'other.txt', content: 'no' } },
  ];
  const calls = [];
  const server = http.createServer((req, res) => { let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => { calls.push(JSON.parse(body)); const n = calls.length - 1; res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: n ? 'done' : '', ...(n ? {} : { tool_calls: asked.map((a, i) => ({ id: 'c' + i, type: 'function', function: { name: a.name, arguments: JSON.stringify(a.arguments) } })) }) } }] })); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cubicle-local-')), cwd = path.join(home, 'work'), outside = path.join(home, 'outside');
  fs.mkdirSync(cwd); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'secret.txt'), 'the founder\'s own');
  fs.symlinkSync(outside, path.join(cwd, 'link'));
  await capture('git', ['-C', cwd, 'init', '-q']);
  const out = await runLocal({ base: `http://127.0.0.1:${server.address().port}`, home, cwd, model: 'm', prompt: 'go', system: 'You are Ada', permission: 'ask', allowed: ['Bash(git status:*)', 'Write(allowed.txt)'], onEvent() {} });
  server.closeAllConnections(); server.close();
  const said = (i) => calls[1] ? calls[1].messages.find((m) => m.tool_call_id === 'c' + i).content : null;
  assert.equal(fs.existsSync(path.join(cwd, 'escaped.txt')), false);
  assert.deepEqual(out.denials, [{ tool: 'Bash', input: { command: 'git status --short && touch escaped.txt' } }, { tool: 'Write', input: { file_path: 'other.txt' } }]);
  assert.equal(fs.readFileSync(path.join(cwd, 'allowed.txt'), 'utf8'), 'yes'); // a yes to one file is a yes to that file
  assert.equal(fs.existsSync(path.join(cwd, 'other.txt')), false);
});
