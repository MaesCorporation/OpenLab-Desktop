// "A one-page PDF", "four slides": counted in the files themselves, and made again when it is wrong.
import { afterEach, describe, expect, it } from 'vitest';
import { countAsked, countIn, wrongSizes } from '../../server/files/size.mjs';
import { wantedFiles } from '../../server/files/wanted.mjs';
import { makeFile } from '../../server/files/write.mjs';
import { fakeModel, startWithModel, toolCall } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

describe('the length the user asked for', () => {
  it('is read from their words, for the file that is made', () => {
    const pdf = (t) => countAsked(t, 'pdf');
    for (const t of [
      'Fais un guide arrosage.pdf d’une page',
      "Fais un PDF d'une seule page",
      'Résume-le sur une page, en PDF',
      'Make a one-page PDF',
      'Write guide.pdf on a single topic, in one page',
      'Fais un PDF en 1 page',
    ])
      expect(pdf(t), t).toBe(1);
    expect(pdf('Fais un PDF de deux pages')).toBe(2);
    for (const t of [
      'Fais un résumé en PDF de ce document de 12 pages web',
      'Résume ces 12 pages en PDF',
      'Fais un PDF',
      'Fais une page web et un PDF',
      'Fais un PDF d’une page web',
    ])
      expect(pdf(t), t).toBe(0);
    const slides = (t) => countAsked(t, 'pptx');
    expect(['une présentation de 4 diapositives', 'quatre slides', 'a 4-slide deck', 'a deck with four slides', 'dix diapos'].map(slides)).toEqual([
      4, 4, 4, 4, 10,
    ]);
    // Two lengths: which one is meant is not guessed.
    expect(slides('Passe mes 30 diapositives en 5 diapositives')).toBe(0);
    expect(wantedFiles('Fais jardin.pptx de 4 diapositives et jardin.pdf d’une page')).toEqual([
      { name: 'jardin.pptx', ext: 'pptx', count: 4 },
      { name: 'jardin.pdf', ext: 'pdf', count: 1 },
    ]);
    // With a PDF already joined, it could be about that one.
    expect(wantedFiles('Fais court.pdf d’une page', ['long.pdf'])).toEqual([{ name: 'court.pdf', ext: 'pdf' }]);
  });

  const guide = (n) =>
    `# Bien arroser\n\n${Array.from({ length: n }, (_, i) => `## Conseil ${i + 1}\n\nArrosez tôt le matin, au pied des plantes, jusqu’à ce que la terre soit humide en profondeur.\n`).join('\n')}`;
  it('a PDF a little too long is written smaller, on the page asked for; a much longer one is not made unreadable', async () => {
    const pages = async (n, most) => {
      const made = await makeFile('g.pdf', guide(n), { pages: most });
      expect(await countIn('g.pdf', made.data)).toBe(made.about.pages);
      return made.about.pages;
    };
    expect(await pages(13)).toBe(2);
    expect(await pages(13, 1)).toBe(1);
    expect(await pages(5, 1)).toBe(1);
    expect(await pages(60, 1)).toBeGreaterThan(3);
  });

  it('is counted in the last file of each name; a shorter PDF is right', async () => {
    const [long, short] = [(await makeFile('g.pdf', guide(60))).data, (await makeFile('g.pdf', guide(2))).data];
    const deck = (await makeFile('d.pptx', '# Un\n\n## Deux\n\n- a\n\n## Trois\n\n- b')).data;
    const files = [
      { name: 'g.pdf', data: long },
      { name: 'd.pptx', data: deck },
    ];
    const found = await wrongSizes({ sizes: { pdf: 1, pptx: 4 }, files });
    expect(found.map((f) => [f.name, f.asked, f.is])).toEqual([
      ['g.pdf', 1, await countIn('g.pdf', long)],
      ['d.pptx', 4, 3],
    ]);
    expect(await wrongSizes({ sizes: { pdf: 1, pptx: 3 }, files: [...files, { name: 'g.pdf', data: short }] })).toEqual([]);
    expect(await countIn('x.pdf', Buffer.from('not a pdf'))).toBe(0);
  });
});

describe('an answer with a file of the wrong length', () => {
  const file = (name, content) => toolCall('sandbox_file', { name, content });
  const deck = (n) => ['# Arroser', ...Array.from({ length: n - 1 }, (_, i) => `## Partie ${i + 1}\n\n- Le matin\n- Au pied`)].join('\n\n');
  const last = (b) => String(b.messages.at(-1).content);
  const talk = async (reply, words) => {
    const seen = [];
    const model = await fakeModel((b) => (seen.push(last(b)), reply(b)));
    const srv = await startWithModel(model);
    open.push(
      () => srv.close(),
      () => model.close()
    );
    await srv.api('POST', '/api/chat/send', { content: words, model: 'fake:m' });
    return { seen, message: srv.db.getConversation(srv.db.listConversations(1)[0].id).messages.at(-1) };
  };

  it('is made again once, and only the right one is given', async () => {
    const { seen, message } = await talk(
      (b) =>
        b.messages.at(-1).role === 'tool'
          ? 'Voici jardin.pptx.'
          : /Rappel d’OpenLab/.test(last(b))
            ? file('jardin.pptx', deck(4))
            : file('jardin.pptx', deck(6)),
      'Fais jardin.pptx de 4 diapositives'
    );
    expect(seen.some((t) => /jardin\.pptx fait 6 diapositives, l’utilisateur en a demandé 4/.test(t))).toBe(true);
    expect(message.meta.files).toHaveLength(1);
    expect(message.content).not.toContain('Vérifié par OpenLab');
  }, 30_000);

  it('still wrong: the user is told, in plain words', async () => {
    const { seen, message } = await talk(
      (b) => (b.messages.at(-1).role === 'tool' ? 'Voici jardin.pptx.' : file('jardin.pptx', deck(6))),
      'Fais jardin.pptx de 4 diapositives'
    );
    expect(seen.filter((t) => /Rappel d’OpenLab/.test(t))).toHaveLength(1);
    expect(message.content).toContain('**Vérifié par OpenLab :** jardin.pptx fait 6 diapositives, vous en demandiez 4.');
  }, 30_000);
});
