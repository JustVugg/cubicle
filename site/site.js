// Landing page: the live campus in the hero, three live scenes, and the setup preview.
(function () {
  'use strict';
  const C = window.Cubicle;
  C.installDither();
  const source = new C.DemoSource();
  const staff = () => source.getState().employees.map((e) => ({ seat: e.seat, id: e.id, name: e.name, look: e.look, status: e.status }));
  const co = source.getState().company, tile = C.TILES[co.logo.tile];
  const company = { name: co.name, rows: C.EMBLEMS[co.logo.emblem], bg: tile.bg, fg: tile.fg };

  const views = [new C.WorldView(document.getElementById('hero-world'), {
    hero: true, lively: true,
    arrowKeys: false,
    onTalk: (seat) => { location.href = '../web/index.html?demo#seat=' + seat; },
  })];
  for (const el of document.querySelectorAll('.scene')) {
    const [x, y] = el.dataset.focus.split(',').map(Number);
    const view = new C.WorldView(el, { interactive: false, lively: true, focus: { x, y }, zoom: 2 });
    if (el.dataset.meeting) { // someone is presenting in this one
      let slide = 0;
      const show = () => view.setMeeting({ presenter: 2, attendees: [1, 3, 8, 10], slide: slide++ % 3, total: 3 });
      show(); setInterval(show, 3200);
    }
    views.push(view);
  }
  views.push(new C.WorldView(document.getElementById('foot-world'), { interactive: false, lively: true, focus: { x: 41, y: 15.3 }, zoom: 2, fadeTop: true }));
  const sync = () => views.forEach((v) => { v.setCompany(company); v.setStaff(staff()); });
  source.on(sync);
  sync();

  // ---- setup preview, built from the same pieces the app uses
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
  const bold = (t) => el('b', '', t);

  document.getElementById('demo-names').append(
    ...['Northwind Labs', 'Papermill & Co.', 'Quietforge', 'Lanternyard Studio'].map((n, i) => el('div', 'choice' + (i === 0 ? ' on' : ''), bold(n))));

  const logos = el('div', 'logo-grid');
  [[0, 0], [3, 1], [4, 2], [2, 3], [6, 5], [10, 0]].forEach(([emblemIdx, tile], i) => logos.append(el('div', 'choice' + (i === 0 ? ' on' : ''), C.emblemCanvas({ emblem: emblemIdx, tile }, 4))));
  document.getElementById('demo-logos').append(logos);

  document.getElementById('demo-engines').append(...C.DETECTED.slice(0, 5).map((e) => {
    const sw = el('span', 'switch' + (e.found ? ' on' : ''), el('i', ''));
    return el('div', 'mini-row' + (e.found ? '' : ' off'), sw, e.name, el('span', 'cap', e.found ? (e.kind === 'subscription' ? 'found' : 'running') : 'not found'));
  }));

  const lineup = el('div', 'lineup');
  C.suggestPeople(5, []).forEach((p) => lineup.append(C.figure(p.look)));
  document.getElementById('demo-team').append(el('div', 'choice on', bold('Product team')), lineup);
})();
