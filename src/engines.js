// The engines people run on. Each one is a program already installed and
// signed in on this computer; Cubicle starts it for one turn and reads its events.
//
// run({ prompt, cwd, model, permission, sessionId, system, allowed, signal, onEvent })
//   -> { sessionId, text, denials: [{ tool, input }] }
// onEvent gets { type: 'text' | 'tool' | 'activity', text }.
import path from 'node:path';
import { which, capture, runLines, short } from './proc.js';
import { detectLocal, runLocal, LOCAL } from './local.js';

const rel = (cwd, file) => {
  if (!file) return '';
  const r = path.relative(cwd, file);
  return r && !r.startsWith('..') ? r : file;
};

// ---------------------------------------------------------------- Claude Code

// ask: reads freely, anything else is refused and reported back so the founder can decide.
const CLAUDE_MODE = { ask: 'manual', edits: 'acceptEdits', full: 'bypassPermissions' };

function claudeTool(cwd, name, input) {
  const i = input || {};
  if (name === 'Bash') return short(i.command, 200);
  if (name === 'Read') return `read ${rel(cwd, i.file_path)}`;
  if (name === 'Write') return `wrote ${rel(cwd, i.file_path)}`;
  if (name === 'Edit' || name === 'MultiEdit' || name === 'NotebookEdit') return `edited ${rel(cwd, i.file_path || i.notebook_path)}`;
  if (name === 'Grep' || name === 'Glob') return `searched for ${short(i.pattern, 80)}`;
  if (name === 'WebFetch') return `opened ${short(i.url, 100)}`;
  if (name === 'WebSearch') return `searched the web for ${short(i.query, 80)}`;
  if (name === 'Agent' || name === 'Task') return `asked a helper: ${short(i.description || i.prompt, 80)}`;
  return null; // bookkeeping tools are not worth a line
}

async function runClaudeOnce(o, resume) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none', '--permission-mode', CLAUDE_MODE[o.permission] || 'manual',
    // No connectors: the founder's mail, calendar and drive are not the staff's business, and connecting to them made every reply wait about twenty seconds.
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'];
  if (o.model && o.model !== 'default') args.push('--model', o.model);
  if (resume) args.push('--resume', resume);
  if (o.system) args.push('--append-system-prompt', o.system);
  if (o.allowed && o.allowed.length) args.push('--allowedTools', ...o.allowed);
  const out = { sessionId: resume || null, text: '', denials: [], result: null };
  const { code, stderr } = await runLines('claude', args, { cwd: o.cwd, stdin: o.prompt, signal: o.signal, onLine: (line) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.session_id) out.sessionId = ev.session_id;
    if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
      for (const part of ev.message.content) {
        if (part.type === 'text' && part.text.trim()) { out.text = part.text.trim(); o.onEvent({ type: 'text', text: out.text }); }
        else if (part.type === 'thinking') o.onEvent({ type: 'activity', text: 'Thinking' });
        else if (part.type === 'tool_use') { const t = claudeTool(o.cwd, part.name, part.input); if (t) o.onEvent({ type: 'tool', text: t }); }
      }
    } else if (ev.type === 'result') {
      out.result = ev;
      if (typeof ev.result === 'string' && ev.result.trim()) out.text = ev.result.trim();
      out.denials = (ev.permission_denials || []).map((d) => ({ tool: d.tool_name, input: d.tool_input || {} }));
    }
  } });
  if (!out.result) throw new Error(short(stderr || `Claude Code stopped without an answer (exit ${code}).`, 400));
  if (out.result.is_error) throw new Error(short(out.result.result || stderr || 'Claude Code reported an error.', 400));
  return out;
}

async function runClaude(o) {
  try {
    return await runClaudeOnce(o, o.sessionId);
  } catch (err) {
    // A conversation can be gone (other folder, cleaned up): start a new one rather than fail.
    if (o.sessionId && err.message !== 'stopped' && /conversation|session/i.test(err.message)) return runClaudeOnce(o, null);
    throw err;
  }
}

async function detectClaude() {
  const base = { id: 'claude', name: 'Claude Code', kind: 'subscription', found: false, models: [], approvals: true };
  if (!which('claude')) return { ...base, detail: 'not installed on this computer' };
  const [version, status] = await Promise.all([capture('claude', ['--version']), capture('claude', ['auth', 'status', '--json'])]);
  let auth = {};
  try { auth = JSON.parse(status.out); } catch { /* older versions print text */ }
  if (!auth.loggedIn) return { ...base, detail: 'installed, but not signed in: run claude once and sign in' };
  const plan = auth.subscriptionType ? `${auth.subscriptionType} plan` : auth.authMethod === 'claude.ai' ? 'subscription' : 'signed in';
  return { ...base, found: true, detail: `signed in · ${plan} · ${short(version.out.split(' ')[0], 20)}`,
    models: [
      { id: 'default', name: 'Default', note: 'whatever your Claude Code is set to' },
      { id: 'fable', name: 'Fable', note: 'the most capable' },
      { id: 'opus', name: 'Opus', note: 'heavy work' },
      { id: 'sonnet', name: 'Sonnet', note: 'everyday work' },
      { id: 'haiku', name: 'Haiku', note: 'quick errands' },
    ], best: 'default', cheap: 'haiku' };
}

// ---------------------------------------------------------------------- Codex

// Codex has no way to stop and ask in a one-shot run: the sandbox decides.
const CODEX_SANDBOX = { ask: 'read-only', edits: 'workspace-write', full: 'danger-full-access' };

