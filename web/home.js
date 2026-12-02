// The first screen: which company to walk into, or found one. Behind it, the open company's campus, living.
window.Cubicle.connect().then(function (source) {
  'use strict';
  const C = window.Cubicle;
  C.installDither();
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.flat().filter((k) => k !== null && k !== undefined)); return n; };
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const go = () => { location.href = 'index.html'; };

  // close enough to see the people, centred on the offices and the sign
  const view = new C.WorldView($('home-world'), { interactive: false, planned: !source.demo, lively: source.demo, focus: { x: 39, y: 10 }, zoom: Math.max(2, Math.min(4, Math.round(innerHeight / 300))) });

  function render() {
    const s = source.getState(), firms = source.demo ? [] : s.companies || [];
    const co = s.company, tile = C.TILES[(co.logo.tile || 0) % C.TILES.length];
    if (firms.length) view.setCompany({ name: co.name, rows: co.logo.pix ? null : C.EMBLEMS[co.logo.emblem], bg: tile.bg, fg: tile.fg, pix: co.logo.pix });
    else { const d = new C.DemoSource().getState().company, t = C.TILES[d.logo.tile]; view.setCompany({ name: d.name, rows: C.EMBLEMS[d.logo.emblem], bg: t.bg, fg: t.fg }); }
    view.setStaff((firms.length ? s.employees : new C.DemoSource().getState().employees).map((e) => ({ seat: e.seat, id: e.id, name: e.name, look: e.look, status: e.status, sport: e.soul ? e.soul.sport : null, doing: e.doing || null })));

    $('home-title').replaceChildren(...(firms.length ? ['Welcome back'] : ['Build a company', el('br'), 'out of agents']));
    $('home-sub').textContent = firms.length ? `${firms.length === 1 ? 'Your company is' : `Your ${firms.length} companies are`} going on with their day. Walk in, or found another one for another project.`
      : 'Each person gets a desk and a branch of your project, and runs on what you already have. It takes a minute.';
    const card = (c) => el('button', 'firm', C.emblemCanvas(c.logo && !c.logo.image ? c.logo : { emblem: 0, tile: 0 }, 3),
      el('span', '', el('b', '', c.name), el('span', 'cap', c.github ? `github · ${c.github}` : 'a folder on this computer'),
        el('small', '', `${c.people} ${c.people === 1 ? 'person' : 'people'}${c.working ? ` · ${c.working} working` : ''}${c.waiting ? ` · ${c.waiting} waiting for you` : ''}`)),
      el('em', '', 'walk in'));
    const list = firms.map((c) => { const b = card(c); b.onclick = () => post('/api/companies/open', { id: c.id }).then(go); return b; });
    const found = el('button', 'firm new' + (firms.length ? '' : ' first'), el('i', '', '+'), el('span', '', el('b', '', firms.length ? 'Found another company' : 'Found your company'), el('span', 'cap', firms.length ? 'for another project' : 'name, logo, engines, the project, the team')));
    found.onclick = () => (source.demo ? (location.href = 'index.html#new') : post('/api/companies/new').then(go));
    $('home-firms').replaceChildren(...list, found);

    const engines = (s.detected || []).filter((d) => d.kind !== 'hosted');
    $('home-engines').replaceChildren(...(source.demo ? [el('span', 'off', 'open Cubicle with node bin/cubicle.js to see yours')]
      : engines.map((d) => el('span', d.found ? '' : 'off', d.found ? el('i', '') : null, d.name, d.found ? '' : ' · not here'))));
  }
  source.on(render);
  render();
});
