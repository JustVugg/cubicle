// The campus: lawn, buildings, pond, the walking founder and the staff.
// Coordinates are in tiles of the campus; the lawn continues past its edges.
(function () {
  'use strict';
  const { RAMP, WARM, PAPER, ACCENT, ACCENT_DARK, K, W, R, dither, sprite, blit, drawText, textWidth } = window.Cubicle;

  const T = 16, CW = 76, CH = 20;
  const MX = 34, MYT = 20, MYB = 12; // lawn painted around the campus, in tiles
  const GATE = [32, 33];
  const SPAWN = { x: 32, y: 17 };

  // ---------------------------------------------------------------- layout

  const BUILDINGS = [
    { id: 'eng', name: 'engineering', x0: 2, x1: 20, y0: 0, y1: 10, doors: [18, 19], floor: 'carpet' },
    { id: 'front', name: 'front office', x0: 25, x1: 34, y0: 3, y1: 10, doors: [29, 30], floor: 'tile' },
    { id: 'studio', name: 'studio', x0: 39, x1: 52, y0: 2, y1: 10, doors: [40, 41], floor: 'wood' },
    { id: 'ops', name: 'ops', x0: 54, x1: 64, y0: 3, y1: 10, doors: [55, 56], floor: 'concrete' },
    { id: 'meet', name: 'meeting room', x0: 66, x1: 74, y0: 3, y1: 10, doors: [67, 68], floor: 'carpet' },
  ];
  // Seat 0 is the front desk. Then engineering (6), studio (3), ops (2).
  const SEATS = [{ x: 30, y: 6, kind: 'reception', room: 'front' }];
  for (const sy of [3, 7]) for (const sx of [5, 10, 15]) SEATS.push({ x: sx, y: sy, kind: 'cubicle', room: 'eng' });
  for (const sx of [42, 46, 50]) SEATS.push({ x: sx, y: 5, kind: 'open', room: 'studio' });
  for (const sx of [58, 62]) SEATS.push({ x: sx, y: 6, kind: 'ops', room: 'ops' });

  const PART_COLS = [3, 8, 13, 18];
  const PANEL_ROW = 6;
  const PLAZA = { x0: 35, x1: 38, y0: 6, y1: 10 };
  const POND = { cx: 10.5, cy: 16.4, rx: 5.6, ry: 2.2 };
  const COURT = { x0: 50, x1: 59, y0: 14, y1: 17 };      // beach volleyball
  const HOOPS = { x0: 66, x1: 72, y0: 14, y1: 17 };      // half a basketball court, hoop at the right end
  const HOOP = { x: 71.6, y: 15.1 };
  // The meeting room: people stand around the table, the presenter by the screen, the founder at the head.
  const MEET = {
    x0: 67, x1: 73, y0: 6, y1: 9,
    places: [{ x: 69, y: 7 }, { x: 71, y: 7 }, { x: 70, y: 9, face: 'up' }, { x: 72, y: 9, face: 'up' }, { x: 68, y: 9, face: 'up' }, { x: 73, y: 8, face: 'left' }, { x: 68, y: 6 }, { x: 70, y: 6 }],
    presenter: { x: 73, y: 6, face: 'down' },
    founder: { x: 67, y: 8 },
    screen: { x: 68 * T + 2, y: 3 * T + 8, w: 76, h: 25 },
  };
  const inRoom = (x, y) => x >= MEET.x0 && x <= MEET.x1 && y >= MEET.y0 && y <= MEET.y1;
  const MONUMENT = { x: 35, y: 14, w: 13 };              // the company sign by the gate path
  const inPond = (x, y, grow) => ((x - POND.cx) / (POND.rx + (grow || 0))) ** 2 + ((y - POND.cy) / (POND.ry + (grow || 0))) ** 2 <= 1;

  const FURNITURE = [
    { kind: 'sofa', x: 26, y: 6, w: 3 }, { kind: 'cooler', x: 32, y: 6 }, { kind: 'plant', x: 33, y: 6 },
    { kind: 'sofa', x: 44, y: 9, w: 3 }, { kind: 'plant', x: 51, y: 9 }, { kind: 'plant', x: 40, y: 5 },
    { kind: 'rack', x: 55, y: 6 }, { kind: 'rack', x: 56, y: 6 },
    { kind: 'flag', x: 38, y: 6 }, { kind: 'kiosk', x: 35, y: 6, w: 2 }, { kind: 'picnic', x: 36, y: 8, w: 2 },
    { kind: 'bikes', x: 34, y: 17, w: 3 }, { kind: 'hoop', x: 72, y: 15 },
    { kind: 'mtable', x: 68, y: 8, w: 5 }, { kind: 'plant', x: 67, y: 6 },
    { kind: 'pine', x: 68, y: 1 }, { kind: 'tree', x: 72, y: 1 }, { kind: 'pine', x: 65, y: 7 }, { kind: 'pine', x: 74, y: 15 }, { kind: 'bush', x: 65, y: 16 }, { kind: 'lamp', x: 70, y: 13 },
    { kind: 'bench', x: 17, y: 14, w: 2 }, { kind: 'bench', x: 47, y: 16, w: 2 },
    { kind: 'lamp', x: 23, y: 13 }, { kind: 'lamp', x: 48, y: 13 }, { kind: 'lamp', x: 61, y: 13 },
    { kind: 'monument', x: MONUMENT.x, y: MONUMENT.y, w: MONUMENT.w }, { kind: 'pingpong', x: 25, y: 15, w: 2 },
    { kind: 'tree', x: 2, y: 14 }, { kind: 'pine', x: 3, y: 18 }, { kind: 'tree', x: 20, y: 17 }, { kind: 'pine', x: 22, y: 14 },
    { kind: 'tree', x: 41, y: 17 }, { kind: 'pine', x: 48, y: 18 }, { kind: 'tree', x: 62, y: 15 }, { kind: 'tree', x: 63, y: 18 },
    { kind: 'pine', x: 29, y: 18 }, { kind: 'bush', x: 12, y: 13 }, { kind: 'bush', x: 49, y: 15 },
    // back gardens, between and behind the buildings
    { kind: 'tree', x: 22, y: 4 }, { kind: 'pine', x: 23, y: 8 }, { kind: 'bush', x: 21, y: 9 }, { kind: 'pine', x: 21, y: 6 },
    { kind: 'tree', x: 36, y: 3 }, { kind: 'pine', x: 38, y: 4 }, { kind: 'bush', x: 35, y: 5 },
    { kind: 'pine', x: 53, y: 6 }, { kind: 'bush', x: 53, y: 9 }, { kind: 'tree', x: 28, y: 1 }, { kind: 'pine', x: 32, y: 2 },
    { kind: 'pine', x: 42, y: 1 }, { kind: 'tree', x: 47, y: 0 }, { kind: 'pine', x: 51, y: 1 }, { kind: 'tree', x: 58, y: 1 }, { kind: 'pine', x: 62, y: 2 },
    { kind: 'pine', x: 1, y: 5 }, { kind: 'tree', x: 0, y: 9 },
  ];
  // Where people stand when they take a break. The founder talks to them from the tile below.
  const BREAK_SPOTS = [
    { x: 52, y: 15, face: 'right', game: 'vL' }, { x: 57, y: 16, face: 'left', game: 'vR' }, { x: 16, y: 15, at: 'pond', face: 'left' },
    { x: 68, y: 15, face: 'right', game: 'b' }, { x: 35, y: 7, face: 'up', at: 'coffee' },
    { x: 24, y: 15, face: 'right', game: 'pL' }, { x: 27, y: 15, face: 'left', game: 'pR' },
    { x: 51, y: 17, face: 'right', game: 'vL' }, { x: 58, y: 14, face: 'left', game: 'vR' }, { x: 69, y: 17, face: 'right', game: 'b' },
    { x: 15, y: 13, at: 'pond' }, { x: 18, y: 16, at: 'pond', face: 'left' }, { x: 38, y: 8, at: 'coffee' }, { x: 39, y: 16, at: 'bench' }, { x: 45, y: 16, at: 'bench' },
  ];

  const blocked = new Uint8Array(CW * CH);
  const setB = (x, y, v) => { if (x >= 0 && y >= 0 && x < CW && y < CH) blocked[y * CW + x] = v; };
  // Everything behind the promenade is garden unless a room opens it up.
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (y <= 10 || x === 0 || x === CW - 1 || y === CH - 1) setB(x, y, 1);
  for (const gx of GATE) setB(gx, CH - 1, 0);
  for (const b of BUILDINGS) {
    for (let y = b.y0 + 3; y < b.y1; y++) for (let x = b.x0 + 1; x < b.x1; x++) setB(x, y, 0);
    for (const d of b.doors) setB(d, b.y1, 0);
  }
  for (let y = PLAZA.y0; y <= PLAZA.y1; y++) for (let x = PLAZA.x0; x <= PLAZA.x1; x++) setB(x, y, 0);
  for (const s of SEATS) { setB(s.x, s.y, 2); for (let dx = -1; dx <= 1; dx++) setB(s.x + dx, s.y + 1, 1); }
  for (const c of PART_COLS) for (const y of [3, 4, PANEL_ROW, PANEL_ROW + 1, PANEL_ROW + 2]) setB(c, y, 1);
  for (let x = PART_COLS[0]; x <= PART_COLS[PART_COLS.length - 1]; x++) setB(x, PANEL_ROW, 1);
  for (const f of FURNITURE) for (let i = 0; i < (f.w || 1); i++) setB(f.x + i, f.y, 1);
  for (let y = 12; y < CH; y++) for (let x = 0; x < CW; x++) if (inPond(x + 0.5, y + 0.5, 0.25)) setB(x, y, 1);

  const inside = (x, y) => x >= 0 && y >= 0 && x < CW && y < CH;
  const isFree = (x, y) => inside(x, y) && blocked[y * CW + x] === 0;
  const isOutdoor = (x, y) => y > 10 || (x >= PLAZA.x0 && x <= PLAZA.x1 && y >= PLAZA.y0);
  const SCRUM = { x: 41, y: 12 }; // where the company board stands, on the lawn by the plaza
  const RACK = { x0: 34, x1: 36, y: 17 }; // company bikes by the gate
  const deskSpot = (seat) => ({ x: SEATS[seat].x, y: SEATS[seat].y + 2 });

  /** Shortest path between tiles (list after the start), or null. `open` is one extra tile allowed, e.g. the walker's own chair. */
  function findPath(from, to, open, outdoorOnly) {
    const ok = (x, y) => (isFree(x, y) && (!outdoorOnly || isOutdoor(x, y))) || (open && open.x === x && open.y === y);
    if (!ok(to.x, to.y)) return null;
    const prev = new Int32Array(CW * CH).fill(-1);
    const start = from.y * CW + from.x, goal = to.y * CW + to.x;
    const queue = [start];
    prev[start] = start;
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi];
      if (cur === goal) break;
      const cx = cur % CW, cy = (cur / CW) | 0;
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const nx = cx + dx, ny = cy + dy, ni = ny * CW + nx;
        if (inside(nx, ny) && prev[ni] < 0 && ok(nx, ny)) { prev[ni] = cur; queue.push(ni); }
      }
    }
    if (prev[goal] < 0) return null;
    const path = [];
    for (let cur = goal; cur !== start; cur = prev[cur]) path.unshift({ x: cur % CW, y: (cur / CW) | 0 });
    return path;
  }

  // Keep only break spots that can actually be walked to and talked at.
  const SPOTS = BREAK_SPOTS.filter((s) => isFree(s.x, s.y) && isFree(s.x, s.y + 1) && findPath(SPAWN, s));
  SEATS.forEach((s, i) => {
    if (!findPath(SPAWN, deskSpot(i))) console.error('cubicle: desk', i, 'cannot be reached');
    if (s.kind !== 'reception' && !findPath(deskSpot(i), s, s)) console.error('cubicle: chair', i, 'is walled in');
  });

  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // ---------------------------------------------------------------- people
  // People are warm: skin and hair come from the cream ramp. Shirts take either.

  const SKINS = [5.1, 4.1, 2.7];
  const HAIRS = [0.3, 1.4, 3.3, 5.7];
  const SHIRTS = [['g', 0.8], ['g', 2], ['g', 3.6], ['w', 5.7], ['w', 2.6]];
  const HAIR_STYLES = ['Short', 'Long', 'Bun', 'Curly', 'Buzz', 'Cap'];
  const EXTRAS = ['None', 'Glasses', 'Headphones'];
  const FOUNDER = { skin: 0, hair: 1, style: 0, shirt: 0, extra: 0, accent: true };
  const tone = (ramp, v) => (ramp === 'w' ? W(Math.max(0, v)) : Math.max(0, v));

  function randomLook(seed) {
    const next = rng((seed + 1) * 2654435761);
    const pick = (n) => Math.floor(next() * n) % n;
    next();
    return { skin: pick(SKINS.length), hair: pick(HAIRS.length), style: pick(HAIR_STYLES.length), shirt: pick(SHIRTS.length), extra: pick(5) > 2 ? pick(2) + 1 : 0 };
  }

  // A person is drawn in a 16x24 box; (0,0) is the top-left of the head.
  function drawPerson(g, look, pose, frame, face) {
    const skin = SKINS[look.skin % SKINS.length];
    const sk = W(skin), hr = W(HAIRS[look.hair % HAIRS.length]);
    const [ramp, sv] = SHIRTS[look.shirt % SHIRTS.length];
    const sh = look.accent ? ACCENT : tone(ramp, sv);
    const sh2 = look.accent ? ACCENT_DARK : tone(ramp, sv - 0.9);
    const pants = W(1), shoe = 0;
    const y0 = pose === 'walk' && frame === 1 ? 1 : 0;
    const y1 = y0 + 11, y2 = y1 + 6;

    if (pose === 'stand') {
      R(g, pants, 5, y2, 2, 5); R(g, pants, 9, y2, 2, 5);
      R(g, shoe, 4, y2 + 5, 3, 2); R(g, shoe, 9, y2 + 5, 3, 2);
    } else if (pose === 'walk') {
      const a = frame === 0 ? 5 : 3, b = frame === 0 ? 3 : 5;
      R(g, pants, 5, y2, 2, a); R(g, shoe, 4, y2 + a, 3, 2);
      R(g, pants, 9, y2, 2, b); R(g, shoe, 9, y2 + b, 3, 2);
    }
    R(g, sh, 4, y1, 8, 6); R(g, sh2, 4, y1 + 5, 8, 1);
    if (pose === 'sit' && frame < 2) { // typing
      R(g, sh, 2, y1, 2, 3); R(g, sh, 12, y1, 2, 3);
      R(g, sk, 3, y1 + 3 + (frame ? 1 : 0), 2, 2); R(g, sk, 11, y1 + 3 + (frame ? 0 : 1), 2, 2);
    } else {
      const sw = pose === 'walk' ? (frame ? 1 : -1) : 0;
      R(g, sh, 2, y1 + Math.max(0, sw), 2, 4); R(g, sk, 2, y1 + 4 + Math.max(0, sw), 2, 2);
      R(g, sh, 12, y1 + Math.max(0, -sw), 2, 4); R(g, sk, 12, y1 + 4 + Math.max(0, -sw), 2, 2);
    }
    R(g, sk, 4, y0 + 2, 8, 9); R(g, sk, 3, y0 + 3, 10, 7); R(g, W(skin - 0.8), 4, y0 + 10, 8, 1);
    const st = look.style % HAIR_STYLES.length;
    if (face === 'up') {
      R(g, hr, 4, y0, 8, 10); R(g, hr, 3, y0 + 1, 10, 8);
    } else if (st === 5) { // cap
      R(g, sh2, 4, y0, 8, 3); R(g, sh2, 3, y0 + 1, 10, 3); R(g, 0.4, 3, y0 + 4, 11, 1);
      R(g, hr, 3, y0 + 5, 1, 2); R(g, hr, 12, y0 + 5, 1, 2);
    } else if (st === 4) { // buzz
      R(g, hr, 4, y0, 8, 2); R(g, hr, 3, y0 + 1, 10, 2);
    } else {
      R(g, hr, 4, y0, 8, 3); R(g, hr, 3, y0 + 1, 10, 3);
      R(g, hr, 3, y0 + 4, 1, 2); R(g, hr, 12, y0 + 4, 1, 2);
    }
    if (face !== 'up') {
      if (st === 1) { R(g, hr, 2, y0 + 3, 2, 9); R(g, hr, 12, y0 + 3, 2, 9); }
      if (st === 3) { R(g, hr, 2, y0 + 1, 1, 5); R(g, hr, 13, y0 + 1, 1, 5); R(g, hr, 5, y0 - 1, 2, 1); R(g, hr, 9, y0 - 1, 2, 1); }
    }
    if (st === 2) R(g, hr, 6, y0 - 2, 4, 3);
    if (face !== 'up') {
      const ex = face === 'left' ? -1 : face === 'right' ? 1 : 0;
      const blink = frame === 3;
      if (look.extra === 1) { R(g, W(6), 4 + ex, y0 + 5, 4, 4); R(g, W(6), 8 + ex, y0 + 5, 4, 4); R(g, 0, 3, y0 + 6, 10, 1); }
      R(g, 0, 5 + ex, y0 + (blink ? 7 : 6), 2, blink ? 1 : 2);
      R(g, 0, 9 + ex, y0 + (blink ? 7 : 6), 2, blink ? 1 : 2);
    }
    if (look.extra === 2) { R(g, 0.3, 4, y0 - 1, 8, 1); R(g, 0.3, 2, y0 + 3, 2, 5); R(g, 0.3, 12, y0 + 3, 2, 5); }
  }

  function personSprite(look, pose, frame, face) {
    const key = `p:${look.accent ? 'a' : ''}${look.skin}:${look.hair}:${look.style}:${look.shirt}:${look.extra || 0}:${pose}:${frame}:${face}`;
    return sprite(key, 16, 24, (g) => drawPerson(g, look, pose, frame, face), { pad: 3 });
  }

  /** Head-and-shoulders portrait canvas for panels and lists. */
  function portrait(look, scale) {
    const s = personSprite(look, 'stand', 0, 'down');
    const c = document.createElement('canvas');
    c.width = 18 * scale; c.height = 18 * scale;
    c.className = 'portrait';
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(s, s.ox - 1, s.oy - 3, 18, 18, 0, 0, 18 * scale, 18 * scale);
    return c;
  }

  /** Full-body canvas at natural size (scale it with CSS). */
  function figure(look) {
    const s = personSprite(look, 'stand', 0, 'down');
    const c = document.createElement('canvas');
    c.width = s.width; c.height = s.height;
    c.className = 'figure';
    c.getContext('2d').drawImage(s, 0, 0);
    return c;
  }

  // ------------------------------------------------------------- furniture
  // Wood, paper and walls are warm; fabric, leaves and screens are green.

  const chairSprite = () => sprite('chair', 12, 12, (g) => {
    R(g, 1.2, 1, 0, 10, 8); R(g, 2, 2, 1, 8, 2); R(g, 0.6, 0, 6, 12, 4); R(g, 0.3, 5, 10, 2, 2);
  });

  function deskSprite(kind, variant, withLaptop) {
    return sprite(`desk:${kind}:${variant}:${withLaptop}`, 48, 19, (g) => {
      const rec = kind === 'reception';
      R(g, W(4.2), 0, 0, 48, 11); R(g, W(5.2), 0, 0, 48, 1);
      R(g, rec ? 1 : W(3.1), 0, 11, 48, 8); R(g, rec ? 0.3 : W(2.1), 0, 18, 48, 1);
      if (rec) {
        R(g, W(6), 37, 2, 7, 6); R(g, W(3), 38, 4, 5, 1); R(g, W(3), 38, 6, 3, 1);
        R(g, ACCENT, 5, 3, 4, 4); R(g, ACCENT_DARK, 5, 6, 4, 1);
      } else {
        R(g, W(2.6), 2, 13, 14, 4); R(g, W(5), 8, 14, 2, 1);
        if (variant % 3 === 0) { R(g, W(6), 38, 3, 4, 5); R(g, 2, 38, 3, 4, 1); R(g, W(6), 42, 4, 1, 2); }
        if (variant % 3 === 1) { R(g, ACCENT, 5, 2, 5, 5); R(g, W(6), 37, 3, 7, 5); R(g, W(3), 38, 5, 5, 1); }
        if (variant % 3 === 2) { R(g, W(2.4), 39, 5, 4, 3); R(g, 2, 38, 1, 6, 4); R(g, 3, 40, 0, 2, 2); }
      }
      if (withLaptop) { R(g, W(5.6), 17, -5, 14, 7); R(g, W(6), 17, -5, 14, 1); R(g, W(3), 16, 2, 16, 1); }
    }, { pad: 6 });
  }

  const FURN = {
    plant: () => sprite('plant', 16, 22, (g) => {
      R(g, W(2.6), 5, 15, 6, 7); R(g, W(3.6), 4, 14, 8, 2);
      R(g, 1, 4, 4, 8, 9); R(g, 2, 1, 7, 5, 6); R(g, 2, 10, 6, 5, 6);
      R(g, 0.5, 7, 0, 3, 6); R(g, 3, 5, 6, 2, 2); R(g, 3, 11, 8, 2, 2);
    }, { pad: 1 }),
    cooler: () => sprite('cooler', 12, 26, (g) => {
      R(g, 4, 2, 0, 8, 11); R(g, 6, 3, 1, 2, 7); R(g, 3, 2, 9, 8, 2);
      R(g, W(6), 1, 11, 10, 15); R(g, W(4), 1, 24, 10, 2); R(g, 1, 3, 15, 2, 2); R(g, ACCENT, 7, 15, 2, 2); R(g, W(4), 2, 19, 8, 1);
    }),
    sofa: () => sprite('sofa', 48, 20, (g) => {
      R(g, 1, 0, 0, 48, 9); R(g, 2, 2, 1, 44, 3);
      R(g, 2, 3, 8, 42, 9); R(g, 2.6, 3, 8, 42, 2); R(g, 1, 24, 9, 1, 8);
      R(g, 0.6, 0, 5, 4, 14); R(g, 0.6, 44, 5, 4, 14); R(g, 0.3, 3, 17, 42, 2);
      R(g, W(5.6), 7, 5, 7, 6); R(g, W(4), 7, 10, 7, 1);
    }),
    rack: () => sprite('rack', 14, 30, (g) => {
      R(g, 0.7, 0, 0, 14, 30); R(g, 1.6, 0, 0, 14, 1);
      for (let i = 0; i < 5; i++) { R(g, 1.5, 2, 3 + i * 5, 10, 3); R(g, 0.3, 2, 6 + i * 5, 10, 1); }
    }),
    flag: () => sprite('flagpole', 4, 44, (g) => { R(g, W(6), 1, 0, 2, 42); R(g, W(3.5), 0, 42, 4, 2); R(g, W(6), 0, 0, 4, 2); }),
    picnic: () => sprite('picnic', 30, 16, (g) => {
      R(g, W(4.2), 2, 0, 26, 8); R(g, W(5.2), 2, 0, 26, 1); R(g, W(3), 2, 8, 26, 2);
      R(g, W(3.6), 0, 11, 30, 3); R(g, W(1.2), 4, 10, 2, 6); R(g, W(1.2), 24, 10, 2, 6);
      R(g, W(6), 8, 2, 4, 4); R(g, ACCENT, 18, 3, 3, 3);
    }),
    bench: () => sprite('bench', 28, 13, (g) => {
      R(g, W(4.2), 0, 0, 28, 5); R(g, W(5.2), 0, 0, 28, 1); R(g, W(3), 0, 2, 28, 1);
      R(g, W(3.6), 0, 6, 28, 4); R(g, W(1.2), 2, 10, 2, 3); R(g, W(1.2), 24, 10, 2, 3);
    }),
    lamp: () => sprite('lamp', 8, 34, (g) => { R(g, 0.5, 3, 6, 2, 28); R(g, 0.5, 1, 32, 6, 2); R(g, W(6), 1, 0, 6, 6); R(g, 0.5, 0, 0, 8, 1); R(g, ACCENT, 2, 2, 4, 3); }),
    kiosk: () => sprite('kiosk', 32, 34, (g) => {
      R(g, W(1.2), 1, 12, 2, 20); R(g, W(1.2), 29, 12, 2, 20);                      // posts
      R(g, W(2.2), 2, 12, 28, 10); R(g, 0.8, 4, 13, 8, 8); R(g, W(5.6), 5, 14, 6, 3);  // back wall, machine
      R(g, W(6), 16, 15, 3, 5); R(g, W(6), 21, 15, 3, 5); R(g, W(6), 26, 16, 2, 4);     // cups
      R(g, W(4.2), 0, 22, 32, 4); R(g, W(5.2), 0, 22, 32, 1); R(g, W(3.1), 1, 26, 30, 8); R(g, W(2.1), 1, 33, 30, 1); // counter
      R(g, ACCENT, 12, 27, 8, 5); R(g, 0, 14, 28, 4, 3); R(g, ACCENT, 15, 29, 2, 1);    // a cup on the front
      for (let i = 0; i < 8; i++) R(g, i % 2 ? W(6) : 2, i * 4, 2, 4, 9);              // striped awning
      R(g, 1, 0, 0, 32, 2); for (let i = 0; i < 8; i++) R(g, i % 2 ? W(5) : 1.4, i * 4, 11, 4, 2);
    }, { pad: 1 }),
    bikes: (count) => sprite('bikes' + count, 46, 18, (g) => {
      R(g, W(1.2), 0, 14, 46, 2); for (let i = 0; i < 4; i++) R(g, W(1.2), 1 + i * 14, 6, 2, 10); // rack
      for (let i = 0; i < count; i++) {
        const x = 3 + i * 14;
        R(g, 0.3, x, 9, 5, 5); R(g, 2.6, x + 1, 10, 3, 3); R(g, 0.3, x + 7, 9, 5, 5); R(g, 2.6, x + 8, 10, 3, 3); // wheels
        R(g, ACCENT, x + 2, 6, 8, 2); R(g, ACCENT, x + 4, 7, 2, 4); R(g, ACCENT, x + 8, 3, 2, 6);               // frame
        R(g, 0.3, x + 1, 4, 4, 2); R(g, 0.3, x + 7, 2, 4, 1);                                                    // saddle, bars
      }
    }, { pad: 1 }),
    bike: () => sprite('bike', 14, 12, (g) => {
      R(g, 0.3, 0, 7, 5, 5); R(g, 2.6, 1, 8, 3, 3); R(g, 0.3, 8, 7, 5, 5); R(g, 2.6, 9, 8, 3, 3);
      R(g, ACCENT, 2, 4, 9, 2); R(g, ACCENT, 5, 5, 2, 4); R(g, ACCENT, 9, 1, 2, 6); R(g, 0.3, 1, 2, 5, 2); R(g, 0.3, 8, 0, 4, 1);
    }, { pad: 1 }),
    hoop: () => sprite('hoop', 14, 34, (g) => {
      R(g, W(1), 9, 10, 3, 24); R(g, W(1), 7, 32, 7, 2);          // pole
      R(g, W(6), 6, 0, 8, 12); R(g, 2, 7, 3, 4, 5); R(g, W(6), 8, 4, 2, 3); // backboard
      R(g, ACCENT, 0, 9, 7, 2); R(g, W(6), 1, 11, 1, 4); R(g, W(6), 3, 11, 1, 5); R(g, W(6), 5, 11, 1, 4); // rim and net
    }, { pad: 1 }),
    mtable: () => sprite('mtable', 80, 19, (g) => {
      R(g, W(4.2), 0, 0, 80, 11); R(g, W(5.2), 0, 0, 80, 1); R(g, W(3.1), 0, 11, 80, 8); R(g, W(2.1), 0, 18, 80, 1);
      R(g, W(6), 8, 3, 8, 5); R(g, W(3), 9, 5, 6, 1); R(g, W(6), 30, 2, 9, 6); R(g, W(3), 31, 4, 7, 1); R(g, W(3), 31, 6, 4, 1);
      R(g, W(6), 52, 3, 4, 5); R(g, 2, 52, 3, 4, 1); R(g, ACCENT, 64, 3, 5, 5); R(g, W(5.6), 44, 4, 5, 3);
    }),
    pingpong: () => sprite('pingpong', 28, 15, (g) => {
      R(g, 2, 0, 0, 28, 9); R(g, 3, 0, 0, 28, 1); R(g, W(6), 0, 4, 28, 1); R(g, 1, 0, 9, 28, 2);
      R(g, W(1.2), 3, 11, 2, 4); R(g, W(1.2), 23, 11, 2, 4);
      R(g, W(6), 13, -3, 2, 12); R(g, W(3.5), 13, -3, 2, 1);
    }, { pad: 4 }),
    bush: () => sprite('bush', 16, 12, (g) => {
      R(g, 1, 2, 2, 12, 9); R(g, 1, 0, 5, 16, 5); R(g, 1, 5, 0, 7, 4);
      R(g, 2.5, 3, 3, 4, 2); R(g, 2.5, 8, 1, 3, 2); R(g, 0.4, 2, 9, 12, 2); R(g, W(6), 11, 5, 1, 1); R(g, ACCENT, 5, 7, 1, 1);
    }),
    tree: () => sprite('tree', 30, 40, (g) => {
      R(g, W(0.7), 13, 28, 4, 12); R(g, W(1.6), 14, 28, 1, 10);
      R(g, 1, 6, 2, 18, 26); R(g, 1, 2, 7, 26, 17); R(g, 1, 0, 11, 30, 9); R(g, 1, 10, 0, 10, 3);
      R(g, 0.35, 16, 16, 12, 9); R(g, 0.35, 12, 22, 12, 6); R(g, 0.35, 22, 10, 6, 8);
      R(g, 2.4, 6, 5, 9, 5); R(g, 2.4, 3, 9, 7, 5); R(g, 2.4, 11, 2, 6, 3); R(g, 3.3, 7, 6, 4, 2); R(g, 2.4, 15, 9, 4, 3);
    }),
    pine: () => sprite('pine', 22, 42, (g) => {
      R(g, W(0.7), 9, 34, 4, 8);
      const tier = (y, w, h) => { for (let i = 0; i < h; i++) { const ww = Math.max(2, Math.round((w * (i + 1)) / h)); R(g, 0.7, 11 - ww / 2, y + i, ww, 1); } };
      tier(0, 8, 9); tier(6, 13, 10); tier(13, 18, 11); tier(21, 22, 13);
      R(g, 1.7, 9, 4, 2, 4); R(g, 1.7, 7, 12, 3, 3); R(g, 1.7, 5, 20, 4, 3); R(g, 1.7, 3, 29, 5, 4);
    }),
  };

  // --------------------------------------------------------------- bubbles

  const BUBBLE_ART = {
    done: ['.....', '....#', '...#.', '#.#..', '.#...'],
    ask: ['.###.', '#...#', '..##.', '.....', '..#..'],
    error: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  };
  function bubbleSprite(kind, step) {
    return sprite(`bubble:${kind}:${step}`, 13, 12, (g) => {
      const bg = kind === 'done' || kind === 'ask' ? ACCENT : 6;
      R(g, bg, 1, 0, 11, 9); R(g, bg, 0, 1, 13, 7); R(g, bg, 5, 9, 3, 1); R(g, bg, 6, 10, 1, 1);
      if (kind === 'work') {
        for (let i = 0; i < 3; i++) R(g, i === step ? 0 : 4, 2 + i * 4, i === step ? 3 : 4, 2, 2);
      } else {
        BUBBLE_ART[kind].forEach((row, j) => { for (let i = 0; i < 5; i++) if (row[i] === '#') R(g, 0, 4 + i, 2 + j, 1, 1); });
      }
    });
  }
  const STATUS_BUBBLE = { working: 'work', needs_you: 'done', blocked: 'ask', error: 'error' };

  // ------------------------------------------------------------ background

  let bgCache = null;
  function buildBackground() {
    if (bgCache) return bgCache;
    const c = bgCache = document.createElement('canvas');
    c.width = (CW + MX * 2) * T; c.height = (CH + MYT + MYB) * T;
    const g = c.getContext('2d', { willReadFrequently: true });
    const rnd = rng(7);
    // mowed lawn: bands two tiles tall, a shade apart
    for (let y = 0; y < c.height; y += 2 * T) R(g, (y / (2 * T)) % 2 ? 2.2 : 2, 0, y, c.width, 2 * T);
    for (let i = 0; i < 5200; i++) {
      const x = Math.floor(rnd() * c.width), y = Math.floor(rnd() * c.height), k = rnd();
      if (k < 0.55) { R(g, 3, x, y, 1, 2); R(g, 3, x + 1, y + 1, 1, 1); }
      else if (k < 0.9) R(g, 1.4, x, y, 2, 1);
      else { R(g, W(6), x, y, 1, 1); if (k > 0.96) { R(g, W(6), x - 1, y, 3, 1); R(g, W(6), x, y - 1, 1, 3); R(g, ACCENT, x, y, 1, 1); } }
    }
    g.translate(MX * T, MYT * T);

    // trees out on the far lawn
    const far = [];
    for (let i = 0; i < 150; i++) {
      const x = Math.floor(rnd() * (CW + MX * 2)) - MX, y = Math.floor(rnd() * (CH + MYT + MYB)) - MYT;
      if (x >= -2 && x <= CW + 1 && y >= -3 && y <= CH + 1) continue;
      if (y < -3 && y > -17 && x > -4 && x < 34) continue; // open lawn where a headline can sit
      far.push({ x, y, kind: rnd() < 0.55 ? 'pine' : rnd() < 0.7 ? 'tree' : 'bush' });
    }
    far.sort((a, b) => a.y - b.y);
    const stamp = (kind, tx, ty) => {
      const s = FURN[kind]();
      const x = tx * T + Math.floor((T - s.artW) / 2), y = (ty + 1) * T - s.artH - 1;
      g.fillStyle = K(1.3); g.beginPath(); g.ellipse(tx * T + 8, (ty + 1) * T - 1, s.artW * 0.42, 3, 0, 0, Math.PI * 2); g.fill();
      return () => blit(g, s, x, y);
    };
    const farStamps = far.map((f) => stamp(f.kind, f.x, f.y));

    // sand paths: the promenade, the way to the gate, the plaza
    const sand = (x, y, w, h) => {
      R(g, W(4.7), x * T, y * T, w * T, h * T);
      for (let i = 0; i < w * h * 9; i++) R(g, W(rnd() < 0.5 ? 5.6 : 3.7), x * T + Math.floor(rnd() * w * T), y * T + Math.floor(rnd() * h * T), 1, 1);
      R(g, 1.2, x * T, (y + h) * T, w * T, 1);
    };
    sand(1, 11, CW - 2, 2); sand(GATE[0], 13, 2, CH - 13 + 2);
    sand(PLAZA.x0, PLAZA.y0, PLAZA.x1 - PLAZA.x0 + 1, PLAZA.y1 - PLAZA.y0 + 1);

    // beach volleyball: sand, lines, a net across the middle
    {
      const cx = COURT.x0 * T, cy = COURT.y0 * T, cw = (COURT.x1 - COURT.x0 + 1) * T, ch = (COURT.y1 - COURT.y0 + 1) * T;
      R(g, 1.2, cx - 2, cy - 2, cw + 4, ch + 5);
      R(g, W(5.1), cx, cy, cw, ch);
      for (let i = 0; i < 700; i++) R(g, W(rnd() < 0.5 ? 5.8 : 4.3), cx + Math.floor(rnd() * cw), cy + Math.floor(rnd() * ch), 1, 1);
      R(g, W(6), cx + 3, cy + 3, cw - 6, 1); R(g, W(6), cx + 3, cy + ch - 4, cw - 6, 1); R(g, W(6), cx + 3, cy + 3, 1, ch - 6); R(g, W(6), cx + cw - 4, cy + 3, 1, ch - 6);
      const nx = cx + cw / 2 - 1;
      R(g, 0.3, nx - 1, cy - 4, 4, ch + 8); R(g, W(6), nx, cy - 3, 2, ch + 6);
      for (let y = cy - 2; y < cy + ch + 2; y += 3) R(g, 0.3, nx, y, 2, 1);
      R(g, W(1), nx - 1, cy - 6, 4, 4); R(g, W(1), nx - 1, cy + ch + 2, 4, 4);
    }

    // half a basketball court: clay, a key and an arc, the hoop at the right end
    {
      const cx = HOOPS.x0 * T, cy = HOOPS.y0 * T, cw = (HOOPS.x1 - HOOPS.x0 + 1) * T, ch = (HOOPS.y1 - HOOPS.y0 + 1) * T;
      R(g, 1.2, cx - 2, cy - 2, cw + 4, ch + 5);
      R(g, W(3.4), cx, cy, cw, ch);
      for (let i = 0; i < 260; i++) R(g, W(rnd() < 0.5 ? 3.9 : 2.9), cx + Math.floor(rnd() * cw), cy + Math.floor(rnd() * ch), 1, 1);
      const line = W(6);
      R(g, line, cx + 2, cy + 2, cw - 4, 1); R(g, line, cx + 2, cy + ch - 3, cw - 4, 1); R(g, line, cx + 2, cy + 2, 1, ch - 4); R(g, line, cx + cw - 3, cy + 2, 1, ch - 4);
      R(g, line, cx + cw - 40, cy + 18, 38, 1); R(g, line, cx + cw - 40, cy + ch - 19, 38, 1); R(g, line, cx + cw - 40, cy + 18, 1, ch - 36); // the key
      for (let a = -1.25; a <= 1.25; a += 0.03) R(g, line, Math.round(cx + cw - 14 - Math.cos(a) * 62), Math.round(cy + ch / 2 + Math.sin(a) * 30), 1, 1); // three-point arc
    }

    // pond
    const px0 = Math.floor((POND.cx - POND.rx - 1) * T), px1 = Math.ceil((POND.cx + POND.rx + 1) * T);
    const py0 = Math.floor((POND.cy - POND.ry - 1) * T), py1 = Math.ceil((POND.cy + POND.ry + 1) * T);
    for (let y = py0; y < py1; y++) {
      for (let x = px0; x < px1; x++) {
        const tx = x / T, ty = y / T;
        if (inPond(tx, ty, 0.14)) R(g, 1, x, y, 1, 1);
        if (inPond(tx, ty)) R(g, 2.9 + ((y - py0) / (py1 - py0)) * 2.2, x, y, 1, 1);
      }
    }
    for (let i = 0; i < 26; i++) {
      const x = px0 + rnd() * (px1 - px0), y = py0 + rnd() * (py1 - py0), w = 4 + Math.floor(rnd() * 14);
      if (inPond(x / T, y / T, -0.5) && inPond((x + w) / T, y / T, -0.5)) R(g, 6, Math.floor(x), Math.floor(y), w, 1);
    }
    for (const [lx, ly] of [[6.4, 15.6], [7.2, 17.3], [13.6, 17.2], [14.2, 15.9]]) { R(g, 1.4, lx * T, ly * T, 5, 3); R(g, 2.4, lx * T + 1, ly * T, 3, 1); }
    for (const rx of [5.3, 5.6, 15.4, 15.7, 9.2]) { const ry = rx > 9 && rx < 10 ? 14.4 : 16.2; R(g, 0.5, rx * T, ry * T - 9, 1, 10); R(g, W(1.6), rx * T - 1, ry * T - 11, 3, 3); }

    // hedge around the campus
    const hedge = FURN.bush();
    const hedges = [];
    for (let x = 0; x < CW; x++) if (!GATE.includes(x)) hedges.push([x * T, (CH - 1) * T + 2]);
    for (let y = 11; y < CH - 1; y++) hedges.push([0, y * T + 2], [(CW - 1) * T, y * T + 2]);

    // buildings: floor, back wall, then the wall tops seen from above
    for (const b of BUILDINGS) {
      const x = b.x0 * T, y = b.y0 * T, w = (b.x1 - b.x0 + 1) * T, h = (b.y1 - b.y0 + 1) * T;
      R(g, 1.2, x + 3, y + h, w, 4); // shadow on the lawn
      for (let ty = b.y0 + 3; ty < b.y1; ty++) {
        for (let tx = b.x0 + 1; tx < b.x1; tx++) {
          const fx = tx * T, fy = ty * T;
          if (b.floor === 'carpet') { R(g, W((tx + ty) % 2 ? 5.05 : 5.3), fx, fy, T, T); R(g, W(4.2), fx + 5, fy + 9, 1, 1); }
          else if (b.floor === 'wood') { R(g, W(4.5), fx, fy, T, T); R(g, W(3.6), fx, fy + 7, T, 1); R(g, W(3.6), fx, fy + 15, T, 1); R(g, W(3.6), fx + (ty % 2 ? 4 : 11), fy + (tx % 2 ? 0 : 8), 1, 7); }
          else if (b.floor === 'concrete') { R(g, W(4.9), fx, fy, T, T); R(g, W(4), fx, fy + 15, T, 1); R(g, W(4), fx + 15, fy, 1, T); }
          else { R(g, W((tx + ty) % 2 ? 6 : 5.4), fx, fy, T, T); }
        }
      }
      R(g, W(6), x, y, w, 3 * T); R(g, W(5), x, y + 34, w, 11); R(g, W(4), x, y + 34, w, 1); R(g, W(2), x, y + 45, w, 3);
      R(g, W(4.2), x + T, y + 3 * T, w - 2 * T, 2); // shade under the back wall
      R(g, W(1), x, y, w, 4);
      R(g, W(1), x, y, T, h); R(g, W(1), x + w - T, y, T, h); R(g, W(1), x, y + h - T, w, T);
      R(g, W(2.2), x + T - 3, y + 4, 3, h - T - 4); R(g, W(2.2), x + w - T, y + 4, 3, h - T - 4); R(g, W(2.2), x + T - 3, y + h - T, w - 2 * T + 6, 3);
      R(g, W(0.3), x, y + h - 1, w, 1);
      for (const d of b.doors) { R(g, W(4.7), d * T, y + h - T, T, T); R(g, W(3.4), d * T, y + h - T, T, 2); }
      // windows along the back wall look out on the lawn
      const win = (wx, ww) => {
        R(g, W(0.6), wx - 2, y + 7, ww + 4, 25); R(g, W(6), wx - 1, y + 8, ww + 2, 23);
        const grad = g.createLinearGradient(0, y + 9, 0, y + 30);
        grad.addColorStop(0, K(1.4)); grad.addColorStop(1, K(3.6));
        g.fillStyle = grad; g.fillRect(wx, y + 9, ww, 21);
        R(g, W(6), wx + (ww >> 1) - 1, y + 9, 2, 21); R(g, 6, wx + 3, y + 11, 2, 8); R(g, 6, wx + 7, y + 12, 1, 4);
        R(g, W(4.4), wx - 3, y + 31, ww + 6, 2);
      };
      if (b.id === 'eng') for (const sx of [5, 10, 15]) win((sx - 1) * T + 4, 40);
      if (b.id === 'front') {
        win((b.x0 + 1) * T + 6, 36);
        R(g, 0.7, 29 * T + 4, y + 9, 40, 22); // the company emblem is drawn live on this plate
        win(32 * T + 6, 24);
      }
      if (b.id === 'studio') {
        win(40 * T + 8, 40);
        R(g, W(0.6), 44 * T + 3, y + 8, 82, 24); R(g, 6, 44 * T + 4, y + 9, 80, 22); // whiteboard
        R(g, 2, 44 * T + 9, y + 13, 22, 1); R(g, 2, 44 * T + 9, y + 17, 30, 1); R(g, 2, 44 * T + 9, y + 21, 16, 1);
        R(g, 1, 46 * T + 28, y + 13, 14, 12); R(g, 6, 46 * T + 30, y + 15, 10, 8); R(g, ACCENT, 48 * T + 16, y + 12, 6, 6); R(g, 3, 48 * T + 26, y + 14, 10, 1); R(g, 3, 48 * T + 26, y + 18, 7, 1);
        win(50 * T, 24);
      }
      if (b.id === 'meet') {
        const sc = MEET.screen;
        R(g, W(0.6), sc.x - 3, sc.y - 3, sc.w + 6, sc.h + 6); R(g, 0.5, sc.x - 1, sc.y - 1, sc.w + 2, sc.h + 2); // the screen; its picture is drawn live
        R(g, W(2), sc.x + sc.w / 2 - 6, sc.y + sc.h + 3, 12, 2);
      }
      if (b.id === 'ops') {
        for (let i = 0; i < 3; i++) { R(g, W(0.6), (57 + i * 2) * T + 2, y + 10, 22, 14); R(g, W(4.4), (57 + i * 2) * T + 3, y + 11, 20, 12); for (let j = 0; j < 4; j++) R(g, W(2.4), (57 + i * 2) * T + 4, y + 12 + j * 3, 18, 1); } // vents
      }
    }
    // cubicle partitions in engineering: green fabric, cream trim
    const vertical = (col, top, bottom) => {
      const x = col * T + 5;
      R(g, 0.3, x - 1, top, 8, bottom - top + 1);
      R(g, W(5.4), x, top, 6, bottom - top - 7); R(g, W(6), x + 1, top, 1, bottom - top - 7);
      R(g, 2.6, x, bottom - 7, 6, 7); R(g, 1.5, x, bottom - 2, 6, 2);
    };
    for (const col of PART_COLS) vertical(col, 3 * T, 5 * T - 2);
    const ppx = PART_COLS[0] * T + 4, ppw = (PART_COLS[PART_COLS.length - 1] - PART_COLS[0]) * T + 8, ppy = PANEL_ROW * T;
    R(g, W(4.2), ppx, ppy + T, ppw, 3);
    R(g, 0.3, ppx, ppy - 1, ppw, T + 2);
    R(g, W(5.4), ppx + 1, ppy, ppw - 2, 4); R(g, W(6), ppx + 1, ppy, ppw - 2, 1);
    R(g, 2.6, ppx + 1, ppy + 4, ppw - 2, 10); R(g, 1.5, ppx + 1, ppy + 14, ppw - 2, 2);
    for (let x = ppx + 8; x < ppx + ppw - 4; x += 9) R(g, 2, x, ppy + 6, 1, 6); // fabric seams
    for (const col of PART_COLS) vertical(col, ppy + 4, (PANEL_ROW + 3) * T - 2);

    dither(c);
    for (const [hx, hy] of hedges) blit(g, hedge, hx, hy); // sprites are already dithered
    for (const st of farStamps) st();
    return c;
  }

  /** A strip that dissolves the bottom of the view into white, dot by dot. */
  function buildFade(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const { BAYER } = window.Cubicle;
    g.fillStyle = PAPER;
    for (let y = 0; y < h; y++) {
      const wobble = Math.sin(y * 0.9) * 0.04;
      for (let x = 0; x < w; x++) {
        const density = Math.pow(y / (h - 1), 1.25) + wobble + Math.sin(x * 0.045) * 0.07 * (1 - y / h);
        if (density > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16) g.fillRect(x, y, 1, 1);
      }
    }
    return c;
  }

  // ------------------------------------------------------------------ view

  const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const faceOf = (from, to) => (to.x > from.x ? 'right' : to.x < from.x ? 'left' : to.y > from.y ? 'down' : 'up');

  /** Advance a walker along its path. Returns true while it is moving. */
  function stepWalker(p, dt, speed) {
    if (p.x === p.tx && p.y === p.ty && !p.path.length) return false; // standing still, whatever dt is
    let budget = dt * speed;
    while (budget > 0) {
      if (p.x === p.tx && p.y === p.ty) {
        const next = p.path.shift();
        if (!next) return false;
        p.face = faceOf({ x: p.tx, y: p.ty }, next);
        p.tx = next.x; p.ty = next.y;
      }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const step = Math.min(Math.abs(dx) + Math.abs(dy), budget);
      p.x += Math.sign(dx) * step; p.y += Math.sign(dy) * step;
      if (Math.abs(p.tx - p.x) < 1e-6) p.x = p.tx;
      if (Math.abs(p.ty - p.y) < 1e-6) p.y = p.ty;
      budget -= step;
    }
    return true;
  }

  class WorldView {
    /**
     * @param {HTMLElement} root the view fills this element
     * @param {object} opts onTalk(seat), onNear(seat|null), arrowKeys, hero (headline layout: campus at the bottom, fading to white), zoom
     */
    constructor(root, opts) {
      this.root = root;
      this.opts = Object.assign({ interactive: true }, opts);
      this.staff = new Map();
      this.npcs = new Map();
      this.player = { x: SPAWN.x, y: SPAWN.y, tx: SPAWN.x, ty: SPAWN.y, face: 'up', path: [], moving: false, then: null };
      this.keys = new Set();
      this.near = null;
      this.scale = 2;
      this.cam = null;
      this.bg = buildBackground();
      this.spotTaken = new Map();
      this.emblem = null;
      this.swingAt = -1e9;

      root.classList.add('world-view');
      this.canvas = document.createElement('canvas');
      this.g = this.canvas.getContext('2d');
      this.labels = document.createElement('div');
      this.labels.className = 'world-labels';
      root.append(this.canvas, this.labels);

      this._resize = () => this.layout();
      window.addEventListener('resize', this._resize);
      if (this.opts.interactive) this.bindInput();
      this.layout();
      this.renderLabels();
      this.last = performance.now();
      const loop = () => { this.raf = requestAnimationFrame(loop); this.tick(); };
      this.raf = requestAnimationFrame(loop);
      // Keep the company moving where animation frames are not delivered (headless captures, some embeds).
      this.pump = setInterval(() => { if (performance.now() - this.last > 40) this.tick(); }, 16);
    }

    destroy() {
      cancelAnimationFrame(this.raf);
      clearInterval(this.pump);
      window.removeEventListener('resize', this._resize);
      window.removeEventListener('keydown', this._kd);
      window.removeEventListener('keyup', this._ku);
      this.root.replaceChildren();
    }

    layout() {
      const r = this.root.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const want = this.opts.zoom || (this.opts.hero ? r.width / 760 : Math.min(r.width / 460, r.height / 300));
      this.scale = Math.max(1, Math.min(4, Math.round(want)));
      this.vw = Math.ceil(r.width / this.scale); this.vh = Math.ceil(r.height / this.scale);
      this.canvas.width = this.vw; this.canvas.height = this.vh;
      this.canvas.style.width = this.vw * this.scale + 'px';
      this.canvas.style.height = this.vh * this.scale + 'px';
      this.root.style.setProperty('--s', this.scale);
      this.fade = this.opts.hero ? buildFade(this.vw, Math.min(90, Math.floor(this.vh * 0.22))) : null;
      this.fadeTop = this.opts.fadeTop ? buildFade(this.vw, Math.min(56, Math.floor(this.vh * 0.3))) : null;
      this.cam = null;
    }

    /** Pixels on the right of the view that something else covers; the camera keeps the founder clear of them. */
    setInset(px) { this.inset = px; }

    /** Paint a small map of the campus: buildings, paths, courts, people. Two pixels per tile. */
    minimap(canvas) {
      const k = 2;
      if (canvas.width !== CW * k) { canvas.width = CW * k; canvas.height = CH * k; }
      const g = canvas.getContext('2d');
      const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x * k, y * k, w * k, h * k); };
      box(0, 0, CW, CH, RAMP[2]);
      box(1, 11, CW - 2, 2, WARM[4]); box(GATE[0], 13, 2, CH - 13, WARM[4]); box(PLAZA.x0, PLAZA.y0, 4, 5, WARM[4]);
      for (let y = 12; y < CH; y++) for (let x = 0; x < CW; x++) if (inPond(x + 0.5, y + 0.5)) box(x, y, 1, 1, RAMP[4]);
      box(COURT.x0, COURT.y0, COURT.x1 - COURT.x0 + 1, 4, WARM[5]); box(HOOPS.x0, HOOPS.y0, HOOPS.x1 - HOOPS.x0 + 1, 4, WARM[3]);
      for (const b of BUILDINGS) { box(b.x0, b.y0 + 2, b.x1 - b.x0 + 1, b.y1 - b.y0 - 1, WARM[1]); box(b.x0 + 1, b.y0 + 3, b.x1 - b.x0 - 1, b.y1 - b.y0 - 3, WARM[6]); }
      SEATS.forEach((seat, i) => {
        const e = this.staff.get(i), npc = this.npcs.get(i);
        if (!e || !npc) return;
        g.fillStyle = e.status === 'blocked' || e.status === 'needs_you' ? ACCENT : e.status === 'working' ? RAMP[2] : RAMP[0];
        g.fillRect(Math.round(npc.x * k), Math.round(npc.y * k), 2, 2);
      });
      const p = this.player, blink = Math.floor(performance.now() / 400) % 2;
      g.fillStyle = RAMP[0]; g.fillRect(Math.round(p.x * k) - 1, Math.round(p.y * k) - 1, 4, 4);
      g.fillStyle = blink ? ACCENT : WARM[6]; g.fillRect(Math.round(p.x * k), Math.round(p.y * k), 2, 2);
      if (this.cam) { g.strokeStyle = WARM[6]; g.lineWidth = 1; g.strokeRect(Math.round((this.cam.x / T) * k) + 0.5, Math.round((this.cam.y / T) * k) + 0.5, Math.round((this.vw / T) * k), Math.round((this.vh / T) * k)); }
    }

    /** Walk to the tile under a point of the minimap (fractions of its width and height). */
    walkToMap(fx, fy) { return this.walkTo(Math.floor(fx * CW), Math.floor(fy * CH)); }

    /** Rows of the company emblem (8 strings of 8), shown on the flag, the gate sign and the front office. */
    setEmblem(rows) { this.emblem = rows; }

    /** Name and logo for the sign by the gate: { name, rows, bg, fg }. */
    setCompany(company) { this.company = company; this.emblem = company.rows || null; }

    /** The monument sign: a low slab with the logo and the name, like the ones outside real headquarters. */
    drawMonument(g, x0, base) {
      const co = this.company || { name: 'Your company', rows: this.emblem, bg: RAMP[2], fg: WARM[6] };
      const words = co.name.toUpperCase().split(' ');
      let lines = [co.name.toUpperCase()];
      if (textWidth(lines[0], 2) > 150 && words.length > 1) {
        const cut = Math.ceil(words.length / 2);
        lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
      }
      const fs = Math.max(...lines.map((l) => textWidth(l, 2))) > MONUMENT.w * T - 56 ? 1 : 2;
      const tw = Math.max(...lines.map((l) => textWidth(l, fs)));
      const w = Math.min(MONUMENT.w * T - 4, 10 + 22 + 8 + tw + 10), h = 30;
      const x = Math.round(x0 + (MONUMENT.w * T - w) / 2), y = base - h - 4;
      g.fillStyle = RAMP[1]; g.fillRect(x - 3, base - 1, w + 10, 3);
      g.fillStyle = RAMP[0]; g.fillRect(x - 5, y + h - 1, w + 10, 6); g.fillRect(x - 1, y - 1, w + 2, h + 1);
      g.fillStyle = WARM[2]; g.fillRect(x - 4, y + h, w + 8, 4);
      g.fillStyle = WARM[3]; g.fillRect(x - 4, y + h, w + 8, 1);
      g.fillStyle = WARM[6]; g.fillRect(x, y, w, h);
      g.fillStyle = WARM[5]; g.fillRect(x, y + h - 4, w, 4);
      g.fillStyle = RAMP[0]; g.fillRect(x + 9, y + 3, 24, 24);
      g.fillStyle = co.bg; g.fillRect(x + 10, y + 4, 22, 22);
      if (co.pix) g.drawImage(co.pix, x + 10, y + 4, 22, 22);
      else if (co.rows) { const keep = this.emblem; this.emblem = co.rows; this.stampEmblem(x + 13, y + 7, 2, co.fg); this.emblem = keep; }
      lines.forEach((l, i) => drawText(g, l, x + 40, y + (lines.length === 1 ? 15 - 2.5 * fs : 3 + i * 12 + (2 - fs) * 3), fs, RAMP[0]));
      // planting at both ends
      const bush = FURN.bush();
      blit(g, bush, x - 14, base - 12); blit(g, bush, x + w - 2, base - 12);
    }

    stampEmblem(x, y, s, color) {
      const own = this.company && this.company.pix; // the founder's own picture, already cut down to pixels
      if (own) { this.g.drawImage(own, x - s, y - s, 10 * s, 10 * s); return; }
      if (!this.emblem) return;
      this.g.fillStyle = color;
      this.emblem.forEach((row, j) => { for (let i = 0; i < 8; i++) if (row[i] === '#') this.g.fillRect(x + i * s, y + j * s, s, s); });
    }

    /** Change the zoom by one step (or set it); returns the scale in use. */
    zoomBy(step) { this.opts.zoom = Math.max(1, Math.min(4, this.scale + step)); this.layout(); return this.scale; }

    // ------------------------------------------------------------ staff

    setStaff(list) {
      this.staff = new Map(list.map((e) => [e.seat, e]));
      for (const [seat, npc] of this.npcs) {
        const e = this.staff.get(seat);
        if (!e || e.id !== npc.id) { this.spotTaken.delete(npc.spot); this.npcs.delete(seat); }
      }
      for (const e of list) {
        let npc = this.npcs.get(e.seat);
        const s = SEATS[e.seat];
        if (!npc) { npc = { id: e.id, seat: e.seat, state: 'desk', x: s.x, y: s.y, tx: s.x, ty: s.y, face: 'down', path: [], spot: -1, idleSince: null, breakIn: 50000 + Math.random() * 110000, breakFor: 50000 + Math.random() * 50000 }; this.npcs.set(e.seat, npc); }
        if (e.status === 'idle') { if (npc.idleSince === null) npc.idleSince = performance.now(); } else npc.idleSince = null;
        npc.status = e.status; npc.sport = e.sport || null; npc.doing = e.doing || null;
      }
      this.renderLabels();
    }

    /** Who is in the meeting room: { presenter: seat|null, attendees: [seats], slide, total, title } or null. */
    setMeeting(meeting) { this.meeting = meeting; }

    meetingPlace(seat) {
      const m = this.meeting;
      if (!m) return null;
      if (m.presenter === seat) return MEET.presenter;
      const i = m.attendees.indexOf(seat);
      return i >= 0 ? MEET.places[i % MEET.places.length] : null;
    }

    updateNpcs(dt, now) {
      for (const npc of this.npcs.values()) {
        const seat = SEATS[npc.seat];
        const place = this.meetingPlace(npc.seat);
        // People with nothing to do stay at their desk a good while, go out for a bit, and come back: not all at once, and not the moment the page opens.
        // `lively` is for the pictures on the landing page, where the campus should be busy at a glance.
        const idleFor = now - npc.idleSince, due = this.opts.lively ? 1200 + npc.seat * 500 : npc.breakIn;
        // What they decided to do themselves (a ride with you, a coffee, a game): it holds for a few minutes, or until there is work.
        // Talking to them while you are out does not send them back: answering you is not "work at the desk".
        const doing = npc.doing && !place ? npc.doing.what : null;
        const spotIs = (i) => { const s = SPOTS[i]; return s.at || { v: 'volleyball', p: 'ping-pong', b: 'basketball' }[(s.game || '')[0]] || null; };
        const named = doing && doing !== 'ride' && doing !== 'walk' ? doing : null; // a place with a name: the pond, the kiosk, a court
        // With a real company the server keeps everyone's day and the campus only shows it. In the demo people wander on their own.
        const wantsBreak = !place && (this.opts.planned ? !!named : named ? true : npc.status === 'idle' && seat.kind !== 'reception' && idleFor > due && (this.opts.lively || idleFor < due + npc.breakFor));
        if (named && npc.spot >= 0 && spotIs(npc.spot) !== named) { this.spotTaken.delete(npc.spot); npc.spot = -1; npc.state = 'roam'; } // told to be somewhere else
        const leaveSpot = () => { this.spotTaken.delete(npc.spot); npc.spot = -1; };
        const home = () => { npc.path = findPath({ x: npc.tx, y: npc.ty }, seat, seat) || []; npc.state = 'toDesk'; npc.riding = false; leaveSpot(); };
        if (doing === 'visit' && npc.doing.toSeat !== null && SEATS[npc.doing.toSeat]) { // over at a colleague's desk
          leaveSpot();
          if (npc.state !== 'errand' || npc.visiting !== npc.doing.toSeat) {
            const d = deskSpot(npc.doing.toSeat), side = [[1, 0], [-1, 0], [2, 0], [-2, 0], [0, 1]].map(([dx, dy]) => ({ x: d.x + dx, y: d.y + dy })).find((q) => isFree(q.x, q.y)) || d;
            npc.state = 'errand'; npc.riding = false; npc.visiting = npc.doing.toSeat; npc.path = findPath({ x: npc.tx, y: npc.ty }, side, seat) || [];
          }
          npc.walking = stepWalker(npc, dt, 6.5);
          if (!npc.walking) npc.face = 'up';
          continue;
        }
        npc.visiting = null;
        if (doing === 'ride' || doing === 'walk') {
          leaveSpot();
          const p = this.player, ride = doing === 'ride';
          if (npc.state !== 'errand') { npc.state = 'errand'; npc.riding = false; npc.replan = 0; npc.gotBike = false; }
          if (now > npc.replan && npc.x === npc.tx && npc.y === npc.ty) { // think again where to go, a couple of times a second
            npc.replan = now + 450;
            let goal;
            if (ride && !npc.gotBike) goal = { x: RACK.x0 + (npc.seat % 3), y: RACK.y + 1 }; // first, a bike from the rack
            else { // then next to you, wherever you go
              const around = [[-1, 0], [1, 0], [0, 1], [0, -1], [-1, 1], [1, 1]].map(([dx, dy]) => ({ x: p.tx + dx, y: p.ty + dy })).filter((q) => isFree(q.x, q.y) && (!npc.riding || isOutdoor(q.x, q.y)));
              goal = Math.abs(npc.tx - p.tx) + Math.abs(npc.ty - p.ty) <= 2 ? null : around.sort((a, b) => Math.hypot(a.x - npc.tx, a.y - npc.ty) - Math.hypot(b.x - npc.tx, b.y - npc.ty))[0];
            }
            if (goal && (goal.x !== npc.tx || goal.y !== npc.ty)) npc.path = findPath({ x: npc.tx, y: npc.ty }, goal, seat, npc.riding) || npc.path;
          }
          npc.walking = stepWalker(npc, dt, npc.riding ? 13.5 : 7.5);
          if (ride && !npc.gotBike && !npc.walking && Math.abs(npc.ty - RACK.y) <= 1 && npc.tx >= RACK.x0 - 1 && npc.tx <= RACK.x1 + 1) { npc.gotBike = true; npc.riding = true; }
          continue;
        }
        if (npc.state === 'errand') home();
        if (place) {
          if (npc.state !== 'toMeet' && npc.state !== 'meet') { leaveSpot(); npc.path = findPath({ x: npc.tx, y: npc.ty }, place, seat) || []; npc.state = 'toMeet'; }
          else if (npc.state === 'toMeet' && !stepWalker(npc, dt, 6.5)) { npc.state = 'meet'; npc.face = place.face || 'down'; }
        } else if (npc.state === 'toMeet' || npc.state === 'meet') {
          home();
        } else if (npc.state === 'roam' && !wantsBreak) {
          home();
        } else if ((npc.state === 'desk' || npc.state === 'roam') && wantsBreak) {
          const free = SPOTS.map((sp, i) => i).filter((i) => !this.spotTaken.has(i));
          if (free.length) {
            const own = named ? free.find((i) => spotIs(i) === named) : free.find((i) => (SPOTS[i].game || '')[0] === npc.sport); // where they said, or their own game
            const pick = own === undefined ? (named ? free.find((i) => !SPOTS[i].game) : free[0]) : own; // then the list, ordered by how nice the spot is
            if (pick === undefined) continue;
            const path = findPath({ x: npc.tx, y: npc.ty }, SPOTS[pick], seat);
            if (path) { npc.spot = pick; this.spotTaken.set(pick, npc.seat); npc.path = path; npc.state = 'toBreak'; }
          }
        } else if (npc.state === 'toBreak') {
          if (!wantsBreak) home();
          else if (!stepWalker(npc, dt, 5)) { npc.state = 'break'; npc.face = SPOTS[npc.spot].face || 'down'; }
        } else if (npc.state === 'break') {
          if (!wantsBreak) home();
        } else if (npc.state === 'toDesk') {
          if (!stepWalker(npc, dt, 6)) { npc.state = 'desk'; npc.face = 'down'; if (npc.idleSince !== null && now - npc.idleSince > npc.breakIn) { npc.idleSince = now; npc.breakIn = 150000 + Math.random() * 200000; } } // back from a break: the next one is a few minutes away
        }
      }
    }

    /** Where the founder has to stand to talk to whoever belongs to this seat. */
    talkTile(seat) {
      const npc = this.npcs.get(seat);
      if (this.meetingPlace(seat)) return MEET.founder;
      if (npc && npc.state === 'errand') { // out and about: stand next to them, wherever they are
        const p = this.player, next = [[0, 1], [-1, 0], [1, 0], [0, -1]].map(([dx, dy]) => ({ x: npc.tx + dx, y: npc.ty + dy })).filter((q) => isFree(q.x, q.y));
        return next.sort((a, b) => Math.hypot(a.x - p.tx, a.y - p.ty) - Math.hypot(b.x - p.tx, b.y - p.ty))[0] || { x: npc.tx, y: npc.ty };
      }
      if (npc && npc.spot >= 0 && npc.state !== 'toDesk') return { x: SPOTS[npc.spot].x, y: SPOTS[npc.spot].y + 1 };
      return deskSpot(seat);
    }

    // ----------------------------------------------------------- labels

    renderLabels() {
      this.labels.replaceChildren();
      this.seatEls = SEATS.map((seat, i) => {
        const e = this.staff.get(i);
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'seat-label' + (e ? ' is-' + e.status : ' is-empty');
        if (e) { const dot = document.createElement('i'); const name = document.createElement('span'); name.textContent = e.name; el.append(dot, name); }
        else el.textContent = '+ hire';
        el.addEventListener('click', () => this.walkToSeat(i, true));
        this.labels.append(el);
        return el;
      });
      this.roomEls = BUILDINGS.map((b) => {
        const el = document.createElement('span');
        el.className = 'room-label';
        el.textContent = b.name;
        this.labels.append(el);
        return el;
      });
      this.you = document.createElement('span');
      this.you.className = 'you-label';
      this.you.textContent = 'you';
      this.labels.append(this.you);
    }

    place(el, x, y, show) {
      const sx = (x - this.cam.x) * this.scale, sy = (y - this.cam.y) * this.scale;
      const on = show !== false && sx > -60 && sy > -30 && sx < this.vw * this.scale + 60 && sy < this.vh * this.scale + 30;
      el.style.display = on ? '' : 'none';
      if (on) el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
    }

    // ------------------------------------------------------------ input

    bindInput() {
      const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      const KEY = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right' };
      this._kd = (ev) => {
        if (typing() || ev.metaKey || ev.ctrlKey || ev.altKey || this.opts.paused?.()) return;
        if (this.opts.arrowKeys === false && ev.key.startsWith('Arrow')) return; // leave page scrolling alone
        if (KEY[ev.key]) { this.keys.add(KEY[ev.key]); ev.preventDefault(); }
        else if ((ev.key === 'e' || ev.key === 'E' || ev.key === 'Enter') && this.near !== null) { ev.preventDefault(); this.opts.onTalk?.(this.near); }
        else if ((ev.key === 'e' || ev.key === 'E') && this.prompt) { ev.preventDefault(); if (this.prompt === 'board') this.opts.onBoard?.(); else if (this.prompt.startsWith('play')) this.opts.onArena?.(this.prompt.slice(5)); else this.toggleBike(); }
      };
      this._ku = (ev) => { if (KEY[ev.key]) this.keys.delete(KEY[ev.key]); };
      window.addEventListener('keydown', this._kd);
      window.addEventListener('keyup', this._ku);
      this.canvas.addEventListener('click', (ev) => {
        const r = this.canvas.getBoundingClientRect();
        const wx = (ev.clientX - r.left) / this.scale + this.cam.x, wy = (ev.clientY - r.top) / this.scale + this.cam.y;
        const tx = Math.floor(wx / T), ty = Math.floor(wy / T);
        for (const npc of this.npcs.values()) {
          if (npc.state !== 'desk' && Math.abs(wx - (npc.x * T + 8)) < 10 && wy > npc.y * T - 12 && wy < npc.y * T + 18) return this.walkToSeat(npc.seat, true);
        }
        const seat = SEATS.findIndex((s) => Math.abs(tx - s.x) <= 1 && ty >= s.y - 1 && ty <= s.y + 1);
        if (seat >= 0) this.walkToSeat(seat, true);
        else this.walkTo(tx, ty);
      });
    }

    walkTo(x, y, then) {
      const p = this.player;
      const path = findPath({ x: p.tx, y: p.ty }, { x, y }, null, this.riding);
      if (!path) return false;
      p.path = path; p.then = then || null;
      if (!path.length && then) { p.then = null; then(); }
      return true;
    }

    walkToSeat(seat, talk) {
      const spot = this.talkTile(seat);
      if (this.meetingPlace(seat)) return this.walkToRoom(); // they are in a meeting: join it
      this.walkTo(spot.x, spot.y, () => { this.player.face = 'up'; if (talk) this.opts.onTalk?.(seat); });
    }

    /** Take a company bike, or get off it. Off the saddle near the rack it goes back in; anywhere else it waits where you left it. */
    toggleBike() {
      const p = this.player;
      if (this.riding) { this.riding = false; this.bikeAt = this.prompt === 'park' ? null : { x: p.tx, y: p.ty }; }
      else if (this.prompt === 'bike') { this.riding = true; this.bikeAt = null; }
      this.prompt = undefined; // recomputed on the next tick
    }

    /** Walk to the head of the meeting table. */
    walkToRoom() { this.walkTo(MEET.founder.x, MEET.founder.y, () => { this.player.face = 'right'; }); }

    /** Put the founder in the meeting room without walking (used for deep links). */
    teleportToRoom() {
      Object.assign(this.player, { x: MEET.founder.x, y: MEET.founder.y, tx: MEET.founder.x, ty: MEET.founder.y, face: 'right', path: [], then: null, moving: false });
      this.cam = null;
    }

    /** Put the founder in front of a desk without walking (used for deep links). */
    teleportToSeat(seat) {
      const spot = deskSpot(seat);
      Object.assign(this.player, { x: spot.x, y: spot.y, tx: spot.x, ty: spot.y, face: 'up', path: [], then: null, moving: false });
      this.cam = null;
    }

    // ------------------------------------------------------------ games
    // Colleagues rally on their own. When the founder steps on a court the
    // game is theirs: real matches with a score, played with Space.

    playersAt(side) {
      return [...this.npcs.values()].filter((n) => n.state === 'break' && n.spot >= 0 && SPOTS[n.spot].game === side);
    }

    /** How many tiles between the founder and whoever belongs to this seat, wherever that person is right now. */
    awayFrom(seat) {
      const npc = this.npcs.get(seat), p = this.player, at = npc && npc.state !== 'desk' ? { x: npc.tx, y: npc.ty } : SEATS[seat];
      return Math.abs(at.x - p.tx) + Math.abs(at.y - p.ty);
    }

    /** Seats of the colleagues who are at a game right now: 'v', 'p' or 'b'. */
    atGame(game) {
      return [...this.npcs.values()].filter((n) => n.state === 'break' && n.spot >= 0 && (SPOTS[n.spot].game || '')[0] === game).map((n) => n.seat);
    }

    ballItem(items, bx, by, lift, size, color) {
      items.push({ y: by * T + 14, draw: () => {
        const g = this.g, x = Math.round(bx * T + 8), y = Math.round(by * T + 2);
        g.fillStyle = RAMP[1]; g.fillRect(x - 1, y + 11, size + 1, 1);
        g.fillStyle = RAMP[0]; g.fillRect(x - 1, Math.round(y - lift) - 1, size + 2, size + 2);
        g.fillStyle = color || (size > 2 ? WARM[6] : ACCENT); g.fillRect(x, Math.round(y - lift), size, size);
      } });
    }

    /** A little board standing on the lawn: the name of the game, or the score. */
    boardItem(items, tx, ty, text, hot) {
      items.push({ y: ty * T + 15, draw: () => {
        const g = this.g, w = textWidth(text, 1) + 6, x = Math.round(tx * T + 8 - w / 2), y = ty * T;
        g.fillStyle = RAMP[0]; g.fillRect(x - 1, y - 1, w + 2, 11); g.fillRect(x + (w >> 1) - 1, y + 10, 2, 5);
        g.fillStyle = hot ? ACCENT : WARM[6]; g.fillRect(x, y, w, 9);
        drawText(g, text, x + 3, y + 2, 1, RAMP[0]);
      } });
    }

    ring(tx, ty, color) {
      const g = this.g, mx = Math.round(tx * T), my = Math.round(ty * T);
      g.fillStyle = color;
      for (const [dx, dy] of [[1, 3], [12, 3], [1, 14], [12, 14]]) { g.fillRect(mx + dx, my + dy, 3, 1); g.fillRect(mx + (dx > 6 ? 14 : 1), my + dy + (dy > 6 ? -2 : 0), 1, 3); }
    }

    /** Colleagues playing among themselves: the ball just goes back and forth. */
    autoRally(items, now, lefts, rights, period, arc, size, rest) {
      let bx = rest.x, by = rest.y, lift = 0;
      if (lefts.length && rights.length) {
        const turn = Math.floor(now / period), u = (now % period) / period;
        const a = lefts[(turn >> 1) % lefts.length], b = rights[(turn >> 1) % rights.length];
        const from = turn % 2 ? b : a, to = turn % 2 ? a : b;
        bx = from.x + (to.x - from.x) * u; by = from.y + (to.y - from.y) * u; lift = Math.sin(Math.PI * u) * arc;
      }
      this.ballItem(items, bx, by, lift, size);
    }

    /** On the campus the courts belong to whoever is free. The founder plays in the arena (E on a court). */
    drawGames(items, now) {
      const mid = (COURT.x0 + COURT.x1 + 1) / 2, here = this.opts.interactive ? this.playerGame() : null;
      this.autoRally(items, now, this.playersAt('vL'), this.playersAt('vR'), 1300, 18, 3, { x: COURT.x0 + 3, y: COURT.y1 });
      this.boardItem(items, mid - 0.5, COURT.y0 - 2, 'VOLLEY', !!here && here[0] === 'v');
      this.autoRally(items, now, this.playersAt('pL'), this.playersAt('pR'), 520, 5, 1, { x: 25.4, y: 14.8 });
      this.boardItem(items, 25.5, 13, 'PING PONG', !!here && here[0] === 'p');
      const sh = this.playersAt('b');
      this.autoRally(items, now, sh, sh.length ? [HOOP] : [], 1500, 22, 3, { x: HOOPS.x0 + 2, y: HOOPS.y1 });
      this.boardItem(items, HOOPS.x0 + 1, HOOPS.y0 - 1, 'HOOPS', here === 'b');
    }

    /** Which side of which game the founder is standing in: 'vL', 'vR', 'pL', 'pR' or null. */
    playerGame() {
      const p = this.player;
      if (this.riding) return null;
      if (p.ty >= COURT.y0 && p.ty <= COURT.y1 && p.tx >= COURT.x0 && p.tx <= COURT.x1) return p.tx < (COURT.x0 + COURT.x1 + 1) / 2 ? 'vL' : 'vR';
      if (p.ty === 15 && (p.tx === 24 || p.tx === 27)) return p.tx === 24 ? 'pL' : 'pR';
      if (p.ty >= HOOPS.y0 && p.ty <= HOOPS.y1 && p.tx >= HOOPS.x0 && p.tx < HOOPS.x1) return 'b';
      return null;
    }

    movePlayer(dt) {
      const p = this.player;
      if (p.x === p.tx && p.y === p.ty) {
        const held = [...this.keys].pop();
        if (held) {
          p.then = null; p.face = held;
          const [dx, dy] = DIR[held], nx = p.tx + dx, ny = p.ty + dy;
          p.path = isFree(nx, ny) && (!this.riding || isOutdoor(nx, ny)) ? [{ x: nx, y: ny }] : [];
        }
      }
      p.moving = stepWalker(p, dt, this.riding ? 15 : 8);
      if (!p.moving && p.then) { const f = p.then; p.then = null; f(); }
      let near = null;
      if (!p.moving) {
        for (let i = 0; i < SEATS.length; i++) { if (this.meetingPlace(i)) continue; const t = this.talkTile(i); if (t.x === p.tx && t.y === p.ty) near = i; }
      }
      // someone who is out with you can be talked to wherever you are, walking or riding
      for (const npc of this.npcs.values()) if (npc.state === 'errand' && near === null && Math.abs(npc.tx - p.tx) + Math.abs(npc.ty - p.ty) <= 2) near = npc.seat;
      if (near !== this.near) { this.near = near; this.opts.onNear?.(near); }
      const by = this.bikeAt, atRack = Math.abs(p.ty - RACK.y) <= 1 && p.tx >= RACK.x0 - 1 && p.tx <= RACK.x1 + 1;
      const court = this.playerGame();
      const atBoard = !this.riding && Math.abs(p.tx - SCRUM.x) <= 1 && p.ty >= SCRUM.y && p.ty <= SCRUM.y + 1;
      const prompt = this.riding ? (atRack ? 'park' : 'riding') : (by ? Math.abs(p.tx - by.x) + Math.abs(p.ty - by.y) <= 1 : atRack) ? 'bike' : atBoard ? 'board' : court ? 'play:' + court[0] : null;
      if (prompt !== this.prompt) { this.prompt = prompt; this.opts.onPrompt?.(prompt); }
      const room = inRoom(p.tx, p.ty);
      if (room !== this.room) { this.room = room; this.opts.onRoom?.(room); }
    }

    // ------------------------------------------------------------- draw

    tick() {
      const now = performance.now(); // one clock for everything, whoever called
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (!this.vw) { this.layout(); if (!this.vw) return; }
      if (this.opts.interactive) this.movePlayer(dt);
      this.updateNpcs(dt, now);
      this.draw(now);
    }

    /**
     * Evening and night, by the clock of this computer. The lawn goes under a veil of ink dots;
     * the buildings keep their lights on, and so do the lamps, the kiosk and the courts.
     */
    night(dark) {
      const C = window.Cubicle, w = this.vw, h = this.vh, cam = this.cam, cx = Math.round(cam.x), cy = Math.round(cam.y);
      if (!this.veil || this.veil.width !== w || this.veil.height !== h) { this.veil = document.createElement('canvas'); this.veil.width = w; this.veil.height = h; }
      const v = this.veil.getContext('2d'), level = Math.max(1, Math.round(dark * 10));
      const dots = (lv) => { const p = v.createPattern(C.veilTile(lv, RAMP[0]), 'repeat'); v.save(); v.translate(-(((cx % 4) + 4) % 4), -(((cy % 4) + 4) % 4)); v.fillStyle = p; return () => v.restore(); }; // the dots stay on the ground as the camera moves
      v.globalCompositeOperation = 'source-over'; v.clearRect(0, 0, w, h);
      let done = dots(level); v.fillRect(0, 0, w + 8, h + 8); done();
      v.globalCompositeOperation = 'destination-out';
      const pool = (x, y, r) => { // full light, then a ring where only half the dots are taken away
        done = dots(8); v.beginPath(); v.arc(x + (((cx % 4) + 4) % 4), y + (((cy % 4) + 4) % 4), r * 1.5, 0, 7); v.fill(); done();
        v.fillStyle = '#000'; v.beginPath(); v.arc(x, y, r, 0, 7); v.fill();
      };
      v.fillStyle = '#000';
      for (const b of BUILDINGS) v.fillRect(b.x0 * T - cx, b.y0 * T - cy - 6, (b.x1 - b.x0 + 1) * T, (b.y1 - b.y0 + 1) * T + 6); // lights on inside
      for (const f of FURNITURE) if (f.kind === 'lamp') pool(f.x * T + 4 - cx, f.y * T + 14 - cy, 30);
      v.fillRect(MONUMENT.x * T - 6 - cx, (MONUMENT.y - 1) * T - 4 - cy, MONUMENT.w * T + 12, 2 * T + 14); // the company sign is lit from below
      pool(SCRUM.x * T + 8 - cx, SCRUM.y * T - 6 - cy, 22); // so is the board
      pool(36 * T - cx, 7.5 * T - cy, 26); // the kiosk
      pool((COURT.x0 + COURT.x1 + 1) / 2 * T - cx, (COURT.y0 + COURT.y1 + 1) / 2 * T - cy, 62); pool((HOOPS.x0 + HOOPS.x1) / 2 * T - cx, (HOOPS.y0 + HOOPS.y1 + 1) / 2 * T - cy, 44); pool(25.8 * T - cx, 15.2 * T - cy, 26); // the courts are floodlit
      if (this.opts.interactive) pool(this.player.x * T + 8 - cx, this.player.y * T + 6 - cy, 15); // and you carry a little light of your own
      this.g.drawImage(this.veil, 0, 0);
    }

    aimCamera() {
      const p = this.player;
      const clampAxis = (center, view, lo, hi) => (view >= hi - lo ? (lo + hi - view) / 2 : Math.max(lo, Math.min(hi - view, center - view / 2)));
      const f = this.opts.focus, inset = (this.inset || 0) / this.scale;
      const x = f ? f.x * T - this.vw / 2 : clampAxis(p.x * T + 8 + inset / 2, this.vw, -3 * T, (CW + 3) * T + inset);
      const y = f ? f.y * T - this.vh / 2 : this.opts.hero ? CH * T - this.vh + 26 : clampAxis(p.y * T + 4, this.vh, -4 * T, (CH + 2) * T);
      if (!this.cam) this.cam = { x, y, fx: x, fy: y };
      this.cam.fx += (x - this.cam.fx) * 0.14; this.cam.fy += (y - this.cam.fy) * 0.14;
      this.cam.x = Math.round(this.cam.fx); this.cam.y = Math.round(this.cam.fy);
    }

    draw(now) {
      const g = this.g, cam = (this.aimCamera(), this.cam);
      g.fillStyle = RAMP[2]; g.fillRect(0, 0, this.vw, this.vh);
      g.drawImage(this.bg, -(cam.x + MX * T), -(cam.y + MYT * T));
      g.save();
      g.translate(-cam.x, -cam.y);

      // pond life: glints that come and go, two ducks
      for (let i = 0; i < 9; i++) {
        const gx = (POND.cx - POND.rx + 1.2 + ((i * 7.3) % (POND.rx * 2 - 2.6))) * T, gy = (POND.cy - 1.3 + ((i * 3.1) % 2.6)) * T;
        if (inPond(gx / T, gy / T, -0.6) && Math.floor(now / 500 + i * 1.7) % 4 === 0) R(g, RAMP[6], Math.round(gx), Math.round(gy), 6 + (i % 3) * 3, 1);
      }
      for (let i = 0; i < 2; i++) {
        const a = now / 5200 + i * 2.4;
        const dx = Math.round((POND.cx + Math.cos(a) * (2.6 - i)) * T), dy = Math.round((POND.cy + Math.sin(a) * 0.9 + 0.2) * T);
        const left = Math.sin(a) > 0;
        R(g, RAMP[6], dx, dy, 6, 3); R(g, RAMP[6], dx + (left ? -1 : 5), dy - 2, 3, 3); R(g, ACCENT, dx + (left ? -2 : 7), dy - 1, 1, 1); R(g, RAMP[0], dx + (left ? 0 : 6), dy - 2, 1, 1);
      }

      this.stampEmblem(30 * T + 2, 3 * T + 12, 2, WARM[6]);

      // the meeting room screen: the company logo, or the slide being shown
      {
        const sc = MEET.screen, m = this.meeting;
        if (!m) this.stampEmblem(sc.x + sc.w / 2 - 8, sc.y + 4, 2, RAMP[3]);
        else {
          const n = m.slide || 0;
          g.fillStyle = WARM[6]; g.fillRect(sc.x + 1, sc.y + 1, sc.w - 2, sc.h - 2);
          g.fillStyle = RAMP[0]; g.fillRect(sc.x + 5, sc.y + 4, 26 + ((n * 11) % 20), 3);
          g.fillStyle = RAMP[2]; for (let i = 0; i < 3; i++) { g.fillRect(sc.x + 5, sc.y + 10 + i * 4, 2, 2); g.fillRect(sc.x + 9, sc.y + 10 + i * 4, 18 + (((n + 1) * (i + 3) * 7) % 22), 2); }
          g.fillStyle = n % 2 ? RAMP[2] : ACCENT; g.fillRect(sc.x + sc.w - 24, sc.y + 6, 18, 13);
          g.fillStyle = WARM[6]; g.fillRect(sc.x + sc.w - 21, sc.y + 15 - (n % 3) * 2, 4, 2 + (n % 3) * 2); g.fillRect(sc.x + sc.w - 15, sc.y + 11, 4, 6); g.fillRect(sc.x + sc.w - 9, sc.y + 9 + (n % 2) * 3, 4, 8 - (n % 2) * 3);
          for (let i = 0; i < (m.total || 1); i++) { g.fillStyle = i === n ? RAMP[0] : WARM[3]; g.fillRect(sc.x + 5 + i * 4, sc.y + sc.h - 4, 2, 2); }
        }
      }

      const items = [];
      const visible = (x, y, w, h) => x + w > cam.x - 8 && x < cam.x + this.vw + 8 && y + h > cam.y - 8 && y < cam.y + this.vh + 8;

      for (const f of FURNITURE) {
        if (f.kind === 'monument') {
          if (visible(f.x * T - 16, f.y * T - 24, f.w * T + 32, 48)) items.push({ y: (f.y + 1) * T - 1, draw: () => this.drawMonument(g, f.x * T, (f.y + 1) * T - 2) });
          continue;
        }
        const s = f.kind === 'bikes' ? FURN.bikes(this.riding || this.bikeAt ? 2 : 3) : FURN[f.kind]();
        const w = (f.w || 1) * T;
        const x = f.x * T + Math.floor((w - s.artW) / 2), y = (f.y + 1) * T - s.artH - 1;
        if (!visible(x - 16, y, s.artW + 32, s.artH + 4)) continue;
        const big = f.kind === 'tree' || f.kind === 'pine';
        items.push({ y: (f.y + 1) * T - 1, draw: () => {
          if (f.y > 10 || !big) { g.fillStyle = RAMP[1]; for (let k = 0; k < 3; k++) g.fillRect(x + 2 + k, y + s.artH - 1 + k, Math.max(2, s.artW - 4 - k * 2), 1); }
          blit(g, s, x, y);
          if (f.kind === 'flag') {
            const wave = Math.floor(now / 260) % 3;
            R(g, RAMP[0], x + 3, y + 1, 19, 13);
            R(g, WARM[6], x + 4, y + 2 + (wave === 1 ? 1 : 0), 17, 11);
            this.stampEmblem(x + 8 + (wave === 2 ? 1 : 0), y + 3 + (wave === 1 ? 1 : 0), 1, RAMP[2]);
          }
          if (f.kind === 'rack') for (let i = 0; i < 5; i++) { const on = Math.floor(now / (180 + i * 70) + f.x * 3 + i) % 3; R(g, on === 0 ? ACCENT : on === 1 ? RAMP[6] : RAMP[3], x + 3 + ((i * 3) % 7), y + 4 + i * 5, 1, 1); R(g, RAMP[4], x + 10, y + 4 + i * 5, 1, 1); }
        } });
      }

      SEATS.forEach((seat, i) => {
        const e = this.staff.get(i), npc = this.npcs.get(i);
        const px = seat.x * T, py = seat.y * T;
        const atDesk = e && npc && npc.state === 'desk';
        if (visible(px - T, py - 24, 48, 64)) {
          items.push({ y: py + 14, draw: () => {
            blit(g, chairSprite(), px + 2, py + (atDesk ? 5 : 3));
            if (!atDesk) return;
            const working = e.status === 'working';
            const idleBeat = Math.floor(now / 400 + i * 7) % 11;
            const frame = working ? Math.floor(now / 170 + i * 3) % 2 : idleBeat === 0 ? 3 : 2;
            const glance = !working && idleBeat === 5 ? 'left' : !working && idleBeat === 8 ? 'right' : 'down';
            blit(g, personSprite(e.look, 'sit', frame, glance), px, py - 3);
          } });
          items.push({ y: py + T + 19, draw: () => {
            blit(g, deskSprite(seat.kind, i, !!e), px - T, py + T);
            if (e) R(g, e.status === 'blocked' || e.status === 'needs_you' ? (Math.floor(now / 350) % 2 ? ACCENT : RAMP[3]) : e.status === 'working' ? RAMP[2] : WARM[3], px + 7, py + T - 3, 2, 2);
          } });
        }
        if (e && npc && npc.state !== 'desk') {
          const nx = npc.x * T, ny = npc.y * T;
          const moving = npc.state === 'errand' ? !!npc.walking : npc.state !== 'break' && npc.state !== 'meet' && npc.state !== 'roam';
          items.push({ y: ny + T, draw: () => {
            g.fillStyle = RAMP[1]; g.fillRect(Math.round(nx) + 3, Math.round(ny) + 13, 10, 2); g.fillRect(Math.round(nx) + 4, Math.round(ny) + 15, 8, 1);
            const frame = moving ? Math.floor(now / 130 + i) % 2 : Math.floor(now / 400 + i * 5) % 9 === 0 ? 3 : 0;
            if (npc.riding) { // on a company bike, like you
              blit(g, personSprite(e.look, 'sit', 2, npc.face === 'up' ? 'up' : npc.face), nx, ny - 12 - (moving ? Math.floor(now / 110) % 2 : 0));
              blit(g, FURN.bike(), Math.round(nx) + 1, Math.round(ny) + 4);
            } else blit(g, personSprite(e.look, moving ? 'walk' : 'stand', frame, npc.face), nx, ny - 9);
          } });
        }
        if (e && npc) {
          const kind = STATUS_BUBBLE[e.status];
          const hx = npc.state === 'desk' ? px : npc.x * T, hy = npc.state === 'desk' ? py - 3 : npc.y * T - 9;
          if (kind) items.push({ y: 1e6, draw: () => {
            const bounce = kind === 'work' ? 0 : Math.round(Math.abs(Math.sin(now / 260 + i)) * 2);
            blit(g, bubbleSprite(kind, Math.floor(now / 280) % 3), hx + 10, hy - 14 - bounce);
          } });
        }
      });

      this.drawGames(items, now);
      items.push({ y: SCRUM.y * T + 15, draw: () => { // the company board, out where everybody passes
        const x = SCRUM.x * T - 9, y = SCRUM.y * T - 20, n = this.boardCount || {};
        g.fillStyle = RAMP[0]; g.fillRect(x - 1, y - 1, 36, 24); g.fillRect(x + 3, y + 23, 2, 9); g.fillRect(x + 29, y + 23, 2, 9);
        g.fillStyle = WARM[6]; g.fillRect(x, y, 34, 22);
        g.fillStyle = RAMP[0]; g.fillRect(x + 11, y + 1, 1, 20); g.fillRect(x + 22, y + 1, 1, 20);
        [['todo', 0, WARM[3]], ['doing', 11, RAMP[3]], ['review', 22, ACCENT]].forEach(([k, dx, col]) => { for (let i = 0; i < Math.min(5, n[k] || 0); i++) { g.fillStyle = col; g.fillRect(x + dx + 2, y + 2 + i * 4, 8, 3); } });
      } });

      if (this.bikeAt) { const bk = this.bikeAt; items.push({ y: bk.y * T + 15, draw: () => blit(g, FURN.bike(), bk.x * T + 1, bk.y * T + 3) }); }
      if (this.opts.interactive) {
        const p = this.player, px = p.x * T, py = p.y * T;
        items.push({ y: py + T, draw: () => {
          g.fillStyle = RAMP[1]; g.fillRect(Math.round(px) + 3, Math.round(py) + 13, 10, 2); g.fillRect(Math.round(px) + 4, Math.round(py) + 15, 8, 1);
          const frame = p.moving ? Math.floor(now / 120) % 2 : Math.floor(now / 400) % 9 === 0 ? 3 : 0;
          const hop = 0;
          if (this.riding) {
            const bob = p.moving ? Math.floor(now / 110) % 2 : 0;
            blit(g, personSprite(FOUNDER, 'sit', 2, p.face === 'up' ? 'up' : p.face), px, py - 12 - bob);
            blit(g, FURN.bike(), Math.round(px) + 1, Math.round(py) + 4);
          } else blit(g, personSprite(FOUNDER, p.moving ? 'walk' : 'stand', frame, p.face), px, py - 9 - hop);
        } });
      }
      items.sort((a, b) => a.y - b.y);
      for (const it of items) it.draw();
      g.restore();
      const dark = this.opts.lively ? 0 : window.Cubicle.daylight().dark; // the pictures on the landing page are always by day
      if (dark > 0.05) this.night(dark);
      if (this.fade) g.drawImage(this.fade, 0, this.vh - this.fade.height);
      if (this.fadeTop) { g.save(); g.translate(0, this.fadeTop.height); g.scale(1, -1); g.drawImage(this.fadeTop, 0, 0); g.restore(); }

      // HTML labels ride along with the camera
      SEATS.forEach((seat, i) => {
        const npc = this.npcs.get(i);
        const away = !!npc && npc.state !== 'desk';
        const x = away ? npc.x * T + 8 : seat.x * T + 8, y = away ? npc.y * T + 18 : (seat.y + 1) * T + 10.5;
        this.place(this.seatEls[i], x, y, this.near !== i || away);
      });
      BUILDINGS.forEach((b, i) => this.place(this.roomEls[i], b.x0 * T + 2, b.y0 * T - 9));
      const p = this.player;
      this.place(this.you, p.x * T + 8, p.y * T - 13, this.opts.interactive && this.near === null);
    }
  }

  Object.assign(window.Cubicle, {
    isFree, SCRUM, WorldView, founderSprite: (pose, frame, face) => personSprite(FOUNDER, pose, frame, face), SEATS, BUILDINGS, SKINS, HAIRS, SHIRTS, HAIR_STYLES, EXTRAS, randomLook, personSprite, portrait, figure, bubbleSprite,
  });
})();
