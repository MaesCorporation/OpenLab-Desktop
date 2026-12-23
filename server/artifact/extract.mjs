// Artifact extraction from model replies, and how replies map to artifacts.
//
// A fenced block becomes an artifact:  ```html title="Ma page" id="<artifact id>"
// - `id` (optional) targets an existing artifact of the SAME conversation and
//   adds a new version. Ids chosen by the model are never used to create rows.
// - Without id, a block whose title and type match an artifact of the same
//   conversation also becomes a new version (models often regenerate it).

const LANGS = { html: 'html', svg: 'svg', mermaid: 'mermaid', tsx: 'react', jsx: 'react', react: 'react' };

/** @returns {{title:string, type:'html'|'react'|'svg'|'mermaid', language:string, content:string, ref:string|null}[]} */
export function extractArtifactsFromMarkdown(text) {
  const out = [];
  const regex = /```(html|tsx|jsx|svg|mermaid|react)\b([^\n]*)\n([\s\S]*?)```/gi;
  let match;
  while ((match = regex.exec(String(text || ''))) !== null) {
    const lang = match[1].toLowerCase();
    const meta = (match[2] || '').trim();
    const code = match[3].trim();
    const type = LANGS[lang];
    // Short HTML/React snippets are examples, not artifacts.
    if (code.length < 40 && type !== 'mermaid' && type !== 'svg') continue;
    if (type === 'svg' && !/<svg[\s>]/i.test(code)) continue;
    // title="…" may contain an apostrophe (« Le Fournil d'Azur »), and title='…' double quotes.
    const tm = meta.match(/title="([^"]{1,120})"|title='([^']{1,120})'/);
    const title = (tm?.[1] ?? tm?.[2])?.trim();
    const ref = meta.match(/\bid=["']([A-Za-z0-9-]{8,64})["']/)?.[1] || null;
    out.push({
      title: title || `Artéfact ${type.toUpperCase()}`,
      type,
      language: lang === 'react' ? 'tsx' : lang,
      content: code,
      ref,
    });
  }
  return out;
}

/**
 * Decide, for each extracted block, whether it updates an existing artifact.
 * @param {ReturnType<typeof extractArtifactsFromMarkdown>} extracted
 * @param {{id:string,title:string,type:string,conversation_id:string}[]} existing  artifacts of THIS conversation
 * @param {{id:string}[]} [elsewhere]  others it may change, but only when it names their id (same project, or left alone)
 * @returns {{target:string|null, art:object}[]}
 */
export function planArtifactWrites(extracted, existing, elsewhere = []) {
  return extracted.map((art) => {
    const byId = art.ref ? [...existing, ...elsewhere].find((a) => a.id === art.ref) : null;
    if (byId) return { target: byId.id, art };
    const byTitle = existing.find((a) => a.title === art.title && a.type === art.type && !art.title.startsWith('Artéfact '));
    return { target: byTitle ? byTitle.id : null, art };
  });
}

/**
 * Files joined to a question that asks for nothing to be made: the way to write a page is then left out, as a very
 * small model answers with one, and its words are no longer read in the chat.
 */
export const onlyAsks = (question, joined) =>
  joined.length > 0 &&
  !/page|\bsites?\b|html|svg|react|mermaid|widget|composant|component|sch[ée]ma|diagram|visuel|visual|maquette|mock-?up|art[ée]fact|tableau de bord|dashboard|interface|\bapp|\bjeux?\b|\bgames?\b|logo|affiche|poster|infograph|\banim|graphi|chart|dessin|draw|mental|frise|timeline|\bcode/i.test(question);

/** System-prompt section telling the model how to create and update artifacts. */
export function artifactInstructions(existing, inProject = []) {
  const lines = [
    "[Artéfacts] Pour une page, un composant ou un visuel autonome, réponds avec UN bloc de code complet : ```html, ```tsx (React avec export default, Tailwind et lucide-react disponibles), ```svg ou ```mermaid, suivi de title=\"Titre court\". Exemple : ```tsx title=\"Tableau de bord\". Les artéfacts s'exécutent hors ligne : aucune requête réseau, aucune bibliothèque externe. À une question, réponds simplement par du texte.",
  ];
  if (existing.length) {
    lines.push(
      "Pour MODIFIER un artéfact existant, renvoie le bloc complet avec le même titre et son id, par exemple ```html title=\"Titre\" id=\"<id>\". Artéfacts de cette conversation :"
    );
    for (const a of existing.slice(0, 20)) lines.push(`- id="${a.id}" · ${a.type} · « ${a.title} » · v${a.current_version}`);
  }
  if (inProject.length) {
    lines.push('Artéfacts du même projet, faits ailleurs. Pour en modifier un, même règle, avec son id :');
    for (const a of inProject.slice(0, 20)) lines.push(`- id="${a.id}" · ${a.type} · « ${a.title} » · v${a.current_version}`);
  }
  return lines.join('\n');
}
