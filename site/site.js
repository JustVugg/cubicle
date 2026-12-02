// The landing page: the demo company living on the campus behind the headline.
(function () {
  'use strict';
  const C = window.Cubicle;
  C.installDither();
  const source = new C.DemoSource();
  const co = source.getState().company, tile = C.TILES[co.logo.tile];
  const view = new C.WorldView(document.getElementById('hero-world'), {
    hero: true, lively: true, arrowKeys: false,
    onTalk: (seat) => { location.href = '../web/index.html#seat=' + seat; },
  });
  const sync = () => {
    view.setCompany({ name: co.name, rows: C.EMBLEMS[co.logo.emblem], bg: tile.bg, fg: tile.fg });
    view.setStaff(source.getState().employees.map((e) => ({ seat: e.seat, id: e.id, name: e.name, look: e.look, status: e.status })));
  };
  source.on(sync);
  sync();
})();
