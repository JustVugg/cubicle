// Engines that run on this computer and speak the OpenAI chat protocol:
// Ollama, LM Studio, llama.cpp, colibrì. They only give words back, so the
// hands are here: a small loop that lets the model read, search, write and run
// things in its own folder, under the same permissions as everybody else.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { capture, short } from './proc.js';

const PLACES = [
  { id: 'ollama', name: 'Ollama', base: 'http://127.0.0.1:11434/v1' },
  { id: 'lmstudio', name: 'LM Studio', base: 'http://127.0.0.1:1234/v1' },
  { id: 'llamacpp', name: 'llama.cpp', base: 'http://127.0.0.1:8080/v1' },
  { id: 'colibri', name: 'colibrì', base: 'http://127.0.0.1:18630/v1' },
].map((p) => ({ ...p, base: process.env[`CUBICLE_${p.id.toUpperCase()}_URL`] || p.base })); // e.g. CUBICLE_LLAMACPP_URL=http://127.0.0.1:9000/v1

async function getJson(url, ms) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() : null; } catch { return null; }
}

/** Which local engines are answering right now, and the models each one has loaded or on disk. */
export async function detectLocal() {
  return Promise.all(PLACES.map(async (p) => {
    const base = { id: p.id, name: p.name, kind: 'local', found: false, models: [], approvals: true, commits: false, url: p.base };
    const list = await getJson(p.base + '/models', 900);
    if (!list || !Array.isArray(list.data)) return { ...base, detail: 'not running on this computer' };
    const here = list.data.map((m) => String(m.id)).filter((id) => !/[:-]cloud$/.test(id)); // "cloud" models are somebody else's computer
    if (!here.length) return { ...base, detail: 'running, but with no model on this computer' };
    return { ...base, found: true, detail: `running · ${here.length} model${here.length === 1 ? '' : 's'} on this computer`,
      models: here.map((id) => ({ id, name: id, note: 'runs on this computer' })), best: here[0], cheap: here[0] };
  }));
}

const TOOLS = [
  ['list_dir', 'List the files and folders in a folder of the project.', { path: { type: 'string', description: 'Folder, relative to the project. "." for the top.' } }, ['path']],
  ['read_file', 'Read a text file of the project.', { path: { type: 'string' } }, ['path']],
  ['search', 'Find lines containing some text in the project files.', { pattern: { type: 'string' } }, ['pattern']],
  ['write_file', 'Create a file or replace its whole content.', { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']],
  ['run', 'Run a shell command in the project folder and get what it prints.', { command: { type: 'string' } }, ['command']],
].map(([name, description, properties, required]) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }));

