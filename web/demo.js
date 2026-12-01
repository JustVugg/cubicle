// Demo source: a simulated company that runs entirely in the browser.
// It exposes the interface the local server will, so the UI does not change
// when real engines are wired in. Everything here that looks "detected" is
// sample data.
(function () {
  'use strict';
  const C = window.Cubicle;

  // What the computer has to offer. The server will fill this in by looking:
  // which CLIs are signed in, which local servers answer, which models they list.
  const DETECTED = [
    { id: 'claude', name: 'Claude Code', kind: 'subscription', found: true, detail: 'signed in on this computer',
      models: [{ id: 'default', name: 'Default' }, { id: 'fable', name: 'Fable' }, { id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }], best: 'opus', cheap: 'haiku' },
    { id: 'codex', name: 'Codex', kind: 'subscription', found: true, detail: 'signed in on this computer',
      models: [{ id: 'default', name: 'Default' }], best: 'default', cheap: 'default' },
    { id: 'llamacpp', name: 'llama.cpp', kind: 'local', found: true, detail: 'answering on port 8080',
      models: [{ id: 'qwen3-8b', name: 'qwen3-8b' }, { id: 'gemma-4-12b', name: 'gemma-4-12b' }], best: 'gemma-4-12b', cheap: 'qwen3-8b' },
    { id: 'colibri', name: 'colibrì', kind: 'local', found: true, detail: 'answering on port 8090',
      models: [{ id: 'lfm3', name: 'lfm3' }], best: 'lfm3', cheap: 'lfm3' },
    { id: 'ollama', name: 'Ollama', kind: 'local', found: false, detail: 'not running', models: [] },
    { id: 'lmstudio', name: 'LM Studio', kind: 'local', found: false, detail: 'not running', models: [] },
    { id: 'openrouter', name: 'OpenRouter', kind: 'hosted', found: false, detail: 'no key in OPENROUTER_API_KEY', models: [] },
  ];
  const KIND_LABEL = { subscription: 'your subscriptions', local: 'local engines', hosted: 'hosted' };
  const engineById = (id) => DETECTED.find((e) => e.id === id) || DETECTED[0];
  const modelName = (engine, model) => (engineById(engine).models.find((m) => m.id === model) || { name: model || 'Default' }).name;

  const ROLES = [
    { id: 'secretary', title: 'Secretary', room: 'front', blurb: 'Takes your requests and hands them to the right person.', weight: 'cheap' },
    { id: 'backend', title: 'Backend developer', room: 'eng', blurb: 'APIs, data, the parts nobody sees.', weight: 'best' },
    { id: 'frontend', title: 'Frontend developer', room: 'eng', blurb: 'Pages, components, what people click.', weight: 'best' },
    { id: 'fullstack', title: 'Full-stack developer', room: 'eng', blurb: 'Takes a feature from database to button.', weight: 'best' },
    { id: 'qa', title: 'QA engineer', room: 'eng', blurb: 'Writes tests and tries to break things.', weight: 'cheap' },
    { id: 'mobile', title: 'Mobile developer', room: 'eng', blurb: 'The app in your pocket.', weight: 'best' },
    { id: 'designer', title: 'Designer', room: 'studio', blurb: 'Layouts, flows, how it should feel.', weight: 'best' },
    { id: 'writer', title: 'Writer', room: 'studio', blurb: 'Docs, landing pages, release notes.', weight: 'cheap' },
    { id: 'researcher', title: 'Researcher', room: 'studio', blurb: 'Reads everything and tells you what matters.', weight: 'cheap' },
    { id: 'support', title: 'Support', room: 'studio', blurb: 'Answers customers and files what they find.', weight: 'cheap' },
    { id: 'devops', title: 'DevOps', room: 'ops', blurb: 'Builds, deploys, keeps the lights on.', weight: 'best' },
    { id: 'security', title: 'Security', room: 'ops', blurb: 'Reviews changes for what could go wrong.', weight: 'best' },
  ];
  const roleById = (id) => ROLES.find((r) => r.id === id) || ROLES[1];

  const PERMISSIONS = [
    { id: 'ask', name: 'Ask first', note: 'Reads freely. Asks you before changing files or running commands.' },
    { id: 'edits', name: 'Can edit', note: 'Edits files in its own folder. Asks you before running commands.' },
    { id: 'full', name: 'Full access', note: 'Edits and runs commands without asking.' },
  ];
  const STATUS_TEXT = { idle: 'Free', working: 'Working', needs_you: 'Has something for you', blocked: 'Needs your OK', error: 'Stuck' };

  const FIRST_NAMES = ['Ada', 'Linus', 'Grace', 'Ken', 'Mia', 'Dieter', 'Noor', 'Yuki', 'Sofia', 'Kofi', 'Elena', 'Ravi', 'Ines', 'Tomas', 'Aiko', 'Leo', 'Zara', 'Omar', 'Nina', 'Hugo', 'Maya', 'Jonas', 'Lucia', 'Amir', 'Freya', 'Mateo', 'Chloe', 'Idris', 'Hana', 'Felix', 'Wanjiru', 'Pablo'];
  const NAME_A = ['North', 'Bright', 'Quiet', 'Paper', 'Kind', 'Tiny', 'Odd', 'Lucky', 'Maple', 'Copper', 'Honest', 'Early', 'Plain', 'Second', 'Lantern', 'Harbor'];
  const NAME_B = ['wind', 'loop', 'field', 'works', 'forge', 'kite', 'mill', 'stack', 'pine', 'signal', 'yard', 'bench', 'spark', 'bridge'];
  const NAME_C = ['Labs', 'Studio', '& Co.', 'Systems', 'Works', ''];

  // Company emblems: 8x8 pixels, picked rather than drawn.
  const EMBLEMS = [
    ['...##...', '..####..', '.######.', '########', '.######.', '..####..', '...##...', '........'],
    ['....##..', '...##...', '..##....', '.#####..', '...##...', '..##....', '.##.....', '#.......'],
    ['........', '...#....', '..###...', '.#####..', '.###.##.', '###...##', '########', '........'],
    ['...##...', '..####..', '..#..#..', '..####..', '..####..', '.######.', '.#.##.#.', '...##...'],
    ['......##', '...####.', '..#####.', '.######.', '.#####..', '.####...', '#.#.....', '#.......'],
    ['..####..', '...##...', '...##...', '..####..', '.######.', '.######.', '########', '########'],
    ['...##...', '..####..', '.######.', '##.##.##', '...##...', '...##...', '...##...', '...##...'],
    ['..####..', '.#....#.', '#......#', '#..##..#', '#..##..#', '#......#', '.#....#.', '..####..'],
    ['###.###.', '###.###.', '###.###.', '........', '###.###.', '###.###.', '###.###.', '........'],
    ['..####..', '.###....', '###.....', '###.....', '###.....', '###.....', '.###....', '..####..'],
    ['........', '..##....', '.#..#..#', '#....##.', '........', '..##....', '.#..#..#', '#....##.'],
    ['...#....', '#..#..#.', '.#...#..', '..###...', '#.###.#.', '..###...', '.#...#..', '#..#..#.'],
    ['..###...', '.#...#..', '.#...#..', '..###...', '...#....', '...##...', '...#....', '...##...'],
    ['#......#', '##....##', '###..###', '########', '###..###', '##....##', '#......#', '........'],
  ];
  const TILES = [
    { bg: C.RAMP[2], fg: C.WARM[6] }, { bg: C.RAMP[0], fg: C.WARM[6] }, { bg: C.WARM[4], fg: C.RAMP[0] },
    { bg: C.WARM[5], fg: C.RAMP[2] }, { bg: C.ACCENT, fg: C.RAMP[0] }, { bg: C.RAMP[0], fg: C.ACCENT },
  ];

  /** Canvas with a company logo; `px` is the size of one emblem pixel. */
  function emblemCanvas(logo, px) {
    const c = document.createElement('canvas');
    c.width = c.height = 12 * px;
    c.className = 'emblem';
    const g = c.getContext('2d');
    if (logo.pix) { g.imageSmoothingEnabled = false; g.drawImage(logo.pix, 0, 0, c.width, c.height); return c; }
    const tile = TILES[logo.tile % TILES.length];
    g.fillStyle = tile.bg; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = tile.fg;
    EMBLEMS[logo.emblem % EMBLEMS.length].forEach((row, j) => { for (let i = 0; i < 8; i++) if (row[i] === '#') g.fillRect((i + 2) * px, (j + 2) * px, px, px); });
    return c;
  }

  /** Turn a picture the founder chose into a 24 by 24 pixel logo. Resolves with a logo object. */
  function makeLogo(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That file is not a picture.'));
        img.onload = () => {
          const side = Math.min(img.width, img.height); // the middle square of the picture
          const mid = document.createElement('canvas');
          mid.width = mid.height = 96;
          const mg = mid.getContext('2d');
          mg.fillStyle = C.WARM[6]; mg.fillRect(0, 0, 96, 96);
          mg.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 96, 96);
          const pix = document.createElement('canvas');
          pix.width = pix.height = 24;
          pix.getContext('2d').drawImage(mid, 0, 0, 24, 24);
          resolve({ pix, own: true });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  let seedCounter = 17;
  const rand = (n) => { seedCounter = (seedCounter * 1103515245 + 12345) >>> 0; return (seedCounter >>> 8) % n; };
  const reseed = () => { seedCounter = (Date.now() ^ (Math.random() * 1e9)) >>> 0; };

  function suggestNames(n) {
    const out = new Set();
    while (out.size < n) out.add(`${NAME_A[rand(NAME_A.length)]}${NAME_B[rand(NAME_B.length)]} ${NAME_C[rand(NAME_C.length)]}`.trim());
    return [...out];
  }
  function suggestLogos(n) {
    const out = [], seen = new Set();
    while (out.length < n) { const l = { emblem: rand(EMBLEMS.length), tile: rand(TILES.length) }; const k = l.emblem + ':' + l.tile; if (!seen.has(k)) { seen.add(k); out.push(l); } }
    return out;
  }
  /** People to choose from: a name and a face each. `taken` are names already on the payroll. */
  function suggestPeople(n, taken) {
    const out = [], used = new Set(taken || []);
    while (out.length < n) {
      const name = FIRST_NAMES[rand(FIRST_NAMES.length)];
      if (used.has(name)) continue;
      used.add(name);
      out.push({ name, look: C.randomLook(rand(100000)) });
    }
    return out;
  }

  // Who someone is beyond the job. Picked for them when they join; the founder can deal again.
  const SOUL = {
    from: ['Lisbon', 'Kraków', 'Naples', 'Rotterdam', 'Seville', 'Tallinn', 'Lyon', 'Bergen', 'Thessaloniki', 'Cork', 'Bologna', 'Ghent', 'Porto', 'Graz', 'Malmö', 'Valparaíso', 'Osaka', 'Nairobi', 'Montréal', 'Izmir'],
    traits: ['patient', 'stubborn', 'curious', 'tidy', 'restless', 'optimistic', 'sceptical', 'shy', 'outspoken', 'meticulous', 'easygoing', 'competitive', 'thoughtful', 'impulsive', 'loyal', 'ironic'],
    likes: ['cycling to work', 'baking bread', 'old synthesizers', 'chess puzzles', 'bouldering', 'film photography', 'cooking for too many people', 'science fiction paperbacks', 'bird watching', 'restoring furniture', 'five-a-side football', 'crosswords', 'houseplants', 'long train journeys', 'board games', 'swimming in cold water', 'drawing maps', 'jazz records'],
    voice: ['dry and brief', 'warm and a little chatty', 'precise, fond of short lists', 'cheerful, with the odd exclamation', 'calm and thoughtful', 'blunt but kind', 'playful, fond of a quick joke', 'quiet and exact'],
    quirk: ['you drink far too much coffee', 'you name your branches after birds', 'you cannot stand an untidy folder', 'you always ask "what is the simplest thing that works?"', 'you keep a paper notebook next to the keyboard', 'you are at your best before nine in the morning', 'you hum when a test passes', 'you would rather delete code than add it', 'you never trust a result you have not seen twice', 'you bring biscuits on Fridays'],
  };
  function makeSoul(seed) {
    let x = (Number(seed) || 1) >>> 0;
    const next = (n) => { x = (x * 1664525 + 1013904223) >>> 0; return Math.floor((x / 4294967296) * n); };
    const two = (list) => { const a = next(list.length); let b = next(list.length - 1); if (b >= a) b++; return [list[a], list[b]]; };
    return { from: SOUL.from[next(SOUL.from.length)], traits: two(SOUL.traits), likes: two(SOUL.likes), voice: SOUL.voice[next(SOUL.voice.length)], quirk: SOUL.quirk[next(SOUL.quirk.length)], sport: 'vpb'[next(3)] };
  }
  const seedOf = (id) => [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

  /** Pick an engine and model for a role from what is switched on. Heavy roles get the best subscription model, light ones stay local when possible. */
  function autoEngine(role, engines, index) {
    const on = DETECTED.filter((e) => e.found && engines[e.id] && engines[e.id].on);
    if (!on.length) return { engine: 'claude', model: 'default' };
    const subs = on.filter((e) => e.kind === 'subscription'), local = on.filter((e) => e.kind !== 'subscription');
    const pool = role.weight === 'cheap' ? (local.length ? local : subs) : (subs.length ? subs : local);
    const eng = pool[(index || 0) % pool.length];
    const chosen = engines[eng.id].model;
    return { engine: eng.id, model: role.weight === 'cheap' && eng.kind === 'subscription' ? eng.cheap : chosen || eng.best };
  }

  const TEAMS = [
    { id: 'solo', name: 'Solo builder', blurb: 'A secretary and two developers. Enough to ship.', roles: ['secretary', 'backend', 'frontend'] },
    { id: 'product', name: 'Product team', blurb: 'Build it, design it, test it.', roles: ['secretary', 'backend', 'frontend', 'designer', 'qa'] },
    { id: 'full', name: 'Full house', blurb: 'Every building staffed from day one.', roles: ['secretary', 'backend', 'frontend', 'fullstack', 'qa', 'designer', 'writer', 'devops'] },
    { id: 'empty', name: 'Empty campus', blurb: 'Start alone and hire one desk at a time.', roles: [] },
  ];

  // Presentations people prepared and are waiting to show.
  const DECKS = [
    { id: 'pricing', by: 'linus', title: 'The pricing page', slides: [
      { title: 'The pricing page is ready', points: ['Three plans: Free, Team, Business', 'Monthly and yearly toggle', 'Team is the highlighted plan'], say: 'This is what people will see. Team is the one we want them to pick, so it stands out.' },
      { title: 'What changed', points: ['4 files on the branch cubicle/linus', 'The build passes', 'No new dependencies'], say: 'Small change, nothing risky. You can merge it as it is.' },
      { title: 'Two decisions for you', points: ['Yearly discount: I used 20%', 'Should Free show a card at all?'], say: 'These two are yours. Tell me and I will finish it today.' },
    ] },
    { id: 'hero', by: 'dieter', title: 'Three directions for the landing hero', slides: [
      { title: 'One: the product, full width', points: ['A real screen, no illustration', 'Fastest to build'], say: 'The honest option. It works if the product looks good on its own.' },
      { title: 'Two: one sentence, very large', points: ['Quiet background', 'Lives or dies by the sentence'], say: 'My favourite. It is calm and it loads instantly.' },
      { title: 'Three: a short loop of the product', points: ['Shows it moving', 'Heaviest to make and to load'], say: 'Impressive, but it is the most work.' },
      { title: 'My pick', points: ['Start with two', 'Test it against one'], say: 'Say yes and I will have both ready tomorrow.' },
    ] },
  ];
  const TOPICS = [
    { id: 'standup', name: 'Daily standup', blurb: 'Everyone says what they are on and what blocks them.' },
    { id: 'plan', name: 'Plan the week', blurb: 'Agree who takes what before anyone starts.' },
    { id: 'review', name: 'Review what changed', blurb: 'Each person walks through their branch.' },
    { id: 'problem', name: 'Something is broken', blurb: 'Stop, look at it together, decide who fixes it.' },
  ];
  const ANNOUNCEMENTS = ['New priorities for this week', 'We ship on Friday', 'Feedback on the last release', 'Welcome to the company'];

  const now = () => Date.now();
  const ago = (min) => now() - min * 60000;

  function seed() {
    const mk = (id, seat, name, role, engine, model, permission, look, status, activity, extra) => Object.assign({
      id, seat, name, role, title: roleById(role).title, engine, model, permission, look, status, activity: activity || '', pending: [], changes: [], soul: makeSoul(seedOf(id)), bond: { games: 0, won: 0, lost: 0, last: '' },
      branch: role === 'secretary' ? null : 'cubicle/' + id,
    }, extra);
    return [
      mk('mia', 0, 'Mia', 'secretary', 'llamacpp', 'qwen3-8b', 'ask', { skin: 0, hair: 1, style: 1, shirt: 2, extra: 0 }, 'idle'),
      mk('ada', 1, 'Ada', 'backend', 'claude', 'opus', 'edits', { skin: 2, hair: 0, style: 3, shirt: 3, extra: 1 }, 'working', 'Editing src/billing/invoice.ts',
        { changes: [{ path: 'src/billing/invoice.ts', add: 64, del: 12 }, { path: 'src/billing/tax.ts', add: 31, del: 0 }, { path: 'test/invoice.test.ts', add: 88, del: 4 }] }),
      mk('linus', 2, 'Linus', 'frontend', 'codex', 'default', 'edits', { skin: 0, hair: 3, style: 0, shirt: 1, extra: 0 }, 'needs_you', 'Pricing page is ready to look at',
        { changes: [{ path: 'app/pricing/page.tsx', add: 142, del: 9 }, { path: 'app/pricing/plans.ts', add: 37, del: 0 }, { path: 'components/PlanCard.tsx', add: 71, del: 0 }, { path: 'app/globals.css', add: 12, del: 3 }] }),
      mk('grace', 3, 'Grace', 'qa', 'claude', 'sonnet', 'edits', { skin: 1, hair: 0, style: 2, shirt: 4, extra: 0 }, 'blocked', 'Wants to run a command',
        { pending: [{ id: 'p1', tool: 'Run command', text: 'npm run db:migrate -- --env test' }], changes: [{ path: 'test/e2e/checkout.spec.ts', add: 120, del: 0 }] }),
      mk('tomas', 5, 'Tomas', 'fullstack', 'claude', 'haiku', 'edits', { skin: 1, hair: 1, style: 4, shirt: 0, extra: 2 }, 'idle'),
      mk('dieter', 7, 'Dieter', 'designer', 'claude', 'sonnet', 'ask', { skin: 0, hair: 2, style: 5, shirt: 2, extra: 1 }, 'idle'),
      mk('noor', 8, 'Noor', 'writer', 'llamacpp', 'gemma-4-12b', 'edits', { skin: 2, hair: 0, style: 1, shirt: 4, extra: 0 }, 'working', 'Drafting the release notes',
        { changes: [{ path: 'docs/releases/0.9.md', add: 48, del: 0 }] }),
      mk('yuki', 9, 'Yuki', 'researcher', 'colibri', 'lfm3', 'ask', { skin: 0, hair: 0, style: 0, shirt: 3, extra: 0 }, 'idle'),
      mk('ken', 10, 'Ken', 'devops', 'codex', 'default', 'full', { skin: 2, hair: 1, style: 5, shirt: 1, extra: 0 }, 'working', 'Running the test suite (38 of 112)',
        { changes: [{ path: '.github/workflows/ci.yml', add: 22, del: 7 }] }),
    ];
  }

  const SCRIPTS = {
    mia: [
      { kind: 'you', t: ago(42), text: 'Morning Mia. We need the pricing page live this week and invoices must handle EU VAT. Split it up.' },
      { kind: 'agent', t: ago(42), text: 'On it. Linus takes the pricing page, Ada takes VAT on invoices, and I asked Grace to cover checkout with end-to-end tests once both land.' },
      { kind: 'tool', t: ago(42), text: 'assigned to Linus: build the pricing page from docs/pricing.md' },
      { kind: 'tool', t: ago(42), text: 'assigned to Ada: add EU VAT handling to invoices, with tests' },
      { kind: 'tool', t: ago(41), text: 'assigned to Grace: end-to-end tests for checkout' },
      { kind: 'report', t: ago(6), text: 'Linus finished: pricing page is ready, 4 files changed on cubicle/linus.' },
    ],
    ada: [
      { kind: 'assigned', t: ago(42), from: 'Mia', text: 'Add EU VAT handling to invoices, with tests.' },
      { kind: 'agent', t: ago(41), text: 'Reading the billing module first. The invoice total is computed in one place, so VAT can go in as a separate step with its own table of rates.' },
      { kind: 'tool', t: ago(40), text: 'read src/billing/invoice.ts' },
      { kind: 'tool', t: ago(38), text: 'wrote src/billing/tax.ts' },
      { kind: 'tool', t: ago(30), text: 'wrote test/invoice.test.ts' },
    ],
    linus: [
      { kind: 'assigned', t: ago(42), from: 'Mia', text: 'Build the pricing page from the plans in docs/pricing.md.' },
      { kind: 'tool', t: ago(40), text: 'read docs/pricing.md' },
      { kind: 'tool', t: ago(33), text: 'wrote components/PlanCard.tsx' },
      { kind: 'tool', t: ago(21), text: 'wrote app/pricing/page.tsx' },
      { kind: 'tool', t: ago(8), text: 'npm run build' },
      { kind: 'agent', t: ago(6), text: 'The pricing page is done and the build passes. Three plans, a monthly and yearly toggle, and the Team plan is highlighted. Two things for you to decide: the yearly discount (I used 20%) and whether Free should show a card at all. Everything is committed on cubicle/linus.' },
    ],
    grace: [
      { kind: 'assigned', t: ago(41), from: 'Mia', text: 'End-to-end tests for checkout.' },
      { kind: 'tool', t: ago(39), text: 'read app/checkout/page.tsx' },
      { kind: 'tool', t: ago(25), text: 'wrote test/e2e/checkout.spec.ts' },
      { kind: 'agent', t: ago(11), text: 'The tests are written. To run them I need a test database with the current schema, which means running the migration below. I have not run anything yet.' },
    ],
    ken: [
      { kind: 'you', t: ago(18), text: 'CI takes 14 minutes. Get it under 5.' },
      { kind: 'agent', t: ago(17), text: 'Most of the time goes to installing dependencies on every job. I am adding a cache and splitting the tests across three runners.' },
      { kind: 'tool', t: ago(12), text: 'edited .github/workflows/ci.yml' },
      { kind: 'tool', t: ago(1), text: 'npm test' },
    ],
    noor: [
      { kind: 'you', t: ago(25), text: 'Write the release notes for 0.9 from the merged branches.' },
      { kind: 'tool', t: ago(24), text: 'git log v0.8..main --oneline' },
      { kind: 'tool', t: ago(9), text: 'wrote docs/releases/0.9.md' },
    ],
    dieter: [
      { kind: 'you', t: ago(190), text: 'Give me three directions for the landing page hero.' },
      { kind: 'agent', t: ago(188), text: 'Three directions, one line each. One: the product itself, full width, no illustration. Two: a single sentence in very large type on a quiet background. Three: a short loop of the product in use. I would start with the second and test it against the first.' },
    ],
    tomas: [{ kind: 'note', t: ago(70), text: 'Tomas has nothing assigned.' }],
    yuki: [{ kind: 'note', t: ago(70), text: 'Yuki has nothing assigned.' }],
  };

  const WORK_LOOP = {
    ada: ['Editing src/billing/invoice.ts', 'Reading src/billing/rates.json', 'Running the invoice tests', 'Editing test/invoice.test.ts'],
    ken: ['Running the test suite (38 of 112)', 'Running the test suite (61 of 112)', 'Running the test suite (97 of 112)', 'Editing .github/workflows/ci.yml'],
    noor: ['Drafting the release notes', 'Reading the merged branches', 'Checking links in docs/releases/0.9.md'],
  };

  class DemoSource {
    constructor() {
      this.demo = true;
      this.listeners = new Set();
      this.company = { name: 'Northwind Labs', logo: { emblem: 0, tile: 0 }, project: '~/code/northwind' };
      this.engines = Object.fromEntries(DETECTED.map((e) => [e.id, { on: e.found, model: e.best }]));
      this.employees = seed();
      this.transcripts = JSON.parse(JSON.stringify(SCRIPTS));
      this.decks = DECKS.map((d) => ({ ...d }));
      this.tasks = [
        { id: 't1', title: 'Add a dark theme to the settings page', state: 'idea', owner: 'dieter', by: 'Dieter', result: '', review: null },
        { id: 't2', title: 'Write the 0.9 release notes', state: 'todo', owner: null, by: 'you', result: '', review: null },
        { id: 't3', title: 'Invoices handle EU VAT', state: 'doing', owner: 'ada', by: 'Mia', result: '', review: null },
        { id: 't4', title: 'The pricing page', state: 'review', owner: 'linus', by: 'you', result: 'Three plans with a monthly and yearly toggle. Open /pricing to see it.', review: { by: 'grace', state: 'approve', text: 'Reads well on a phone too.' } },
        { id: 't5', title: 'Checkout tests', state: 'done', owner: 'grace', by: 'you', result: 'Nine tests, all passing.', review: null },
      ];
      this.settings = { autopilot: false, review: true, check: 'npm test' };
      this.checks = ['npm test', 'npm run build'];
      this.handbook = '## The project\nNorthwind is an invoicing tool for small shops in Europe.\nThe app is in app/, the billing code in src/billing/.\nRun it with npm run dev, test it with npm test.\n\n## Notes from the team\n- Prices are always stored without tax (Ada)\n- We ship on Fridays (Mia)\n';
      this.usage = { today: { claude: 14, codex: 5, llamacpp: 22 } };
      this.meeting = null;
      this.beat = 0;
      this.timer = setInterval(() => this.pulse(), 2600);
    }

    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(what) { for (const fn of this.listeners) fn(what || { type: 'state' }); }
    getState() { return { company: this.company, employees: this.employees, engines: this.engines, detected: DETECTED, decks: this.decks.filter((d) => this.get(d.by)), tasks: this.tasks, settings: this.settings, checks: this.checks, handbook: this.handbook, usage: this.usage, notices: [], meeting: this.meeting, demo: true }; }
    get(id) { return this.employees.find((e) => e.id === id); }
    transcript(id) { return this.transcripts[id] || []; }

    log(id, entry) {
      (this.transcripts[id] ||= []).push(Object.assign({ t: now() }, entry));
      this.emit({ type: 'entry', id });
    }

    pulse() {
      this.beat++;
      for (const e of this.employees) {
        const loop = WORK_LOOP[e.id];
        if (loop && e.status === 'working' && !e.busy) e.activity = loop[this.beat % loop.length];
      }
      this.emit();
    }

    send(id, text) {
      const e = this.get(id);
      if (!e) return;
      this.log(id, { kind: 'you', text });
      e.status = 'working'; e.activity = 'Thinking'; e.busy = true;
      this.emit();
      setTimeout(() => { e.activity = 'Reading the project'; this.log(id, { kind: 'tool', text: 'read README.md' }); this.emit(); }, 1400);
      setTimeout(() => {
        e.busy = false; e.status = 'needs_you'; e.activity = 'Replied to you';
        this.log(id, { kind: 'agent', text: `This is the demo company, so nobody is really working yet. On your own computer this desk runs on ${engineById(e.engine).name} and I would be answering for real.` });
        this.emit();
      }, 3600);
    }

    read(id) {
      const e = this.get(id);
      if (e && e.status === 'needs_you') { e.status = 'idle'; e.activity = ''; this.emit(); }
    }

    decide(id, pendingId, decision) {
      const e = this.get(id);
      if (!e) return;
      const p = e.pending.find((x) => x.id === pendingId);
      e.pending = e.pending.filter((x) => x.id !== pendingId);
      const verb = decision === 'deny' ? 'You said no to' : decision === 'always' ? 'You always allow' : 'You allowed';
      this.log(id, { kind: 'note', text: `${verb}: ${p ? p.text : ''}` });
      if (!e.pending.length) {
        if (decision === 'deny') { e.status = 'needs_you'; e.activity = 'Waiting for another way forward'; }
        else {
          e.status = 'working'; e.activity = 'Running the migration'; e.busy = true;
          setTimeout(() => {
            e.busy = false; e.status = 'needs_you'; e.activity = 'Checkout tests pass';
            this.log(id, { kind: 'tool', text: p ? p.text : '' });
            this.log(id, { kind: 'agent', text: 'Migration applied to the test database and all 9 checkout tests pass.' });
            this.emit();
          }, 4200);
        }
      }
      this.emit();
    }

    hire(seat, data) {
      const id = 'e' + now().toString(36) + seat;
      this.employees.push(Object.assign({ id, seat, status: 'idle', activity: '', pending: [], changes: [], soul: makeSoul(seedOf(id)), bond: { games: 0, won: 0, lost: 0, last: '' },
        title: roleById(data.role).title, branch: data.role === 'secretary' ? null : 'cubicle/' + data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') }, data));
      this.transcripts[id] = [{ kind: 'note', t: now(), text: `${data.name} joined as ${roleById(data.role).title}.` }];
      this.emit();
      return id;
    }

    update(id, data) { Object.assign(this.get(id), data, data.role ? { title: roleById(data.role).title } : null); this.emit(); }
    fire(id) { this.employees = this.employees.filter((e) => e.id !== id); this.emit(); }

    played({ ids, won, mates }) {
      for (const id of ids) { const e = this.get(id); if (!e) continue; const theirs = (mates || []).includes(id) ? won : !won; e.bond.games++; if (theirs) e.bond.won++; else e.bond.lost++; }
      this.emit();
    }

    merge(id) {
      const e = this.get(id);
      if (!e || !e.changes.length) return;
      e.changes = []; e.merge = { state: 'done', text: `You merged ${e.branch} into main.`, files: [], t: now() };
      this.log(id, { kind: 'note', text: e.merge.text });
    }
    resolve() {}
    diff(id, file) { return Promise.resolve({ text: `@@ -1,4 +1,6 @@\n export function total(lines) {\n-  return lines.reduce((sum, l) => sum + l.price, 0);\n+  const net = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);\n+  return Math.round(net * 100) / 100;\n }\n\n@@ this is the demo: on your computer you see what really changed in ${file} @@` }); }
    check(id) { const e = this.get(id); e.check = { state: 'running', label: this.settings.check }; this.emit(); setTimeout(() => { e.check = { state: 'pass', label: this.settings.check, tail: '9 tests, 9 passed' }; this.emit(); }, 1800); }
    addTask({ title, owner }) { this.tasks.push({ id: 't' + now().toString(36), title, state: owner ? 'doing' : 'todo', owner: owner || null, by: 'you', result: '', review: null }); this.emit(); }
    moveTask({ id, action, owner }) {
      const t = this.tasks.find((x) => x.id === id);
      if (!t) return;
      if (action === 'drop') this.tasks = this.tasks.filter((x) => x !== t);
      else if (action === 'approve') t.state = 'done';
      else if (action === 'back' || action === 'accept') t.state = 'doing';
      else if (action === 'take') Object.assign(t, { state: 'doing', owner });
      this.emit();
    }
    setSettings(s) { Object.assign(this.settings, s); this.emit(); }
    setHandbook(text) { this.handbook = text; this.emit(); }
    askHandbook() {}

    askDeck(id) {
      const e = this.get(id);
      if (!e) return;
      this.log(id, { kind: 'you', text: 'Prepare a presentation of your work for me.' });
      e.status = 'working'; e.activity = 'Preparing a presentation'; e.busy = true;
      this.emit();
      setTimeout(() => {
        e.busy = false; e.status = 'needs_you'; e.activity = 'Has something to show you';
        this.decks = this.decks.filter((d) => d.by !== id).concat({ id: 'd' + now().toString(36), by: id, title: `What ${e.name} is working on`, slides: [
          { title: 'This is the demo company', points: ['Nobody is really working yet', 'The slides are made up'], say: 'On your own computer I would show you what I really did.' },
          { title: 'What you would see', points: ['What changed on my branch', 'What is left', 'What I need you to decide'], say: 'Then you answer here, and I get on with it.' },
        ] });
        this.log(id, { kind: 'note', text: `${e.name} prepared a presentation: What ${e.name} is working on` });
      }, 3200);
    }

    // ---- the meeting room

    room(line) { if (this.meeting) { this.meeting.log.push(Object.assign({ t: now(), slide: this.meeting.slide }, line)); this.emit(); } }
    later(ms, fn) { const m = this.meeting; setTimeout(() => { if (this.meeting === m) fn(); }, ms); }

    /** Someone shows the founder what they prepared. */
    startShow(deckId) {
      const deck = this.decks.find((d) => d.id === deckId);
      if (!deck) return;
      this.meeting = { kind: 'show', title: deck.title, deck, presenter: deck.by, attendees: [], slide: 0, log: [] };
      this.emit();
    }

    /** The founder calls people in and they report, one after the other. */
    callMeeting(topicId, ids) {
      const topic = TOPICS.find((t) => t.id === topicId) || TOPICS[0];
      this.meeting = { kind: 'meet', title: topic.name, presenter: null, attendees: ids, slide: 0, log: [] };
      this.emit();
      ids.forEach((id, i) => this.later(3500 + i * 1800, () => {
        const e = this.get(id);
        if (!e) return;
        const text = e.status === 'blocked' ? `I am stopped. I need your OK to run: ${e.pending[0] ? e.pending[0].text : 'a command'}.`
          : e.status === 'needs_you' ? `Finished. ${e.activity}.` : e.status === 'working' ? `${e.activity}. Nothing blocks me.` : 'Nothing assigned to me. I can take something.';
        this.room({ who: id, text });
      }));
    }

    /** The founder presents. The text becomes slides: first line a title, an empty line starts the next slide. */
    present(text, ids) {
      const slides = text.split(/\n\s*\n/).map((block) => block.split('\n').map((l) => l.trim()).filter(Boolean)).filter((l) => l.length).map((l) => ({ title: l[0], points: l.slice(1) }));
      if (!slides.length) return;
      this.meeting = { kind: 'present', title: slides[0].title, deck: { slides }, presenter: 'you', attendees: ids, slide: 0, log: [] };
      this.emit();
      const replies = ['Understood.', 'Clear. I will plan around it.', 'Got it.', 'Noted. One question at the end.', 'Makes sense.'];
      ids.slice(0, 4).forEach((id, i) => this.later(3200 + i * 1500, () => this.room({ who: id, text: replies[i % replies.length] })));
    }

    slide(step) {
      const m = this.meeting;
      if (!m || !m.deck) return;
      const to = Math.max(0, Math.min(m.deck.slides.length - 1, m.slide + step));
      if (to === m.slide) return;
      m.slide = to;
      this.emit();
      if (m.kind === 'present' && m.attendees.length) {
        const reactions = ['Clear.', 'Can you send this around after?', 'Agreed.', 'That changes my week, fine.', 'Good.'];
        this.later(1100, () => this.room({ who: m.attendees[(to * 3) % m.attendees.length], text: reactions[to % reactions.length] }));
      }
    }

    sayInRoom(text, to) {
      const m = this.meeting;
      if (!m) return;
      const who = to || (m.presenter && m.presenter !== 'you' ? m.presenter : m.attendees[0]);
      this.room({ who: 'you', to: who, text });
      if (who) this.later(1600, () => this.room({ who, text: 'This is the demo company, so I can only nod. On your own computer I would answer for real.' }));
    }

    endMeeting() {
      const m = this.meeting;
      if (!m) return;
      if (m.kind === 'show') { this.decks = this.decks.filter((d) => d !== m.deck); this.read(m.presenter); }
      this.meeting = null;
      this.emit();
    }

    /** Change the name or the logo and keep everybody. */
    updateCompany({ name, logo }) { Object.assign(this.company, { name, logo }); this.emit(); }

    /** Start over with a company built in the wizard. */
    createCompany({ name, logo, engines, team }) {
      this.company = { name, logo, project: null };
      this.engines = engines;
      this.employees = [];
      this.transcripts = {};
      this.decks = [];
      this.meeting = null;
      const people = suggestPeople(team.length, []);
      const counters = {};
      team.forEach((roleId, i) => {
        const role = roleById(roleId);
        const seat = C.SEATS.findIndex((s, si) => s.room === role.room && !this.employees.some((e) => e.seat === si));
        if (seat < 0) return;
        counters[role.weight] = (counters[role.weight] || 0) + 1;
        this.hire(seat, Object.assign({ name: people[i].name, look: people[i].look, role: roleId, permission: roleId === 'secretary' ? 'ask' : 'edits' }, autoEngine(role, engines, counters[role.weight] - 1)));
      });
      this.emit();
    }
  }

  Object.assign(C, { makeSoul, seedOf,
    DemoSource, DETECTED, KIND_LABEL, engineById, modelName, ROLES, roleById, PERMISSIONS, STATUS_TEXT, TEAMS, EMBLEMS, TILES,
    TOPICS, ANNOUNCEMENTS, makeLogo, emblemCanvas, suggestNames, suggestLogos, suggestPeople, autoEngine, reseed,
  });
})();
