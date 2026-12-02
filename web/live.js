// Live source: the real company, kept by the local server (bin/cubicle.js).
// Same interface as the demo source, so the page does not care which one it has.
(function () {
  'use strict';
  const C = window.Cubicle;

  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    .then((r) => r.json()).catch(() => ({ error: 'The local server did not answer.' }));

  class LiveSource {
    constructor(first) {
      this.demo = false;
      this.listeners = new Set();
      this.transcripts = first.transcripts || {};
      this.take(first);
      this.fresh = !first.company; // nothing founded yet: the page opens the setup
      const stream = new EventSource('/api/events');
      stream.onmessage = (msg) => {
        const ev = JSON.parse(msg.data);
        if (ev.type === 'state') { this.take(ev.state); this.emit(); }
        else if (ev.type === 'entry') { (this.transcripts[ev.id] ||= []).push(ev.entry); this.emit({ type: 'entry', id: ev.id }); }
      };
      stream.onerror = () => { this.offline = true; this.emit(); };
      stream.onopen = () => { if (this.offline) { this.offline = false; fetch('/api/state').then((r) => r.json()).then((s) => { this.transcripts = s.transcripts; this.take(s); this.emit(); }); } };
    }

    /** Adopt what the server says, and rebuild what only a browser can hold (the logo picture). */
    take(s) {
      C.DETECTED.splice(0, C.DETECTED.length, ...s.detected);
      this.detected = s.detected;
      this.engines = s.engines || {};
      this.employees = s.employees || [];
      this.meeting = s.meeting || null;
      this.decks = s.decks || [];
      this.companies = s.companies || []; this.companyId = s.companyId || null;
      Object.assign(this, { tasks: s.tasks || [], settings: s.settings || {}, checks: s.checks || [], handbook: s.handbook || '', usage: s.usage || { today: {} }, notices: s.notices || [] });
      const co = s.company || { name: 'Your company', logo: { emblem: 0, tile: 0 }, project: null };
      const logo = co.logo || { emblem: 0, tile: 0 };
      if (logo.image) {
        if (this.logoImage === logo.image && this.logoPix) logo.pix = this.logoPix;
        else {
          this.logoImage = logo.image; this.logoPix = null;
          const img = new Image();
          img.onload = () => { const pix = document.createElement('canvas'); pix.width = pix.height = 24; pix.getContext('2d').drawImage(img, 0, 0, 24, 24); this.logoPix = pix; if (this.company.logo.image === img.src) { this.company.logo.pix = pix; this.emit(); } };
          img.src = logo.image;
        }
        logo.emblem = 0; logo.tile = 0; // shown until the picture is ready
      }
      this.company = { ...co, logo };
      for (const e of this.employees) {
        this.transcripts[e.id] ||= [];
        if (!e.soul) { e.soul = C.makeSoul(C.seedOf(e.id)); post('/api/staff/update', { id: e.id, soul: e.soul }); } // hired before people had one
      }
    }

    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(what) { for (const fn of this.listeners) fn(what || { type: 'state' }); }
    getState() { return { company: this.company, employees: this.employees, engines: this.engines, detected: this.detected, decks: this.decks, companies: this.companies, companyId: this.companyId, tasks: this.tasks, settings: this.settings, checks: this.checks, handbook: this.handbook, usage: this.usage, notices: this.notices, meeting: this.meeting, demo: false, offline: this.offline }; }
    get(id) { return this.employees.find((e) => e.id === id); }
    transcript(id) { return this.transcripts[id] || []; }

    send(id, text) { post('/api/staff/send', { id, text }); }
    read(id) { const e = this.get(id); if (!e) return; post('/api/staff/read', { id }); if (e.status === 'needs_you') { e.status = 'idle'; e.activity = ''; this.emit(); } }
    decide(id, pending, decision) { post('/api/staff/decide', { id, pending, decision }); }
    stop(id) { post('/api/staff/stop', { id }); }
    merge(id) { post('/api/staff/merge', { id }); }
    resolve(id) { post('/api/staff/resolve', { id }); }
    askDeck(id) { post('/api/staff/present', { id }); }
    afresh(id) { post('/api/staff/afresh', { id }); }
    forget(id, at) { post('/api/staff/forget', { id, at }); }
    diff(id, file) { return fetch(`/api/staff/diff?id=${encodeURIComponent(id)}&path=${encodeURIComponent(file)}`).then((r) => r.json()).catch(() => ({ text: '' })); }
    check(id) { post('/api/staff/check', { id }); }
    addTask(task) { post('/api/tasks/add', task); }
    moveTask(move) { post('/api/tasks/move', move); }
    setSettings(s) { Object.assign(this.settings, s); post('/api/settings', s); this.emit(); }
    setHandbook(text) { this.handbook = text; post('/api/handbook', { text }); }
    askHandbook(id) { post('/api/handbook/ask', { id }); }

    staffBody(seat, data, id) {
      const role = C.roleById(data.role);
      return { id, seat, name: data.name, look: data.look, role: data.role, title: role.title, brief: role.blurb, engine: data.engine, model: data.model, permission: data.permission, soul: data.soul || C.makeSoul(C.seedOf(id || data.name + seat)) };
    }

    hire(seat, data) {
      const id = 'e' + Math.random().toString(36).slice(2, 10);
      const body = this.staffBody(seat, data, id);
      this.employees.push({ ...body, status: 'idle', activity: '', pending: [], changes: [], branch: null }); // shown at once; the server confirms a moment later
      this.transcripts[id] = [];
      post('/api/hire', body);
      this.emit();
      return id;
    }

    update(id, data) { const role = data.role ? C.roleById(data.role) : null; post('/api/staff/update', { id, ...data, ...(role ? { title: role.title, brief: role.blurb } : {}) }); }
    fire(id) { this.employees = this.employees.filter((e) => e.id !== id); post('/api/staff/fire', { id }); this.emit(); }

    logoBody(logo) { return logo.pix ? { image: logo.pix.toDataURL('image/png') } : { emblem: logo.emblem, tile: logo.tile }; }
    updateCompany({ name, logo }) { post('/api/company/update', { name, logo: this.logoBody(logo) }); }

    /** Found the company: the people are chosen here (names, faces, an engine each), the server sets them up. */
    createCompany({ name, logo, engines, team, project }) {
      const people = C.suggestPeople(team.length, []), taken = new Set(), counters = {}, staff = [];
      team.forEach((roleId, i) => {
        const role = C.roleById(roleId);
        const seat = C.SEATS.findIndex((s, si) => s.room === role.room && !taken.has(si));
        if (seat < 0) return;
        taken.add(seat);
        counters[role.weight] = (counters[role.weight] || 0) + 1;
        staff.push(this.staffBody(seat, { name: people[i].name, look: people[i].look, role: roleId, permission: roleId === 'secretary' ? 'ask' : 'edits', ...C.autoEngine(role, engines, counters[role.weight] - 1) }));
      });
      this.transcripts = {};
      return post('/api/company', { name, logo: this.logoBody(logo), engines, project: project || null, staff }).then((r) => { if (!r.error) this.fresh = false; return r; });
    }

    // the meeting room
    startShow(deck) { post('/api/meeting/show', { deck }); }
    callMeeting(topic, ids) { const t = C.TOPICS.find((x) => x.id === topic) || C.TOPICS[0]; post('/api/meeting/start', { kind: 'meet', title: t.name, ids }); }
    present(text, ids) { post('/api/meeting/start', { kind: 'present', text, ids }); }
    slide(step) { post('/api/meeting/slide', { step }); }
    sayInRoom(text, to) { post('/api/meeting/say', { text, to }); }
    played(result) { post('/api/staff/played', result); }
    endMeeting() { post('/api/meeting/end'); }

    lookAgain() { return post('/api/detect'); }
    // the founder's projects on GitHub, and the companies kept on this computer
    github(fresh) { return fetch('/api/github' + (fresh ? '?fresh=1' : '')).then((r) => r.json()).catch(() => ({ ready: false, why: 'The local server did not answer.', repos: [] })); }
    openCompany(id) { return post('/api/companies/open', { id }).then(() => location.reload()); }
    newCompany() { return post('/api/companies/new').then(() => { location.hash = ''; location.reload(); }); }
    backCompany() { return post('/api/companies/back').then(() => location.reload()); }
    repos() { return fetch('/api/repos').then((r) => r.json()).then((d) => d.repos || [], () => []); }
    folders(path) { return fetch('/api/folders' + (path ? '?path=' + encodeURIComponent(path) : '')).then((r) => r.json()); }
  }

  /** The real company when the page is served by Cubicle on this computer, the demo otherwise. */
  C.connect = async function () {
    if (new URLSearchParams(location.search).has('demo')) return new C.DemoSource(); // ?demo: the sample company, even when your own is running here
    if (location.protocol.startsWith('http')) {
      try {
        const r = await fetch('/api/state');
        if (r.ok) return new LiveSource(await r.json());
      } catch { /* no server behind this page */ }
    }
    return new C.DemoSource();
  };
})();
