// A study reads pages that anyone may have written, and an agent of the user brings its memory, its documents and tools that send.
// Together they let a page ask for the user's data to be sent away. So, once something from outside was read: what would leave,
// what would write in the memory or the lists, and every action ask the user first, whatever was allowed for good before. The
// code decides that, not a model. Who writes or codes has no tool that goes out at all. An address that is not one of the
// sources is taken out of what is written.
import { tr } from '../i18n.mjs';
import { readsPrivateData } from '../proactive/policy.mjs';
import { classifyTool } from '../security/policy.mjs';

/** Its own lists and its memory: written there, a trap would act later. */
const KEEPS = /^(?:memory_propose|note_add|goal_(?!list)|tracked_item_(?:create|update)|follow_up_)/;
/** In a page, only looking tells nothing to its site. */
const LOOKS = new Set(['browser_snapshot', 'browser_scroll', 'browser_wait', 'browser_screenshot', 'browser_tabs', 'browser_close', 'browser_back']);
const OUTSIDE = /^(?:connector_http_fetch$|connector_web_search$|browser_|mcp__|study_)/;
/** The steps where the team looks for things; in the others someone writes or codes. */
const SEEKS = new Set(['search', 'work', 'answer', 'reply', 'critique']);

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};
const shown = (args) => {
  const { _risk, _box, _to, ...sent } = args || {};
  return JSON.stringify(sent).slice(0, 400);
};

/** The tools of who writes or codes: the box, and what reads here. Nothing that goes out. */
export const homeOnly = (tools) => tools.filter((t) => t.name.startsWith('sandbox_') || (!OUTSIDE.test(t.name) && classifyTool(t.name, {}, t) === 'read'));
export const seeks = (kind) => SEEKS.has(kind);

/** Addresses the study did not read nor was given are taken out: an address can carry anything. The words stay. */
export function knownLinks(text, known) {
  const ok = (url) => known.has(url.replace(/[).,;:!?]+$/, '')) || known.has(url);
  return String(text)
    .replace(/!\[([^\]]*)\]\(\s*<?(https?:[^)\s>]*)>?[^)]*\)/gi, '$1')
    .replace(/\[([^\]]*)\]\(\s*<?(https?:[^)\s>]*)>?[^)]*\)/gi, (all, words, url) => (ok(url) ? all : words))
    .replace(/(?<![\](<"'=/\w])https?:\/\/[^\s<>)\]]+/gi, (url) => (ok(url) ? url : tr('(adresse retirée)', '(address taken out)')));
}

/** Methods of Research. */
export const shield = {
  /** What members read of the user during a study, by study: a search may not carry it away. */
  _heard(id, words) {
    this.privates ??= new Map();
    const list = this.privates.get(id) || [];
    for (const w of [words].flat()) if (String(w || '').trim().length > 3 && !list.includes(w)) list.push(String(w).slice(0, 100_000));
    this.privates.set(id, list.slice(-60));
  },

  /** Has the study read something from outside? Web pages, bases, a server of tools: anyone may have written them. */
  _exposed(id) {
    const s = this._row(id);
    return Boolean(s.use.web || s.use.bases?.length || s.report.exposed) || this.sources(id).some((x) => x.kind !== 'document' || x.found_by !== 'user');
  },

  /**
   * Why this call has to be asked, or ''. Said before any lasting permission is looked at (ai/router.mjs).
   * The words show what would leave and where to.
   */
  _shielded(id, { name, args = {}, toolClass }) {
    if (name.startsWith('study_') || name === 'delegate_task') return '';
    const outside = OUTSIDE.test(name);
    const exposed = this._exposed(id);
    if (outside && !this._row(id).report.exposed) this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, exposed: true }) });
    // A server or a page read a moment ago counts as much as a source of the study.
    if (!exposed && !outside) return '';
    const why = (what, where = '') =>
      tr(
        `Cette étude a lu des contenus extérieurs, qui peuvent être piégés. ${what}${where ? ` Vers : ${where}.` : ''} Contenu : ${shown(args)}`,
        `This study has read outside contents, that may hold a trap. ${what}${where ? ` To: ${where}.` : ''} Content: ${shown(args)}`
      );
    if (KEEPS.test(name))
      return why(tr('Quelque chose serait écrit dans votre mémoire ou vos listes.', 'Something would be written in your memory or your lists.'));
    const url = args.url || args._risk?.url || '';
    if (name === 'connector_http_fetch' || name === 'browser_open') {
      const plain = String(args.method || 'GET').toUpperCase() === 'GET' && !args.body;
      if (plain && this.sources(id).some((x) => x.url && x.url === url)) return '';
      return why(
        tr('Une adresse serait ouverte ; elle peut emporter vos données.', 'An address would be opened; it can carry your data away.'),
        hostOf(url) || url
      );
    }
    if (name.startsWith('browser_'))
      return LOOKS.has(name) ? '' : why(tr('Une action serait faite dans une page.', 'An act would be done in a page.'), args._risk?.site || '');
    if (name === 'sandbox_run') {
      const to = [...(args._box?.reach || []), ...(args._box?.more || [])];
      return to.length || toolClass === 'write' ? why(tr('Un programme sortirait de sa boîte.', 'A program would go out of its box.'), to.join(', ')) : '';
    }
    if (name.startsWith('mcp__')) {
      const server = this.context.mcp?.serverOfTool?.(name);
      const away = server && server.transport !== 'stdio';
      return toolClass !== 'read' || away
        ? why(tr('Un serveur d’outils recevrait ceci.', 'A server of tools would receive this.'), server?.url ? hostOf(server.url) : server?.name || '')
        : '';
    }
    return ['write', 'gated'].includes(toolClass) ? why(tr('Une action serait faite.', 'An action would be done.'), args._to || args.filePath || '') : '';
  },

  /** What a tool of the user gave back: kept in mind, so that no search carries it away. */
  _overheard(id, e) {
    if (e.type === 'tool_result' && !e.isError && readsPrivateData(String(e.name))) this._heard(id, e.output);
  },
};
