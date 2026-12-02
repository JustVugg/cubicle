// The arena: the three games played from where you stand.
// Ping-pong and basketball in first person, volleyball from behind your shoulder.
// A tiny perspective renderer on a 320x200 canvas, in the same two ramps as the campus.
(function () {
  'use strict';
  const C = window.Cubicle;
  const { RAMP, WARM, ACCENT, ACCENT_DARK, K, W, dither, drawText } = C;
  const VW = 320, VH = 200;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  class Arena {
    /**
     * @param {HTMLElement} root where the canvas goes
     * @param {object} opts game ('v' | 'p' | 'b'), opponents [{name, look}], mates [{name, look}], onHud(data), onExit()
     *   Basketball with nobody against you is shooting practice.
     */
    constructor(root, opts) {
      this.root = root; this.opts = opts;
      this.canvas = document.createElement('canvas');
      this.canvas.width = VW; this.canvas.height = VH;
      this.g = this.canvas.getContext('2d', { willReadFrequently: true });
      this.g.imageSmoothingEnabled = false;
      root.replaceChildren(this.canvas);
      this.keys = new Set();
      this.pressed = new Set(); // keys that went down since the last frame
      this.mouse = { x: 0.5, seen: false, down: false };
      this.t = 0;
      this.cam = { x: 0, y: 1.5, z: 0, h: 80, f: 250 };

      const NAME = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ' ': 'space', e: 'pass', E: 'pass', Shift: 'pass' };
      this._kd = (ev) => {
        if (ev.key === 'Escape') { ev.preventDefault(); return opts.onExit(); }
        const k = NAME[ev.key];
        if (!k) return;
        ev.preventDefault();
        if (!this.keys.has(k)) this.pressed.add(k);
        this.keys.add(k);
      };
      this._ku = (ev) => { const k = NAME[ev.key]; if (k) this.keys.delete(k); };
      this._mm = (ev) => { const r = this.canvas.getBoundingClientRect(); this.mouse.x = clamp((ev.clientX - r.left) / r.width, 0, 1); this.mouse.seen = true; };
      this._md = () => { this.mouse.down = true; this.pressed.add('space'); this.keys.add('space'); };
      this._mu = () => { this.mouse.down = false; this.keys.delete('space'); };
      window.addEventListener('keydown', this._kd);
      window.addEventListener('keyup', this._ku);
      this.canvas.addEventListener('mousemove', this._mm);
      this.canvas.addEventListener('mousedown', this._md);
      window.addEventListener('mouseup', this._mu);
      this._rs = () => this.fit();
      window.addEventListener('resize', this._rs);
      this.fit();

      // who plays: the colleagues over the net (or guarding you) and, two against two, the one on your side
      opts.opponents = opts.opponents || (opts.opponent ? [opts.opponent] : []);
      opts.mates = opts.mates || [];
      opts.opponent = opts.opponents[0];
      this.game = new GAMES[opts.game === 'b' && opts.opponents.length ? 'match' : opts.game](this);
      this.last = performance.now();
      const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); };
      this.raf = requestAnimationFrame(loop);
      this.pump = setInterval(() => { if (performance.now() - this.last > 40) this.frame(); }, 16);
    }

    destroy() {
      cancelAnimationFrame(this.raf); clearInterval(this.pump);
      window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku);
      window.removeEventListener('mouseup', this._mu); window.removeEventListener('resize', this._rs);
      this.root.replaceChildren();
    }

    fit() {
      const r = this.root.getBoundingClientRect();
      const s = Math.max(1, Math.floor(Math.min(r.width / VW, r.height / VH)));
      this.canvas.style.width = VW * s + 'px'; this.canvas.style.height = VH * s + 'px';
    }

    frame() {
      const now = performance.now(), dt = Math.min(0.033, (now - this.last) / 1000);
      this.last = now; this.t += dt;
      this.game.update(dt);
      this.game.draw(this.g);
      this.pressed.clear();
    }

    hud(data) { this.opts.onHud(data); }
    /** A match is over: the people who played get to remember it. */
    ended(won) { if (this.opts.onEnd) this.opts.onEnd(won); }

    // ---- projection and drawing

    /** World metres to screen pixels: [x, y, pixels per metre]. Null when behind the eye. */
    P(x, y, z) {
      const c = this.cam, d = z - c.z;
      if (d < 0.08) return null;
      const k = c.f / d;
      return [VW / 2 + (x - c.x) * k, c.h + (c.y - y) * k, k];
    }

    /** A canvas the size of the view, painted once in tones and dithered. */
    layer(paint) {
      const c = document.createElement('canvas');
      c.width = VW; c.height = VH;
      const g = c.getContext('2d', { willReadFrequently: true });
      paint(g);
      return dither(c);
    }

    /** The lawn and whatever the game paints on it, redrawn from where the camera is now. */
    ground(paint) {
      if (!this.gnd) { this.gnd = document.createElement('canvas'); this.gnd.width = VW; this.gnd.height = VH; this.gg = this.gnd.getContext('2d', { willReadFrequently: true }); }
      this.backdrop(this.gg);
      paint(this.gg);
      return dither(this.gnd);
    }

    /** Who is who: a name over a colleague, a yellow arrow over you. */
    tag(g, p, y) {
      const top = this.P(p.x, y, p.z);
      if (!top) return;
      const x = Math.round(top[0]), yy = Math.round(top[1]);
      if (p.human) { g.fillStyle = RAMP[0]; g.fillRect(x - 4, yy - 7, 9, 5); g.fillStyle = ACCENT; g.fillRect(x - 3, yy - 6, 7, 2); g.fillRect(x - 2, yy - 4, 5, 1); g.fillRect(x - 1, yy - 3, 3, 1); g.fillRect(x, yy - 2, 1, 1); return; }
      const label = p.who.name.toUpperCase().slice(0, 8), w = C.textWidth(label, 1);
      g.fillStyle = p.team ? RAMP[0] : RAMP[2]; g.fillRect(x - (w >> 1) - 2, yy - 8, w + 4, 9); drawText(g, label, x - (w >> 1), yy - 6, 1, WARM[6]);
    }

    poly(g, pts, fill) {
      const near = this.cam.z + 0.3, cut = []; // what is behind the eye is cut off, not thrown away
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], ain = a[2] >= near, bin = b[2] >= near;
        if (ain) cut.push(a);
        if (ain !== bin) { const u = (near - a[2]) / (b[2] - a[2]); cut.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, near]); }
      }
      if (cut.length < 3) return;
      const p = cut.map((q) => this.P(q[0], q[1], q[2]));
      g.fillStyle = typeof fill === 'number' ? K(fill) : fill;
      g.beginPath(); g.moveTo(p[0][0], p[0][1]);
      for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]);
      g.closePath(); g.fill();
    }

    line(g, a, b, color, width) {
      const p = this.P(a[0], a[1], a[2]), q = this.P(b[0], b[1], b[2]);
      if (!p || !q) return;
      g.strokeStyle = typeof color === 'number' ? K(color) : color; g.lineWidth = width || 1;
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
    }

    /** Sky, the far campus and the mowed lawn running to the horizon. */
    backdrop(g) {
      const c = this.cam, h = Math.round(c.h);
      const dark = C.daylight().dark, night = dark > 0.6; // the sky follows this computer's clock
      const sky = g.createLinearGradient(0, 0, 0, h);
      if (night) { sky.addColorStop(0, K(0.2)); sky.addColorStop(1, K(1.3)); } else { sky.addColorStop(0, W(6 - dark * 2.2)); sky.addColorStop(1, W(5.1 - dark * 3)); }
      g.fillStyle = sky; g.fillRect(0, 0, VW, h);
      if (night) { // stars, and a moon
        let s = 7; const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 8) / 16777216; };
        g.fillStyle = W(6); for (let i = 0; i < 46; i++) g.fillRect(Math.floor(rnd() * VW), Math.floor(rnd() * (h - 26)), 1, 1);
        g.fillRect(262, 9, 9, 9); g.fillStyle = K(0.2); g.fillRect(266, 9, 6, 6);
      }
      this.dark = dark;
      for (const [x, y, w] of night ? [] : [[30, 14, 44], [150, 24, 60], [250, 10, 38], [96, 38, 30]]) { g.fillStyle = W(6); g.fillRect(x, y, w, 5); g.fillRect(x + 8, y - 3, w - 20, 3); }
      for (const [x, w, hh] of [[20, 70, 20], [120, 46, 15], [214, 84, 23]]) { // the offices, far away
        g.fillStyle = W(1); g.fillRect(x - 2, h - hh - 3, w + 4, 4);
        g.fillStyle = W(night ? 1.4 : 5.6); g.fillRect(x, h - hh, w, hh);
        g.fillStyle = night ? ACCENT : K(2.4); for (let i = 6; i < w - 8; i += 14) g.fillRect(x + i, h - hh + 5, 8, 6);
      }
      let seed = 11;
      const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) / 16777216; };
      for (let i = 0; i < 26; i++) { // trees along the hedge
        const x = Math.floor(rnd() * VW), s = 9 + Math.floor(rnd() * 12), pine = rnd() < 0.6;
        g.fillStyle = K(night ? (pine ? 0.15 : 0.3) : pine ? 0.7 : 1);
        if (pine) for (let j = 0; j < s; j++) g.fillRect(x - Math.ceil((j + 1) * 0.36), h - s + j - 2, Math.ceil((j + 1) * 0.72), 1);
        else { g.fillRect(x - s / 3, h - s - 1, s / 1.5, s - 3); g.fillRect(x - s / 2, h - s + 3, s, s - 9); }
      }
      g.fillStyle = K(night ? 0.3 : 1); g.fillRect(0, h - 3, VW, 4);
      for (let y = h + 1; y < VH; y++) { // lawn, in mowing stripes that widen toward you
        const z = (c.y * c.f) / (y - c.h);
        g.fillStyle = K(Math.floor((z + c.z + 440) / 2.2) % 2 ? 2.25 - dark * 1.0 : 2 - dark * 0.95); // the stripes stay on the ground when the camera walks; the lawn goes dark with the evening
        g.fillRect(0, y, VW, 1);
      }
    }

    /** A shadow made of dots, so what is under it still shows. */
    shadow(g, x, z, r, y) {
      const p = this.P(x, y || 0, z);
      if (!p) return;
      const rx = Math.max(1, r * p[2]), ry = Math.max(1, rx * 0.34);
      g.fillStyle = RAMP[0];
      for (let j = -Math.ceil(ry); j <= ry; j++) {
        for (let i = -Math.ceil(rx); i <= rx; i++) {
          const px = Math.round(p[0]) + i, py = Math.round(p[1]) + j;
          if ((px + py) % 2 === 0 && (i / rx) ** 2 + (j / ry) ** 2 <= 1) g.fillRect(px, py, 1, 1);
        }
      }
    }

    ball(g, x, y, z, r, color) {
      const p = this.P(x, y, z);
      if (!p) return;
      const rr = Math.max(1.2, r * p[2]), cx = Math.round(p[0]), cy = Math.round(p[1]);
      for (const [rad, col] of [[rr + 1, RAMP[0]], [rr, color]]) {
        g.fillStyle = col;
        for (let j = -Math.ceil(rad); j <= rad; j++) { const w = Math.sqrt(Math.max(0, rad * rad - j * j)); g.fillRect(Math.round(cx - w), cy + j, Math.max(1, Math.round(w * 2)), 1); }
      }
      if (rr > 4) { g.fillStyle = RAMP[0]; g.fillRect(Math.round(cx - rr * 0.8), cy, Math.round(rr * 1.6), 1); g.fillRect(cx, Math.round(cy - rr * 0.8), 1, Math.round(rr * 1.6)); }
      return [cx, cy, rr];
    }

    /** A person standing on the ground at (x, z), drawn `tall` metres high. */
    person(g, sprite, x, z, tall, lift) {
      const p = this.P(x, 0, z);
      if (!p) return;
      const s = (tall * p[2]) / 24;
      g.drawImage(sprite, Math.round(p[0] - sprite.ox * s - 8 * s), Math.round(p[1] - (sprite.oy + 24) * s - (lift || 0) * p[2]), Math.round(sprite.width * s), Math.round(sprite.height * s));
    }
  }

  // ------------------------------------------------------------ ping-pong

  const TT = { y: 0.76, half: 0.76, z0: 1.15, z1: 3.89, net: 2.52, netH: 0.16, g: 6.2, r: 0.03 };

  class PingPong {
    constructor(A) {
      this.A = A;
      Object.assign(A.cam, { x: 0, y: 1.42, z: 0, h: 64, f: 262 });
      this.far = A.layer((g) => A.backdrop(g));
      this.table = A.layer((g) => {
        const { y, half: hw, z0, z1, net, netH } = TT;
        for (const [lx, lz] of [[-hw + 0.1, z1 - 0.2], [hw - 0.1, z1 - 0.2], [-hw + 0.1, z0 + 0.3], [hw - 0.1, z0 + 0.3]]) A.poly(g, [[lx - 0.04, y, lz], [lx + 0.04, y, lz], [lx + 0.04, 0, lz], [lx - 0.04, 0, lz]], W(1));
        A.poly(g, [[-hw, y, z0], [hw, y, z0], [hw, y - 0.05, z0], [-hw, y - 0.05, z0]], 0.5);
        A.poly(g, [[-hw, y, z0], [hw, y, z0], [hw, y, z1], [-hw, y, z1]], 1.5);
        A.poly(g, [[-hw, y, net], [hw, y, net], [hw, y, z1], [-hw, y, z1]], 1.75); // the far half, a shade lighter
        const stripe = (a, b, c, d) => A.poly(g, [a, b, c, d], W(6));
        stripe([-hw, y, z0], [-hw + 0.03, y, z0], [-hw + 0.03, y, z1], [-hw, y, z1]); stripe([hw - 0.03, y, z0], [hw, y, z0], [hw, y, z1], [hw - 0.03, y, z1]);
        stripe([-0.008, y, z0], [0.008, y, z0], [0.008, y, z1], [-0.008, y, z1]);
        stripe([-hw, y, z1 - 0.03], [hw, y, z1 - 0.03], [hw, y, z1], [-hw, y, z1]); stripe([-hw, y, z0], [hw, y, z0], [hw, y, z0 + 0.05], [-hw, y, z0 + 0.05]);
        A.poly(g, [[-hw - 0.1, y + netH, net], [hw + 0.1, y + netH, net], [hw + 0.1, y, net], [-hw - 0.1, y, net]], 3.4); // the net, see-through once dithered
        A.poly(g, [[-hw - 0.1, y + netH + 0.012, net], [hw + 0.1, y + netH + 0.012, net], [hw + 0.1, y + netH - 0.012, net], [-hw - 0.1, y + netH - 0.012, net]], W(6));
        for (const sx of [-hw - 0.1, hw + 0.1]) A.poly(g, [[sx - 0.015, y + netH + 0.02, net], [sx + 0.015, y + netH + 0.02, net], [sx + 0.015, y - 0.04, net], [sx - 0.015, y - 0.04, net]], 0.3);
      });
      this.pad = { x: 0, v: 0, y: 1.0 }; this.opp = { x: 0 };
      this.reset();
    }

    reset() { Object.assign(this, { you: 0, them: 0, ball: null, wait: 1.4, rally: 0, over: false, serves: 0 }); this.show('First to 5. Watch the ball come over the net.'); }

    show(note) {
      this.note = note;
      this.A.hud({ title: 'Ping-pong', versus: this.A.opts.opponent.name, score: `${this.you} - ${this.them}`, note,
        keys: [['mouse or A D', 'move the bat'], ['', 'the ball is hit when it reaches your bat'], ['move as you hit', 'send it left or right, and faster']] });
    }

    /** Send the ball so that it bounces at (tx, tz) after `T` seconds. */
    shoot(tx, tz, T, by) {
      const b = this.ball;
      b.vx = (tx - b.x) / T; b.vz = (tz - b.z) / T; b.vy = (TT.y + TT.r - b.y + 0.5 * TT.g * T * T) / T;
      b.by = by; b.bounces = 0;
    }

    point(mine, why) {
      if (mine) this.you++; else this.them++;
      this.ball = null; this.wait = 1.2; this.rally = 0;
      if (this.you >= 5 || this.them >= 5) { this.over = true; this.A.ended(this.you > this.them); this.show(`${why} ${this.you > this.them ? 'You win' : 'You lose'} ${this.you} to ${this.them}. Space to play again.`); }
      else this.show(why);
    }

    update(dt) {
      const A = this.A, pad = this.pad, b = this.ball;
      // your bat
      let nx = pad.x;
      if (A.keys.has('left')) { nx -= 2.1 * dt; A.mouse.seen = false; }
      else if (A.keys.has('right')) { nx += 2.1 * dt; A.mouse.seen = false; }
      else if (A.mouse.seen) nx = (A.mouse.x - 0.5) * 2.1;
      nx = clamp(nx, -1.05, 1.05);
      pad.v += ((nx - pad.x) / Math.max(dt, 0.001) - pad.v) * 0.3;
      pad.x = nx;
      if (b) pad.y += (clamp(b.y, 0.86, 1.3) - pad.y) * Math.min(1, dt * 14);

      if (this.over) { if (A.pressed.has('space')) this.reset(); return; }
      if (!b) {
        this.wait -= dt;
        if (this.wait <= 0) { this.ball = { x: this.opp.x, y: 1.02, z: TT.z1 - 0.05 }; this.shoot(rand(-0.4, 0.4), TT.z0 + rand(0.45, 0.95), 0.82, 'them'); }
        return;
      }
      // the colleague slides to where the ball is going
      const goal = b.vz > 0 ? b.x + b.vx * ((TT.z1 + 0.1 - b.z) / b.vz) : 0;
      this.opp.x += clamp(clamp(goal, -0.9, 0.9) - this.opp.x, -2.0 * dt, 2.0 * dt);

      for (let step = 0; step < 3 && this.ball === b; step++) {
        const h = dt / 3, pz = b.z;
        b.vy -= TT.g * h; b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
        const other = b.by === 'you' ? 'them' : 'you';
        if ((pz - TT.net) * (b.z - TT.net) <= 0 && b.y < TT.y + TT.netH) return this.point(b.by !== 'you', b.by === 'you' ? 'Into the net.' : 'They hit the net.');
        if (b.y <= TT.y + TT.r && b.vy < 0 && Math.abs(b.x) <= TT.half + 0.02 && b.z >= TT.z0 - 0.02 && b.z <= TT.z1 + 0.02) {
          const side = b.z < TT.net ? 'you' : 'them';
          if (side === b.by) return this.point(b.by !== 'you', b.by === 'you' ? 'It bounced on your own side.' : 'It bounced on their own side.');
          if (++b.bounces >= 2) return this.point(b.by === 'you', b.by === 'you' ? 'Two bounces. Your point.' : 'It bounced twice. Their point.');
          b.y = TT.y + TT.r; b.vy = -b.vy * 0.84;
        }
        if (b.y < TT.y - 0.35 || b.z < 0.25 || b.z > 6) {
          if (!b.bounces) return this.point(b.by !== 'you', b.by === 'you' ? 'Long. Their point.' : 'They hit it out.');
          return this.point(b.by === 'you', b.by === 'you' ? 'They could not reach it.' : 'It got past you.');
        }
        // your bat
        if (b.by === 'them' && b.bounces === 1 && b.vz < 0 && b.z <= 1.02 && pz > 1.02 && Math.abs(b.x - pad.x) < 0.21) {
          const swing = clamp(pad.v, -4.5, 4.5);
          this.rally++;
          this.shoot(clamp(b.x * 0.3 + swing * 0.2 + (b.x - pad.x) * 0.6, -1.0, 1.0), TT.net + rand(0.5, 1.15), clamp(0.74 - Math.abs(swing) * 0.045, 0.5, 0.74), 'you');
          this.show(this.rally > 2 ? `Rally of ${this.rally}.` : this.note);
        }
        // theirs
        if (b.by === 'you' && b.bounces === 1 && b.vz > 0 && b.z >= TT.z1 + 0.05 && pz < TT.z1 + 0.05 && Math.abs(b.x - this.opp.x) < 0.26) {
          if (Math.random() < Math.min(0.3, 0.03 + this.rally * 0.012 + Math.hypot(b.vx, b.vz) * 0.012)) return this.point(true, 'They fluffed it. Your point.'); // nobody is perfect, least of all against a fast ball
          const away = Math.random() < Math.min(0.75, 0.35 + this.rally * 0.06);
          this.shoot(away ? (pad.x > 0 ? -1 : 1) * rand(0.25, 0.62) : rand(-0.5, 0.5), TT.z0 + rand(0.4, 0.95), Math.max(0.52, 0.78 - this.rally * 0.02), 'them');
        }
      }
    }

    draw(g) {
      const A = this.A, b = this.ball, pad = this.pad;
      g.drawImage(this.far, 0, 0);
      const moving = b && b.vz > 0 && Math.abs(b.x - this.opp.x) > 0.1;
      A.person(g, C.personSprite(A.opts.opponent.look, moving ? 'walk' : 'stand', Math.floor(A.t * 8) % 2, 'down'), this.opp.x, 5.0, 1.5);
      A.ball(g, this.opp.x + 0.28, 0.98, TT.z1 + 0.15, 0.085, ACCENT);
      g.drawImage(this.table, 0, 0);
      if (b) {
        if (Math.abs(b.x) < TT.half && b.z > TT.z0 && b.z < TT.z1) A.shadow(g, b.x, b.z, 0.035, TT.y);
        A.ball(g, b.x, b.y, b.z, 0.034, WARM[6]);
      }
      // your bat: a ring of dots, so the ball stays visible through it
      const p = A.P(pad.x, pad.y, 1.02);
      if (p) {
        const cx = Math.round(p[0]), cy = Math.round(p[1]), r = Math.round(0.085 * p[2]);
        g.fillStyle = WARM[2]; g.fillRect(cx - 3, cy + r - 2, 7, 40); g.fillStyle = RAMP[0]; g.fillRect(cx - 4, cy + r - 2, 1, 40); g.fillRect(cx + 4, cy + r - 2, 1, 40);
        for (let j = -r - 1; j <= r + 1; j++) for (let i = -r - 1; i <= r + 1; i++) {
          const d = Math.hypot(i, j);
          if (d > r + 1) continue;
          if (d > r - 1.5) { g.fillStyle = RAMP[0]; g.fillRect(cx + i, cy + j, 1, 1); }
          else if ((i + j) % 2 === 0) { g.fillStyle = ACCENT; g.fillRect(cx + i, cy + j, 1, 1); }
        }
      }
    }
  }

  // ----------------------------------------------------------- basketball

  const HB = { rimY: 3.05, R: 0.27, ballR: 0.12, g: 9.8, angle: (54 * Math.PI) / 180, release: 2.1, spots: [3.4, 4.4, 5.4, 6.2, 7.1, 7.8] };
  const names = (list) => list.map((p) => p.name).join(' and ');

  /** Shooting alone against the clock. Also the hoop, the ball and the hands that the match below plays with. */
  class Hoops {
    constructor(A) {
      this.A = A;
      this.reset();
    }

    reset() {
      Object.assign(this, { points: 0, streak: 0, clock: 45, running: false, over: false, ball: null, charge: null, key: 0, d: 0, made: 0, tries: 0 });
      this.spot(4.4);
      this.show(`Hold Space to load the shot, let go to shoot. Best so far: ${this.best()}.`);
    }

    best() { try { return Number(localStorage.getItem('cubicle.hoops.best')) || 0; } catch { return 0; } }

    /** Stand `d` metres from the hoop and repaint what you see from there. */
    spot(d) {
      const A = this.A;
      this.d = d;
      Object.assign(A.cam, { x: 0, y: 1.72, z: 0, h: 122, f: 250 });
      this.scene = A.layer((g) => {
        A.backdrop(g);
        A.poly(g, [[-9, 0, 0.6], [9, 0, 0.6], [9, 0, d + 2.2], [-9, 0, d + 2.2]], W(3.5)); // the clay
        const strip = (pts) => A.poly(g, pts, W(6));
        const lane = 1.8, ft = d - 4.6, base = d + 1.2;
        strip([[-lane, 0, ft], [lane, 0, ft], [lane, 0, ft + 0.08], [-lane, 0, ft + 0.08]]);
        strip([[-lane, 0, ft], [-lane + 0.07, 0, ft], [-lane + 0.07, 0, base], [-lane, 0, base]]); strip([[lane - 0.07, 0, ft], [lane, 0, ft], [lane, 0, base], [lane - 0.07, 0, base]]);
        strip([[-9, 0, base], [9, 0, base], [9, 0, base + 0.08], [-9, 0, base + 0.08]]);
        for (let a = -1.45; a < 1.45; a += 0.06) { // the three-point arc
          const x0 = Math.sin(a) * 6.75, z0 = d - Math.cos(a) * 6.75, x1 = Math.sin(a + 0.06) * 6.75, z1 = d - Math.cos(a + 0.06) * 6.75;
          if (z0 > 0.7 && z1 > 0.7) strip([[x0, 0, z0], [x1, 0, z1], [x1 * 0.99, 0, z1 + 0.09], [x0 * 0.99, 0, z0 + 0.09]]);
        }
        const zb = d + 0.42;
        A.poly(g, [[-0.09, 0, zb + 0.9], [0.09, 0, zb + 0.9], [0.09, 3.3, zb + 0.9], [-0.09, 3.3, zb + 0.9]], W(1)); // the post
        A.poly(g, [[-0.95, 4.0, zb], [0.95, 4.0, zb], [0.95, 2.85, zb], [-0.95, 2.85, zb]], W(0.6));
        A.poly(g, [[-0.9, 3.95, zb], [0.9, 3.95, zb], [0.9, 2.9, zb], [-0.9, 2.9, zb]], W(6));
        A.poly(g, [[-0.32, 3.55, zb], [0.32, 3.55, zb], [0.32, 3.05, zb], [-0.32, 3.05, zb]], 2);
        A.poly(g, [[-0.26, 3.49, zb], [0.26, 3.49, zb], [0.26, 3.1, zb], [-0.26, 3.1, zb]], W(6));
      });
      const h = HB.rimY - HB.release, c = Math.cos(HB.angle);
      this.vPerfect = Math.sqrt((HB.g * d * d) / (2 * c * c * (d * Math.tan(HB.angle) - h)));
      this.pPerfect = (this.vPerfect - 5.5) / 5.5;
    }

    show(note) {
      this.note = note === undefined ? this.note : note;
      this.A.hud({ title: 'Basketball', score: `${this.points}`, note: this.note, clock: this.running ? this.clock : null,
        keys: [['mouse or A D', 'aim: keep the cross on the hoop'], ['hold Space', 'the bar climbs: let go in the yellow part'], ['', 'far shots are worth 3']] });
    }

    /** Where you are aiming: your hands are never perfectly still. */
    aimStep(dt) {
      const A = this.A;
      if (A.keys.has('left')) { this.aimKey = (this.aimKey || 0) - 0.55 * dt; A.mouse.seen = false; }
      if (A.keys.has('right')) { this.aimKey = (this.aimKey || 0) + 0.55 * dt; A.mouse.seen = false; }
      if (A.mouse.seen) this.aimKey = (A.mouse.x - 0.5) * 0.62;
      this.aimKey = clamp(this.aimKey || 0, -0.34, 0.34);
      this.aim = this.aimKey + 0.03 * Math.sin(A.t * 1.7) + 0.018 * Math.sin(A.t * 3.1 + 1);
    }

    /** Space held loads the shot, letting go throws it. True on the frame the ball leaves your hands. */
    loadStep(dt, speed) {
      if (this.A.keys.has('space')) { if (this.charge === null) this.charge = 0; this.charge += dt * speed; return false; }
      if (this.charge === null) return false;
      const p = 1 - Math.abs(1 - (this.charge % 2)); // up, then back down
      const v = this.vPerfect + (p - this.pPerfect) * 5.5 * 0.42, c = Math.cos(HB.angle);
      this.ball = { x: 0, y: HB.release, z: 0.75, vx: v * c * Math.sin(this.aim), vy: v * Math.sin(HB.angle), vz: v * c * Math.cos(this.aim), age: 0, made: false, worth: this.d > 6.7 ? 3 : 2 };
      this.charge = null;
      return true;
    }

    /** Move the ball: board, rim, floor. Null while it flies, then how it ended. */
    flyStep(dt) {
      const b = this.ball, d = this.d, zb = d + 0.42;
      for (let step = 0; step < 5; step++) {
        const h = dt / 5, py = b.y, pz = b.z;
        b.vy -= HB.g * h; b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
        if (pz + HB.ballR < zb && b.z + HB.ballR >= zb && Math.abs(b.x) < 0.95 && b.y > 2.85 && b.y < 4.0) { b.z = zb - HB.ballR; b.vz = -b.vz * 0.55; b.vx *= 0.8; } // the board
        const hx = b.x, hz = b.z - d, hd = Math.hypot(hx, hz);
        if (hd > 1e-4) { // the rim: the nearest point of the ring
          const rx = (hx / hd) * HB.R, rz = d + (hz / hd) * HB.R;
          const nx = b.x - rx, ny = b.y - HB.rimY, nz = b.z - rz, dist = Math.hypot(nx, ny, nz);
          if (dist < 0.105 && dist > 1e-4) {
            const ux = nx / dist, uy = ny / dist, uz = nz / dist, vn = b.vx * ux + b.vy * uy + b.vz * uz;
            if (vn < 0) { b.vx -= 1.5 * vn * ux; b.vy -= 1.5 * vn * uy; b.vz -= 1.5 * vn * uz; b.rim = true; }
            b.x = rx + ux * 0.105; b.y = HB.rimY + uy * 0.105; b.z = rz + uz * 0.105;
          }
        }
        if (!b.made && py > HB.rimY && b.y <= HB.rimY && b.vy < 0 && hd < HB.R - 0.04) { b.made = true; b.vx *= 0.3; b.vz *= 0.3; }
        if (b.y <= HB.ballR && b.vy < 0) { b.y = HB.ballR; b.vy = -b.vy * 0.6; b.floor = true; }
      }
      b.age += dt;
      if ((b.made && b.y < 2.0) || b.floor || b.age > 3.2 || b.z > d + 4 || Math.abs(b.x) > 9) { this.ball = null; return b; }
      return null;
    }

    update(dt) {
      const A = this.A;
      if (this.over) { if (A.pressed.has('space')) this.reset(); return; }
      if (this.running) {
        this.clock -= dt;
        if (Math.floor(this.clock * 4) !== this.key) { this.key = Math.floor(this.clock * 4); this.show(); }
        if (this.clock <= 0 && !this.ball) {
          const was = this.best();
          try { if (this.points > was) localStorage.setItem('cubicle.hoops.best', String(this.points)); } catch { /* private mode */ }
          this.running = false; this.over = true; this.clock = 0;
          return this.show(`Time. ${this.points} points from ${this.made} of ${this.tries} shots${this.points > was ? ', a new best' : `, best is ${was}`}. Space to go again.`);
        }
      }
      this.aimStep(dt);
      if (!this.ball) {
        if (this.next > 0) { this.next -= dt; if (this.next <= 0) { let d; do { d = HB.spots[Math.floor(Math.random() * HB.spots.length)]; } while (d === this.d); this.spot(d); } return; }
        if (this.loadStep(dt, 0.95 + Math.min(0.5, this.streak * 0.12))) { this.tries++; if (!this.running) { this.running = true; this.clock = 45; } }
        return;
      }
      const b = this.flyStep(dt);
      if (!b) return;
      if (b.made) { this.points += b.worth; this.made++; this.streak++; } else this.streak = 0;
      this.show(b.made ? `${b.rim ? 'Off the rim and in' : 'Nothing but net'}, ${b.worth} points.${this.streak >= 3 ? ' On fire: the bar is faster now.' : ''}` : b.rim ? 'Off the rim.' : 'Missed everything.');
      this.next = 0.25;
    }

    drawBall(g) {
      const b = this.ball;
      if (b) { this.A.shadow(g, b.x, b.z, 0.14); this.A.ball(g, b.x, b.y, b.z, HB.ballR, this.streak >= 3 ? ACCENT : ACCENT_DARK); }
    }

    /** The rim and the net, with the ball in front of or behind them. `ball` false leaves the ball to the caller. */
    drawHoop(g, ball) {
      const A = this.A, b = ball === false ? null : this.ball, d = this.d;
      const c = A.P(0, HB.rimY, d);
      const rx = HB.R * c[2], ry = Math.max(2, rx * 0.3), cx = c[0], cy = c[1];
      const arc = (from, to, color) => { g.fillStyle = color; for (let a = from; a <= to; a += 0.06) g.fillRect(Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), 2, 2); };
      const net = () => { g.fillStyle = WARM[6]; for (let i = -3; i <= 3; i++) for (let j = 1; j < ry * 3.4; j += 2) g.fillRect(Math.round(cx + (i / 3) * rx * (1 - j / (ry * 9))), Math.round(cy + j), 1, 1); };
      const through = b && b.z > d - HB.R - 0.1; // beyond the front of the rim: the rim goes on top
      arc(Math.PI, Math.PI * 2, ACCENT_DARK);
      if (b && through) this.drawBall(g);
      net(); arc(0, Math.PI, ACCENT);
      if (b && !through) this.drawBall(g);
    }

    /** The cross you aim with, the ball in your hands and the bar that loads the shot. */
    drawHands(g) {
      const A = this.A, d = this.d;
      const aimAt = A.P(Math.tan(this.aim) * d, HB.rimY + 0.45, d);
      if (aimAt) { g.fillStyle = RAMP[0]; g.fillRect(Math.round(aimAt[0]) - 5, Math.round(aimAt[1]), 11, 1); g.fillRect(Math.round(aimAt[0]), Math.round(aimAt[1]) - 5, 1, 11); }
      const hx = VW / 2 + this.aim * 150, hy = VH + 6 - (this.charge !== null ? 6 : 0);
      for (const [r, col] of [[31, RAMP[0]], [30, this.streak >= 3 ? ACCENT : ACCENT_DARK]]) { g.fillStyle = col; for (let j = -r; j <= r; j++) { const w = Math.sqrt(r * r - j * j); g.fillRect(Math.round(hx - w), hy + j, Math.round(w * 2), 1); } }
      g.fillStyle = RAMP[0]; g.fillRect(Math.round(hx) - 30, hy - 8, 60, 1); g.fillRect(Math.round(hx), hy - 30, 1, 30);
      const bx = VW - 20, by = 36, bh = 120, p = this.charge === null ? 0 : 1 - Math.abs(1 - (this.charge % 2));
      g.fillStyle = RAMP[0]; g.fillRect(bx - 1, by - 1, 12, bh + 2);
      g.fillStyle = WARM[5]; g.fillRect(bx, by, 10, bh);
      g.fillStyle = ACCENT; g.fillRect(bx, Math.round(by + bh - (this.pPerfect + 0.05) * bh), 10, Math.max(3, Math.round(0.1 * bh)));
      g.fillStyle = RAMP[2]; g.fillRect(bx + 2, Math.round(by + bh - p * bh), 6, Math.round(p * bh));
      g.fillStyle = RAMP[0]; g.fillRect(bx - 3, Math.round(by + bh - p * bh) - 1, 16, 2);
    }

    draw(g) {
      g.drawImage(this.scene, 0, 0);
      this.drawHoop(g);
      drawText(g, `${this.d.toFixed(1)} M`, 8, 8, 2, RAMP[0]);
      drawText(g, `${this.d > 6.7 ? 3 : 2} POINTS`, 8, 22, 1, RAMP[0]);
      if (!this.ball && !this.over) this.drawHands(g);
    }
  }

  /**
   * A real game on the half court, one against one or two against two.
   * You run, dribble, shoot on the jump, pass, steal, block and fight for the
   * rebound; so do they. Street rules: after a basket the other team gets the
   * ball at the top, and a ball won under the hoop goes back behind the arc first.
   */
  const SB = { hx: 0, hz: 10.5, arc: 5.8, side: 5.8, base: 11.6, top: 0.7, g: 9.8, win: 11 };
  const toHoop = (p) => Math.hypot(p.x - SB.hx, p.z - SB.hz);
  const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  class Streetball {
    constructor(A) {
      this.A = A;
      Object.assign(A.cam, { x: 0, y: 3.4, z: -3.2, h: 46, f: 250 });
      this.reset();
    }

    reset() {
      const o = this.A.opts, two = o.mates.length > 0 && o.opponents.length > 1;
      const mk = (who, team, human) => ({ who, team, human: !!human, x: 0, z: 0, sx: 0, sz: 0, face: 'up', moving: false, jump: -9, load: null, cool: 0, think: 0, spot: null, mark: null });
      const us = [mk({ name: 'You' }, 0, true)], them = [mk(o.opponents[0], 1)];
      if (two) { us.push(mk(o.mates[0], 0)); them.push(mk(o.opponents[1], 1)); }
      us.forEach((p, i) => { p.mark = them[i]; them[i].mark = p; });
      this.teams = [us, them]; this.players = [...us, ...them]; this.me = us[0];
      Object.assign(this, { score: [0, 0], over: false, ball: null, freeze: 0, offence: 0, clear: null, held: 0, call: -9, turn: 0 });
      this.check(0, `First to ${SB.win}. Your ball: run at the hoop, or shoot from where you are.`);
    }

    show(note) {
      this.note = note === undefined ? this.note : note;
      const mate = this.teams[0][1];
      this.A.hud({ title: 'Basketball', versus: names(this.teams[1].map((p) => p.who)), with: mate ? mate.who.name : null, score: `${this.score[0]} - ${this.score[1]}`, note: this.note,
        keys: [['W A S D', 'run'], ['hold Space', 'with the ball: jump, let go at the top to shoot'], ['Space', 'without it: steal when you are close, jump to block'], mate ? ['E', `pass to ${mate.who.name}, or call for the ball`] : ['', 'behind the arc is worth 3']] });
    }

    /** The ball goes to a team at the top of the court and everybody takes their place. */
    check(team, note) {
      const off = this.teams[team], def = this.teams[1 - team];
      const h = off[this.turn++ % off.length === 0 || off.length === 1 ? 0 : 1] || off[0];
      off.forEach((p) => { if (p === h) { p.x = 0; p.z = 3.3; } else { p.x = (this.turn % 2 ? -1 : 1) * 3.8; p.z = 6.2; } });
      def.forEach((p) => { const m = p.mark, d = toHoop(m) || 1; p.x = m.x + ((SB.hx - m.x) / d) * 1.5; p.z = m.z + ((SB.hz - m.z) / d) * 1.5; });
      for (const p of this.players) Object.assign(p, { sx: p.mark.x, sz: p.mark.z, load: null, jump: -9, cool: 0.6, think: 0.4, spot: null, moving: false, face: p.team === team ? 'up' : 'down' });
      this.offence = team; this.clear = null; this.held = 0; this.freeze = 1.0;
      this.ball = { state: 'held', by: h };
      this.show(note);
    }

    take(p, how) {
      const changed = p.team !== this.offence;
      this.ball = { state: 'held', by: p };
      p.load = null;
      if (changed || how === 'steal') {
        this.offence = p.team; this.held = 0;
        this.clear = toHoop(p) < SB.arc ? p.team : null; // won under the hoop: back behind the arc first
        for (const q of this.players) { q.spot = null; q.think = 0.3; }
        this.show(p.human ? (this.clear !== null ? 'You have it. Take it back behind the arc.' : 'You have it.') : `${p.who.name} ${how === 'steal' ? 'stole it' : 'has it'}.`);
      } else if (how === 'rebound') this.show(p.human ? 'Your rebound. Go again.' : `${p.who.name} got the rebound.`);
    }

    loose(x, y, z, vx, vy, vz, last) { this.ball = { state: 'loose', x, y, z, vx, vy, vz, last, age: 0 }; }

    pass(from, to) {
      const T = Math.max(0.18, gap(from, to) / 11);
      let thief = null;
      for (const o of this.teams[1 - from.team]) { // someone standing in the lane may pick it off
        const dx = to.x - from.x, dz = to.z - from.z, l2 = dx * dx + dz * dz || 1, u = clamp(((o.x - from.x) * dx + (o.z - from.z) * dz) / l2, 0, 1);
        if (u > 0.15 && Math.hypot(o.x - (from.x + dx * u), o.z - (from.z + dz * u)) < 0.55 && Math.random() < 0.5) thief = { o, u };
      }
      this.ball = { state: 'pass', x0: from.x, z0: from.z, to, t: 0, T, thief, by: from };
      from.load = null; this.call = -9;
    }

    release(p, quality) {
      const A = this.A, d = toHoop(p), pts = d >= SB.arc ? 3 : 2;
      let chance = d < 1.8 ? 0.9 : d < 3.5 ? 0.7 : d < 5.4 ? 0.56 : d < 7.2 ? 0.43 : 0.18, blocker = null;
      for (const o of this.teams[1 - p.team]) {
        const far = gap(p, o), up = A.t - o.jump < 0.55;
        if (far > 1.35) continue;
        chance *= up ? 0.45 : 0.72; // a hand in the face
        if (up && far < 1.0 && Math.random() < 0.38) blocker = o;
      }
      p.load = null; p.cool = 0.5;
      if (blocker) {
        this.loose(p.x, 2.7, p.z, rand(-3, 3), rand(1, 2.5), rand(-3.5, -0.5), blocker.team);
        return this.show(blocker.human ? `You blocked ${p.who.name}!` : `Blocked by ${blocker.who.name}.`);
      }
      const made = Math.random() < chance * quality, a = rand(0, 6.28), off = made ? 0 : rand(0.22, 0.36);
      const T = 0.62 + d * 0.075, y0 = 2.45;
      this.ball = { state: 'shot', x0: p.x, y0, z0: p.z, tx: SB.hx + Math.cos(a) * off, tz: SB.hz + Math.sin(a) * off, t: 0, T, vy: (3.05 - y0 + 0.5 * SB.g * T * T) / T, made, pts, by: p };
    }

    scored(p, pts) {
      this.score[p.team] += pts;
      const s = this.score, who = p.human ? 'You score' : `${p.who.name} scores`;
      if (s[p.team] >= SB.win) { this.over = true; this.ball = null; this.A.ended(p.team === 0); return this.show(`${who}. ${p.team === 0 ? 'You win' : 'You lose'} ${s[0]} to ${s[1]}. Space to play again.`); }
      this.check(1 - p.team, `${who} ${pts}. ${p.team === 0 ? 'Their ball' : 'Your ball'}.`);
    }

    paint(g) {
      const A = this.A;
        A.poly(g, [[-7.4, 0, -0.6], [7.4, 0, -0.6], [7.4, 0, SB.base + 1.3], [-7.4, 0, SB.base + 1.3]], W(3.5));
        const strip = (pts) => A.poly(g, pts, W(6));
        const s = SB.side, b = SB.base, t = 0.07;
        strip([[-s, 0, b], [s, 0, b], [s, 0, b + t], [-s, 0, b + t]]);
        strip([[-s, 0, 0], [-s + t, 0, 0], [-s + t, 0, b], [-s, 0, b]]); strip([[s - t, 0, 0], [s, 0, 0], [s, 0, b], [s - t, 0, b]]);
        const lane = 1.8, ft = SB.hz - 4.2;
        strip([[-lane, 0, ft], [lane, 0, ft], [lane, 0, ft + t], [-lane, 0, ft + t]]);
        strip([[-lane, 0, ft], [-lane + t, 0, ft], [-lane + t, 0, b], [-lane, 0, b]]); strip([[lane - t, 0, ft], [lane, 0, ft], [lane, 0, b], [lane - t, 0, b]]);
        for (let a = -1.6; a < 1.6; a += 0.05) { // the arc
          const p = (q) => [SB.hx + Math.sin(q) * SB.arc, 0, SB.hz - Math.cos(q) * SB.arc];
          const p0 = p(a), p1 = p(a + 0.05);
          if (Math.abs(p0[0]) < s && Math.abs(p1[0]) < s) strip([p0, p1, [p1[0], 0, p1[2] + 0.1], [p0[0], 0, p0[2] + 0.1]]);
        }
        const zb = SB.hz + 0.5;
        A.poly(g, [[-0.1, 0, zb + 0.8], [0.1, 0, zb + 0.8], [0.1, 3.3, zb + 0.8], [-0.1, 3.3, zb + 0.8]], W(1)); // the post
        A.poly(g, [[-1.0, 4.1, zb], [1.0, 4.1, zb], [1.0, 2.8, zb], [-1.0, 2.8, zb]], W(0.6));
        A.poly(g, [[-0.93, 4.03, zb], [0.93, 4.03, zb], [0.93, 2.87, zb], [-0.93, 2.87, zb]], W(6));
        A.poly(g, [[-0.34, 3.6, zb], [0.34, 3.6, zb], [0.34, 3.05, zb], [-0.34, 3.05, zb]], 2);
        A.poly(g, [[-0.26, 3.52, zb], [0.26, 3.52, zb], [0.26, 3.12, zb], [-0.26, 3.12, zb]], W(6));
    }

    /** Walk someone toward a point. */
    go(p, x, z, speed, dt) {
      const dx = clamp(x, -SB.side - 0.6, SB.side + 0.6) - p.x, dz = clamp(z, 0.3, SB.base + 0.6) - p.z, d = Math.hypot(dx, dz);
      p.moving = d > 0.08;
      if (!p.moving) return;
      const step = Math.min(d, speed * dt);
      p.x += (dx / d) * step; p.z += (dz / d) * step;
      p.face = Math.abs(dx) > Math.abs(dz) * 1.2 ? (dx > 0 ? 'right' : 'left') : dz > 0 ? 'up' : 'down';
    }

    human(dt) {
      const A = this.A, p = this.me, b = this.ball, mine = b.state === 'held' && b.by === p;
      const dx = (A.keys.has('right') ? 1 : 0) - (A.keys.has('left') ? 1 : 0), dz = (A.keys.has('up') ? 1 : 0) - (A.keys.has('down') ? 1 : 0);
      if (p.load === null && (dx || dz)) { const l = Math.hypot(dx, dz); this.go(p, p.x + (dx / l) * 2, p.z + (dz / l) * 2, mine ? 3.8 : 4.3, dt); } else p.moving = false;
      const mate = this.teams[0][1];
      if (mine) {
        if (p.load === null && A.pressed.has('space')) {
          if (this.clear === 0) this.show('Not yet: take it back behind the arc first.');
          else { p.load = 0; p.jump = A.t; }
        } else if (p.load !== null) {
          p.load += dt;
          if (!A.keys.has('space') || p.load > 0.72) this.release(p, 1 - Math.min(1, Math.abs(p.load - 0.36) / 0.36) * 0.5); // best at the top of the jump
        }
        if (mate && p.load === null && A.pressed.has('pass')) this.pass(p, mate);
      } else {
        if (A.pressed.has('space') && p.cool <= 0) {
          const h = b.state === 'held' ? b.by : null;
          p.cool = 0.75;
          if (h && h.team !== 0 && h.load === null && gap(p, h) < 1.2) { if (Math.random() < 0.18) this.take(p, 'steal'); else this.show('You reached for it. No luck.'); }
          else p.jump = A.t;
        }
        if (mate && A.pressed.has('pass')) this.call = A.t;
      }
    }

    /** Whoever the computer plays: with the ball, without it, or guarding. */
    mind(p, dt) {
      const A = this.A, b = this.ball, h = b.state === 'held' ? b.by : null, rivals = this.teams[1 - p.team];
      p.think -= dt;
      if (p.load !== null) { p.moving = false; p.load += dt; if (p.load >= p.letGo) this.release(p, 0.86); return; }
      if (b.state === 'loose' || b.state === 'shot') { // everybody goes for the rebound
        const tx = b.state === 'loose' ? b.x + b.vx * 0.3 : b.tx + (p.team ? 0.5 : -0.5), tz = b.state === 'loose' ? b.z + b.vz * 0.3 : b.tz - 1.1;
        this.go(p, tx, tz, 4.0, dt);
        if (b.state === 'loose' && b.y > 2 && gap(p, b) < 0.9 && p.cool <= 0 && Math.random() < 2 * dt) { p.jump = A.t; p.cool = 0.9; }
        return;
      }
      if (b.state === 'pass') { if (b.to === p) p.moving = false; return; }
      if (h === p) { // with the ball
        const d = toHoop(p), near = Math.min(...rivals.map((o) => gap(p, o))), mate = this.teams[p.team].find((q) => q !== p);
        if (this.clear === p.team) { if (d > SB.arc + 0.25) this.clear = null; else return this.go(p, clamp(p.x * 1.3, -4, 4), SB.hz - SB.arc - 1.2, 3.6, dt); }
        if (p.think <= 0) {
          p.think = rand(0.45, 0.9);
          const open = mate && Math.min(...rivals.map((o) => gap(mate, o))) > 1.7;
          const shoot = () => { p.load = 0; p.jump = A.t; p.letGo = 0.36 + rand(-0.09, 0.11); };
          if (mate && mate.human && A.t - this.call < 1.2) return this.pass(p, mate);
          if (d < 1.9) return shoot();
          if (near > 1.4 && d < 7 && Math.random() < 0.6) return shoot();
          if (this.held > 7 && Math.random() < 0.6) return shoot();
          if (open && Math.random() < (near < 1.2 ? 0.4 : 0.15)) return this.pass(p, mate);
          const side = Math.random() < 0.5 ? -1 : 1;
          p.spot = Math.random() < (near > 1.4 ? 0.7 : 0.4) ? { x: side * rand(0, 0.8), z: SB.hz - 0.9 } : [{ x: side * 2.4, z: SB.hz - 2.6 }, { x: side * 4.2, z: SB.hz - 3.8 }, { x: side * 1.5, z: SB.hz - 5 }][Math.floor(Math.random() * 3)];
        }
        if (p.spot) this.go(p, p.spot.x, p.spot.z, 3.5, dt);
        return;
      }
      if (h && h.team === p.team) { // their side has the ball: find room
        if (p.think <= 0 || !p.spot) { p.think = rand(2, 3.6); const side = h.x > 0 ? -1 : 1; p.spot = [{ x: side * 4.3, z: SB.hz - 3.6 }, { x: side * 4.8, z: SB.hz - 0.8 }, { x: side * 2.2, z: SB.hz - 5.4 }][Math.floor(Math.random() * 3)]; }
        return this.go(p, p.spot.x, p.spot.z, 3.4, dt);
      }
      // guarding: stay between your player and the hoop, a moment behind what they do
      const m = p.mark, k = Math.min(1, dt * 7);
      p.sx += (m.x - p.sx) * k; p.sz += (m.z - p.sz) * k;
      const d = Math.hypot(SB.hx - p.sx, SB.hz - p.sz) || 1, room = m === h ? 0.95 : 1.9;
      this.go(p, p.sx + ((SB.hx - p.sx) / d) * Math.min(room, d * 0.6), p.sz + ((SB.hz - p.sz) / d) * Math.min(room, d * 0.6), 4.15, dt);
      if (!p.moving) p.face = 'down';
      if (m === h && m.load !== null && gap(p, m) < 1.5 && p.cool <= 0) { p.cool = 1.0; if (Math.random() < 0.72) p.jump = A.t; }
      else if (m === h && gap(p, m) < 1.05 && p.cool <= 0 && Math.random() < 0.5 * dt) { p.cool = 1.3; if (Math.random() < 0.22) this.take(p, 'steal'); }
    }

    update(dt) {
      const A = this.A;
      if (this.over) { if (A.pressed.has('space')) this.reset(); return; }
      if (this.freeze > 0) { this.freeze -= dt; return; }
      for (const p of this.players) p.cool -= dt;
      this.human(dt);
      for (const p of this.players) if (!p.human && this.ball) this.mind(p, dt);
      if (!this.ball) return;
      for (let i = 0; i < this.players.length; i++) for (let j = i + 1; j < this.players.length; j++) { // nobody walks through anybody
        const a = this.players[i], c = this.players[j], d = gap(a, c);
        if (d < 0.62 && d > 1e-4) { const push = (0.62 - d) / 2, ux = (a.x - c.x) / d, uz = (a.z - c.z) / d; a.x += ux * push; a.z += uz * push; c.x -= ux * push; c.z -= uz * push; }
      }
      const b = this.ball, out = (x, z) => Math.abs(x) > SB.side + 0.1 || z > SB.base + 0.1 || z < 0.2;
      if (b.state === 'held') {
        this.held += dt;
        if (this.clear === b.by.team && toHoop(b.by) > SB.arc + 0.25) { this.clear = null; if (b.by.human) this.show('Cleared. Go.'); }
        if (out(b.by.x, b.by.z)) this.check(1 - b.by.team, `${b.by.human ? 'You stepped' : b.by.who.name + ' stepped'} out. ${b.by.team ? 'Your ball' : 'Their ball'}.`);
      } else if (b.state === 'pass') {
        b.t += dt / b.T;
        if (b.thief && b.t >= b.thief.u) { const o = b.thief.o; this.take(o, 'steal'); this.show(o.human ? 'You picked off the pass.' : `${o.who.name} picked off the pass.`); }
        else if (b.t >= 1) this.take(b.to);
      } else if (b.state === 'shot') {
        b.t += dt;
        if (b.t >= b.T) {
          if (b.made) this.ball = { state: 'net', t: 0, by: b.by, pts: b.pts };
          else { this.loose(b.tx, 3.12, b.tz, rand(-2.2, 2.2), rand(1.5, 3.4), -rand(0.6, 3.2), b.by.team); this.show(b.by.human ? 'Off the rim. Get the rebound!' : `${b.by.who.name} missed. Rebound!`); }
        }
      } else if (b.state === 'net') {
        b.t += dt;
        if (b.t > 0.45) this.scored(b.by, b.pts);
      } else { // loose
        b.vy -= SB.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.age += dt;
        if (b.y < 0.13 && b.vy < 0) { b.y = 0.13; b.vy = -b.vy * 0.62; b.vx *= 0.8; b.vz *= 0.8; }
        if (out(b.x, b.z)) return this.check(1 - b.last, `Out. ${b.last ? 'Your ball' : 'Their ball'}.`);
        let who = null;
        if (b.age > 0.18) for (const p of this.players) { const reach = 1.95 + (A.t - p.jump < 0.55 ? 0.9 : 0); if (b.y < reach && gap(p, b) < 0.8 && (!who || gap(p, b) < gap(who, b))) who = p; }
        if (who) this.take(who, 'rebound');
      }
    }

    draw(g) {
      const A = this.A, b = this.ball, frame = Math.floor(A.t * 8) % 2, me = this.me;
      const back = Math.min(me.z, b && b.state === 'held' ? b.by.z : me.z); // behind you, and behind whoever has the ball
      A.cam.x += (me.x * 0.7 - A.cam.x) * 0.12; A.cam.z += (clamp(back - 6.4, -6.2, 2.2) - A.cam.z) * 0.12;
      g.drawImage(A.ground((gg) => this.paint(gg)), 0, 0);
      const lift = (p) => { const u = (A.t - p.jump) / 0.55; return u >= 0 && u < 1 ? Math.sin(u * Math.PI) * 0.6 : 0; };
      const things = this.players.map((p) => ({ z: p.z, draw: () => {
        const up = lift(p), sprite = p.human ? C.founderSprite(p.moving ? 'walk' : 'stand', frame, p.face) : C.personSprite(p.who.look, p.moving ? 'walk' : 'stand', frame, p.face);
        A.shadow(g, p.x, p.z, 0.36);
        A.person(g, sprite, p.x, p.z, 1.85, up);
        const top = A.P(p.x, 2.15 + up, p.z);
        if (!top) return;
        const x = Math.round(top[0]), y = Math.round(top[1]);
        if (p.human) {
          g.fillStyle = RAMP[0]; g.fillRect(x - 4, y - 7, 9, 5); g.fillStyle = ACCENT; g.fillRect(x - 3, y - 6, 7, 2); g.fillRect(x - 2, y - 4, 5, 1); g.fillRect(x - 1, y - 3, 3, 1); g.fillRect(x, y - 2, 1, 1);
          if (p.load !== null) { // the jump: let go in the yellow part
            g.fillStyle = RAMP[0]; g.fillRect(x - 15, y - 15, 30, 6); g.fillStyle = WARM[6]; g.fillRect(x - 14, y - 14, 28, 4);
            g.fillStyle = ACCENT; g.fillRect(x - 14 + 10, y - 14, 8, 4); g.fillStyle = RAMP[0]; g.fillRect(x - 14 + Math.round(Math.min(1, p.load / 0.72) * 27), y - 16, 2, 8);
          }
        } else { const label = p.who.name.toUpperCase().slice(0, 8), w = C.textWidth(label, 1); g.fillStyle = p.team ? RAMP[0] : RAMP[2]; g.fillRect(x - (w >> 1) - 2, y - 8, w + 4, 9); drawText(g, label, x - (w >> 1), y - 6, 1, WARM[6]); }
      } }));
      const c = A.P(SB.hx, 3.05, SB.hz) || [0, -99, 1], rx = Math.max(5, 0.32 * c[2]), ry = Math.max(2, rx * 0.32);
      things.push({ z: SB.hz, draw: () => { // the rim and the net
        g.fillStyle = ACCENT_DARK; for (let a = Math.PI; a <= Math.PI * 2; a += 0.12) g.fillRect(Math.round(c[0] + Math.cos(a) * rx), Math.round(c[1] + Math.sin(a) * ry), 2, 2);
        g.fillStyle = WARM[6]; for (let i = -2; i <= 2; i++) for (let j = 1; j < 9; j += 2) g.fillRect(Math.round(c[0] + (i / 2) * rx * (1 - j / 22)), Math.round(c[1] + j), 1, 1);
        g.fillStyle = ACCENT; for (let a = 0; a <= Math.PI; a += 0.12) g.fillRect(Math.round(c[0] + Math.cos(a) * rx), Math.round(c[1] + Math.sin(a) * ry), 2, 2);
      } });
      if (b) {
        let x, y, z;
        if (b.state === 'held') { const p = b.by, up = lift(p); x = p.x + (p.load !== null ? 0 : 0.32); z = p.z - 0.05; y = p.load !== null ? 2.3 + up : 0.16 + Math.abs(Math.sin(A.t * (p.moving ? 11 : 8))) * 0.8; }
        else if (b.state === 'pass') { const u = Math.min(1, b.t); x = b.x0 + (b.to.x - b.x0) * u; z = b.z0 + (b.to.z - b.z0) * u; y = 1.3 + Math.sin(Math.PI * u) * 0.35; }
        else if (b.state === 'shot') { const u = b.t / b.T; x = b.x0 + (b.tx - b.x0) * u; z = b.z0 + (b.tz - b.z0) * u; y = b.y0 + b.vy * b.t - 0.5 * SB.g * b.t * b.t; }
        else if (b.state === 'net') { x = SB.hx; z = SB.hz - 0.01; y = 3.0 - b.t * 3.2; }
        else { x = b.x; y = b.y; z = b.z; }
        things.push({ z: z - 0.02, draw: () => { A.shadow(g, x, z, 0.16); A.ball(g, x, y, z, 0.17, ACCENT_DARK); } });
      }
      things.sort((p, q) => q.z - p.z);
      for (const th of things) th.draw();
    }
  }

  // ----------------------------------------------------------- volleyball

  const VB = { half: 3.5, net: 6, far: 12, netTop: 2.24, g: 8.5, r: 0.15, win: 7 };

  /**
   * Volleyball as it is played: the ball flies for real, you run under it, bump it,
   * set it, jump and spike it. Two against two is three touches: receive, set, attack.
   * The camera stays behind you.
   */
  class Volley {
    constructor(A) {
      this.A = A;
      Object.assign(A.cam, { x: 0, y: 3.4, z: -4.5, h: 44, f: 250 });
      this.reset();
    }

    reset() {
      const o = this.A.opts, two = o.mates.length > 0 && o.opponents.length > 1;
      const mk = (who, team, human, x, z) => ({ who, team, human: !!human, x, z, hx: x, hz: z, moving: false, jump: -9, face: team ? 'down' : 'up' });
      const us = [mk({ name: 'You' }, 0, true, two ? 1.6 : 0, 2.8)], them = [mk(o.opponents[0], 1, false, two ? -1.6 : 0, 9.2)];
      if (two) { us.push(mk(o.mates[0], 0, false, -1.6, 2.8)); them.push(mk(o.opponents[1], 1, false, 1.6, 9.2)); }
      this.teams = [us, them]; this.players = [...us, ...them]; this.me = us[0]; this.two = two;
      Object.assign(this, { score: [0, 0], over: false, serves: 0, swing: -9, used: true });
      this.rally(0, `First to ${VB.win}. Your serve: Space.`);
    }

    show(note) {
      this.note = note === undefined ? this.note : note;
      const mate = this.teams[0][1];
      this.A.hud({ title: 'Volleyball', versus: names(this.teams[1].map((p) => p.who)), with: mate ? mate.who.name : null, score: `${this.score[0]} - ${this.score[1]}`, note: this.note,
        keys: [['W A S D', 'run: the dark ring is where your ball comes down'], ['Space', 'hit it when it reaches you. High ball near the net: you jump and spike'], ['hold A D S', 'as you hit: aim left, right, short'],
          mate ? ['hold W', `send it over yourself instead of passing to ${mate.who.name}`] : ['', 'a spike from far back goes into the net']] });
    }

    /** Everybody back in place; `team` serves. */
    rally(team, note) {
      for (const p of this.players) Object.assign(p, { x: p.hx, z: p.hz, moving: false, jump: -9, face: p.team ? 'down' : 'up' });
      const list = this.teams[team], server = list[this.serves++ % list.length];
      server.z = team ? VB.far - 0.3 : 0.3;
      Object.assign(this, { ball: null, server, wait: 1.1, side: null, touches: 0, next: null, kind: null });
      this.show(note);
    }

    point(team, why) {
      this.score[team]++;
      const s = this.score;
      if (s[team] >= VB.win) { this.over = true; this.ball = null; this.A.ended(team === 0); return this.show(`${why} ${team === 0 ? 'You win' : 'You lose'} ${s[0]} to ${s[1]}. Space to play again.`); }
      this.pause = 1.2; this.after = () => this.rally(team, team === 0 ? 'Your serve: Space.' : `${this.teams[1][this.serves % this.teams[1].length].who.name} serves.`);
      this.ball = this.ball && { ...this.ball, dead: true };
      this.show(`${why} ${team === 0 ? 'Your point.' : 'Their point.'}`);
    }

    /** Someone plays the ball so that it comes down at (tx, tz) after T seconds. */
    hit(p, y0, tx, tz, T, to, kind) {
      const z0 = p.z + (p.team ? -0.25 : 0.25);
      if (this.side === p.team) this.touches++; else { this.side = p.team; this.touches = 1; }
      if ((tz > VB.net) !== (z0 > VB.net) && !(p.human && kind === 'spike')) { // lift it enough to clear the net; your own spikes are yours to judge
        const clears = (t) => { const tn = ((VB.net - z0) / (tz - z0)) * t; return y0 + ((VB.r - y0 + 0.5 * VB.g * t * t) / t) * tn - 0.5 * VB.g * tn * tn > VB.netTop + 0.35; };
        while (!clears(T) && T < 2.4) T += 0.08;
      }
      this.ball = { x: p.x, y: y0, z: z0, vx: (tx - p.x) / T, vz: (tz - z0) / T, vy: (VB.r - y0 + 0.5 * VB.g * T * T) / T, by: p, land: { x: tx, z: tz }, t0: this.A.t, spike: kind === 'spike' };
      const over = (tz > VB.net) !== (p.z > VB.net);
      if (over) { // whoever is nearer on the other side takes it
        const list = this.teams[1 - p.team];
        this.next = list.reduce((a, c) => (Math.hypot(c.x - tx, c.z - tz) + (c.human ? -0.3 : 0) < Math.hypot(a.x - tx, a.z - tz) + (a.human ? -0.3 : 0) ? c : a));
        this.kind = 'receive';
      } else { this.next = to; this.kind = kind; }
      if (this.next && this.next.human) this.used = false;
    }

    /** A place on a team's side that is hard to reach. */
    hole(team) {
      const list = this.teams[team], z0 = team ? VB.net : 0;
      let best = null, score = -1;
      for (let i = 0; i < 5; i++) {
        const q = { x: rand(-2.9, 2.9), z: z0 + rand(0.9, 5.2) }, d = Math.min(...list.map((p) => Math.hypot(p.x - q.x, p.z - q.z)));
        if (d > score || (i === 0)) { if (i === 0 || Math.random() < 0.6) { best = q; score = d; } }
      }
      return best;
    }

    /** What the computer's players do when the ball reaches them. */
    play(p) {
      const b = this.ball, mate = this.teams[p.team].find((q) => q !== p), fwd = p.team ? -1 : 1, net = VB.net - fwd * 1.0;
      const mine = this.side === p.team ? this.touches : 0;
      if (this.kind === 'receive' && Math.random() < (b.spike ? 0.3 : 0.05)) { // not every ball can be controlled
        this.show(`${p.who.name} could not control it.`);
        return this.hit(p, 0.9, p.x + rand(-5, 5), p.z - fwd * rand(2, 6), 1.1, null, 'wild');
      }
      if (!mate || mine >= 2) { // over the net
        const high = b.y > 2.3, t = this.hole(1 - p.team), wild = Math.random() < 0.05;
        return this.hit(p, b.y, t.x + (wild ? rand(-2, 2) : 0), t.z + (wild ? fwd * 2.5 : 0), high ? 0.72 : 1.35, null, high ? 'spike' : 'over');
      }
      if (mine === 0) return this.hit(p, 1.0, clamp(mate.x * 0.4 + p.x * 0.2, -2.6, 2.6), net - fwd * 0.5, 1.35, mate, 'set'); // receive: up to the one who sets
      const first = mate; // second touch: set it by the net for the one who received
      this.hit(p, 1.9, clamp(first.x, -2.8, 2.8), net, first.human ? 1.6 : 1.4, first, 'attack');
    }

    human() {
      const A = this.A, me = this.me, b = this.ball, mate = this.teams[0][1];
      if (A.pressed.has('space')) {
        this.swing = A.t;
        if (b && b.y > 2.3 && Math.hypot(b.x - me.x, b.z - me.z) < 2.4 && A.t - me.jump > 0.7) me.jump = A.t; // a high ball: go up for it
      }
      if (!b || b.dead || b.by === me || A.t - this.swing > 0.38 || b.z > VB.net + 0.2) return;
      const up = A.t - me.jump < 0.55, far = Math.hypot(b.x - me.x, b.z - me.z);
      if (far > 1.15 || b.y < 0.2 || b.y > (up ? 3.2 : 2.2) || (this.side === 0 && this.touches >= 3)) return;
      const k = A.keys, mine = this.side === 0 ? this.touches : 0, miss = far * 0.7; // off-centre contact sprays the ball
      this.swing = -9; this.used = true;
      if (mate && mine < 2 && !k.has('up') && b.y < 2.4) { // pass it: the first one up to the setter, the second one set for the attack
        if (mine === 0) { this.hit(me, b.y, clamp(mate.x * 0.4 + me.x * 0.2, -2.6, 2.6) + rand(-miss, miss), 4.4 + rand(-miss, miss), 1.35, mate, 'set'); this.show(`Good. ${mate.who.name} sets it: get to the net.`); }
        else { this.hit(me, b.y, clamp(mate.x, -2.8, 2.8) + rand(-miss, miss), 5.0, 1.4, mate, 'attack'); this.show(`Set for ${mate.who.name}.`); }
        return;
      }
      const spike = b.y >= 2.3;
      const tx = (k.has('left') ? -2.5 : k.has('right') ? 2.5 : rand(-1.2, 1.2)) + rand(-miss, miss), tz = (k.has('down') ? 7.5 : spike ? 10 : 9.8) + rand(-miss, miss);
      this.hit(me, b.y, tx, tz, spike ? 0.74 : 1.3, null, spike ? 'spike' : 'over');
      this.show(spike ? 'Spike!' : 'Over.');
    }

    update(dt) {
      const A = this.A, me = this.me;
      if (this.over) { if (A.pressed.has('space')) this.reset(); return; }
      const run = (p, x, z, speed) => { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); p.moving = d > 0.06; if (p.moving) { const s = Math.min(d, speed * dt); p.x += (dx / d) * s; p.z += (dz / d) * s; } };
      const dx = (A.keys.has('right') ? 1 : 0) - (A.keys.has('left') ? 1 : 0), dz = (A.keys.has('up') ? 1 : 0) - (A.keys.has('down') ? 1 : 0);
      const b = this.ball, serving = !b && this.server === me;
      if ((dx || dz) && !serving) { const l = Math.hypot(dx, dz); me.x = clamp(me.x + (dx / l) * 5.2 * dt, -4.6, 4.6); me.z = clamp(me.z + (dz / l) * 5.2 * dt, -1, VB.net - 0.35); me.moving = true; } else me.moving = false;
      if (this.pause > 0) { this.pause -= dt; if (b) this.fly(b, dt, true); if (this.pause <= 0) this.after(); return; }

      if (!b) { // the serve
        const s = this.server, fwd = s.team ? -1 : 1;
        this.wait -= dt;
        if (s.human) { if (A.pressed.has('space')) { s.jump = A.t; this.hit(s, 2.3, A.keys.has('left') ? -2.3 : A.keys.has('right') ? 2.3 : rand(-1.5, 1.5), 9.6 + rand(-1, 1), 1.3, null, 'serve'); this.show('In play.'); } }
        else if (this.wait <= 0) { const t = this.hole(1 - s.team); this.hit(s, 2.3, t.x, t.z, 1.35, null, 'serve'); this.show(this.next.human ? 'Yours: get under it.' : `${this.next.who.name} has it.`); }
        return;
      }
      this.human();
      for (const p of this.players) { // the computer's players
        if (p.human) continue;
        const fwd = p.team ? -1 : 1, mate = this.teams[p.team].find((q) => q !== p);
        if (this.next === p && !b.dead) {
          if (A.t - b.t0 > 0.22) run(p, b.land.x, b.land.z - fwd * 0.15, p.team ? 4.3 : 4.6);
          const want = this.kind === 'attack' ? 2.75 : this.kind === 'set' ? 1.9 : 1.05;
          if (this.kind === 'attack' && b.vy < 0 && b.y < 3.7 && A.t - p.jump > 0.8 && Math.hypot(b.x - p.x, b.z - p.z) < 1.3) p.jump = A.t;
          if (b.vy < 0 && b.y <= want && b.y > 0.25 && Math.hypot(b.x - p.x, b.z - p.z) < 0.95) this.play(p);
        } else if (mate && this.next === mate && this.kind === 'receive') run(p, clamp(p.x * 0.4, -2, 2), VB.net - fwd * 1.5, 4); // the other one goes to the net to set
        else if (this.next !== p) run(p, p.hx, p.hz, 3.2);
      }
      this.fly(this.ball, dt);
    }

    /** The ball in the air: the net, the sand, the lines. */
    fly(b, dt, dead) {
      const pz = b.z;
      b.vy -= VB.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y < VB.r) { b.y = VB.r; b.vy = -b.vy * 0.35; b.vx *= 0.5; b.vz *= 0.5; if (!dead && !b.dead) this.landed(b); return; }
      if (dead || b.dead) return;
      if ((pz - VB.net) * (b.z - VB.net) <= 0 && b.y < VB.netTop + 0.06) { // into the net
        b.vz = -b.vz * 0.15; b.z = pz; b.vx *= 0.3;
        return this.point(1 - b.by.team, b.by.human ? 'Into the net.' : `${b.by.who.name} hit the net.`);
      }
    }

    landed(b) {
      const inside = Math.abs(b.x) <= VB.half + 0.12 && b.z >= -0.12 && b.z <= VB.far + 0.12, side = b.z < VB.net ? 0 : 1, by = b.by;
      if (!inside) return this.point(1 - by.team, by.human ? 'You hit it out.' : `${by.who.name} hit it out.`);
      if (side === by.team) return this.point(1 - side, this.next && this.next.human ? 'It dropped next to you.' : this.next ? `${this.next.who.name} did not get there.` : 'It dropped.');
      this.point(by.team, side === 0 ? (this.next && !this.next.human ? `${this.next.who.name} did not get there.` : 'It hit the sand on your side.') : (by.human ? (b.spike ? 'Nobody could touch that spike.' : 'It dropped in.') : 'It dropped on their side.'));
    }

    paint(g) {
      const A = this.A, hw = VB.half, t = 0.07, strip = (pts) => A.poly(g, pts, W(6));
      A.poly(g, [[-5, 0, -2.2], [5, 0, -2.2], [5, 0, VB.far + 1.6], [-5, 0, VB.far + 1.6]], W(5));
      strip([[-hw, 0, 0], [hw, 0, 0], [hw, 0, t * 1.6], [-hw, 0, t * 1.6]]); strip([[-hw, 0, VB.far - t * 1.6], [hw, 0, VB.far - t * 1.6], [hw, 0, VB.far], [-hw, 0, VB.far]]);
      strip([[-hw, 0, 0], [-hw + t, 0, 0], [-hw + t, 0, VB.far], [-hw, 0, VB.far]]); strip([[hw - t, 0, 0], [hw, 0, 0], [hw, 0, VB.far], [hw - t, 0, VB.far]]);
    }

    draw(g) {
      const A = this.A, b = this.ball, me = this.me, frame = Math.floor(A.t * 8) % 2;
      A.cam.x += (me.x * 0.6 - A.cam.x) * 0.12; A.cam.z += (clamp(me.z - 6.4, -7.4, -3.0) - A.cam.z) * 0.12; // behind you, wherever you run
      g.drawImage(A.ground((gg) => this.paint(gg)), 0, 0);
      const lift = (p) => { const u = (A.t - p.jump) / 0.55; return u >= 0 && u < 1 ? Math.sin(u * Math.PI) * 0.75 : 0; };
      if (b && !b.dead && this.next && this.next.team === 0) { // where it comes down: dark is yours, pale is your team-mate's
        const p = A.P(b.land.x, 0, b.land.z);
        if (p) { const rx = 0.75 * p[2], ry = rx * 0.34; g.fillStyle = this.next.human ? (b.y < 3.2 && b.vy < 0 ? ACCENT : RAMP[0]) : WARM[6]; for (let a = 0; a < 6.3; a += 0.09) g.fillRect(Math.round(p[0] + Math.cos(a) * rx), Math.round(p[1] + Math.sin(a) * ry), 2, 2); }
      }
      const net = () => {
        const a = A.P(-VB.half - 0.4, VB.netTop, VB.net), c = A.P(VB.half + 0.4, 1.15, VB.net), f = A.P(-VB.half - 0.4, 0, VB.net);
        if (!a || !c || !f) return;
        g.fillStyle = RAMP[0];
        for (let y = Math.round(a[1]); y <= c[1]; y += 3) g.fillRect(Math.round(a[0]), y, Math.round(c[0] - a[0]), 1);
        for (let x = Math.round(a[0]); x <= c[0]; x += 4) g.fillRect(x, Math.round(a[1]), 1, Math.round(c[1] - a[1]));
        g.fillStyle = WARM[6]; g.fillRect(Math.round(a[0]), Math.round(a[1]) - 1, Math.round(c[0] - a[0]), 2);
        g.fillStyle = WARM[1]; g.fillRect(Math.round(a[0]) - 2, Math.round(a[1]) - 3, 3, Math.round(f[1] - a[1]) + 3); g.fillRect(Math.round(c[0]), Math.round(a[1]) - 3, 3, Math.round(f[1] - a[1]) + 3);
      };
      const things = this.players.map((p) => ({ z: p.z, draw: () => {
        const up = lift(p);
        A.shadow(g, p.x, p.z, 0.35);
        A.person(g, p.human ? C.founderSprite(p.moving ? 'walk' : 'stand', frame, 'up') : C.personSprite(p.who.look, p.moving ? 'walk' : 'stand', frame, p.team ? 'down' : 'up'), p.x, p.z, 1.8, up);
        A.tag(g, p, 2.1 + up);
      } }));
      things.push({ z: VB.net, draw: net });
      if (b) things.push({ z: b.z - 0.01, draw: () => { A.shadow(g, b.x, b.z, 0.2); A.ball(g, b.x, b.y, b.z, 0.16, b.spike ? ACCENT : WARM[6]); } });
      else { const s = this.server; things.push({ z: s.z - 0.02, draw: () => A.ball(g, s.x + 0.3, 1.2, s.z, 0.16, WARM[6]) }); }
      things.sort((p, q) => q.z - p.z);
      for (const th of things) th.draw();
    }
  }

  const GAMES = { v: Volley, p: PingPong, b: Hoops, match: Streetball };
  C.Arena = Arena;
  C.Arena.GAMES = GAMES;
})();
