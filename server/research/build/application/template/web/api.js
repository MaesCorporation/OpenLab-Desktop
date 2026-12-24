// One way to ask the server, with its errors in plain words.
import { words } from '../shared/words.mjs';

export async function ask(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error(words.noServer), { status: 0 });
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || words.failed), { status: res.status, fields: out.fields });
  return out;
}
