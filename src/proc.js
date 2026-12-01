// Running other programs: find them, feed them, read them line by line, stop them.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const isWin = process.platform === 'win32';

// Variables that would make an engine bill an API key instead of the
// subscription signed in on this computer, or think it runs inside another session.
const STRIP = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY'];

export function cleanEnv() {
  const env = { ...process.env };
  for (const name of STRIP) delete env[name];
  return env;
}

/** Full path of an executable on PATH, or null. */
export function which(name) {
  const exts = isWin ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, name + ext);
      try { fs.accessSync(full, fs.constants.X_OK); if (fs.statSync(full).isFile()) return full; } catch { /* not here */ }
    }
  }
  return null;
}

/** Run a short command and collect what it prints. Never throws. */
export function capture(cmd, args, opts) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15000, maxBuffer: 16e6, env: cleanEnv(), windowsHide: true, ...opts }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || '').trim() });
    });
  });
}

function killTree(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  try {
    if (isWin) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else process.kill(-child.pid, 'SIGTERM'); // the whole group: engines start helpers of their own
  } catch {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
  }
}

/**
 * Run a command, hand it `stdin`, and call `onLine` for every line it prints.
 * Resolves with { code, stderr }; rejects with Error('stopped') when aborted.
 */
export function runLines(cmd, args, { cwd, stdin, signal, onLine }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('stopped'));
    const child = spawn(cmd, args, { cwd, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], detached: !isWin, windowsHide: true });
    let buf = '', stderr = '', stopped = false;
    // Stop means now: the caller is told at once, the program is asked to quit and then made to.
    const onAbort = () => {
      stopped = true; killTree(child);
      setTimeout(() => { try { if (child.exitCode === null) { if (isWin) child.kill('SIGKILL'); else process.kill(-child.pid, 'SIGKILL'); } } catch { /* already gone */ } }, 1500).unref();
      reject(new Error('stopped'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => signal?.removeEventListener('abort', onAbort);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line && !stopped) onLine(line); // nothing more is heard from a stopped run
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    child.on('error', (err) => { done(); reject(err); });
    child.on('close', (code) => {
      done();
      if (buf.trim() && !stopped) onLine(buf.trim());
      if (stopped) return reject(new Error('stopped'));
      resolve({ code, stderr: stderr.trim() });
    });
    child.stdin.on('error', () => { /* it closed its input early */ });
    child.stdin.end(stdin ?? '');
  });
}

export function short(text, max = 160) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
