#!/usr/bin/env node
// Starts Cubicle on this computer and prints where to open it.
import os from 'node:os';
import path from 'node:path';
import { start } from '../src/server.js';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };

const { port, data, company } = await start({
  port: Number(arg('port', 4747)),
  data: path.resolve(arg('data', path.join(os.homedir(), '.cubicle'))),
});

console.log(`Cubicle is open at http://127.0.0.1:${port}/`);
console.log(`The company is kept in ${data}`);
for (const e of company.detected.filter((d) => d.kind === 'subscription')) console.log(`  ${e.found ? 'ready    ' : 'not ready'}  ${e.name}: ${e.detail}`);
