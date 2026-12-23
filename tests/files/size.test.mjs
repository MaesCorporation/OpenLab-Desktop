// "A one-page PDF", "four slides": counted in the files themselves, and made again when it is wrong.
import { afterEach, describe, expect, it } from 'vitest';
import { countAsked, countIn, refusedSize, sizeHint, wrongSizes } from '../../server/files/size.mjs';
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
    const wanted = (slides) => [
      { name: '', ext: 'pdf', count: 1 },
      { name: 'd.pptx', ext: 'pptx', count: slides },
    ];
    const found = await wrongSizes({ wanted: wanted(4), files });
    expect(found.map((f) => [f.name, f.asked, f.is])).toEqual([
      ['g.pdf', 1, await countIn('g.pdf', long)],
      ['d.pptx', 4, 3],
    ]);
    expect(await wrongSizes({ wanted: wanted(3), files: [...files, { name: 'g.pdf', data: short }] })).toEqual([]);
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

  it('is refused at once, with what to change: only the right one is given', async () => {
    let tries = 0;
    const { seen, message } = await talk((b) => {
      if (b.messages.at(-1).role === 'tool' && !/Fichier non créé/.test(last(b))) return 'Voici jardin.pptx.';
      return file('jardin.pptx', deck(tries++ ? 4 : 7));
    }, 'Fais jardin.pptx de 4 diapositives');
    expect(seen.some((t) => /jardin\.pptx aurait 7 diapositives, l’utilisateur en veut 4/.test(t))).toBe(true);
    expect(seen.some((t) => /Rappel d’OpenLab/.test(t))).toBe(false);
    expect(message.meta.files.map((f) => f.name)).toEqual(['jardin.pptx']);
    expect(message.content).not.toContain('Vérifié par OpenLab');
  }, 30_000);

  it('one file for each slide: the others are refused, and the right one is never written over by a wrong one', async () => {
    const calls = [
      ['jardin.pptx', deck(2)],
      ['jardin_diapo2.pptx', deck(1)],
      ['jardin.pptx', deck(4)],
      ['jardin.pptx', deck(9)],
    ];
    const { seen, message } = await talk((b) => (calls.length ? file(...calls.shift()) : 'Voici jardin.pptx.'), 'Fais jardin.pptx de 4 diapositives');
    expect(seen.some((t) => /4 diapositives dans ce seul fichier\. Ne crée pas jardin_diapo2\.pptx/.test(t))).toBe(true);
    expect(seen.some((t) => /Fichier non remplacé : jardin\.pptx existe déjà et il est bon/.test(t))).toBe(true);
    expect(message.meta.files.map((f) => f.name)).toEqual(['jardin.pptx']);
    expect(message.content).not.toContain('Vérifié par OpenLab');
  }, 30_000);

  it.each([
    ['another try each time', 2, true],
    ['the same text again', 1, false],
  ])(
    'still wrong, %s: it is given, and the user is told in plain words',
    async (_, refused, other) => {
      let tries = 0;
      const { seen, message } = await talk((b) => {
        if (/Fichier non créé|Rappel d’OpenLab/.test(last(b)) || b.messages.at(-1).role === 'user')
          return file('jardin.pptx', `${deck(7)}${other ? `\n- Essai ${tries++}` : ''}`);
        return 'Voici jardin.pptx.';
      }, 'Fais jardin.pptx de 4 diapositives');
      expect(seen.filter((t) => /Fichier non créé/.test(t))).toHaveLength(refused);
      expect(seen.filter((t) => /Rappel d’OpenLab/.test(t))).toHaveLength(1);
      expect(message.meta.files).toHaveLength(1);
      expect(message.content).toContain('**Vérifié par OpenLab :** jardin.pptx fait 7 diapositives, au lieu de 4.');
    },
    30_000
  );

  it('a file of another kind, or one without a length asked, is never refused', async () => {
    const wanted = [
      { name: 'a.pptx', ext: 'pptx', count: 4 },
      { name: '', ext: 'pptx' },
      { name: 'b.pdf', ext: 'pdf' },
    ];
    for (const name of ['other.pptx', 'b.pdf', 'c.docx']) expect(await refusedSize({ wanted, name, is: 9, files: [] })).toBe('');
    expect(sizeHint([{ name: 'b.pdf', ext: 'pdf' }])).toBe('');
    expect(sizeHint(wanted)).toContain('a.pptx : 4 diapositives');
  });

  it('a title alone, or a slide a little too full, does not make one slide more than asked', async () => {
    const lines = (n) => Array.from({ length: n }, (_, i) => `- Point ${i + 1}`).join('\n');
    const count = async (text, slides) => countIn('a.pptx', (await makeFile('a.pptx', text, { slides })).data);
    const alone = ['# Bien arroser', ...['Quand', 'Comment', 'Combien', 'Erreurs'].map((t) => `## ${t}\n\n${lines(5)}`)].join('\n\n');
    expect(await count(alone)).toBe(5);
    expect(await count(alone, 4)).toBe(4);
    const full = ['Quand', 'Comment', 'Combien', 'Erreurs'].map((t) => `# ${t}\n\n${lines(17)}`).join('\n\n');
    expect(await count(full)).toBe(8);
    expect(await count(full, 4)).toBe(4);
  });
});
