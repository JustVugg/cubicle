// The companies kept on this computer. Each one has its own folder, its own
// people and its own project; one of them is open in the page at a time, and
// the others go on with their day. A project has one company, never two.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Company } from './company.js';
import { githubIdOf } from './github.js';
import { capture } from './proc.js';

export class Hub extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'companies.json');
    let saved = { open: 'main', list: [{ id: 'main', dir: '.' }] }; // the first company lives in the folder itself, as it always did
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run, or from before there could be several */ }
    this.companies = new Map();
    this.detected = [];
    for (const item of saved.list) this.add(item.id, item.dir);
    this.open = this.companies.has(saved.open) ? saved.open : saved.list[0].id;
  }

  add(id, rel) {
    const c = new Company(path.resolve(this.dir, rel));
    Object.assign(c, { hubId: id, rel, hub: this, root: this.dir, detected: this.detected });
    c.on('state', () => { if (this.open === id) this.emit('state'); else this.emit('others'); });
    c.on('entry', (who, entry) => { if (this.open === id) this.emit('entry', who, entry); });
    this.companies.set(id, c);
    const co = c.data.company;
    if (co && co.github === undefined && co.project) { // founded before companies knew where their project came from: look once
      capture('git', ['-C', co.project, 'remote', 'get-url', 'origin']).then((r) => { co.github = githubIdOf(r.out); c.save(); this.emit(this.open === id ? 'state' : 'others'); });
    }
    return c;
  }

  save() {
    fs.writeFileSync(this.file, JSON.stringify({ open: this.open, list: [...this.companies.values()].map((c) => ({ id: c.hubId, dir: c.rel })) }, null, 2));
  }

  get current() { return this.companies.get(this.open); }

  setDetected(list) { this.detected = list; for (const c of this.companies.values()) { c.detected = list; c.resumeWork(); } } // the engines are known: work that a restart cut short can go on

  /** Every company that has been founded, for the founder to choose from. */
  list() {
    return [...this.companies.values()].filter((c) => c.data.company).map((c) => {
      const staff = c.data.employees;
      return { id: c.hubId, open: c.hubId === this.open, name: c.data.company.name, logo: c.data.company.logo, project: c.data.company.project, github: c.data.company.github || null,
        people: staff.length, working: staff.filter((e) => e.status === 'working').length, waiting: staff.filter((e) => e.status === 'needs_you' || e.status === 'blocked').length };
    });
  }

  /** The company that already has this project, if any: by its place on GitHub or by its folder. */
  holder(asking, { github, project }) {
    for (const c of this.companies.values()) {
      const co = c.data.company;
      if (!co || c === asking) continue;
      if ((github && co.github && co.github.toLowerCase() === github.toLowerCase()) || (project && co.project === project)) return c;
    }
    return null;
  }

  /** Look at another company. One that was started and never founded is thrown away on the way out. */
  show(id) {
    if (!this.companies.has(id) || id === this.open) return;
    const leaving = this.current;
    if (leaving && !leaving.data.company && this.companies.size > 1) { this.companies.delete(leaving.hubId); if (leaving.rel !== '.') fs.rmSync(leaving.dir, { recursive: true, force: true }); }
    this.open = id;
    this.save(); this.emit('state');
  }

  /** A blank company, ready to be founded. */
  fresh() {
    if (!this.current.data.company) return this.open; // the one in front is still blank
    const id = 'c' + crypto.randomBytes(4).toString('hex');
    this.add(id, path.join('companies', id));
    this.open = id;
    this.save(); this.emit('state');
    return id;
  }

  /** Go back from a blank company to the last one that exists. */
  back() {
    const other = [...this.companies.values()].find((c) => c.data.company);
    if (other) this.show(other.hubId);
  }

  tick() { for (const c of this.companies.values()) c.tick(); }
}
