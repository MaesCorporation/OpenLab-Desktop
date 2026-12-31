// The catalogues of the Plug-ins screen: skills from ClawHub, MCP servers from the official MCP registry.
// Only a shop window: a skill is installed by the usual preview, a server by the usual MCP settings.
// Nothing here is ever called safe; the source and its own figures are shown as they are.
import { tr } from './i18n.mjs';

const CLAWHUB = 'https://clawhub.ai';
const MCP_REGISTRY = 'https://registry.modelcontextprotocol.io';

async function getJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) }).catch((e) => {
    throw Object.assign(new Error(tr('Le catalogue ne répond pas : vérifiez votre connexion à Internet.', 'The catalogue does not answer: check your Internet connection.'), { cause: e }), { status: 502 });
  });
  if (!res.ok) throw Object.assign(new Error(tr(`Le catalogue ne répond pas (${res.status}).`, `The catalogue does not answer (${res.status}).`)), { status: 502 });
  return res.json();
}

const text = (v, max = 300) => String(v ?? '').slice(0, max);

/** Skills from ClawHub: name, short description, author, downloads, and what to give the preview. */
export async function searchSkills(fetchImpl, q) {
  const data = await getJson(fetchImpl, `${CLAWHUB}/api/v1/search?${new URLSearchParams({ q: String(q || '').slice(0, 100), limit: '20' })}`);
  return (data.results || [])
    .filter((r) => r.slug)
    .map((r) => {
      const owner = text(r.ownerHandle || r.owner?.handle, 60);
      return {
        ref: owner ? `@${owner}/${r.slug}` : text(r.slug, 100),
        name: text(r.displayName || r.slug, 100),
        summary: text(r.summary),
        owner,
        official: Boolean(r.official),
        downloads: Number(r.downloads) || 0,
        url: `${CLAWHUB}${text(r.canonicalUrl, 200) || `/skills/${r.slug}`}`,
      };
    });
}

const field = (v) => ({ name: text(v.name, 100), description: text(v.description, 200), required: Boolean(v.isRequired), secret: Boolean(v.isSecret) });

/**
 * MCP servers from the official registry, latest active versions only, that OpenLab can run without a command
 * typed by the user: a remote server (an address), or an npm package started with npx.
 */
export async function searchMcp(fetchImpl, q) {
  const data = await getJson(fetchImpl, `${MCP_REGISTRY}/v0/servers?${new URLSearchParams({ search: String(q || '').slice(0, 100), limit: '40' })}`);
  const out = [];
  for (const entry of data.servers || []) {
    const s = entry.server || {};
    const meta = entry._meta?.['io.modelcontextprotocol.registry/official'] || {};
    if (meta.isLatest === false || (meta.status && meta.status !== 'active')) continue;
    const remote = (s.remotes || []).find((r) => ['streamable-http', 'sse'].includes(r.type) && String(r.url || '').startsWith('https://') && !/\{/.test(r.url));
    const pkg = (s.packages || []).find((p) => p.registryType === 'npm' && p.identifier && (!p.transport || p.transport.type === 'stdio'));
    if (!remote && !pkg) continue;
    const base = {
      id: text(s.name, 200),
      name: text(
        s.title ||
          String(s.name || '')
            .split('/')
            .pop(),
        100
      ),
      description: text(s.description),
      version: text(s.version, 40),
      website: text(s.websiteUrl || s.repository?.url, 300),
    };
    if (remote)
      out.push({ ...base, kind: 'remote', transport: remote.type === 'sse' ? 'sse' : 'http', url: remote.url, fields: (remote.headers || []).map(field) });
    else
      out.push({
        ...base,
        kind: 'npm',
        package: `${pkg.identifier}@${pkg.version || s.version || 'latest'}`,
        fields: (pkg.environmentVariables || []).map(field),
      });
    if (out.length >= 20) break;
  }
  return out;
}
