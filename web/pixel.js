// Cubicle pixel kit.
// Everything is painted in "tones" (0 = darkest, 6 = lightest) and then
// ordered-dithered onto one of two ramps: green for what grows outside (K),
// warm cream for what is built and for people (W). In-between tones
// (2.5, 4.3...) become dot patterns, which is where the look comes from.
// Plain script (no modules) so the pages also open straight from disk.
(function () {
  'use strict';

  const RAMP = ['#0b2e1f', '#14532f', '#1c7c45', '#4fa862', '#9fd494', '#dff2cf', '#ffffff'];
  const WARM = ['#2a1d14', '#5a3f2b', '#8f6a48', '#c39a6b', '#e3c79b', '#f3e6c8', '#fffaf0'];
  const PAPER = WARM[6];
  const ACCENT = '#ffd23f';      // the only colour that is not green: "this needs you"
  const ACCENT_DARK = '#d9a514';
  const RAMP_RGB = RAMP.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const WARM_RGB = WARM.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const TOP = RAMP.length - 1;

  /** CSS grey for a tone value. */
  function K(v) {
    const k = Math.max(0, Math.min(255, Math.round((v / TOP) * 255)));
    return `rgb(${k},${k},${k})`;
  }
  /** CSS code for a warm tone: red and green carry the tone, blue its mirror, so dither() can tell it from a green one. */
  function W(v) {
    const k = Math.max(0, Math.min(255, Math.round((v / TOP) * 255)));
    return `rgb(${k},${k},${255 - k})`;
  }
  /** Nearest flat ramp colour for a tone (for HTML swatches and such). */
  const toneColor = (v) => RAMP[Math.max(0, Math.min(TOP, Math.round(v)))];

  /** fillRect with a tone number or a literal CSS colour. */
  const R = (g, v, x, y, w, h) => { g.fillStyle = typeof v === 'number' ? K(v) : v; g.fillRect(x, y, w, h); };

  /** Turn a grey canvas into ramp colours, in place. Non-grey pixels (accent) are kept. */
  function dither(canvas, ox, oy) {
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const im = g.getImageData(0, 0, canvas.width, canvas.height);
    const d = im.data, w = canvas.width, h = canvas.height;
    ox = ox || 0; oy = oy || 0;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        const a = d[i + 3];
        if (a < 128) { d[i + 3] = 0; continue; }
        d[i + 3] = 255;
        const r = d[i], b = d[i + 2];
        if (r !== d[i + 1]) continue;
        const warm = Math.abs(b - (255 - r)) < Math.abs(b - r); // soft edges between the two ramps go to whichever is nearer
        const pos = (r / 255) * TOP;
        let idx = Math.floor(pos);
        if (pos - idx > (BAYER[((y + oy) & 3) * 4 + ((x + ox) & 3)] + 0.5) / 16) idx++;
        const c = (warm ? WARM_RGB : RAMP_RGB)[Math.min(TOP, idx)];
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      }
    }
    g.putImageData(im, 0, 0);
    return canvas;
  }

  /**
   * Build a sprite on its own canvas. `draw(g)` paints with tones; the result
   * gets a 1px dark outline and is dithered. `pad` leaves room around the art,
   * so art may use negative coordinates up to -pad.
   */
  function makeSprite(w, h, draw, opts) {
    const pad = (opts && opts.pad) || 0;
    const outline = !opts || opts.outline !== false;
    const c = document.createElement('canvas');
    c.width = w + 2 + pad * 2;
    c.height = h + 2 + pad * 2;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.translate(1 + pad, 1 + pad);
    draw(g);
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (outline) {
      const d = g.getImageData(0, 0, c.width, c.height).data, cw = c.width, chh = c.height;
      const op = (x, y) => x >= 0 && y >= 0 && x < cw && y < chh && d[(y * cw + x) * 4 + 3] > 0;
      const edge = [];
      for (let y = 0; y < chh; y++) {
        for (let x = 0; x < cw; x++) {
          if (!op(x, y) && (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1))) edge.push(x, y);
        }
      }
      g.fillStyle = K(0);
      for (let i = 0; i < edge.length; i += 2) g.fillRect(edge[i], edge[i + 1], 1, 1);
    }
    dither(c);
    c.ox = 1 + pad; // where the art's (0,0) sits inside the canvas
    c.oy = 1 + pad;
    c.artW = w; c.artH = h;
    return c;
  }

  const cache = new Map();
  function sprite(key, w, h, draw, opts) {
    let s = cache.get(key);
    if (!s) { s = makeSprite(w, h, draw, opts); cache.set(key, s); }
    return s;
  }

  /** Draw a cached sprite so that its art origin lands on (x, y). */
  function blit(g, s, x, y) { g.drawImage(s, Math.round(x) - s.ox, Math.round(y) - s.oy); }

  // The mark: a cube that is also a little building. Top, left and right faces.
  // Letters: T top, L left face, R right face, d door, w window.
  const MARK = [
    '......TTTT......',
    '....TTTTTTTT....',
    '..TTTTTTTTTTTT..',
    'TTTTTTTTTTTTTTTT',
    'LLTTTTTTTTTTTTRR',
    'LLLLTTTTTTTTRRRR',
    'LLLLLLTTTTRRRRRR',
    'LLLLLLLLRRRRRRRR',
    'LLLLLLLLRRwwRRRR',
    'LLddLLLLRRwwRRRR',
    'LLddLLLLRRRRRRRR',
    'LLddLLLLRRRRRRRR',
    '..ddLLLLRRRRRR..',
    '....LLLLRRRR....',
    '......LLRR......',
    '................',
  ];

  /** Paint the mark with a map from letter to tone or colour. */
  function drawMark(g, x, y, s, colors) {
    MARK.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = colors[row[i]];
        if (c !== undefined) R(g, c, x + i * s, y + j * s, s, s);
      }
    });
  }

  // Sign lettering: capitals five pixels tall, variable width. Rows are separated by spaces.
  const FONT = {
    A: '.###. #...# ##### #...# #...#', B: '####. #...# ####. #...# ####.', C: '.#### #.... #.... #.... .####', D: '####. #...# #...# #...# ####.',
    E: '##### #.... ###.. #.... #####', F: '##### #.... ###.. #.... #....', G: '.#### #.... #.### #...# .####', H: '#...# #...# ##### #...# #...#',
    I: '### .#. .#. .#. ###', J: '..### ...#. ...#. #..#. .##..', K: '#..# #.#. ##.. #.#. #..#', L: '#... #... #... #... ####',
    M: '#...# ##.## #.#.# #...# #...#', N: '#...# ##..# #.#.# #..## #...#', O: '.###. #...# #...# #...# .###.', P: '####. #...# ####. #.... #....',
    Q: '.###. #...# #.#.# #..#. .##.#', R: '####. #...# ####. #.#.. #..#.', S: '.#### #.... .###. ....# ####.', T: '##### ..#.. ..#.. ..#.. ..#..',
    U: '#...# #...# #...# #...# .###.', V: '#...# #...# #...# .#.#. ..#..', W: '#...# #...# #.#.# ##.## #...#', X: '#...# .#.#. ..#.. .#.#. #...#',
    Y: '#...# .#.#. ..#.. ..#.. ..#..', Z: '##### ...#. ..#.. .#... #####',
    0: '.###. #..## #.#.# ##..# .###.', 1: '.#. ##. .#. .#. ###', 2: '####. ....# .###. #.... #####', 3: '####. ....# .###. ....# ####.',
    4: '#..#. #..#. ##### ...#. ...#.', 5: '##### #.... ####. ....# ####.', 6: '.###. #.... ####. #...# .###.', 7: '##### ...#. ..#.. .#... .#...',
    8: '.###. #...# .###. #...# .###.', 9: '.###. #...# .#### ....# .###.',
    '&': '.##.. #..#. .##.# #..#. .##.#', '.': '. . . . #', '-': '... ... ### ... ...', "'": '# # . . .', ' ': '.. .. .. .. ..',
  };
  const glyph = (ch) => (FONT[ch] || FONT[' ']).split(' ');
  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(); // the sign font has no accents
  const textWidth = (text, s) => Math.max(0, [...plain(text)].reduce((w, ch) => w + (glyph(ch)[0].length + 1) * s, 0) - s);
  /** Draw capitals with the sign font, straight in a CSS colour (no dithering). */
  function drawText(g, text, x, y, s, color) {
    g.fillStyle = color;
    let cx = x;
    for (const ch of plain(text)) {
      const rows = glyph(ch);
      rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') g.fillRect(cx + i * s, y + j * s, s, s); });
      cx += (rows[0].length + 1) * s;
    }
  }

  /** A 4x4 dither tile as a data URL: `level` of 16 pixels in colour a, the rest in b (or clear). */
  /**
   * What time of day it is on this computer: how dark it is outside (0 broad day, 1 deep night)
   * and what one would call it. `#hour=22.5` in the address forces an hour, for looking at the night at noon.
   */
  function daylight() {
    const forced = (location.hash.match(/hour=([\d.]+)/) || [])[1], d = new Date();
    const h = forced !== undefined ? Number(forced) % 24 : d.getHours() + d.getMinutes() / 60;
    const dark = h < 5.5 || h >= 20.5 ? 1 : h < 7.5 ? 1 - (h - 5.5) / 2 : h < 17.5 ? 0 : (h - 17.5) / 3;
    const part = h < 5.5 ? 'night' : h < 7.5 ? 'dawn' : h < 12 ? 'morning' : h < 17.5 ? 'afternoon' : h < 20.5 ? 'evening' : 'night';
    return { dark, part, hour: h };
  }
  /** Darkness in this house's manner: not a tint, a veil of ink dots, thicker as the night comes on. Returns a 4x4 tile. */
  const veils = {};
  function veilTile(level, color) {
    const key = level + color;
    if (veils[key]) return veils[key];
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const g = c.getContext('2d'); g.fillStyle = color;
    for (let i = 0; i < 16; i++) if (BAYER[i] < level) g.fillRect(i % 4, (i / 4) | 0, 1, 1);
    return (veils[key] = c);
  }

  function ditherURL(a, b, level) {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const g = c.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const on = BAYER[i] < level;
      if (!on && !b) continue;
      g.fillStyle = on ? a : b;
      g.fillRect(i % 4, (i / 4) | 0, 1, 1);
    }
    return `url(${c.toDataURL()})`;
  }
  /** Publish the dither tiles the stylesheets use as CSS variables. */
  function installDither() {
    const st = document.documentElement.style;
    st.setProperty('--dither-veil', ditherURL(RAMP[2], null, 13));
    st.setProperty('--dither-lawn', ditherURL(RAMP[3], RAMP[2], 3));
    st.setProperty('--dither-tint', ditherURL(WARM[5], WARM[6], 8));
    st.setProperty('--dither-paper', ditherURL(WARM[5], WARM[6], 3));
    st.setProperty('--dither-dark', ditherURL(RAMP[1], RAMP[2], 8));
  }

  window.Cubicle = Object.assign(window.Cubicle || {}, {
    RAMP, WARM, PAPER, ACCENT, ACCENT_DARK, BAYER, K, W, R, toneColor, daylight, veilTile, dither, ditherURL, installDither, drawText, textWidth, makeSprite, sprite, blit, MARK, drawMark,
  });
})();
