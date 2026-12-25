// The bases a user adds without code: an RSS feed, a site, a folder of their computer, a tool of one of their MCP servers.
// What they hold is data, never instructions: it only becomes the text of a source.
import path from 'node:path';
import { tr } from '../../i18n.mjs';
import { fail, text } from '../common.mjs';
import { attr, closest, plain, tag, tags } from './_help.mjs';

const hostOf = (address) => new URL(address).hostname.replace(/^www\./, '');

/** The entries of an RSS or Atom feed. */
export function feed(xml) {
  const items = tags(xml, 'item');
  return (items.length ? items : tags(xml, 'entry')).slice(0, 300).map((x) => {
    const links = tags(x.in, 'link');
    const link = links.find((l) => attr(l.attr, 'rel') === 'alternate') || links[0];
    return {
      title: tag(x.in, 'title'),
      url: plain(link?.in) || attr(link?.attr || '', 'href'),
      text: ['encoded', 'content', 'description', 'summary'].map((t) => tag(x.in, t)).find(Boolean) || '',
      date: tag(x.in, 'pubDate') || tag(x.in, 'published') || tag(x.in, 'updated') || tag(x.in, 'date'),
    };
  });
}

/** What an MCP tool answered, as text. */
const said = (out) =>
  (Array.isArray(out?.content) ? out.content : [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n\n')
    .trim();

export const KINDS = {
  rss: {
    clean: (p, { cleanAddress }) => ({ address: cleanAddress(p.address) }),
    nameOf: (c) => hostOf(c.address),
    base: (c) => ({
      family: 'actualite',
      about: ['Flux RSS que vous avez ajouté', 'RSS feed you added'],
      privacy: [
        `Le flux est lu sur ${hostOf(c.address)}. Votre question ne part pas : OpenLab cherche dedans sur cet ordinateur.`,
        `The feed is read on ${hostOf(c.address)}. Your question is not sent: OpenLab looks in it on this computer.`,
      ],
      every: 1000,
      async search(q, { get, limit, keep }) {
        const all = await keep(`feed:${c.address}`, 0.25, async () => feed(await get(c.address, { as: 'text' })));
        return closest(all, q, (x) => ({ title: x.title, more: x.text }), limit).map((x) => ({
          title: x.title,
          url: x.url,
          content: x.text,
          date: x.date,
          read: x.url,
          type: 'article',
        }));
      },
    }),
  },
  site: {
    clean: (p, { cleanAddress }) => ({ address: cleanAddress(p.address) }),
    nameOf: (c) => hostOf(c.address),
    base: (c) => ({
      family: 'web',
      about: ['Site que vous avez ajouté', 'Site you added'],
      privacy: [
        `La recherche part chez votre moteur de recherche web, limitée à ${hostOf(c.address)}, puis OpenLab lit ses pages.`,
        `The search is sent to your web search engine, limited to ${hostOf(c.address)}, then OpenLab reads its pages.`,
      ],
      wait: 7 * 60_000,
      async search(q, { web, limit, cost }) {
        const host = hostOf(c.address);
        const out = await web(`site:${host} ${q}`);
        if (out.costUsd) cost(out.costUsd);
        if (out.error) throw fail(out.error);
        const inside = (url) => {
          try {
            const h = new URL(url).hostname.replace(/^www\./, '');
            return h === host || h.endsWith(`.${host}`);
          } catch {
            return false;
          }
        };
        return out.results
          .filter((r) => inside(r.url))
          .slice(0, limit)
          .map((r) => ({ title: r.title, url: r.url, snippet: r.snippet || r.content }));
      },
    }),
  },
  folder: {
    clean(p, { files }) {
      const folder = text(p.address, 1000);
      if (!files) throw fail(tr('Les dossiers ne sont pas disponibles ici.', 'Folders are not available here.'));
      files.check(folder); // one of those the user allowed, or a clear refusal
      return { folder };
    },
    nameOf: (c) => path.basename(c.folder) || c.folder,
    base: (c) => ({
      family: 'web',
      about: ['Dossier de cet ordinateur que vous avez ajouté', 'Folder of this computer you added'],
      privacy: [
        'La recherche se fait sur cet ordinateur. Les passages trouvés sont ensuite lus par les modèles de l’étude.',
        'The search is done on this computer. The passages found are then read by the models of the study.',
      ],
      wait: 60_000,
      async search(q, { files, limit, signal }) {
        const all = await files.read(c.folder, signal);
        return closest(all, q, (x) => ({ title: x.name, more: x.text }), limit).map((x) => ({
          title: x.name,
          content: x.text,
          full: !x.cut,
          date: x.date,
          type: 'document',
        }));
      },
    }),
  },
  mcp: {
    clean(p, { mcp }) {
      const tool = mcp?.tools().find((t) => t.name === p.address);
      if (!tool) throw fail(tr('Choisissez un outil en lecture seule d’un serveur MCP démarré.', 'Choose a read-only tool of a running MCP server.'));
      return { tool: tool.name, label: tool.label };
    },
    nameOf: (c) => c.label,
    base: (c) => ({
      family: 'web',
      about: ['Outil d’un de vos serveurs MCP', 'Tool of one of your MCP servers'],
      privacy: ['La recherche part à ce serveur MCP.', 'The search is sent to this MCP server.'],
      wait: 60_000,
      async search(q, { mcp, signal }) {
        // Looked at again each time: a server can change what its tool does.
        const tool = mcp?.tools().find((t) => t.name === c.tool);
        if (!tool)
          throw fail(
            tr(`${c.label} : serveur arrêté, ou outil qui n’est plus en lecture seule.`, `${c.label}: server stopped, or tool that is no longer read-only.`)
          );
        const out = await mcp.call(tool.name, { [tool.field]: q }, { signal });
        const content = said(out);
        if (out?.isError) throw fail(tr(`${c.label} n’a pas pu répondre.`, `${c.label} could not answer.`));
        return content ? [{ title: `${c.label} : ${q}`, content, full: true, type: 'outil' }] : [];
      },
    }),
  },
};
