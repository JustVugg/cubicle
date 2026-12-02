// GitHub, through the `gh` program the founder is already signed in to on
// this computer. Cubicle keeps no token of its own. Everything here reads,
// except `clone`, which downloads a project the founder picked.
import { which, capture } from './proc.js';

let cache = { at: 0, repos: [] };

/** Is GitHub within reach from this computer, and as whom? */
export async function githubStatus() {
  if (!which('gh')) return { ready: false, why: 'The GitHub program (gh) is not installed on this computer.' };
  const who = await capture('gh', ['api', 'user', '--jq', '.login'], { timeout: 20000 });
  if (!who.ok || !who.out) return { ready: false, why: 'Not signed in to GitHub on this computer: run gh auth login once.' };
  return { ready: true, user: who.out };
}

/** The founder's own projects on GitHub, the most recently touched first. */
export async function githubRepos(fresh) {
  if (!fresh && Date.now() - cache.at < 60000) return cache.repos;
  const r = await capture('gh', ['repo', 'list', '--limit', '300', '--json', 'nameWithOwner,name,description,isPrivate,isFork,isArchived,updatedAt,url'], { timeout: 30000 });
  let list = [];
  try { list = JSON.parse(r.out); } catch { /* not signed in, or no network */ }
  cache = { at: Date.now(), repos: list.filter((x) => !x.isArchived).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .map((x) => ({ id: x.nameWithOwner, name: x.name, about: x.description || '', private: !!x.isPrivate, fork: !!x.isFork, updated: x.updatedAt, url: x.url })) };
  return cache.repos;
}

/** Download a project into a folder on this computer. */
export async function githubClone(id, dest) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(id)) return { ok: false, err: 'That is not a GitHub project.' };
  return capture('gh', ['repo', 'clone', id, dest], { timeout: 300000 });
}

/** owner/name, from the address a local project was cloned from; null when it is not on GitHub. */
export function githubIdOf(remote) {
  const m = String(remote || '').trim().match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}
