import { describe, expect, it } from 'vitest';
import { loneThinking, Trace, unconfirmed, withoutThinking } from '../../server/ai/trace.mjs';

const run = (events, opts = {}) => {
  let t = 0;
  const out = [];
  const trace = new Trace({ now: () => t, onEvent: (e) => out.push(e), ...opts });
  for (const [ms, ev] of events) {
    t += ms;
    if (ev === 'round') trace.round();
    else trace.event(ev);
  }
  const told = trace.done();
  return {
    out,
    trace,
    told,
    said: (type) =>
      out
        .filter((e) => e.type === type)
        .map((e) => e.content)
        .join(''),
  };
};
const think = (content) => ({ type: 'thinking', content });
const say = (content) => ({ type: 'delta', content });

describe('the thinking of a model', () => {
  it('is kept word for word, with the time it took, apart from the answer and the tools', () => {
    const r = run([
      [500, think('Je regarde')],
      [2000, think(' la question. ')],
      [100, say('Bon')],
      [5000, say('jour')],
    ]);
    expect(r.told.thinking).toEqual({ text: 'Je regarde la question.', ms: 2000 });
    expect(r.said('delta')).toBe('Bonjour');
    const two = run([
      [0, think('Un.')],
      [1000, think(' Deux.')],
      [0, { type: 'tool_start', id: 'a', name: 'x', args: {} }],
      [9000, 'round'],
      [0, think('Trois.')],
      [500, think(' Quatre.')],
      [0, say('ok')],
    ]);
    expect(two.told.thinking).toEqual({ text: 'Un. Deux.\n\nTrois. Quatre.', ms: 1500 });
  });

  it('none given: said as such', () => {
    expect(run([[100, say('ok')]]).told).toEqual({ ms: 100, thinking: null });
  });

  it('left in the text by some servers: taken out, even when the tags come in pieces', () => {
    const r = run(['<th', 'ink>Voy', 'ons. Oui', '.</thi', 'nk>\n\n', 'La ', 'réponse <b>'].map((c) => [100, say(c)]));
    expect(r.told.thinking.text).toBe('Voyons. Oui.');
    expect(r.said('delta').trim()).toBe('La réponse <b>');
    expect(withoutThinking('<think>a</think>\n\nb')).toBe('b');
    expect(loneThinking('Voyons les notes.</think>La facture est la 8265.')).toEqual({ thinking: 'Voyons les notes.', text: 'La facture est la 8265.' });
    for (const plain of ['La facture.', 'La balise `</think>` ferme.', 'Le tag <think> puis </think>']) expect(loneThinking(plain)).toBeNull();
    for (const plain of ['<b>gras</b>', '<', 'Le tag <think> existe']) expect(run([...plain].map((c) => [1, say(c)])).said('delta')).toBe(plain);
  });

  it('never shows a secret, cut in pieces or not', () => {
    const key = 'sk-abcdefghijklmnop0123456789';
    const known = 'MonSecretConnu';
    const r = run(
      [...`La clé est ${key}. Le mot de passe : ${known} et password=hunter2secret. Fin.`].map((c) => [1, think(c)]),
      { secrets: [known] }
    );
    for (const text of [r.said('thinking'), r.told.thinking.text]) {
      for (const s of [key, known, 'hunter2secret']) expect(text).not.toContain(s);
      expect(text).toContain('Fin.');
    }
    const pem = run([
      [0, think('Voici -----BEGIN PRIVATE KEY-----\nMIIEvQ\nIBADAN')],
      [1, think('\n-----END PRIVATE KEY-----\nEnsuite.')],
      [1, say('x')],
    ]);
    expect(pem.said('thinking')).not.toMatch(/MIIEvQ|IBADAN/);
    expect(pem.said('thinking')).toContain('Ensuite.');
  });

  it('nor in what the tools received and gave', () => {
    const r = run([
      [0, { type: 'tool_start', id: 'a', name: 'x', args: { api_key: 'abcdef', url: 'https://a.fr/?token=abcdef123' } }],
      [1, { type: 'tool_result', id: 'a', output: 'Bearer abcdefghijk' }],
    ]);
    expect(JSON.stringify(r.out)).not.toMatch(/abcdef/);
    expect(JSON.stringify(r.trace.calls([{ name: 'x', args: { password: 'abcdef' }, output: 'token=abcdef123' }]))).not.toMatch(/abcdef/);
  });
});

describe('what the answer claims and nothing shows', () => {
  const kinds = (text, calls) => unconfirmed(text, calls).map((c) => c.kind);
  const call = (name, more) => [{ name, output: '', ...more }];

  it('is found, and confirmed by a real action', () => {
    for (const [text, kind, tool] of [
      ['J’ai cherché sur le web et voici le résultat.', 'search', 'connector_web_search'],
      ['I searched the web for you.', 'search', 'connector_web_search'],
      ["J'ai bien enregistré le fichier sur votre bureau.", 'file', 'connector_fs_write'],
      ['J’ai exécuté le script, tout passe.', 'run', 'connector_shell_exec'],
      ['I have sent the email to Paul.', 'send', 'mcp__mail__send'],
    ]) {
      expect(kinds(text)).toEqual([kind]);
      expect(kinds(text, call(tool))).toEqual([]);
      expect(kinds(text, call(tool, { isError: true }))).toEqual([kind]);
    }
  });

  it('is silent in doubt: quotes, code, letters, conditionals, other people', () => {
    for (const text of [
      '```\n# j’ai exécuté le script\n```',
      '> J’ai envoyé le message',
      'Objet : dossier\n\nJ’ai envoyé le message hier.',
      'Vous pouvez dire « j’ai cherché sur le web ».',
      'Si vous voulez, je peux chercher sur le web.',
      'Il a exécuté le script.',
      'J’ai écrit un script pour vous.',
    ])
      expect(kinds(text)).toEqual([]);
  });
});