/** A command with nothing in it that a shell would act on: plain words only. */
const plain = (command) => !/[;&|<>`$(){}\n\\!*?~#'"]/.test(command);
/**
 * May this command run without asking? An exact rule, or the whole tool, says yes.
 * A rule for a kind of command ("git add:*") only covers a plain command of that kind:
 * "git add . && anything" does not start a git add, it starts a shell.
 */
const mayRun = (command, allowed) => allowed.some((rule) => rule === 'Bash' || rule === `Bash(${command})`
  || (rule.endsWith(':*)') && plain(command) && (command === rule.slice(5, -3) || command.startsWith(rule.slice(5, -3) + ' '))));

/** One turn of a local model, with tools. Same contract as the other engines. */
export async function runLocal(o) {
  const dir = path.join(o.home, 'local');
  fs.mkdirSync(dir, { recursive: true });
  const sid = /^l[a-f0-9]{12}$/.test(o.sessionId || '') ? o.sessionId : 'l' + crypto.randomBytes(6).toString('hex'), file = path.join(dir, sid + '.json');
  let messages = [];
  try { messages = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* a new conversation */ }
  const system = `${o.system}\n\nYou work in one folder of this computer, the project. Use the tools to look at it and change it: paths are relative to that folder. Look before you answer, and do not guess what a file contains.`;
  if (messages[0] && messages[0].role === 'system') messages[0].content = system; else messages.unshift({ role: 'system', content: system });
  messages.push({ role: 'user', content: o.prompt });
  const out = { sessionId: sid, text: '', denials: [] };
  const root = fs.realpathSync(o.cwd);
  /** A path inside the folder, also after following any link on the way: a link that points outside does not lead outside. */
  const inside = (p) => {
    const full = path.resolve(o.cwd, String(p || '.'));
    if (full !== o.cwd && !full.startsWith(o.cwd + path.sep)) return null;
    let at = full;
    while (!fs.existsSync(at)) at = path.dirname(at); // the deepest part that exists decides where it really is
    const real = fs.realpathSync(at);
    return real === root || real.startsWith(root + path.sep) ? full : null;
  };

  async function use(name, a) {
    if (name === 'list_dir') {
      const at = inside(a.path); if (!at) return 'That is outside your folder.';
      try { return fs.readdirSync(at, { withFileTypes: true }).filter((d) => d.name !== '.git').slice(0, 200).map((d) => d.name + (d.isDirectory() ? '/' : '')).join('\n') || '(empty)'; } catch { return 'No such folder.'; }
    }
    if (name === 'read_file') {
      const at = inside(a.path); if (!at) return 'That is outside your folder.';
      o.onEvent({ type: 'tool', text: `read ${a.path}` });
      try { return fs.readFileSync(at, 'utf8').slice(0, 60000); } catch { return 'No such file.'; }
    }
    if (name === 'search') {
      o.onEvent({ type: 'tool', text: `searched for ${short(a.pattern, 80)}` });
      const r = await capture('grep', ['-rnI', '--exclude-dir=.git', '--exclude-dir=node_modules', '-e', String(a.pattern || ''), '.'], { cwd: o.cwd });
      return r.out.slice(0, 6000) || 'Nothing found.';
    }
    if (name === 'write_file') {
      const at = inside(a.path); if (!at) return 'That is outside your folder.';
      if (o.permission === 'ask' && !o.allowed.includes('Write') && !o.allowed.includes(`Write(${a.path})`)) { out.denials.push({ tool: 'Write', input: { file_path: String(a.path) } }); return 'Refused: the founder has to allow this first. Stop here and say what you wanted to write.'; }
      fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, String(a.content ?? ''));
      o.onEvent({ type: 'tool', text: `wrote ${a.path}` });
      return 'Written.';
    }
    if (name === 'run') {
      const command = String(a.command || '').trim();
      if (o.permission !== 'full' && !mayRun(command, o.allowed)) { out.denials.push({ tool: 'Bash', input: { command } }); return 'Refused: the founder has to allow this command first. Stop here and say what you wanted to run.'; }
      o.onEvent({ type: 'tool', text: short(command, 200) });
      // what a rule for a kind of command let through runs as that command and nothing more: no shell in between
      const direct = o.permission !== 'full' && plain(command) && !o.allowed.includes('Bash') && !o.allowed.includes(`Bash(${command})`);
      const r = direct ? await capture(command.split(/\s+/)[0], command.split(/\s+/).slice(1), { cwd: o.cwd, timeout: 120000 }) : await capture('bash', ['-lc', command], { cwd: o.cwd, timeout: 120000 });
      return (`${r.out}\n${r.err}`.trim() || (r.ok ? '(no output)' : 'The command failed.')).slice(-6000);
    }
    return 'There is no such tool.';
  }

  let tools = TOOLS;
  for (let step = 0; step < 16; step++) {
    o.onEvent({ type: 'activity', text: 'Thinking' });
    let res;
    try {
      res = await fetch(o.base + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: o.signal,
        body: JSON.stringify({ model: o.model, messages, stream: false, ...(tools ? { tools } : {}) }) });
    } catch (err) { throw new Error(o.signal && o.signal.aborted ? 'stopped' : `The local engine did not answer (${short(err.message, 120)}). Is it still running?`); }
    if (!res.ok) {
      const why = short(await res.text().catch(() => ''), 300);
      if (tools && /tool/i.test(why)) { tools = null; continue; } // this model cannot use tools: it can still talk
      throw new Error(why || `The local engine answered ${res.status}.`);
    }
    const msg = ((await res.json()).choices || [{}])[0].message || {};
    const said = String(msg.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    messages.push({ role: 'assistant', content: msg.content || '', ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}) });
    if (said) { out.text = said; o.onEvent({ type: 'text', text: said }); }
    const calls = msg.tool_calls || [];
    if (!calls.length) break;
    for (const call of calls) {
      let args = {};
      try { args = typeof call.function.arguments === 'string' ? JSON.parse(call.function.arguments || '{}') : call.function.arguments || {}; } catch { /* not valid: the tool will say so */ }
      messages.push({ role: 'tool', tool_call_id: call.id, content: String(await use(call.function.name, args)) });
    }
    if (out.denials.length) break; // stop and let the founder decide, like everybody else
  }
  if (messages.length > 80) messages = [messages[0], ...messages.slice(-70)];
  fs.writeFileSync(file, JSON.stringify(messages));
  if (!out.text && out.denials.length) out.text = 'I need your OK before I can go on.';
  return out;
}

export const LOCAL = PLACES;
