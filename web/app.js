// Cubicle app shell: top bar, the campus, the side panel and the company wizard.
// The founder picks; nothing here needs typing except talking to someone.
window.Cubicle.connect().then(function (source) {
  'use strict';
  const C = window.Cubicle;
  const { DETECTED, KIND_LABEL, engineById, modelName, ROLES, roleById, PERMISSIONS, STATUS_TEXT, TEAMS } = C;
  C.installDither();

  /** Tiny DOM builder. Text always goes in as text, never as HTML. */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }
  const cap = (text) => h('span', { class: 'cap' }, text);
  /**
   * What they write, shown as it was meant: bold, code, lists, headings, links.
   * Built node by node, so nothing in a reply can ever become markup of this page.
   */
  function inline(text) {
    const out = [], re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\))/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const t = m[0];
      if (m[1]) out.push(h('code', null, t.slice(1, -1)));
      else if (m[2] || m[3]) out.push(h('strong', null, inline(t.slice(2, -2))));
      else if (m[4]) out.push(h('em', null, inline(t.slice(1, -1))));
      else out.push(h('a', { href: m[6], target: '_blank', rel: 'noopener noreferrer' }, t.slice(1, t.indexOf(']'))));
      last = m.index + t.length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
  function md(text) {
    const box = h('div', { class: 'md' }), lines = String(text || '').replace(/\r/g, '').split('\n');
    let para = [], list = null;
    const flush = () => { if (para.length) { box.append(h('p', null, inline(para.join('\n')))); para = []; } list = null; };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      let m;
      if (/^\s*```/.test(l)) { // a block of code, kept exactly
        flush();
        const code = [];
        for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
        box.append(h('pre', null, code.join('\n')));
      } else if ((m = l.match(/^\s{0,3}(#{1,4})\s+(.+)$/))) { flush(); box.append(h('h4', null, inline(m[2].replace(/\s+#+$/, '')))); }
      else if ((m = l.match(/^\s*([-*•]|\d+[.)])\s+(.+)$/))) {
        const kind = /\d/.test(m[1]) ? 'ol' : 'ul';
        if (para.length) { box.append(h('p', null, inline(para.join('\n')))); para = []; }
        if (!list || list.tagName.toLowerCase() !== kind) { list = h(kind); box.append(list); }
        list.append(h('li', null, inline(m[2])));
      } else if (!l.trim()) flush();
      else { if (list) list = null; para.push(l); }
    }
    flush();
    return box;
  }

  /** A small pixel icon, drawn from rows of # like everything else here, in the colour of its button. */
  const ICONS = {
    bell: ['....#....', '...###...', '..#####..', '..#####..', '..#####..', '.#######.', '.#######.', '.........', '...##....'],
    speaker: ['....#....', '...##..#.', '####.#..#', '####..#.#', '####..#.#', '####.#..#', '...##..#.', '....#....', '.........'],
    mic: ['...###...', '...###...', '...###...', '.#.###.#.', '.#.###.#.', '..#####..', '....#....', '....#....', '..#####..'],
  };
  function icon(name, off) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 9 9'); svg.setAttribute('class', 'pix'); svg.setAttribute('shape-rendering', 'crispEdges');
    const dot = (x, y) => { const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', 1); r.setAttribute('height', 1); r.setAttribute('fill', 'currentColor'); svg.append(r); };
    ICONS[name].forEach((row, y) => [...row].forEach((c, x) => { if (c === '#' && !(off && x === 8 - y)) dot(x, y); }));
    if (off) for (let i = 0; i < 9; i++) dot(8 - i, i); // struck through
    return svg;
  }
  /** Replace an element's children, skipping the empty ones. */
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));

  const ui = { mode: 'roster', id: null, seat: null, tab: 'chat', wizard: null, call: null };
  const $panel = document.getElementById('panel');
  const $counts = document.getElementById('counts');
  const $hint = document.getElementById('hint');
  const $wizard = document.getElementById('wizard');
  const $company = document.getElementById('company');
  const $dock = document.getElementById('dock');
  const $map = document.getElementById('minimap');
  const $roomBtn = document.getElementById('room-btn');
  const $boardBtn = document.getElementById('board-btn'), $bellBtn = document.getElementById('bell-btn'), $voiceBtn = document.getElementById('voice-btn'), $sheet = document.getElementById('sheet');
  let sheet = null; // 'board' | 'book' | null
  const keep = (key, fallback) => { try { const v = localStorage.getItem('cubicle.' + key); return v === null ? fallback : v === '1'; } catch { return fallback; } };
  const remember = (key, on) => { try { localStorage.setItem('cubicle.' + key, on ? '1' : '0'); } catch { /* private mode */ } };

  // ---------------------------------------------------------------- alerts
  // When someone starts needing you: the tab title counts them, and with the bell on there is a sound and a notice.
  const alerts = { on: keep('alerts', false), seen: new Map() };
  function beep() {
    try { const a = alerts.audio || (alerts.audio = new (window.AudioContext || window.webkitAudioContext)()); [660, 880].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.value = 0.04; o.connect(g); g.connect(a.destination); o.start(a.currentTime + i * 0.12); o.stop(a.currentTime + i * 0.12 + 0.1); }); } catch { /* no sound here */ }
  }
  function watchStaff() {
    for (const e of state().employees) {
      const was = alerts.seen.get(e.id), calls = e.status === 'blocked' || e.status === 'needs_you';
      if (was !== undefined && was !== e.status && calls && alerts.on && !(ui.mode === 'employee' && ui.id === e.id && !document.hidden)) {
        beep();
        const words = e.status === 'blocked' ? `${e.name} needs your OK` : e.question ? `${e.name} asks: ${e.question}` : `${e.name}: ${e.activity || 'done'}`;
        try { if (window.Notification && Notification.permission === 'granted' && document.hidden) new Notification(state().company.name, { body: words, tag: e.id }); } catch { /* not allowed */ }
      }
      alerts.seen.set(e.id, e.status);
    }
  }

  // ----------------------------------------------------------------- voice
  // Out loud: each person has a voice of their own (your computer's voices), and you can dictate instead of typing.
  const voice = { speak: keep('speak', false), told: new Set(), ready: false };
  const Hear = window.SpeechRecognition || window.webkitSpeechRecognition;
  function sayAloud(e, text) {
    if (!voice.speak || !window.speechSynthesis || !text) return;
    const u = new SpeechSynthesisUtterance(text.replace(/[`*#_]/g, '').slice(0, 600)), seed = C.seedOf(e.id);
    const lang = /[àèéìòù]| (che|non|sono|della|per) /i.test(text) ? 'it' : (navigator.language || 'en').slice(0, 2);
    const all = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang)), pool = all.length ? all : speechSynthesis.getVoices();
    if (pool.length) u.voice = pool[seed % pool.length];
    u.lang = u.voice ? u.voice.lang : lang; u.pitch = 0.75 + (seed % 7) * 0.09; u.rate = 0.95 + (seed % 5) * 0.04;
    speechSynthesis.speak(u);
  }
  /** Read out what is new since last time: desk replies when that desk is open, and everything in the meeting room. */
  function speakNews(ev) {
    if (!voice.ready) { // nothing that was said before the page opened
      for (const e of state().employees) for (const en of source.transcript(e.id)) voice.told.add(e.id + en.t);
      voice.ready = true; return;
    }
    const m = state().meeting;
    if (m) for (const l of m.log) { const key = 'm' + l.t + l.who; if (!voice.told.has(key)) { voice.told.add(key); const e = source.get(l.who); if (e) sayAloud(e, l.text); } }
    if (ev && ev.type === 'entry') { const e = source.get(ev.id), en = source.transcript(ev.id).slice(-1)[0]; if (e && en && en.kind === 'agent' && !voice.told.has(e.id + en.t)) { voice.told.add(e.id + en.t); if (ui.mode === 'employee' && ui.id === e.id) sayAloud(e, en.text); } }
  }
  /** A microphone button for a text box: what you say is written into it. */
  function micFor(box, send) {
    if (!Hear) return null;
    let rec = null;
    const btn = h('button', { class: 'btn soft mic', type: 'button', title: 'Speak instead of typing. In Chrome your voice is sent to Google to be written down; nothing is recorded by Cubicle.' }, icon('mic'));
    btn.addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new Hear(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
      const before = box.value ? box.value.trimEnd() + ' ' : '';
      rec.onresult = (ev) => { box.value = before + [...ev.results].map((r) => r[0].transcript).join(''); if (ev.results[ev.results.length - 1].isFinal && send) { rec.stop(); send(); } };
      rec.onend = () => { rec = null; btn.classList.remove('on'); box.focus(); };
      rec.onerror = () => { rec = null; btn.classList.remove('on'); };
      btn.classList.add('on'); rec.start();
    });
    return btn;
  }

  const view = new C.WorldView(document.getElementById('world'), {
    onTalk: (seat) => openSeat(seat),
    onNear: (seat) => renderHint(seat),
    onRoom: (inside) => { if (inside) { closePanel(); openStage(); } },
    onArena: (game) => openArena(game),
    onPrompt: (what) => {
      if (!what) return renderHint(view.near);
      const GAME = { v: 'play volleyball', p: 'play ping-pong', b: 'shoot some hoops' };
      const text = what === 'board' ? 'look at the board' : what.startsWith('play') ? GAME[what.slice(5)] : what === 'bike' ? 'take a bike' : what === 'park' ? 'put the bike back' : 'get off (bikes stay outside)';
      fill($hint, h('kbd', null, 'E'), h('span', null, text));
    },
    onBoard: () => openSheet('board'),
    planned: !source.demo,
    paused: () => !!ui.wizard || stage.open || !!arena || !!sheet,
  });

  const state = () => source.getState();
  const bySeat = (seat) => state().employees.find((e) => e.seat === seat);
  const timeOf = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const engineLabel = (e) => engineById(e.engine).name + (e.model && e.model !== 'default' ? ' · ' + modelName(e.engine, e.model) : '');

  function openSeat(seat) {
    const e = bySeat(seat);
    if (e) { Object.assign(ui, { mode: 'employee', id: e.id, tab: 'chat' }); source.read(e.id); }
    else Object.assign(ui, { mode: 'hire', seat });
    ui.at = { x: view.player.tx, y: view.player.ty }; // where you stood when it opened
    renderPanel();
  }
  function closePanel() { Object.assign(ui, { mode: 'roster', id: null, at: null }); renderPanel(); }
  /** You talk to someone standing at their desk: walk away and the conversation closes behind you. */
  function leftTheDesk() {
    if (!ui.at || (ui.mode !== 'employee' && ui.mode !== 'hire') || (view.player.tx === ui.at.x && view.player.ty === ui.at.y)) return;
    const e = ui.mode === 'employee' ? source.get(ui.id) : null;
    if (e && view.awayFrom(e.seat) <= 3) return; // still next to each other: at the desk, or out for a ride together
    closePanel();
  }

  // -------------------------------------------------------------- top bar

  function renderBar() {
    const { company, employees, decks, meeting } = state();
    fill($company, C.emblemCanvas(company.logo, 3), h('div', null, h('b', null, company.name), cap(`${source.demo ? 'demo · ' : ''}${employees.length} of ${C.SEATS.length} desks`)));
    const tile = C.TILES[(company.logo.tile || 0) % C.TILES.length];
    view.setCompany({ name: company.name, rows: company.logo.pix ? null : C.EMBLEMS[company.logo.emblem], bg: tile.bg, fg: tile.fg, pix: company.logo.pix });
    $company.title = 'Change the name or the logo';
    const tally = {};
    for (const e of employees) tally[e.status] = (tally[e.status] || 0) + 1;
    const chip = (status, label) => tally[status] ? h('span', { class: 'chip is-' + status }, h('i'), `${tally[status]} ${label}`) : null;
    const { tasks, usage, notices } = state();
    const used = Object.entries((usage && usage.today) || {}).filter(([, n]) => n).map(([id, n]) => `${n} ${engineById(id).name}`).join(' · ');
    fill($counts, chip('blocked', 'need your OK'), chip('needs_you', 'waiting for you'), chip('working', 'working'), chip('idle', 'free'),
      (() => { const d = new Date(), t = C.daylight(); return h('span', { class: 'chip quiet', title: 'The time on this computer: the campus follows it' }, `${String(Math.floor(t.hour)).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${t.part}`); })(),
      used ? h('span', { class: 'chip quiet', title: 'Requests sent today, by engine' }, `today: ${used}`) : null,
      (notices || []).map((n) => h('span', { class: 'chip warn' }, n.text)));
    const toSee = (tasks || []).filter((t) => t.state === 'review' || t.state === 'idea').length;
    $boardBtn.className = 'hud-btn' + (toSee ? ' hot' : '');
    fill($boardBtn, 'Board', toSee ? h('em', null, `${toSee} for you`) : null);
    fill($bellBtn, icon('bell', !alerts.on)); $bellBtn.classList.toggle('on', alerts.on); $bellBtn.title = alerts.on ? 'Alerts are on: a sound and a notice when someone needs you. Click to turn off.' : 'Turn on alerts: a sound and a notice when someone needs you';
    fill($voiceBtn, icon('speaker', !voice.speak)); $voiceBtn.classList.toggle('on', voice.speak); $voiceBtn.title = voice.speak ? 'Replies are read aloud. Click to turn off.' : 'Read replies aloud, each person with their own voice';
    const need = (tally.blocked || 0) + (tally.needs_you || 0);
    document.title = `${need ? `(${need}) ` : ''}${company.name} · Cubicle`;
    const waiting = meeting ? 'in progress' : decks.length ? `${decks.length} waiting` : null;
    $roomBtn.className = 'hud-btn' + (waiting ? ' hot' : '');
    fill($roomBtn, 'Meeting room', waiting ? h('em', null, waiting) : null);
  }

  // the people bar: everyone, always in sight
  function renderDock() {
    const { employees } = state();
    const people = [...employees].sort((a, b) => a.seat - b.seat).map((e) =>
      h('button', { class: 'person is-' + e.status + (ui.id === e.id && ui.mode === 'employee' ? ' on' : ''), type: 'button', title: `${e.name} is ${e.where || 'at the desk'}. ${e.activity || STATUS_TEXT[e.status]}`, onclick: () => view.walkToSeat(e.seat, true) },
        C.portrait(e.look, 2), h('i'), h('span', null, e.name)));
    const empty = C.SEATS.findIndex((seat, i) => !employees.some((e) => e.seat === i));
    fill($dock, people, empty >= 0 ? h('button', { class: 'person hire', type: 'button', title: 'Walk to an empty desk and hire', onclick: () => view.walkToSeat(empty, true) }, h('b', null, '+'), h('span', null, 'hire')) : null);
  }

  function renderHint(seat) {
    const key = (t) => h('kbd', null, t);
    if (seat === null || seat === undefined) {
      $hint.replaceChildren(key('W'), key('A'), key('S'), key('D'), h('span', null, 'walk'), h('i'), h('span', null, 'click anywhere, a face or the map to go there'));
      return;
    }
    const e = bySeat(seat);
    $hint.replaceChildren(key('E'), h('span', null, e ? `talk to ${e.name}` : 'hire someone for this desk'));
  }

  const statusPill = (e) => h('span', { class: 'pill is-' + e.status }, h('i'), STATUS_TEXT[e.status]);

  // ------------------------------------------------------------- employee

  function entryNode(en) {
    if (en.kind === 'you') return h('div', { class: 'msg you' }, md(en.text), h('time', null, timeOf(en.t)));
    if (en.kind === 'agent') return h('div', { class: 'msg agent' }, md(en.text), h('time', null, timeOf(en.t)));
    if (en.kind === 'assigned') return h('div', { class: 'msg assigned' }, cap(`from ${en.from}`), md(en.text));
    if (en.kind === 'report') return h('div', { class: 'report' }, cap('report'), md(en.text));
    if (en.kind === 'tool') return h('div', { class: 'tool' }, h('span', null, en.text), h('time', null, timeOf(en.t)));
    return h('div', { class: 'note' }, en.text);
  }

  const QUICK = ['What are you working on?', 'Show me what changed', 'Stop and wait for me'];
  const SHOW = 'Present it to me';

  function chatTab(e) {
    const list = h('div', { class: 'chat', id: 'chat' }, source.transcript(e.id).map(entryNode));
    if (e.status === 'working') list.append(h('div', { class: 'tool live' }, h('span', null, e.activity || 'Working'), h('span', { class: 'dots' }, h('i'), h('i'), h('i')),
      source.stop ? h('button', { class: 'link', type: 'button', onclick: () => source.stop(e.id) }, 'stop') : null));
    for (const p of e.pending) {
      list.append(h('div', { class: 'approval' },
        cap(`${e.name} is asking · ${p.tool.toLowerCase()}`),
        h('code', null, p.text),
        p.wide ? h('small', null, p.tool === 'Run command' ? `This is several commands in one, so saying yes lets ${e.name} run commands until this step is finished.` : `Saying yes lets ${e.name} use this for the rest of the step.`) : null,
        h('div', { class: 'actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => source.decide(e.id, p.id, 'once') }, 'Allow once'),
          h('button', { class: 'btn soft', type: 'button', onclick: () => source.decide(e.id, p.id, 'always') }, 'Always allow'),
          h('button', { class: 'btn soft', type: 'button', onclick: () => source.decide(e.id, p.id, 'deny') }, 'No'))));
    }
    const deck = state().decks.find((d) => d.by === e.id);
    if (deck && !state().meeting) {
      list.append(h('div', { class: 'approval' }, cap(`${e.name} prepared a presentation`), h('b', null, deck.title),
        h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => { source.startShow(deck.id); view.walkToRoom(); } }, 'Watch it in the meeting room'))));
    }
    if (e.question && e.status === 'needs_you') list.append(h('div', { class: 'approval ask' }, cap(`${e.name} needs to know`), h('b', null, e.question), h('small', null, 'Answer below and they carry on.')));
    const box = h('textarea', { rows: 2, placeholder: e.question && e.status === 'needs_you' ? `Answer ${e.name}` : `Tell ${e.name} what to do`, id: 'composer' });
    const send = (text) => { const t = (typeof text === 'string' && text ? text : box.value).trim(); if (t) { box.value = ''; if (window.speechSynthesis) speechSynthesis.cancel(); source.send(e.id, t); } };
    box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); } });
    return [list,
      h('div', { class: 'quick' }, QUICK.map((q) => h('button', { class: 'chipbtn', type: 'button', onclick: () => send(q) }, q)),
        e.role !== 'secretary' && !deck ? h('button', { class: 'chipbtn', type: 'button', title: 'They prepare slides and show them to you in the meeting room', onclick: () => source.askDeck(e.id) }, SHOW) : null),
      h('div', { class: 'composer' }, box, micFor(box, send), h('button', { class: 'btn', type: 'button', onclick: () => send() }, 'Send'))];
  }

  function workTab(e) {
    const total = e.changes.reduce((a, c) => ({ add: a.add + c.add, del: a.del + c.del }), { add: 0, del: 0 });
    const fact = (k, v) => [h('dt', null, k), h('dd', null, v)];
    const into = state().company.branch || 'your project', mg = e.merge, busy = e.status === 'working';
    const files = (list) => h('ul', { class: 'clash' }, list.map((f) => h('li', null, h('code', null, f))));
    const chk = e.check, checks = state().checks || [], label = state().settings.check && checks.includes(state().settings.check) ? state().settings.check : checks[0];
    const checkBox = e.branch && checks.length && e.changes.length ? h('div', { class: 'merge' + (chk && chk.state === 'fail' ? ' warn' : '') },
      cap(chk ? (chk.state === 'running' ? `running ${chk.label}…` : `${chk.label}: ${chk.state === 'pass' ? 'passed' : 'failed'}`) : 'before you merge'),
      chk && chk.tail && chk.state !== 'running' ? h('pre', { class: 'tail' }, chk.tail) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn soft', type: 'button', disabled: busy || (chk && chk.state === 'running'), onclick: () => source.check(e.id) }, chk ? 'Run it again' : `Run ${label} on this branch`),
        checks.length > 1 ? checks.filter((c) => c !== label).map((c) => h('button', { class: 'link', type: 'button', onclick: () => source.setSettings({ check: c }) }, `use ${c}`)) : null),
      source.demo ? null : h('small', null, `This runs code from ${e.name}'s branch on your computer, as you. Look at the changes first if you do not trust them.`)) : null;
    const strict = checks.length > 0 && state().settings.strict !== false, passed = chk && chk.state === 'pass' && (!chk.commit || !mg || mg.state !== 'needs_tests');
    let mergeBox = null;
    if (e.branch && mg && mg.state === 'resolving') mergeBox = h('div', { class: 'merge' }, cap('sorting it out'), h('p', null, busy ? `${e.name} is settling these files. The branch is merged as soon as that is done.` : `${e.name} stopped before finishing.`), files(mg.files),
      busy ? null : h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => source.merge(e.id) }, 'Try the merge again')));
    else if (e.branch && mg && mg.state === 'conflict') mergeBox = h('div', { class: 'merge warn' }, cap('not merged'), h('p', null, `${into} changed in the same places while ${e.name} worked. Nothing was touched.`), files(mg.files),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', disabled: busy, onclick: () => source.resolve(e.id) }, `Ask ${e.name} to sort it out`)),
      source.demo ? null : h('small', null, 'One request on their engine. The branch is merged when they are done.'));
    else if (e.branch && e.changes.length) mergeBox = h('div', { class: 'merge' },
      mg && mg.state === 'failed' ? h('p', { class: 'failed' }, mg.text) : null,
      mg && mg.state === 'needs_tests' ? h('p', { class: 'failed' }, mg.text) : null,
      h('button', { class: 'btn big', type: 'button', disabled: busy || (strict && !(chk && chk.state === 'pass')), onclick: () => source.merge(e.id) }, !strict && chk && chk.state === 'fail' ? `Merge into ${into} anyway` : `Merge into ${into}`),
      strict && !(chk && chk.state === 'pass') ? h('small', null, `Only what passes ${label} is merged. `, h('button', { class: 'link', type: 'button', title: 'For this company, from now on', onclick: () => source.setSettings({ strict: false }) }, 'let me merge without it')) : null,
      h('small', null, busy ? `Wait for ${e.name} to finish first.` : `Brings the ${e.changes.length === 1 ? 'file' : e.changes.length + ' files'} above into your project. ${e.name} keeps the branch and carries on from there.`));
    return [h('div', { class: 'work' },
      h('dl', { class: 'facts' },
        fact('branch', e.branch || 'none, reads the project only'),
        fact('folder', e.folder || (e.branch ? `~/.cubicle/worktrees/${e.id}` : state().company.project || 'not set')),
        fact('engine', engineLabel(e)),
        fact('access', PERMISSIONS.find((p) => p.id === e.permission).name.toLowerCase())),
      cap(e.changes.length ? `changes on this branch · +${total.add} −${total.del}` : 'changes on this branch'),
      e.changes.length
        ? h('ul', { class: 'changes' }, e.changes.map((c) => {
          const open = ui.diff && ui.diff.id === e.id && ui.diff.path === c.path;
          return [h('li', { class: 'file' + (open ? ' open' : ''), title: 'See what changed in this file', onclick: () => {
            if (open) { ui.diff = null; return renderPanel(); }
            ui.diff = { id: e.id, path: c.path, text: null }; renderPanel();
            source.diff(e.id, c.path).then((d) => { if (ui.diff && ui.diff.id === e.id && ui.diff.path === c.path) { ui.diff.text = d.text || '(nothing to show)'; ui.diff.cut = d.cut; renderPanel(); } });
          } }, h('code', null, c.path), h('span', { class: 'add' }, '+' + c.add), h('span', { class: 'del' }, '−' + c.del)),
          open ? h('li', { class: 'diff' }, ui.diff.text === null ? h('p', { class: 'muted' }, 'Reading…')
            : h('pre', null, ui.diff.text.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).map((l) => h('span', { class: l[0] === '+' ? 'plus' : l[0] === '-' ? 'minus' : l[0] === '@' ? 'at' : '' }, l + '\n'))),
            ui.diff.cut ? h('p', { class: 'muted' }, 'This file changed more than fits here.') : null) : null];
        }).flat())
        : h('p', { class: 'muted' }, mg && mg.state === 'done' ? `Everything ${e.name} made is in ${into}.` : 'Nothing changed yet.'),
      e.overlaps && e.overlaps.length ? h('div', { class: 'merge warn' }, cap('the same files, two people'),
        e.overlaps.map((o) => h('p', null, h('b', null, o.name), ` is also changing ${o.files.join(', ')}.`)),
        h('small', null, 'Their changes will have to fit together. They have been told to talk to each other.')) : null,
      checkBox, mergeBox)];
  }

  /** Who they are when they are not working. */
  function aboutTab(e) {
    const s = e.soul || C.makeSoul(C.seedOf(e.id)), b = e.bond || { games: 0, won: 0, lost: 0 };
    const GAME = { v: 'volleyball', p: 'ping-pong', b: 'basketball' };
    const fact = (k, v) => [h('dt', null, k), h('dd', null, v)];
    const ask = (text) => { ui.tab = 'chat'; source.send(e.id, text); renderPanel(); };
    return [h('div', { class: 'work about' },
      h('p', { class: 'lead' }, `${e.name} is from ${s.from}: ${s.traits.join(' and ')}.`),
      h('dl', { class: 'facts' },
        fact('likes', s.likes.join(', ')),
        fact('talks', s.voice),
        fact('known for', s.quirk.replace(/^you /, '').replace(/\byour\b/g, 'their').replace(/\byou\b/g, 'they')),
        fact('on a break', GAME[s.sport]),
        fact('you two', b.games ? `${b.games} game${b.games === 1 ? '' : 's'} on the campus: ${b.won} to ${e.name}, ${b.lost} to you` : 'no games together yet')),
      e.memory && e.memory.length ? [cap('remembers'), h('ul', { class: 'day' }, e.memory.map((m, i) => h('li', null, m.text, source.forget ? h('button', { class: 'link', type: 'button', title: 'They forget this', onclick: () => source.forget(e.id, i) }, 'forget') : null)))] : null,
      (() => { const others = state().employees.filter((x) => x.id !== e.id); if (!others.length) return null;
        const word = (s) => (s >= 4 ? 'close friends' : s >= 2 ? 'get on well' : s >= 0 ? 'colleagues' : 'some friction');
        return [cap('with the others'), h('ul', { class: 'day ties' }, others.map((x) => { const t = (e.ties || {})[x.id] || { score: 0 }; return h('li', null, h('b', null, x.name), h('span', { class: t.score < 0 ? 'cold' : t.score >= 2 ? 'warm' : '' }, word(t.score)), t.note || t.last ? h('small', null, t.note || t.last.replace(/\byou\b/g, 'they').replace(/\byour\b/g, 'their')) : null); }))]; })(),
      cap('today'),
      e.day && e.day.length ? h('ul', { class: 'day' }, e.day.slice(-10).map((d) => h('li', null, h('time', null, timeOf(d.t)), d.text))) : h('p', { class: 'muted' }, 'Nothing yet today.'),
      h('div', { class: 'quick flat' }, ['How are you today?', 'What did you do at the weekend?', 'What do you really think of the project?'].map((q) => h('button', { class: 'chipbtn', type: 'button', onclick: () => ask(q) }, q))),
      h('button', { class: 'link', type: 'button', onclick: () => { source.update(e.id, { soul: C.makeSoul(Math.floor(Math.random() * 1e9)) }); } }, 'someone else entirely: deal again'),
      source.afresh ? h('button', { class: 'link', type: 'button', title: 'They forget the conversation so far. Their work, their branch and the handbook stay.', onclick: () => { source.afresh(e.id); ui.tab = 'chat'; renderPanel(); } }, 'start the conversation again with a clear head') : null,
      source.demo ? null : h('small', { class: 'muted' }, `${e.name} knows all this about themselves and it shows in how they write. Talking is one request, like any message.`))];
  }

  function renderEmployee() {
    const e = source.get(ui.id);
    if (!e) return closePanel();
    const tab = (id, label) => h('button', { class: 'tab' + (ui.tab === id ? ' on' : ''), type: 'button', onclick: () => { ui.tab = id; renderPanel(); } }, label);
    const body = ui.tab === 'chat' ? chatTab(e) : ui.tab === 'work' ? workTab(e) : ui.tab === 'about' ? aboutTab(e)
      : [staffForm(e, { seat: e.seat, submit: 'Save', onSubmit: (data) => { source.update(e.id, data); ui.tab = 'chat'; renderPanel(); }, onFire: () => { source.fire(e.id); closePanel(); } })];
    // The panel is redrawn while they work: what you are typing, and the cursor, must survive it.
    const keep = document.getElementById('composer');
    const draft = keep ? keep.value : '', typing = keep && document.activeElement === keep ? [keep.selectionStart, keep.selectionEnd] : null;
    fill($panel, 
      h('div', { class: 'who' },
        C.portrait(e.look, 3),
        h('div', { class: 'who-main' }, h('h2', null, e.name), h('span', { class: 'muted' }, e.title), cap(engineLabel(e).toLowerCase()), e.where ? h('span', { class: 'where' }, e.where) : null),
        h('div', { class: 'who-side' }, h('button', { class: 'close', type: 'button', title: 'Back to the company', onclick: closePanel }, '×'), statusPill(e))),
      h('div', { class: 'tabs' }, tab('chat', 'talk'), tab('work', 'work'), tab('about', 'about'), tab('profile', 'profile')),
      ...body);
    const chat = document.getElementById('chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
    const box = document.getElementById('composer');
    if (box && draft) box.value = draft;
    if (box && typing) { box.focus(); box.setSelectionRange(typing[0], typing[1]); }
  }

  // ----------------------------------------------- hire / profile: pick, don't type

  const choice = (on, onclick, ...kids) => h('button', { type: 'button', class: 'choice' + (on ? ' on' : ''), onclick }, ...kids);

  /** Engines that are found and switched on, with their model chips. */
  function enginePicker(d, redraw) {
    const { engines } = state();
    const usable = DETECTED.filter((x) => x.found && engines[x.id] && engines[x.id].on);
    const missing = DETECTED.length - usable.length;
    const eng = engineById(d.engine);
    return h('div', { class: 'field' }, cap('runs on'),
      h('div', { class: 'choices' }, usable.map((x) => choice(x.id === d.engine, () => { d.engine = x.id; d.model = engines[x.id].model || x.best; d.touched = true; redraw(); },
        h('b', null, x.name), h('small', null, x.kind === 'subscription' ? 'your subscription' : x.kind)))),
      eng.models.length > 1 ? h('div', { class: 'chips' }, eng.models.map((m) => h('button', { type: 'button', class: 'chipbtn' + (m.id === d.model ? ' on' : ''), onclick: () => { d.model = m.id; d.touched = true; redraw(); } }, m.name))) : null,
      missing ? h('p', { class: 'muted small' }, `${missing} more ${missing === 1 ? 'engine is' : 'engines are'} not available on this computer.`) : null);
  }

  function staffForm(e, { seat, submit, onSubmit, onFire }) {
    const room = C.SEATS[seat].room;
    const roles = ROLES.filter((r) => r.room === room);
    const taken = state().employees.map((x) => x.name);
    const d = e ? { role: e.role, name: e.name, look: e.look, engine: e.engine, model: e.model, permission: e.permission, touched: true }
      : Object.assign({ role: roles[0].id, permission: room === 'front' ? 'ask' : 'edits', touched: false }, C.autoEngine(roles[0], state().engines, state().employees.length));
    let people = C.suggestPeople(e ? 5 : 6, taken);
    if (e) people.unshift({ name: e.name, look: e.look });
    else Object.assign(d, people[0]);
    const form = h('div', { class: 'form' });

    function draw() {
      form.replaceChildren(
        h('div', { class: 'field' }, cap('job'),
          h('div', { class: 'choices' }, roles.map((r) => choice(r.id === d.role, () => {
            d.role = r.id;
            if (!d.touched) Object.assign(d, C.autoEngine(r, state().engines, state().employees.length));
            draw();
          }, h('b', null, r.title), h('small', null, r.blurb))))),
        h('div', { class: 'field' }, h('div', { class: 'field-head' }, cap('who'),
          h('button', { type: 'button', class: 'link', onclick: () => { C.reseed(); people = C.suggestPeople(6, taken); if (e) people[0] = { name: e.name, look: e.look }; Object.assign(d, people[0]); draw(); } }, 'show others')),
          h('div', { class: 'people' }, people.map((p) => choice(p.name === d.name, () => { d.name = p.name; d.look = p.look; draw(); }, C.portrait(p.look, 3), h('b', null, p.name))))),
        enginePicker(d, draw),
        h('div', { class: 'field' }, cap('access'),
          h('div', { class: 'chips' }, PERMISSIONS.map((p) => h('button', { type: 'button', class: 'chipbtn' + (p.id === d.permission ? ' on' : ''), onclick: () => { d.permission = p.id; draw(); } }, p.name))),
          h('p', { class: 'muted small' }, engineById(d.engine).approvals === false
            ? { ask: 'Reads only. Codex cannot stop and ask you, so anything else is simply not done.', edits: 'Edits files and runs commands inside its own folder, without internet. Codex cannot stop and ask you.', full: 'Edits and runs anything, anywhere, without asking.' }[d.permission]
            : PERMISSIONS.find((p) => p.id === d.permission).note)),
        h('div', { class: 'actions spread' },
          h('button', { class: 'btn big', type: 'button', onclick: () => onSubmit({ role: d.role, name: d.name, look: d.look, engine: d.engine, model: d.model, permission: d.permission }) },
            submit === 'Hire' ? `Hire ${d.name}` : submit),
          onFire ? h('button', { class: 'link danger', type: 'button', onclick: onFire }, 'let go') : null));
    }
    draw();
    return form;
  }

  function renderHire() {
    const room = C.BUILDINGS.find((b) => b.id === C.SEATS[ui.seat].room);
    fill($panel, 
      h('div', { class: 'panel-head' },
        h('button', { class: 'close', type: 'button', title: 'Back to the company', onclick: closePanel }, '×'),
        cap(`empty desk · ${room.name}`), h('h2', null, 'Hire for this desk'),
        h('p', { class: 'muted' }, 'Pick a job, a person and what they run on. You can change all of it later.')),
      staffForm(null, { seat: ui.seat, submit: 'Hire', onSubmit: (data) => { const id = source.hire(ui.seat, data); Object.assign(ui, { mode: 'employee', id, tab: 'chat' }); renderPanel(); } }));
  }

  // ---------------------------------------------------------------- arena
  // E on a court opens the game, full screen, against a colleague.

  const $arena = document.getElementById('arena');
  let arena = null;

  const GAME_NAME = { v: 'Volleyball', p: 'Ping-pong', b: 'Basketball' };
  const visitor = () => ({ name: 'a visitor', look: C.randomLook(3 + Math.floor(Math.random() * 90)), visitor: true });

  /** Who can play: whoever is at that court comes first, then whoever is free. People who are working stay at work. */
  function benchFor(game) {
    const here = new Set(view.atGame(game));
    return state().employees.map((e) => ({ id: e.id, name: e.name, look: e.look, here: here.has(e.seat), busy: e.status === 'working' }))
      .sort((a, b) => (b.here - a.here) || (a.busy - b.busy));
  }

  /** E on a court: first you choose who plays. `quick` ('1', '2' or '0') skips the choosing. */
  function openArena(game, quick) {
    if (!GAME_NAME[game]) return;
    const bench = benchFor(game), able = bench.filter((p) => !p.busy);
    const sizes = game === 'p' ? [1] : game === 'b' ? [0, 1, 2] : [1, 2];
    const pick = { size: quick !== undefined && sizes.includes(Number(quick)) ? Number(quick) : game !== 'p' && able.length >= 3 ? 2 : able.length || game !== 'b' ? 1 : 0, slots: [] };
    const want = () => (pick.size === 2 ? ['against', 'against', 'with you'] : pick.size === 1 ? ['against'] : []);
    const auto = () => { pick.slots = want().map((x, i) => (able[i] ? able[i].id : null)); };
    auto();
    const person = (id) => bench.find((p) => p.id === id);
    const go = () => {
      const team = pick.slots.map((id) => person(id) || visitor()), roles = want();
      startArena(game, team.filter((p, i) => roles[i] === 'against'), team.filter((p, i) => roles[i] === 'with you'));
    };
    if (quick !== undefined) return go();
    const SIZE = { 0: ['Shoot alone', 'Against the clock.'], 1: ['One against one', game === 'b' ? 'First to 11, on the half court.' : 'First to 5.'], 2: ['Two against two', game === 'b' ? 'First to 11. Pass, and call for the ball.' : 'First to 5. Your team-mate sets the ball for you.'] };
    const draw = () => {
      const roles = want();
      const slot = (i) => { const p = person(pick.slots[i]); return h('button', { class: 'slot' + (p ? ' full' : ''), type: 'button', title: p ? 'Take out' : 'Pick someone below', onclick: () => { pick.slots[i] = null; draw(); } }, p ? [C.portrait(p.look, 3), h('span', null, p.name)] : [h('i', null, '?'), h('span', null, 'a visitor')]); };
      const side = (label, role, lead) => h('div', { class: 'side' }, cap(label), h('div', { class: 'slots' }, lead, roles.map((r, i) => (r === role ? slot(i) : null))));
      const you = h('div', { class: 'slot full you' }, h('i', null, 'you'), h('span', null, 'You'));
      fill($arena, h('div', { class: 'arena-in setup' },
        h('div', { class: 'arena-head' }, h('div', null, cap(GAME_NAME[game].toLowerCase()), h('p', null, 'Who plays?')), h('span'), h('button', { class: 'btn soft', type: 'button', onclick: closeArena }, 'Back to the campus')),
        sizes.length > 1 ? h('div', { class: 'sizes' }, sizes.map((n) => h('button', { class: 'lobby-card' + (pick.size === n ? ' on' : ''), type: 'button', onclick: () => { pick.size = n; auto(); draw(); } }, h('b', null, SIZE[n][0]), h('small', null, SIZE[n][1])))) : null,
        pick.size ? h('div', { class: 'match' }, side('your team', 'with you', you), h('span', { class: 'vs' }, 'vs'), side('the other team', 'against')) : null,
        pick.size ? h('div', { class: 'bench' }, bench.map((p) => {
          const at = pick.slots.indexOf(p.id);
          return h('button', { class: 'seat ask' + (at >= 0 ? ' in' : ''), type: 'button', disabled: p.busy, title: p.busy ? `${p.name} is working` : at >= 0 ? 'Take out' : 'Put in the game',
            onclick: () => { if (at >= 0) pick.slots[at] = null; else { const free = pick.slots.indexOf(null); pick.slots[free >= 0 ? free : 0] = p.id; } draw(); } },
          C.portrait(p.look, 3), h('span', null, p.name), cap(p.busy ? 'working' : p.here ? 'at the court' : 'free'));
        })) : null,
        pick.size && !bench.length ? h('p', { class: 'stage-tip' }, 'Nobody works here yet, so visitors play.') : null,
        h('button', { class: 'btn big', type: 'button', onclick: go }, 'Play')));
    };
    $arena.hidden = false;
    arena = { destroy() {} }; // the campus waits while you choose
    draw();
  }

  function startArena(game, opponents, mates) {
    if (arena) arena.destroy();
    const head = h('div', { class: 'arena-head' }), view3d = h('div', { class: 'arena-view' }), foot = h('ul', { class: 'gh-keys' });
    fill($arena, h('div', { class: 'arena-in' }, head, view3d, foot));
    $arena.hidden = false;
    arena = new C.Arena(view3d, {
      game, opponents, mates,
      onExit: closeArena,
      onEnd: (won) => { const real = [...opponents, ...mates].filter((p) => p.id); if (real.length && source.played) source.played({ ids: real.map((p) => p.id), mates: mates.filter((p) => p.id).map((p) => p.id), game, won }); },
      onHud: (d) => {
        fill(head, h('div', null, cap(d.versus ? `${d.title.toLowerCase()} · you${d.with ? ' and ' + d.with : ''} against ${d.versus}` : d.title.toLowerCase()), h('p', null, d.note || '')),
          h('div', { class: 'gh-score' }, d.score, d.clock !== null && d.clock !== undefined ? h('span', null, `${Math.ceil(d.clock)}s`) : null),
          h('button', { class: 'btn soft', type: 'button', onclick: closeArena }, 'Back to the campus'));
        fill(foot, d.keys.map(([k, t]) => h('li', null, k ? h('kbd', null, k) : h('i'), t)), h('li', null, h('kbd', null, 'Esc'), 'back to the campus'));
      },
    });
  }
  function closeArena() { if (arena) arena.destroy(); arena = null; $arena.hidden = true; }

  // ------------------------------------------------- the board, the handbook
  // Two pages that cover the campus: what there is to do and who has it, and what everyone here is told.

  function openSheet(what) { sheet = what; ui.sheetDraft = null; $sheet.hidden = false; renderSheet(true); }
  function closeSheet() { sheet = null; $sheet.hidden = true; }
  const COLUMNS = [['idea', 'their ideas', 'Things they think are worth doing.'], ['todo', 'to do', 'Nobody has it yet.'], ['doing', 'in progress', ''], ['review', 'for you to look at', 'Finished, they say.'], ['done', 'done', '']];

  function renderSheet(fresh) {
    if (!sheet) return;
    const { employees, tasks, settings } = state();
    const head = (title, sub) => h('div', { class: 'stage-head' }, h('div', null, cap(title), sub ? h('p', { class: 'stage-sub' }, sub) : null), h('button', { class: 'btn soft', type: 'button', onclick: closeSheet }, 'Back to the campus'));
    const face = (id) => { const e = source.get(id); return e ? h('span', { class: 'who-chip', title: `Go to ${e.name}'s desk`, onclick: () => { closeSheet(); view.walkToSeat(e.seat, true); } }, C.portrait(e.look, 2), e.name) : null; };
    if (sheet === 'companies') {
      if (!fresh) return;
      const list = state().companies || [];
      const page = (hubInfo) => fill($sheet, h('div', { class: 'stage-in' }, head('your companies', 'One company for each project. They all go on with their day; this is where you choose which one to walk into.'),
        h('div', { class: 'paper' },
          h('div', { class: 'firms' }, list.map((c) => h('button', { class: 'firm' + (c.open ? ' on' : ''), type: 'button', disabled: c.open, onclick: () => source.openCompany(c.id) },
            C.emblemCanvas(c.logo && !c.logo.image ? c.logo : { emblem: 0, tile: 0 }, 3),
            h('span', null, h('b', null, c.name), cap(c.github ? `github · ${c.github}` : 'a folder on this computer'), h('small', null, `${c.people} ${c.people === 1 ? 'person' : 'people'}${c.working ? ` · ${c.working} working` : ''}${c.waiting ? ` · ${c.waiting} waiting for you` : ''}`)),
            h('em', null, c.open ? 'you are here' : 'walk in'))),
            h('button', { class: 'firm new', type: 'button', onclick: () => source.newCompany() }, h('i', null, '+'), h('span', null, h('b', null, 'Found another company'), cap('for another project')))),
          cap(hubInfo ? (hubInfo.ready ? `your projects on GitHub · signed in as ${hubInfo.user}` : 'your projects on GitHub') : 'your projects on GitHub · looking…'),
          hubInfo ? (hubInfo.ready ? h('ul', { class: 'repos' }, hubInfo.repos.map((r) => h('li', null, h('b', null, r.name), h('span', { class: 'tag' }, r.private ? 'private' : 'public'), h('small', null, r.about || ''),
            r.company ? h('span', { class: 'has' }, `company: ${r.company.name}`) : h('span', { class: 'none' }, 'no company yet')))) : h('p', { class: 'muted' }, hubInfo.why)) : null)));
      page(null);
      source.github().then((g) => { if (sheet === 'companies') page(g); });
      return;
    }
    if (sheet === 'book') {
      if (!fresh) return; // you may be writing
      const box = h('textarea', { class: 'book-edit', spellcheck: false, placeholder: 'What is this project? What was decided? How are things done here?\n\nEveryone who works here is told this, every time.' });
      box.value = state().handbook || '';
      const saved = h('span', { class: 'stage-tip' }, '');
      const writers = employees.filter((e) => e.role !== 'secretary');
      fill($sheet, h('div', { class: 'stage-in' }, head('the handbook', 'One page everybody here knows. You write it, and so do they: when someone learns something worth keeping, it is added at the bottom.'),
        box,
        h('div', { class: 'stage-foot row' },
          h('button', { class: 'btn', type: 'button', onclick: () => { source.setHandbook(box.value); saved.textContent = 'Saved. They know it from their next reply.'; } }, 'Save'), saved,
          writers.length ? h('div', { class: 'quick' }, cap('or have it written from the project by'), writers.slice(0, 6).map((e) => h('button', { class: 'chipbtn', type: 'button', onclick: () => { source.askHandbook(e.id); closeSheet(); view.walkToSeat(e.seat, true); } }, e.name))) : null)));
      return;
    }
    // the board: a row for each person, and across it what they have to do, what they are on, what waits for you, what is done
    const makers = employees.filter((e) => e.role !== 'secretary');
    const act = (t, label, move, soft) => h('button', { class: 'chipbtn' + (soft ? '' : ' strong'), type: 'button', onclick: () => source.moveTask({ id: t.id, ...(typeof move === 'function' ? move() : move) }) }, label);
    const note = (t) => {
      const rev = t.review, by = rev && source.get(rev.by);
      return h('div', { class: 'pin is-' + t.state },
        h('b', null, inline(t.title)),
        t.by && t.by !== 'you' && t.state !== 'done' ? cap(t.state === 'idea' ? 'their own idea' : `from ${t.by}`) : null,
        (() => { const twin = t.like && t.state !== 'done' && all.find((x) => x.id === t.like && x.state !== 'done'); const who = twin && source.get(twin.owner); return twin ? h('p', { class: 'twin' }, `Looks like ${who ? who.name + "'s" : 'another'} task: ${twin.title}`) : null; })(),
        t.state === 'waiting' && t.waitsFor ? h('p', { class: 'twin' }, `Waits its turn: ${t.waitsFor.map((w) => `${w.name} is working on ${w.files.join(', ')}`).join('; ')}. It starts by itself.`) : null,
        t.state === 'doing' && t.stage === 'planning' ? cap('looking at which files it needs') : t.state === 'doing' && t.files && t.files.length ? cap(`files: ${t.files.join(', ')}`) : null,
        t.result && t.state !== 'done' ? md(t.result) : null,
        rev ? h('p', { class: 'verdict ' + rev.state }, h('b', null, by ? by.name : 'The tester'), rev.state === 'pending' ? ' is looking at it' : rev.state === 'approve' ? ` approves. ${rev.text}` : ` wants changes: ${rev.text}`) : null,
        t.state === 'review' ? h('input', { id: 'note-' + t.id, class: 'task-note', placeholder: 'what to change, if you send it back', value: (document.getElementById('note-' + t.id) || {}).value || '' }) : null,
        t.state === 'idea' ? h('div', { class: 'actions' }, act(t, 'Do it', { action: 'accept' }), act(t, 'No', { action: 'drop' }, true))
          : t.state === 'todo' ? h('div', { class: 'actions' }, cap('give it to'), makers.map((e) => h('button', { class: 'who-chip', type: 'button', title: e.name, onclick: () => source.moveTask({ id: t.id, action: 'take', owner: e.id }) }, C.portrait(e.look, 2))), act(t, 'remove', { action: 'drop' }, true))
            : t.state === 'review' ? h('div', { class: 'actions' }, act(t, 'Good', { action: 'approve' }), act(t, 'Send it back', () => ({ action: 'back', note: (document.getElementById('note-' + t.id) || {}).value }), true))
              : t.state === 'waiting' ? h('div', { class: 'actions' }, act(t, 'remove', { action: 'drop' }, true))
                : t.state === 'done' ? h('div', { class: 'actions' }, act(t, 'clear', { action: 'drop' }, true)) : null);
    };
    const cell = (list, empty) => h('div', { class: 'cell' }, list.length ? list.map(note) : empty ? h('span', { class: 'none' }, empty) : null);
    const all = tasks || [], of = (id, ...states) => all.filter((t) => t.owner === id && states.includes(t.state));
    const lane = (e) => h('div', { class: 'lane' },
      h('button', { class: 'lane-who', type: 'button', title: `Go to ${e.name}'s desk`, onclick: () => { closeSheet(); view.walkToSeat(e.seat, true); } },
        C.portrait(e.look, 3), h('span', null, h('b', null, e.name), cap(e.title.toLowerCase()), h('small', { class: 'is-' + e.status }, e.status === 'working' ? e.activity || 'working' : e.status === 'blocked' ? 'needs your OK' : e.status === 'needs_you' ? 'waiting for you' : e.status === 'error' ? 'stopped on an error' : 'free'))),
      cell(of(e.id, 'idea', 'todo', 'waiting')), cell(of(e.id, 'doing')), cell(of(e.id, 'review')), cell(of(e.id, 'done').slice(-3)));
    const loose = all.filter((t) => t.state === 'todo' && !t.owner);
    const draft = document.getElementById('task-new'), typing = draft && document.activeElement === draft, was = draft ? draft.value : '', notes = [...document.querySelectorAll('.task-note')].map((n) => [n.id, n.value, document.activeElement === n]);
    const box = h('input', { id: 'task-new', placeholder: 'Write something to do, press Enter', autocomplete: 'off', value: was });
    const add = () => { const title = box.value.trim(); if (title) { box.value = ''; source.addTask({ title }); } };
    box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
    const flip = (key, label, hint) => h('button', { class: 'flip' + (settings[key] ? ' on' : ''), type: 'button', title: hint, onclick: () => source.setSettings({ [key]: !settings[key] }) }, h('i'), label);
    fill($sheet, h('div', { class: 'stage-in wide' }, head('the board', 'Who has what, and where it stands.'),
      h('div', { class: 'paper' },
        h('div', { class: 'paper-top' }, h('div', { class: 'say' }, box, micFor(box), h('button', { class: 'btn', type: 'button', onclick: add }, 'Add')),
          flip('autopilot', 'They take work on their own', 'Whoever is free takes the next thing nobody has. Each one is a request on their engine.'),
          flip('review', 'The tester looks first', 'Finished work is reviewed by your tester before it reaches you. One more request each.')),
        h('div', { class: 'lanes' },
          h('div', { class: 'lane heads' }, h('span'), cap('to do'), cap('in progress'), cap('for you to look at'), cap('done')),
          loose.length ? h('div', { class: 'lane' }, h('div', { class: 'lane-who nobody' }, h('span', null, h('b', null, 'Nobody yet'), cap(settings.autopilot ? 'the next free person takes it' : 'give it to someone'))), cell(loose), cell([]), cell([]), cell([])) : null,
          makers.length ? makers.map(lane) : h('p', { class: 'none' }, 'Nobody works here yet.')))));
    for (const [id, value, focused] of notes) { const n = document.getElementById(id); if (n) { n.value = value; if (focused) n.focus(); } }
    if (typing || fresh) document.getElementById('task-new').focus();
  }

  // --------------------------------------------------------- meeting room
  // Walking into the room opens the stage: the screen, the people in front of
  // you, and nothing else. Three things to do: watch, listen, speak.

  const $stage = document.getElementById('stage');
  const stage = { open: false, compose: null, key: null };
  const nameOf = (id) => (id === 'you' ? 'You' : (source.get(id) || { name: 'Someone' }).name);

  function openStage() { stage.open = true; stage.key = null; $stage.hidden = false; renderStage(); }
  function leaveStage() {
    if (state().meeting) source.endMeeting();
    Object.assign(stage, { open: false, compose: null });
    $stage.hidden = true;
    view.walkTo(67, 11); // out of the door
  }

  function renderStage() {
    if (!stage.open) return;
    const { employees, decks, meeting: m } = state();
    const everyone = employees.map((e) => e.id);
    const mode = m ? 'live:' + m.kind : stage.compose !== null ? 'compose' : 'lobby';
    const fresh = mode !== stage.key; // the parts you type in are only built once per mode
    stage.key = mode;
    if (fresh) fill($stage, h('div', { class: 'stage-in' + (m ? ' live' : '') }, h('div', { class: 'stage-head', id: 'st-head' }), h('div', { id: 'st-screen' }), h('div', { class: 'audience', id: 'st-people' }), h('div', { class: 'room-chat', id: 'st-chat' }), h('div', { class: 'stage-foot', id: 'st-foot' })));
    const $head = document.getElementById('st-head'), $screen = document.getElementById('st-screen'), $people = document.getElementById('st-people'), $foot = document.getElementById('st-foot');
    const seat = (e, says, tag) => h('div', { class: 'seat' + (tag ? ' lead' : '') }, says ? h('div', { class: 'says' }, says) : null, C.portrait(e.look, 3), h('span', null, e.name), tag ? cap(tag) : null);

    if (mode === 'lobby') {
      fill($head, cap('meeting room'), h('button', { class: 'btn soft', type: 'button', onclick: leaveStage }, 'Leave the room'));
      fill($screen, h('div', { class: 'screen lobby' }, h('h2', null, 'What do you want to do?'),
        h('div', { class: 'lobby-cards' },
          decks.map((d) => h('button', { class: 'lobby-card hot', type: 'button', onclick: () => source.startShow(d.id) },
            cap('watch'), h('b', null, `${nameOf(d.by)} has something to show you`), h('small', null, `${d.title} · ${d.slides.length} slides`))),
          h('button', { class: 'lobby-card', type: 'button', disabled: !everyone.length, onclick: () => source.callMeeting('standup', everyone) },
            cap('listen'), h('b', null, 'Ask everyone how it is going'), h('small', null, 'They come in and tell you, one after the other.')),
          h('button', { class: 'lobby-card', type: 'button', disabled: !everyone.length, onclick: () => { stage.compose = ''; renderStage(); } },
            cap('speak'), h('b', null, 'Tell the team something'), h('small', null, 'Write it, stand up, say it.')))));
      const makers = employees.filter((e) => e.role !== 'secretary' && !decks.some((d) => d.by === e.id));
      fill($people, makers.map((e) => h('button', { class: 'seat ask', type: 'button', disabled: e.status === 'working', title: `Ask ${e.name} to present their work`, onclick: () => source.askDeck(e.id) },
        C.portrait(e.look, 3), h('span', null, e.name), cap(e.status === 'working' ? 'busy' : 'ask'))));
      fill($foot, makers.length ? h('p', { class: 'stage-tip' }, 'Pick someone and they prepare a presentation of their work. It shows up here when it is ready.') : null,
        source.demo ? null : h('p', { class: 'stage-tip' }, 'Everyone who answers uses their own engine: one request each.'));
      return;
    }

    if (mode === 'compose') {
      if (!fresh) return; // you are writing: leave it alone
      fill($head, cap('meeting room · you are about to speak'), h('button', { class: 'btn soft', type: 'button', onclick: () => { stage.compose = null; renderStage(); } }, 'Back'));
      const go = h('button', { class: 'btn big', type: 'button', disabled: true, onclick: () => { const text = stage.compose; stage.compose = null; source.present(text, everyone); } }, `Stand up and present to ${everyone.length}`);
      const box = h('textarea', { class: 'slide-edit', placeholder: 'Write what you want to tell them.\n\nThe first line is the title.\nLeave an empty line to start a new slide.', oninput: (ev) => { stage.compose = ev.target.value; go.disabled = !ev.target.value.trim(); } });
      fill($screen, h('div', { class: 'screen writing' }, box));
      fill($people, employees.map((e) => seat(e)));
      fill($foot, h('div', { class: 'quick' }, cap('or start from'), C.ANNOUNCEMENTS.map((a) => h('button', { class: 'chipbtn', type: 'button', onclick: () => { box.value = stage.compose = a + '\n'; go.disabled = false; box.focus(); } }, a))), go);
      box.focus();
      return;
    }

    // a meeting is on: the slide if there is one, then the conversation, then where you write
    const slide = m.deck ? m.deck.slides[m.slide] : null, thinking = new Set(m.thinking || []);
    if (stage.to && !source.get(stage.to)) stage.to = null;
    fill($head, cap(m.kind === 'show' ? `${nameOf(m.presenter)} is presenting` : m.kind === 'present' ? 'you are presenting' : m.title.toLowerCase()),
      h('button', { class: 'btn soft', type: 'button', onclick: () => source.endMeeting() }, 'End the meeting'));
    const turn = (step, label) => h('button', { class: 'turn', type: 'button', title: label, disabled: m.slide + step < 0 || m.slide + step >= m.deck.slides.length, onclick: () => source.slide(step) }, step < 0 ? '‹' : '›');
    fill($screen, slide
      ? h('div', { class: 'screen compact' }, m.deck.slides.length > 1 ? turn(-1, 'Previous slide') : null,
          h('div', { class: 'slide-body' }, h('h2', null, inline(slide.title)), slide.points.length ? h('ul', null, slide.points.map((pt) => h('li', null, inline(pt)))) : null,
            slide.say && m.presenter !== 'you' ? h('p', { class: 'aloud' }, h('b', null, nameOf(m.presenter)), slide.say) : null),
          m.deck.slides.length > 1 ? turn(1, 'Next slide') : null,
          m.deck.slides.length > 1 ? h('div', { class: 'pips' }, m.deck.slides.map((x, i) => h('i', { class: i === m.slide ? 'on' : '' }))) : null)
      : h('div', { class: 'agenda' }, h('h2', null, m.title), h('p', null, m.kind === 'meet' ? 'Everyone says where they are. Then it is your meeting: ask, decide, hand out work.' : '')));
    const people = [m.presenter, ...m.attendees].filter((id) => id && id !== 'you').map((id) => source.get(id)).filter(Boolean);
    const lastOf = {}; for (const l of m.log) if (l.who !== 'you') lastOf[l.who] = l;
    const jobs = (state().tasks || []).filter((t) => t.state === 'doing');
    // the table: one card each, with the last thing they said and what they are on
    fill($people, people.map((e) => {
      const l = lastOf[e.id], job = jobs.find((t) => t.owner === e.id), mine = stage.to === e.id;
      return h('button', { class: 'chair' + (mine ? ' on' : '') + (thinking.has(e.id) ? ' thinking' : ''), type: 'button', title: mine ? 'Talk to everyone again' : `Talk to ${e.name} only`,
        onclick: () => { stage.to = mine ? null : e.id; renderStage(); const box = document.getElementById('stage-say'); if (box) box.focus(); } },
        h('div', { class: 'chair-who' }, C.portrait(e.look, 3), h('div', null, h('b', null, e.name), cap(m.presenter === e.id ? 'presenting' : e.title.toLowerCase())),
          thinking.has(e.id) ? h('span', { class: 'dots' }, h('i'), h('i'), h('i')) : mine ? h('em', null, 'you talk to') : null),
        l ? md(l.text) : h('p', { class: 'muted' }, thinking.has(e.id) ? 'Thinking…' : 'Has not spoken yet.'),
        l && l.todo ? h('small', null, `after the meeting: ${l.todo}`) : job ? h('small', null, `on the board: ${job.title}`) : null);
    }));
    $people.className = 'table';
    const $chat = document.getElementById('st-chat'), stuck = !$chat.firstChild || $chat.scrollHeight - $chat.scrollTop - $chat.clientHeight < 60;
    fill($chat, h('div', { class: 'thread-head' }, cap('what was said')),
      m.log.length ? null : h('p', { class: 'muted' }, m.kind === 'present' ? 'Say it. They are listening.' : 'They are on their way.'),
      m.log.map((l) => h('div', { class: 'row' + (l.who === 'you' ? ' mine' : '') }, h('b', null, l.who === 'you' ? (l.to ? `You, to ${nameOf(l.to)}` : 'You') : nameOf(l.who)), md(l.text))),
      people.filter((e) => thinking.has(e.id)).length ? h('div', { class: 'row wait' }, h('b', null, people.filter((e) => thinking.has(e.id)).map((e) => e.name).join(', ')), h('p', null, h('span', { class: 'dots' }, h('i'), h('i'), h('i')))) : null);
    if (stuck) $chat.scrollTop = $chat.scrollHeight;
    const $box = document.getElementById('stage-say');
    if ($box) $box.placeholder = stage.to ? `Write to ${nameOf(stage.to)} only` : 'Write to everyone';
    if (fresh) {
      const box = h('textarea', { id: 'stage-say', rows: 2, placeholder: 'Write to everyone', autocomplete: 'off' });
      const send = (text) => { const t = (typeof text === 'string' && text ? text : box.value).trim(); if (t) { box.value = ''; if (window.speechSynthesis) speechSynthesis.cancel(); source.sayInRoom(t, stage.to); } box.focus(); };
      box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); } });
      const quick = m.kind === 'show' ? ['Go with your suggestion', 'Tell me more', 'Good work'] : m.kind === 'meet' ? ['Who needs help?', 'What should we do first?'] : ['Any questions?', 'What do you think?'];
      fill($foot, h('div', { class: 'quick' }, quick.map((q) => h('button', { class: 'chipbtn', type: 'button', onclick: () => send(q) }, q))),
        h('div', { class: 'say' }, box, micFor(box, send), h('button', { class: 'btn', type: 'button', onclick: () => send() }, 'Send')),
        h('p', { class: 'stage-tip' }, source.demo ? 'Everyone hears you. Click a face to talk to one person only.' : 'Everyone hears you and answers in turn, one request each. Click a face to talk to one person only. What they take on, they do when the meeting ends.'),
        slide && m.deck.slides.length > 1 ? h('p', { class: 'stage-tip' }, h('kbd', null, '←'), h('kbd', null, '→'), ' change slide') : null);
      setTimeout(() => box.focus(), 0);
    }
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && sheet) return closeSheet();
    if (!stage.open) return;
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
    const m = state().meeting;
    if (ev.key === 'Escape') { if (m) source.endMeeting(); else if (stage.compose !== null) { stage.compose = null; renderStage(); } else leaveStage(); }
    else if (!typing && m && m.deck && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) { ev.preventDefault(); source.slide(ev.key === 'ArrowRight' ? 1 : -1); }
  });

  function renderPanel() {
    $panel.dataset.mode = ui.mode;
    $panel.hidden = ui.mode === 'roster';
    view.setInset($panel.hidden || window.innerWidth < 900 ? 0 : 430);
    if (ui.mode === 'employee') renderEmployee();
    else if (ui.mode === 'hire') renderHire();
    else $panel.replaceChildren();
    renderDock();
  }

  // ------------------------------------------------------- company wizard

  const STEPS = source.demo ? ['name', 'logo', 'engines', 'team'] : ['name', 'logo', 'engines', 'project', 'team'];

  function openWizard(step, edit) {
    C.reseed();
    const engines = Object.fromEntries(DETECTED.map((e) => [e.id, { on: e.found, model: e.best }]));
    const names = C.suggestNames(8), logos = C.suggestLogos(12);
    ui.wizard = { step: step || 0, names, name: names[0], logos, logo: logos[0], engines, team: 'product', edit: !!edit, typed: '' };
    if (edit) { const co = state().company; Object.assign(ui.wizard, { name: co.name, typed: co.name, logo: co.logo, ownLogo: co.logo.pix ? co.logo : null }); }
    ui.wizard.project = null;
    $wizard.hidden = false;
    renderWizard();
  }
  function closeWizard() { ui.wizard = null; $wizard.hidden = true; }

  function renderWizard() {
    const w = ui.wizard;
    const go = (n) => { w.step = n; renderWizard(); };
    const steps = w.edit ? STEPS.slice(0, 2) : STEPS, kind = steps[w.step];
    let title, lead, body;

    if (kind === 'name') {
      title = 'What is the company called?';
      lead = 'Pick one. You can rename it whenever you like.';
      const own = h('input', { class: 'own-name', maxLength: 28, placeholder: 'Type the name of your company', value: w.typed, oninput: (ev) => {
        w.typed = ev.target.value; w.name = w.typed.trim() || w.names[0];
        $wizard.querySelector('.sheet-preview span').textContent = w.name; // no rebuild, so the cursor stays put
        $wizard.querySelectorAll('.choices .choice').forEach((el) => el.classList.toggle('on', !w.typed.trim() && el.textContent === w.name));
      } });
      body = [h('label', { class: 'own' }, cap('your own'), own),
        h('div', { class: 'field' }, cap('or pick one'), h('div', { class: 'choices cols4' }, w.names.map((n) => choice(n === w.name && !w.typed.trim(), () => { w.name = n; w.typed = ''; renderWizard(); }, h('b', null, n))))),
        h('button', { type: 'button', class: 'link', onclick: () => { w.names = C.suggestNames(8); if (!w.typed.trim()) w.name = w.names[0]; renderWizard(); } }, 'show other names')];
    } else if (kind === 'logo') {
      title = `A logo for ${w.name}`;
      lead = 'It goes on the flag, the gate and the front office.';
      const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (ev) => {
        const f = ev.target.files[0];
        if (f) C.makeLogo(f).then((logo) => { w.ownLogo = w.logo = logo; w.logoError = ''; renderWizard(); }, (err) => { w.logoError = err.message; renderWizard(); });
      } });
      body = [h('div', { class: 'own' }, cap('your own'),
          h('div', { class: 'own-logo' },
            w.ownLogo ? choice(w.logo === w.ownLogo, () => { w.logo = w.ownLogo; renderWizard(); }, C.emblemCanvas(w.ownLogo, 6)) : null,
            h('label', { class: 'btn soft big' }, file, w.ownLogo ? 'Choose another picture' : 'Use your own picture'),
            h('span', { class: 'muted small' }, w.logoError || 'Any picture from your computer. It stays on this computer and is turned into pixels to match the campus.'))),
        h('div', { class: 'field' }, cap('or pick one'), h('div', { class: 'logos' }, w.logos.map((l) => choice(l === w.logo, () => { w.logo = l; renderWizard(); }, C.emblemCanvas(l, 6))))),
        h('button', { type: 'button', class: 'link', onclick: () => { w.logos = C.suggestLogos(12); w.logo = w.logos[0]; renderWizard(); } }, 'show other logos')];
    } else if (kind === 'engines') {
      title = 'What should your people run on?';
      lead = source.demo ? 'In the demo this list is sample data. On your computer it shows what is really installed and signed in.' : 'This is what we found on this computer: your own subscriptions, no API keys. Switch off anything you do not want used.';
      body = Object.keys(KIND_LABEL).map((group) => h('div', { class: 'field' }, cap(KIND_LABEL[group]),
        DETECTED.filter((x) => x.kind === group).map((x) => {
          const st = w.engines[x.id];
          return h('div', { class: 'engine-row' + (x.found ? '' : ' off') },
            h('button', { type: 'button', class: 'switch' + (st.on ? ' on' : ''), disabled: !x.found, title: st.on ? 'Switch off' : 'Switch on', onclick: () => { st.on = !st.on; renderWizard(); } }, h('i')),
            h('div', { class: 'engine-main' }, h('b', null, x.name), cap(x.detail)),
            x.found && st.on && x.models.length > 1
              ? h('div', { class: 'chips' }, x.models.map((m) => h('button', { type: 'button', class: 'chipbtn' + (m.id === st.model ? ' on' : ''), onclick: () => { st.model = m.id; renderWizard(); } }, m.name)))
              : x.found && st.on ? h('span', { class: 'muted small' }, x.models.length ? x.models[0].name : '') : null);
        })));
      if (source.lookAgain) body.push(h('button', { type: 'button', class: 'link', onclick: () => source.lookAgain().then(() => { for (const x of DETECTED) if (x.found && !w.engines[x.id].on && !w.touched) w.engines[x.id] = { on: true, model: x.best }; renderWizard(); }) }, 'look again'));
    } else if (kind === 'project') {
      title = 'Where is the code?';
      lead = 'Every developer gets a copy of this folder on a branch of their own, so nobody steps on anybody.';
      if (!w.repos) { w.repos = []; source.repos().then((list) => { w.repos = list; if (ui.wizard === w) renderWizard(); }); }
      if (!w.hub) { w.hub = { loading: true, repos: [] }; source.github().then((g) => { w.hub = g; if (ui.wizard === w) renderWizard(); }); }
      const onHub = w.project && w.project.github;
      const browse = (at) => source.folders(at).then((f) => { w.browse = f; if (ui.wizard === w) renderWizard(); });
      const custom = w.project && !onHub && !w.repos.some((r) => r.path === w.project);
      body = [cap(w.hub.loading ? 'your projects on GitHub · looking…' : w.hub.ready ? `your projects on GitHub · signed in as ${w.hub.user}` : 'your projects on GitHub'),
        w.hub.ready ? h('div', { class: 'choices hub' }, w.hub.repos.slice(0, w.moreHub ? 100 : 8).map((r) => r.company
            ? h('div', { class: 'choice taken' }, h('b', null, r.name), h('small', null, `${r.company.name} is its company`))
            : choice(onHub === r.id, () => { w.project = { github: r.id }; renderWizard(); }, h('b', null, r.name, h('em', null, r.private ? 'private' : 'public')), h('small', null, r.about || r.id))),
          w.hub.repos.length > 8 && !w.moreHub ? h('button', { class: 'link', type: 'button', onclick: () => { w.moreHub = true; renderWizard(); } }, `all ${w.hub.repos.length}`) : null,
          w.hub.repos.length ? null : h('p', { class: 'muted' }, 'No projects of yours on GitHub.'))
          : w.hub.loading ? null : h('p', { class: 'muted' }, w.hub.why),
        onHub ? h('p', { class: 'wizard-note' }, `${onHub} is downloaded once to this computer, next to your companies, and your people work on it there. Nothing is sent to GitHub.`) : null,
        cap('on this computer'),
        h('div', { class: 'choices' },
          choice(w.project === null, () => { w.project = null; renderWizard(); }, h('b', null, 'Start with an empty project'), h('small', null, 'A new folder under version control, made for this company.')),
          custom ? choice(true, () => {}, h('b', null, w.project.split(/[\\/]/).pop()), h('small', null, w.project)) : null,
          w.repos.map((r) => choice(w.project === r.path, () => { w.project = r.path; renderWizard(); }, h('b', null, r.name), h('small', null, r.path)))),
        w.browse
          ? h('div', { class: 'browser' },
              h('div', { class: 'browser-head' }, cap(w.browse.path), h('button', { class: 'btn soft', type: 'button', onclick: () => { w.project = w.browse.path; w.browse = null; renderWizard(); } }, 'Use this folder')),
              h('div', { class: 'browser-list' },
                w.browse.parent ? h('button', { class: 'chipbtn', type: 'button', onclick: () => browse(w.browse.parent) }, '.. up') : null,
                w.browse.folders.map((f) => h('button', { class: 'chipbtn' + (f.git ? ' on' : ''), type: 'button', title: f.git ? 'Under version control' : '', onclick: () => browse(f.path) }, f.name))))
          : h('button', { type: 'button', class: 'link', onclick: () => browse(typeof w.project === 'string' ? w.project : undefined) }, 'browse for another folder')];
    } else {
      title = 'Who do you start with?';
      lead = 'Each job gets the engine that fits it: the best subscription model for heavy work, a local one for errands.';
      body = [h('div', { class: 'teams' }, TEAMS.map((t) => {
        const counters = {};
        return choice(t.id === w.team, () => { w.team = t.id; renderWizard(); },
          h('b', null, t.name), h('small', null, t.blurb),
          h('span', { class: 'team-roles' }, t.roles.length ? t.roles.map((rid) => {
            const role = roleById(rid);
            counters[role.weight] = (counters[role.weight] || 0) + 1;
            const pick = C.autoEngine(role, w.engines, counters[role.weight] - 1);
            return h('span', null, h('em', null, role.title), cap(`${engineById(pick.engine).name.toLowerCase()} · ${modelName(pick.engine, pick.model).toLowerCase()}`));
          }) : h('span', null, h('em', null, 'Just you, for now'))));
      }))];
    }

    const anyEngine = Object.values(w.engines).some((x) => x.on);
    const last = w.step === steps.length - 1;
    $wizard.replaceChildren(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-top' },
        h('ol', { class: 'crumbs' }, steps.map((s, i) => h('li', { class: i === w.step ? 'on' : i < w.step ? 'done' : '' }, h('button', { type: 'button', onclick: () => go(i) }, `${i + 1} ${s}`)))),
        source.fresh && state().companies && state().companies.length ? h('button', { class: 'btn soft', type: 'button', onclick: () => source.backCompany() }, `Back to ${state().companies[0].name}`)
          : h('button', { class: 'close', type: 'button', title: 'Close', onclick: closeWizard }, '×')),
      h('div', { class: 'sheet-preview' }, C.emblemCanvas(w.logo, 4), h('span', null, w.name)),
      h('h1', null, title), h('p', { class: 'muted lead' }, lead),
      h('div', { class: 'sheet-body' }, body),
      h('div', { class: 'actions spread' },
        w.step ? h('button', { class: 'btn soft big', type: 'button', onclick: () => go(w.step - 1) }, 'Back') : h('span'),
        w.busy ? h('p', { class: 'wizard-note' }, w.busy) : w.error ? h('p', { class: 'wizard-note bad' }, w.error) : null,
        h('button', { class: 'btn big', type: 'button', disabled: !!w.busy || (kind === 'engines' && !anyEngine), onclick: () => {
          if (!last) return go(w.step + 1);
          if (w.edit) { source.updateCompany({ name: w.name, logo: w.logo }); return closeWizard(); }
          const made = source.createCompany({ name: w.name, logo: w.logo, engines: w.engines, project: w.project, team: TEAMS.find((t) => t.id === w.team).roles });
          if (!made || !made.then) { closeWizard(); return closePanel(); }
          w.busy = w.project && w.project.github ? `Downloading ${w.project.github} from GitHub and setting up the desks…` : 'Setting up the desks…'; w.error = null; renderWizard();
          made.then((r) => { w.busy = null; if (r && r.error) { w.error = r.error; if (ui.wizard === w) renderWizard(); } else { closeWizard(); closePanel(); } });
        } }, last ? (w.edit ? 'Save' : `Open ${w.name}`) : 'Next'))));
  }

  // ---------------------------------------------------------------- wiring

  function syncWorld() {
    view.setStaff(state().employees.map((e) => ({ seat: e.seat, id: e.id, name: e.name, look: e.look, status: e.status, sport: e.soul ? e.soul.sport : null, doing: e.doing ? { ...e.doing, toSeat: e.doing.to && source.get(e.doing.to) ? source.get(e.doing.to).seat : null } : null })));
    const count = {}; for (const t of state().tasks || []) count[t.state] = (count[t.state] || 0) + 1;
    view.boardCount = count;
    const m = state().meeting;
    const seatOf = (id) => { const e = source.get(id); return e ? e.seat : null; };
    view.setMeeting(m ? { presenter: m.presenter && m.presenter !== 'you' ? seatOf(m.presenter) : null, attendees: m.attendees.map(seatOf).filter((x) => x !== null), slide: m.slide, total: m.deck ? m.deck.slides.length : 1 } : null);
  }

  source.on((ev) => {
    watchStaff(); speakNews(ev);
    renderBar();
    renderSheet(false);
    syncWorld();
    renderDock();
    // Do not rebuild a form the founder is choosing in.
    if (ui.mode === 'hire' || (ui.mode === 'employee' && ui.tab === 'profile')) return;
    renderStage();
    if (ev.type === 'entry' && ui.id !== ev.id) return;
    renderPanel();
  });

  // A real company is founded once: the button only belongs to the demo, where starting over costs nothing.
  if (source.demo) document.getElementById('new-company').addEventListener('click', () => openWizard(0));
  else document.getElementById('new-company').remove();
  $company.addEventListener('click', () => openWizard(0, true));
  $roomBtn.addEventListener('click', () => view.walkToRoom());
  $boardBtn.addEventListener('click', () => openSheet('board'));
  const $firms = document.getElementById('companies-btn');
  if (source.demo) $firms.remove(); else $firms.addEventListener('click', () => openSheet('companies'));
  document.getElementById('book-btn').addEventListener('click', () => openSheet('book'));
  $bellBtn.addEventListener('click', () => { alerts.on = !alerts.on; remember('alerts', alerts.on); if (alerts.on) { beep(); try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch { /* no notices here */ } } renderBar(); });
  $voiceBtn.addEventListener('click', () => { voice.speak = !voice.speak; remember('speak', voice.speak); if (!voice.speak && window.speechSynthesis) speechSynthesis.cancel(); renderBar(); });
  watchStaff(); speakNews();
  // they answer in your language: the one this browser is set to, unless you write to them in another
  if (!source.demo && source.setSettings && state().settings.lang !== navigator.language) source.setSettings({ lang: navigator.language });
  view.minimap($map);
  setInterval(() => { view.minimap($map); leftTheDesk(); }, 200);
  setInterval(renderBar, 30000); // the clock
  $map.addEventListener('click', (ev) => { const r = $map.getBoundingClientRect(); view.walkToMap((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height); });
  document.getElementById('zoom-in').addEventListener('click', () => view.zoomBy(1));
  document.getElementById('zoom-out').addEventListener('click', () => view.zoomBy(-1));
  syncWorld();
  renderBar();
  renderHint(null);

  // Deep links: #seat=3, #seat=7&tab=work, #room, #room=pricing, #room=standup, #new or #new=2
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.has('seat')) {
    const seat = Number(params.get('seat'));
    if (C.SEATS[seat]) { view.teleportToSeat(seat); openSeat(seat); if (params.get('tab')) ui.tab = params.get('tab'); }
  }
  if (params.has('room')) {
    view.teleportToRoom();
    openStage();
    const what = params.get('room');
    if (state().decks.some((d) => d.id === what)) source.startShow(what);
    else if (what === 'speak') { stage.compose = ''; renderStage(); }
    else if (what === 'present') source.present('We ship on Friday\nThe pricing page goes live\nInvoices handle EU VAT\n\nWhat I need from you\nTell me today if something blocks you', state().employees.map((e) => e.id));
    else if (what) source.callMeeting(what, state().employees.map((e) => e.id));
  }
  renderPanel();
  if (source.fresh) openWizard(0);
  if (params.has('board')) openSheet('board');
  if (params.has('companies') && !source.demo) openSheet('companies');
  if (params.has('book')) openSheet('book');
  if (params.has('play')) { const p = params.get('play'); if (p.length > 1) setTimeout(() => openArena(p[0], p[1]), 0); else openArena(p); } // #play=b picks the players, #play=b2 goes straight to two against two
  if (params.has('new') && (source.demo || source.fresh)) openWizard(Number(params.get('new')) || 0);
  if (params.has('edit')) openWizard(Number(params.get('edit')) || 0, true);
});