function codexItem(cwd, item) {
  if (item.type === 'command_execution') { const m = String(item.command || '').match(/^\/bin\/(?:ba|z)?sh -lc (['"])([\s\S]*)\1$/); return short(m ? m[2] : item.command, 200); } // show the command, not the shell around it
  if (item.type === 'file_change') return `changed ${(item.changes || []).map((c) => rel(cwd, c.path)).slice(0, 4).join(', ') || 'files'}`;
  if (item.type === 'web_search') return `searched the web for ${short(item.query, 80)}`;
  if (item.type === 'mcp_tool_call') return `used ${short(item.tool || item.server || 'a tool', 60)}`;
  return null;
}

async function runCodexOnce(o, resume) {
  const args = ['exec'];
  if (resume) args.push('resume', resume);
  args.push('--json', '--skip-git-repo-check', '-c', `sandbox_mode="${CODEX_SANDBOX[o.permission] || 'read-only'}"`);
  if (o.model && o.model !== 'default') args.push('-m', o.model);
  args.push('-'); // the prompt comes on stdin
  // Codex has no flag for standing instructions, so they open the first message of a conversation.
  const prompt = o.system && (!resume || o.remind) ? `${resume ? 'Something about you or the company changed. This is who you are now:\n' : ''}${o.system}\n\n---\n\n${o.prompt}` : o.prompt;
  const out = { sessionId: resume || null, text: '', denials: [] };
  let failure = null, finished = false;
  const { code, stderr } = await runLines('codex', args, { cwd: o.cwd, stdin: prompt, signal: o.signal, onLine: (line) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === 'thread.started' && ev.thread_id) out.sessionId = ev.thread_id;
    else if (ev.type === 'turn.completed') finished = true;
    else if (ev.type === 'turn.failed') failure = ev.error?.message || 'Codex could not finish the turn.';
    else if (ev.type === 'error') failure = ev.message || 'Codex reported an error.';
    else if (ev.item && (ev.type === 'item.started' || ev.type === 'item.completed')) {
      const item = ev.item;
      if (item.type === 'agent_message') { if (ev.type === 'item.completed' && item.text?.trim()) { out.text = item.text.trim(); o.onEvent({ type: 'text', text: out.text }); } }
      else if (item.type === 'reasoning') o.onEvent({ type: 'activity', text: 'Thinking' });
      else if (ev.type === (item.type === 'command_execution' ? 'item.started' : 'item.completed')) { const t = codexItem(o.cwd, item); if (t) o.onEvent({ type: 'tool', text: t }); }
    }
  } });
  if (failure && !out.text) throw new Error(short(failure, 400));
  if (!finished && !out.text) throw new Error(short(stderr || `Codex stopped without an answer (exit ${code}).`, 400));
  return out;
}

async function runCodex(o) {
  try {
    return await runCodexOnce(o, o.sessionId);
  } catch (err) {
    if (o.sessionId && err.message !== 'stopped' && /session|thread|conversation|not found/i.test(err.message)) return runCodexOnce(o, null);
    throw err;
  }
}

async function detectCodex() {
  // commits: false — its sandbox keeps git's own records read-only, so Cubicle commits for it after each turn.
  const base = { id: 'codex', name: 'Codex', kind: 'subscription', found: false, models: [], approvals: false, commits: false };
  if (!which('codex')) return { ...base, detail: 'not installed on this computer' };
  const [version, status, catalog] = await Promise.all([capture('codex', ['--version']), capture('codex', ['login', 'status']), capture('codex', ['debug', 'models'])]);
  if (!/logged in/i.test(status.out + status.err) || /not logged in/i.test(status.out + status.err)) return { ...base, detail: 'installed, but not signed in: run codex login' };
  let listed = [];
  try { listed = (JSON.parse(catalog.out).models || []).filter((m) => m.visibility === 'list').sort((a, b) => (a.priority || 0) - (b.priority || 0)); } catch { /* keep only the default */ }
  const models = [{ id: 'default', name: 'Default', note: 'whatever your Codex is set to' }, ...listed.map((m) => ({ id: m.slug, name: m.display_name || m.slug, note: short(m.description, 90) }))];
  const cheap = listed.find((m) => /affordable|simpler|easier/i.test(m.description || ''));
  const how = /chatgpt/i.test(status.out + status.err) ? 'signed in with ChatGPT' : 'signed in';
  return { ...base, found: true, detail: `${how} · ${short(version.out.replace(/^codex-cli\s*/, ''), 20)}`, models, best: 'default', cheap: cheap ? cheap.slug : 'default' };
}

// ------------------------------------------------------------------- the list

const LATER = [{ id: 'openrouter', name: 'OpenRouter', kind: 'hosted', found: false, models: [], detail: 'not wired in yet' }];

// standing: the engine is told who it is on every turn; without it Cubicle repeats it when it changes.
export const ENGINES = { claude: { run: runClaude, commits: true, standing: true }, codex: { run: runCodex, commits: false, standing: false } };
for (const place of LOCAL) ENGINES[place.id] = { run: (o) => runLocal({ ...o, base: place.base }), commits: false, standing: true, local: true };

/** Look at this computer: what is installed, signed in, and which models each offers. */
export async function detect() {
  const [claude, codex, local] = await Promise.all([detectClaude(), detectCodex(), detectLocal()]);
  return [claude, codex, ...local, ...LATER];
}
