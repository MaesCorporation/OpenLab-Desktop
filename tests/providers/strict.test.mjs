// The loop for small models: what it reads, what it refuses to read, when it stops, and what a restart never does twice.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { erasesOnce } from '../../server/ai/router.mjs';
import { repeatWatch, runsAway } from '../../server/ai/repeats.mjs';
import { callInJson, echoedEnd, endOfReply, isFinishCommand, parseOneCommand, saysItEnded } from '../../server/harness/command.mjs';
import { Outputs } from '../../server/harness/output.mjs';
import { cleanEnv, detectShell, runCommand } from '../../server/harness/shell.mjs';
import { deletedBy, emptiedBy, observation, onlyTalk, onlyLooks, runStrict, shapeOf, strictSystem, timesAgain, writtenBy, isTrial } from '../../server/harness/strict.mjs';
import { tempDir } from '../security/helpers.mjs';

const T = '```';
const cmd = (c, said = 'Je regarde.') => `${said}\n\n${T}bash\n${c}\n${T}`;
const END = cmd('echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT', 'C’est corrigé, et vérifié.');

describe('one reply, one command', () => {
  it.each([
    ['a plain block', cmd('ls -la'), 'ls -la'],
    ['no language', `${T}\nls\n${T}`, 'ls'],
    ['PowerShell', `${T}powershell\nGet-ChildItem\n${T}`, 'Get-ChildItem'],
    ['Windows line ends', `x\r\n${T}bash\r\nls\r\n${T}\r\n`, 'ls'],
    ['its thinking apart', `<think>\n${T}bash\nrm x\n${T}\n</think>\n${cmd('ls')}`, 'ls'],
    ['three backticks inside four', `${T}\`bash\ncat <<'E' > a.md\n${T}js\n1\n${T}\nE\n${T}\``, `cat <<'E' > a.md\n${T}js\n1\n${T}\nE`],
  ])('%s', (_n, reply, body) => expect(parseOneCommand(reply)).toMatchObject({ cmd: { body } }));
  it.each([
    ['none', 'Voilà.', '0 bloc'],
    ['two', `${cmd('a')}\n${cmd('b')}`, '2 bloc'],
    ['left open', `${T}bash\nls`, 'non fermé'],
    ['another language', `${T}python\nprint(1)\n${T}`, 'langue refusée'],
    ['only a comment', cmd('# rien'), 'vide'],
    ['thinking cut', '<think>je', 'réflexion'],
  ])('refuses: %s', (_n, reply, error) => expect(parseOneCommand(reply).error).toContain(error));
  it('ends on the marker alone', () => {
    const is = (body) => isFinishCommand({ body });
    expect(is('echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT')).toBe(true);
    expect(is('echo "COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT"')).toBe(true);
    expect(is('ls && echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT')).toBe(false);
  });
});

/** Plays a list of replies; what was run is kept. */
const play = async (replies, more = {}) => {
  const ran = [];
  const asked = [];
  const out = await runStrict({
    messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'corrige' }],
    ask: async (a) => {
      asked.push(a);
      const r = replies.shift() ?? END;
      if (r instanceof Error) throw r;
      return typeof r === 'string' ? { text: r } : r;
    },
    act: async (c) => (ran.push(c), { observation: `sortie de ${c}` }),
    ...more,
  });
  return { ...out, ran, asked };
};

describe('the loop', () => {
  it('asks, acts, and gives the last words as the answer; the conversation only grows', async () => {
    const r = await play([cmd('ls'), cmd('npm test')]);
    expect(r).toMatchObject({ end: 'done', text: 'C’est corrigé, et vérifié.', ran: ['ls', 'npm test'], steps: 3, repairs: 0 });
    for (let i = 1; i < r.asked.length; i++) expect(JSON.stringify(r.asked[i].messages).startsWith(JSON.stringify(r.asked[i - 1].messages).slice(0, -1))).toBe(true);
  });
  it('a reply that cannot be read is asked again, three times in a row at most', async () => {
    expect(await play(['bonjour', cmd('ls')])).toMatchObject({ end: 'done', ran: ['ls'], repairs: 1 });
    expect(await play(['a', 'b', cmd('ls'), 'c', 'd'])).toMatchObject({ end: 'done', repairs: 4 });
    expect(await play(['a', 'b', 'Voilà ce que je sais.'])).toMatchObject({ end: 'format', text: 'Voilà ce que je sais.', ran: [] });
  });
  it('the same command with the same output: told, sent back to the task, then a new start; only the limit ends it', async () => {
    const stuck = await play(Array(20).fill(cmd('ls')), { maxSteps: 16 });
    expect(stuck).toMatchObject({ end: 'budget', steps: 16, ran: Array(5).fill('ls') });
    expect(stuck.rounds[0].content).toMatch(/You have already worked on it[\s\S]*You have not changed the code/);
    // It goes back to the task: the work is not lost.
    expect(await play([...Array(5).fill(cmd('ls')), cmd('cat a.py'), END])).toMatchObject({ end: 'done', ran: ['ls', 'ls', 'ls', 'cat a.py'] });
  });
  it('a change checked twice: told to finish; what is only read, or fails, is not a check', async () => {
    const call = (name, args, id) => ({ text: '', toolCalls: [{ id, function: { name, arguments: JSON.stringify(args) } }] });
    const change = (id) => call('edit', { path: 'a.js', old: 'x', new: id }, id);
    const run = (command, id) => call('shell', { command }, id);
    const told = async (replies) =>
      (await play([...replies, { text: 'Fait.' }], { native: true, act: async (c, _id, edit) => ({ observation: edit ? 'Changed: a.js' : `<exit_code>${c === 'faux' ? 1 : 0}</exit_code>\n${c}` }) })).rounds
        .filter((m) => m.role === 'tool' && /finish now/.test(m.content))
        .map((m) => m.tool_call_id);
    expect(await told([run('node a', 'a'), run('node b', 'b'), change('c'), run('node a', 'd'), run('node b', 'e'), run('node c', 'f')])).toEqual(['e', 'f']);
    expect(await told([change('c'), run('cat b.js', 'd'), run("grep -rn 'x|y' . | head", 'e'), run('faux', 'f'), run('node a', 'g')])).toEqual([]);
    expect(await told([change('c'), run('node a', 'd'), change('e'), run('node b', 'f')])).toEqual([]);
    expect(onlyLooks('cd src && sed -n "1,9p; 2p" a.js')).toBe(true);
    expect(onlyLooks('cd src && python3 -c "print(1)"')).toBe(false);
  });
  it('a change and its check in one step: run in this order, answered once; no check of a change that was not made', async () => {
    const edit = (args, id) => ({ text: '', toolCalls: [{ id, function: { name: 'edit', arguments: JSON.stringify({ path: 'a.js', old: 'x', new: 'y', ...args }) } }] });
    const did = [];
    const act = async (c, id, e) => (did.push([id, e ? Object.keys(e).join() : c]), { observation: e ? (e.old === 'absent' ? '<error>introuvable</error>' : 'Changed: a.js') : '<exit_code>0</exit_code>\nok' });
    const r = await play([edit({ check: 'npm test' }, 'a'), edit({ old: 'absent', check: 'npm test' }, 'b'), { text: 'Fait.' }], { native: true, act });
    expect(did).toEqual([['a', 'path,old,new'], ['a_check', 'npm test'], ['b', 'path,old,new']]);
    expect(r).toMatchObject({ end: 'done', steps: 3 });
    const said = r.rounds.filter((m) => m.role === 'tool');
    expect(said.map((m) => m.tool_call_id)).toEqual(['a', 'b']);
    expect(said[0].content).toMatch(/^Changed: a\.js\n\n\$ npm test\n<exit_code>0/);
    expect(said[1].content).toContain('the check was not run');
    // Stopped during the check: the change is known, the check is not run again by itself.
    let saved;
    const crash = { native: true, checkpoint: (s) => (saved = structuredClone(s)), act: async (c, _id, e) => (e ? { observation: 'Changed: a.js' } : Promise.reject(new Error('coupure'))) };
    await expect(play([edit({ check: './payer.sh' }, 'a')], crash)).rejects.toThrow('coupure');
    did.length = 0;
    const again = await play([{ text: 'Fait.' }], { native: true, act, resume: saved });
    expect(did).toEqual([]);
    expect(again.rounds.at(-2).content).toMatch(/^The change was made\. .*payer\.sh/);
  });
  it('the same small test with one value after another: two are run, then all at once or the end', async () => {
    const call = (name, args, id) => ({ text: '', toolCalls: [{ id, function: { name, arguments: JSON.stringify(args) } }] });
    const change = (id) => call('edit', { path: 'a.js', old: 'x', new: id }, id);
    const run = (command) => call('shell', { command }, command);
    const one = (v) => run(`cd /app && node -e "const {f} = require('./a.js'); console.log(f('${v}'))"`);
    const all = run(`cd /app && node -e "const {f} = require('./a.js'); for (const v of ['c', 'd']) console.log(f(v))"`);
    const act = async (c, _id, edit) => ({ observation: edit ? 'Changed: a.js' : '<exit_code>0</exit_code>\nok' });
    const ran = async (replies) => {
      const done = [];
      const r = await play([...replies, { text: 'Fait.' }], { native: true, act: async (...a) => (done.push(a[0]), act(...a)) });
      return { end: r.end, ran: done.length, kept: r.rounds.filter((m) => /not_run/.test(m.content)).length };
    };
    expect(await ran([change('1'), one('a'), one('b'), one('c'), all])).toEqual({ end: 'done', ran: 4, kept: 1 });
    // A new change is checked again.
    expect(await ran([change('1'), one('a'), one('b'), change('2'), one('a'), one('b')])).toEqual({ end: 'done', ran: 6, kept: 0 });
    // It insists: a new start, which knows what was changed.
    expect(await ran([change('1'), ...'abcdef'.split('').map(one)])).toEqual({ end: 'done', ran: 3, kept: 0 });
    // Never the work itself, nor the tests of a project.
    for (const c of [(v) => `git mv "a${v}" "b${v}"`, (v) => `npx vitest run "${v}.test.js"`, (v) => `python3 -m pytest -k "${v}"`]) expect(await ran([change('1'), ...'abcde'.split('').map((v) => run(c(v)))])).toMatchObject({ kept: 0, ran: 6 });
  });
  it('the shape of a small test: its values do not count, what it calls does', () => {
    const same = (a, b) => shapeOf(a) !== '' && shapeOf(a) === shapeOf(b);
    expect(same(`node -e "f('a'); g(\\"x\\")"`, `node -e "f('b, c'); g(\\"yy\\")"`)).toBe(true);
    expect(same(`python3 -c 'from a import f; print(f([1, 2, 3], "x"))'`, `python3 -c 'from a import f; print(f([-4.5], "y"))'`)).toBe(true);
    expect(same(`node -e "f('a')"`, `node -e "g('a')"`)).toBe(false);
    expect(same(`node -e "f('a')"`, `node -e "f('a'); f('b')"`)).toBe(false);
    expect(same(`node -e "f(v1)"`, `node -e "f(v2)"`)).toBe(false);
    expect(shapeOf('node --input-type=module -e "f(1)"')).not.toBe('');
    for (const c of ['npm test', 'python -m pytest -c "a.ini"', 'rm "a"', 'node a.js 1', 'git commit -m "x"']) expect(shapeOf(c)).toBe('');
  });
  it('stops on its limits before another call is paid', async () => {
    expect(await play(Array(9).fill(0).map((_, i) => cmd(`ls ${i}`)), { maxSteps: 3 })).toMatchObject({ end: 'budget', steps: 3 });
    expect((await play([], { over: () => 'plafond' })).asked).toHaveLength(0);
  });
  it('a tool of its own when its server takes one, the text when it does not', async () => {
    const call = (command, id) => ({ text: '', toolCalls: [{ id, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const r = await play([{ ...call('ls', 'a'), toolCalls: [...call('ls', 'a').toolCalls, ...call('rm x', 'b').toolCalls] }, { ...call('echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT', 'c'), text: 'Fini.' }], { native: true });
    expect(r).toMatchObject({ end: 'done', text: 'Fini.', ran: ['ls'], native: true });
    expect(r.rounds.filter((m) => m.role === 'tool').map((m) => m.tool_call_id)).toEqual(['a', 'b']);
    const no = Object.assign(new Error('x'), { providerStatus: 400, providerBody: 'does not support tools' });
    expect(await play([no, cmd('ls')], { native: true })).toMatchObject({ end: 'done', ran: ['ls'], native: false });
  });
  it('a conversation longer than the model can hold: the old outputs go at once, the work goes on', async () => {
    const run = (i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command: `cat ${i}` }) } }] });
    const act = async (c) => ({ observation: `<exit_code>0</exit_code>\n${c}\n${'line\n'.repeat(400)}` });
    const refused = () => Object.assign(new Error('400'), { providerStatus: 400, providerBody: '{"error":{"message":"request (29935 tokens) exceeds the available context size"}}' });
    const go = async (max, replies) => {
      const sizes = [];
      let n = 0;
      const r = await runStrict({
        messages: [],
        native: true,
        act,
        ask: async ({ messages }) => {
          const size = JSON.stringify(messages).length;
          sizes.push(size);
          if (size > max) throw refused();
          return replies[n++];
        },
      });
      return { ...r, sizes };
    };
    const r = await go(20_000, [...Array(9).keys()].map(run).concat({ text: 'Fait.' }));
    expect(r).toMatchObject({ end: 'done', text: 'Fait.' });
    const outputs = r.rounds.filter((m) => m.role === 'tool').map((m) => /^\[Old output left out: 40\d lines/.test(m.content));
    expect(outputs.slice(0, 3)).toEqual([true, true, true]);
    expect(outputs.slice(-5)).toEqual(Array(5).fill(false));
    // All at once, so rarely; and never without an end.
    expect(r.sizes.filter((s) => s > 20_000)).toHaveLength(1);
    // Nothing left to leave out: a new start. A request too long by itself is said to be.
    expect(await go(900, [run(1), { text: 'Fait.' }])).toMatchObject({ end: 'done', text: 'Fait.' });
    expect(await go(1, [run(1)])).toMatchObject({ end: 'budget', reason: expect.stringMatching(/dépasse/) });
  });
  it('the same commands again and again, whatever they say: told, then their copies go and the task is said again', async () => {
    const run = (command, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const go = async (commands) => {
      const seen = [];
      let n = 0;
      const replies = [...commands.map(run), { text: 'Fait.' }];
      const r = await runStrict({
        messages: [{ role: 'user', content: 'Corrige la remise.' }],
        native: true,
        act: async (c) => (seen.push(c), { observation: `<exit_code>1</exit_code>\nsee /tmp/err-${seen.length}.log` }),
        ask: async () => replies[n++],
      });
      return { end: r.end, ran: seen.length, rounds: r.rounds };
    };
    const makes = (rounds) => rounds.filter((m) => m.tool_calls?.[0].function.arguments.includes('make')).length;
    const stuck = await go(Array(6).fill('make'));
    expect(stuck).toMatchObject({ end: 'done', ran: 3 });
    // One is kept, each call has its answer, and what follows is a message of its own, without the command.
    expect(makes(stuck.rounds)).toBe(1);
    expect(stuck.rounds.map((m) => m.role)).toEqual(['assistant', 'tool', 'user', 'assistant']);
    expect(stuck.rounds.at(-2).content).toContain('Corrige la remise.');
    expect(stuck.rounds.at(-2).content).not.toContain('make');
    // Three times sent back for nothing: a new start.
    const anew = await go(Array(7).fill('make'));
    expect(anew).toMatchObject({ end: 'done', ran: 3 });
    expect(anew.rounds.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(anew.rounds[0].content).toMatch(/^Your task:\nCorrige la remise\.[\s\S]*What failed last, whatever you tried: see \/tmp\/err-3\.log/);
    // Something else, and it goes on; the same command may be run again once a file changed, not before.
    expect(await go([...Array(5).fill('make'), 'cat a.py', 'make'])).toMatchObject({ end: 'done', ran: 4 });
    expect(await go([...Array(5).fill('make'), 'sed -i s/a/b/ a.py', 'make'])).toMatchObject({ end: 'done', ran: 5 });
    // Two that follow each other too.
    const two = await go(['ls', ...Array(5).fill(['make', 'cat x.log']).flat(), 'cat a.py']);
    expect(two).toMatchObject({ end: 'done', ran: 1 + 6 + 1 });
    expect(makes(two.rounds)).toBeLessThan(3);
    expect(timesAgain(['edit 1', 'make', 'edit 2', 'make', 'edit 3', 'make'])).toBe(1);
  });
  it('the same error whatever it tries, with nothing changed: sent back to the task; a change starts again', async () => {
    const run = (command, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const edit = (id) => ({ text: '', toolCalls: [{ id, function: { name: 'edit', arguments: JSON.stringify({ path: 'a.py', old: 'x', new: id }) } }] });
    const go = async (steps) => {
      let n = 0;
      let ran = 0;
      const replies = [...steps.map((s, i) => (typeof s === 'string' ? run(s, i) : edit(`e${i}`))), { text: 'Fait.' }];
      const act = async (c, _id, e) => (ran++, { observation: e ? 'Changed: a.py' : /^(cat|grep)/.test(c) ? '<exit_code>1</exit_code>\n<output>\n(no output)\n</output>' : `<exit_code>1</exit_code>\n<output>\nFile "${c}", line ${ran}\nImportError: no module ${ran}\n</output>` });
      const r = await runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act, ask: async () => replies[n++] });
      return { end: r.end, ran, back: r.rounds.filter((m) => m.role === 'user').length, kept: r.rounds.length };
    };
    expect(await go(['py a', 'py b', 'py c', 'py d'])).toEqual({ end: 'done', ran: 4, back: 1, kept: 4 });
    // It insists with other words: a new start, after few of them.
    expect(await go([...'abcdefghij'].map((x) => `py ${x}`))).toEqual({ end: 'done', ran: 10, back: 1, kept: 2 });
    expect(await go(['py a', 'py b', 'py c', {}, 'py d', 'py e', 'py f'])).toMatchObject({ end: 'done', back: 0 });
    expect(await go(['grep a .', 'grep b .', 'grep c .', 'grep d .', 'grep e .'])).toMatchObject({ end: 'done', back: 0 });
  });
  it('its own trial written again and again, the task untouched: told, then sent back; never for the files of the task', async () => {
    const run = (command, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const edit = (path, i) => ({ text: '', toolCalls: [{ id: `e${i}`, function: { name: 'edit', arguments: JSON.stringify({ path, old: `v${i}`, new: 'y' }) } }] });
    const trial = (i, f = 'essai.py') => run(`cat <<EOF > ${f}\nprint(${i})\nEOF\npython ${f}`, i);
    const go = async (replies) => {
      let n = 0;
      const all = [...replies, { text: 'Fait.' }];
      const act = async (c, _id, e) => ({ observation: e ? `Changed: ${e.path}` : `<exit_code>1</exit_code>\n<output>\nerror ${'abcdefghijkl'[n]}\n</output>` });
      const r = await runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act, ask: async () => all[n++] });
      return [r.end, r.rounds.filter((m) => /only your own trial/.test(m.content)).length, r.rounds.filter((m) => m.role === 'user' && /write no other one now/.test(m.content)).length];
    };
    expect(await go([1, 2].map((i) => trial(i)))).toEqual(['done', 0, 0]);
    expect(await go([1, 2, 3, 4, 5, 6].map((i) => trial(i)))).toEqual(['done', 4, 1]);
    // Changed with `edit` too; the code of the task, once changed, lets it try again.
    expect(await go([trial(1), edit('essai.py', 2), edit('essai.py', 3)])).toEqual(['done', 1, 0]);
    expect(await go([trial(1), trial(2), edit('app.py', 3), trial(4), trial(5)])).toEqual(['done', 0, 0]);
    expect(await go([1, 2, 3, 4, 5].map((i) => edit('app.py', i)))).toEqual(['done', 0, 0]);
    expect(await go([1, 2, 3, 4].map((i) => trial(i, `src/${i}.py`)))).toEqual(['done', 0, 0]);
    // What was asked for is written as many times as it takes.
    expect(await go([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => trial(i, 'index.html')))).toEqual(['done', 0, 0]);
    expect(['reproduce_issue.py', 'src/reproduction.py', 'test_align.py', 'a.test.js', 'essai.py', 'debug.mjs', 'try1.py'].map((f) => isTrial(f, 'Corrige.'))).toEqual(Array(7).fill(true));
    expect([['index.html', ''], ['models.py', ''], ['latest.py', ''], ['demo.html', 'Fais une page de démo : demo.html'], ['a.test.js', 'Écris les tests de a.js'], ['tests/helpers.py', '']].map((x) => isTrial(...x))).toEqual(Array(6).fill(false));
    // Closed after six, until the code of the task changes.
    const nine = await go([1, 2, 3, 4, 5, 6, 7, 8].map((i) => trial(i)));
    expect(nine).toEqual(['done', 4, 1]);
    expect(await go([...[1, 2, 3, 4, 5, 6, 7].map((i) => trial(i)), edit('app.py', 8), trial(9)])).toEqual(['done', 4, 1]);
    expect(['cat <<EOF > a.py\nx', "cat <<'EOF' > dir/a.py", 'cat > a.py <<EOF', 'tee a.py <<EOF', "Set-Content -Encoding utf8 a.py @'", 'cat a.py > b', 'python a.py > out'].map(writtenBy)).toEqual(['a.py', 'dir/a.py', 'a.py', 'a.py', 'a.py', '', '']);
  });
  it('the same answer to the same command, others in between: sent back, then a new start; not when files changed', async () => {
    const run = (command, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const go = async (commands, maxSteps = 60) => {
      const ran = [];
      let n = 0;
      const act = async (c) => (ran.push(c), { observation: `<exit_code>0</exit_code>\n<output>\n${[`${c} in ${ran.length}.2 s, /tmp/x${ran.length}`, 'WARNING: old', 'done'].sort(() => (ran.length % 2 ? 1 : -1)).join('\n')}\n</output>` });
      const all = commands.map(run);
      const seen = [];
      const r = await runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act, maxSteps, ask: async ({ messages }) => (seen.push(messages.at(-1).content), all[n++] || { text: 'Fait.' }) });
      return { end: r.end, builds: ran.filter((c) => c === 'build').length, back: seen.filter((m) => /are blocked now/.test(m)).length, anew: seen.filter((m) => /This is a new start/.test(m)).length };
    };
    const sphinx = Array.from({ length: 40 }, (_, i) => (i % 4 === 3 ? `cat ${i % 8}` : 'build'));
    const r = await go(sphinx, 40);
    expect(r.end).toBe('budget');
    expect(r.builds).toBeLessThan(13);
    expect(r.back).toBeGreaterThan(1);
    expect(r.anew).toBeGreaterThan(0);
    // Between two of them, a file was changed by a command: the answer may be another one.
    expect(await go(Array.from({ length: 12 }, (_, i) => (i % 2 ? 'build' : `sed -i 's/a/${i}/' a.py`)))).toEqual({ end: 'done', builds: 6, back: 0, anew: 0 });
    // Blocked, then its own trial written anew, for the same answer: once is enough.
    const trial = (i) => `cat <<EOF > essai.py\nprint(${i})\nEOF`;
    expect(await go([...Array(4).fill('build'), trial(1), 'build', 'build', trial(2), 'build', 'build'])).toMatchObject({ builds: 5 });
    expect(await go(['build', 'cat 1', 'build', 'cat 2', 'build', 'cat 3'])).toEqual({ end: 'done', builds: 3, back: 0, anew: 0 });
  });
  it('what was already shown, read again with other commands: sent back; new lines, or a change, start again', async () => {
    const run = (command, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const edit = (i) => ({ text: '', toolCalls: [{ id: `e${i}`, function: { name: 'edit', arguments: JSON.stringify({ path: 'a.py', old: `v${i}`, new: 'y' }) } }] });
    const file = Array.from({ length: 200 }, (_, i) => `line${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}${i < 100 ? 'x' : 'z'} = f()`);
    const go = async (steps) => {
      let n = 0;
      let back = 0;
      const all = [...steps.map((s, i) => (s ? run(`sed -n '${s[0]},${s[1]}p' a.py`, i) : edit(i))), { text: 'Fait.' }];
      const act = async (c, _id, e) => {
        const [, from, to] = /(\d+),(\d+)p/.exec(c) || [];
        return { observation: e ? 'Changed: a.py' : `<exit_code>0</exit_code>\n<output>\n${file.slice(from - 1, to).join('\n')}\n</output>` };
      };
      const r = await runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act, ask: async ({ messages }) => (/are blocked now/.test(messages.at(-1).content) && back++, all[n++]) });
      return [r.end, back, r.rounds.filter((m) => m.role === 'tool').length];
    };
    const again = [[5, 30], [6, 30], [7, 31], [8, 32], [9, 33]];
    expect(await go([[1, 60], ...again])).toEqual(['done', 1, 1]);
    // A longer and longer reading, with a new line each time.
    expect(await go([[1, 20], [1, 30], [1, 40], [1, 50], [1, 60], [1, 70], [1, 80]])).toEqual(['done', 0, 7]);
    expect(await go([[1, 60], ...again.slice(0, 4), null, ...again.slice(0, 4)])).toEqual(['done', 0, 10]);
    // Figures only: each page of a table is new.
    let page = 0;
    const table = await runStrict({ messages: [{ role: 'user', content: 'Résume.' }], native: true, act: async () => ({ observation: `<exit_code>0</exit_code>\n<output>\n${[1, 2, 3].map((i) => `${page * 3 + i};${page * 7 + i}`).join('\n')}\n</output>` }), ask: async () => (page++ < 8 ? run(`sed -n '${page},+3p' t.csv`, page) : { text: 'Fait.' }) });
    expect(table.rounds.filter((m) => m.role === 'user')).toEqual([]);
  });
  it('its work is looked at once when it says it has finished: what is wrong is told, then it has the last word', async () => {
    const edit = (i) => ({ text: '', toolCalls: [{ id: `e${i}`, function: { name: 'edit', arguments: JSON.stringify({ path: 'index.html', old: `v${i}`, new: 'y' }) } }] });
    const go = async (wrong) => {
      let [n, looked] = [0, 0];
      const all = [edit(0), { text: 'Fait.' }, edit(1), { text: 'Corrigé.' }];
      const r = await runStrict({ messages: [{ role: 'user', content: 'Crée la page.' }], native: true, act: async () => ({ observation: 'Changed: index.html' }), review: () => (looked++, wrong), ask: async () => all[n++] });
      return [r.end, r.text, looked, r.rounds.filter((m) => m.role === 'user').map((m) => m.content)];
    };
    expect(await go('')).toEqual(['done', 'Fait.', 1, []]);
    expect(await go('Not finished: app.js')).toEqual(['done', 'Corrigé.', 2, ['Not finished: app.js']]);
  });
  it('a greeting or a question gets its answer at once; on a file, it is asked to look first; a work is not taken for talk', async () => {
    const go = async (asked, native, ...said) => {
      let n = 0;
      const r = await runStrict({ messages: [{ role: 'user', content: asked }], asked, native, ask: async () => ({ text: said[Math.min(n++, said.length - 1)], toolCalls: [] }), act: async () => ({ observation: '<exit_code>0</exit_code>\n<output>\nx\n</output>' }) });
      return [r.end, n, r.text];
    };
    for (const native of [true, false]) {
      expect(await go('Bonjour', native, 'Bonjour !')).toEqual(['done', 1, 'Bonjour !']);
      expect(await go('C’est quoi une closure ?', native, 'Une fonction.')).toEqual(['done', 1, 'Une fonction.']);
      expect(await go('Que fait app.py ?', native, 'Il affiche x.')).toEqual(['done', 2, 'Il affiche x.']);
      expect((await go('Corrige le bug', native, 'Je vais corriger.'))[0]).toBe('format');
      expect((await go('Peux-tu corriger le bug ?', native, 'Oui.'))[0]).toBe('format');
      expect((await go('J’aime bien ce style', native, 'Merci !'))[0]).toBe('done');
    }
    // An example in an answer is not a command.
    expect((await go('Comment lister un dossier ?', true, 'Avec :\n```bash\nls\n```\nVoilà.')).slice(0, 2)).toEqual(['done', 2]);
    for (const t of ['Peux-tu ajouter un bouton ?', 'Répare le site', 'Can you fix it?', 'Tu peux me faire une page ?']) expect(onlyTalk(t), t).toBe(false);
    for (const t of ['Merci !', 'Comment ajouter un test ?', 'Comment faire une boucle ?', 'Pourquoi ce test échoue ?', 'What is this?']) expect(onlyTalk(t), t).toBe(true);
  });
  it('the names that other programs give to the same values are understood', async () => {
    const done = [];
    const call = (name, args, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name, arguments: JSON.stringify(args) } }] });
    const said = [call('edit', { filePath: 'a.py', old_string: 'x', new_string: 'y' }, 0), call('shell', { cmd: 'ls' }, 1), call('edit', { file_path: 'b.py', oldText: '', newText: '' }, 2), { text: 'Fait.' }];
    let n = 0;
    await runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act: async (c, _i, e) => (done.push(e || c), { observation: 'Changed: a.py' }), ask: async () => said[n++] });
    expect(done).toEqual([{ path: 'a.py', old: 'x', new: 'y' }, 'ls', { path: 'b.py', old: '', new: '' }]);
  });
  it('circles of one, two and three commands are seen, a fourth one is not a circle', () => {
    const many = (list, n) => Array.from({ length: list.length * n }, (_, i) => list[i % list.length]);
    for (const list of [['a'], ['a', 'b'], ['a', 'b', 'c']]) expect(timesAgain(many(list, 4)), list.join()).toBe(4);
    expect(timesAgain(many(['a', 'b', 'c', 'd'], 4))).toBe(1);
    expect(timesAgain([])).toBe(1);
  });
  it('what the others answered is asked again after a command that changes files; its own count stays', async () => {
    const run = (command, i) => ({ text: '', toolCalls: [{ id: `c${i}`, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const go = async (between) => {
      const steps = ['cat a.py', 'pwd', 'cat a.py', between, 'cat a.py', 'date', 'cat a.py', 'uname'];
      let n = 0;
      const r = await runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act: async (c) => ({ observation: `<exit_code>0</exit_code>\n<output>\n${c === 'cat a.py' ? 'same' : `${c} new ${n}`}\n</output>` }), ask: async () => (n < steps.length ? run(steps[n], n++) : { text: 'Fait.' }) });
      return r.rounds.some((m) => /are blocked now/.test(m.content));
    };
    expect(await go("sed -i 's/a/b/' a.py")).toBe(false);
    expect(await go('ls')).toBe(true);
  });
  it('a question changes nothing, and an editor on the screen is not waited for', async () => {
    const go = async (asked, ...replies) => {
      const ran = [];
      let n = 0;
      const r = await runStrict({ messages: [{ role: 'user', content: asked }], native: false, act: async (c) => (ran.push(c), { observation: '<exit_code>0</exit_code>\n<output>\nvu\n</output>' }), ask: async () => ({ text: replies[Math.min(n++, replies.length - 1)], toolCalls: [] }) });
      return [r.end, ran, JSON.stringify(r.rounds)];
    };
    const sh = (c) => `\`\`\`bash\n${c}\n\`\`\``;
    const end = `Voilà.\n${sh('echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT')}`;
    const [done, ran, said] = await go('Que fait app.py ?', sh('cat app.py'), sh("sed -i 's/1/2/' app.py"), end);
    expect([done, ran]).toEqual(['done', ['cat app.py']]);
    expect(said).toContain('only asks a question');
    const [, tried, told] = await go('Mets 2 dans app.py', sh('nano app.py'), sh("sed -i 's/1/2/' app.py"), end);
    expect(tried).toEqual(["sed -i 's/1/2/' app.py"]);
    expect(told).toContain('needs a screen');
    // Whatever it insists on, the work still ends.
    expect((await go('Que fait app.py ?', ...Array(9).fill(sh('rm app.py')), end))[1]).toEqual([]);
  });
  it('the other ways small models have to call, and to end', async () => {
    const cmd = (t) => parseOneCommand(t).cmd?.body ?? null;
    expect(cmd('<shell>cd a && python3 app.py</shell>\n\nPrix payé : 190\n\n<shell>rm app.py</shell>')).toBe('cd a && python3 app.py');
    expect(cmd('I will look.\n```tool_code\ncat app.py\n```')).toBe('cat app.py');
    for (const t of ['The task is complete. I have created the file.', 'Le travail est terminé. Voici ce que j’ai fait', 'La tâche de créer a.txt est terminée']) expect(saysItEnded(t), t).toBe(true);
    for (const t of ['"Le fichier a.txt contient maintenant une seule ligne : Bonjour."', "'The price is now 160.'"]) expect(saysItEnded(t), t).toBe(true);
    for (const t of ['"Mon Programme.exe"', '"C:\\Program Files\\A b\\c d.exe" x.', '"Fini." && "Fait tout de suite."', '"bonjour à tous les gens."', 'echo "The task is complete"', 'python3 app.py', 'the_task --complete', 'ls']) expect(saysItEnded(t), t).toBe(false);
    // Asked about a file, it writes its call in words: it is run, and its words are not taken for the answer.
    const ran = [];
    const replies = ['I will look.\n```tool_code\ncat app.py\n```', 'Il calcule un prix.'];
    let n = 0;
    const r = await runStrict({ messages: [{ role: 'user', content: 'Que fait app.py ?' }], native: true, act: async (c) => (ran.push(c), { observation: '<exit_code>0</exit_code>\n<output>\nprix\n</output>' }), ask: async () => ({ text: replies[Math.min(n++, 1)], toolCalls: [] }) });
    expect([r.end, r.text, ran]).toEqual(['done', 'Il calcule un prix.', ['cat app.py']]);
  });
  it('a call written as JSON where the command should be is the call it says, never given to the shell', async () => {
    const edit = { path: 'app.py', old: 'REMISE = 10', new: 'REMISE = 20' };
    const inBlock = (o) => `Je change.\n\n\`\`\`bash\n${JSON.stringify(o, null, 2)}\n\`\`\``;
    const go = async (replies, native) => {
      const seen = [];
      let n = 0;
      const r = await runStrict({ messages: [{ role: 'user', content: 'Mets la remise à 20.' }], native, act: async (c, _id, e) => (seen.push(e || c), { observation: e ? 'Changed: app.py' : '<exit_code>0</exit_code>\n<output>\nx\n</output>' }), ask: async () => (typeof replies[n] === 'object' ? replies[n++] : { text: replies[n++] ?? cmd('echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT', 'Fait.') }) });
      return [r.end, seen];
    };
    const same = [
      inBlock({ function: 'edit', params: edit }),
      inBlock({ name: 'edit', arguments: JSON.stringify(edit) }).replace('bash', 'json'),
      `<tool_call>${JSON.stringify({ name: 'edit', arguments: edit })}</tool_call>`,
      JSON.stringify({ type: 'function', function: { name: 'edit', arguments: edit } }),
      inBlock({ function: 'shell', params: { command: JSON.stringify({ function: 'edit', params: edit }) } }),
    ];
    for (const t of same) expect(await go([t], false), t).toEqual(['done', [edit]]);
    expect(await go([inBlock({ function: 'shell', params: { command: 'cat app.py' } })], false)).toEqual(['done', ['cat app.py']]);
    // The tool of its own, with such a call as its command.
    expect((await go([{ text: '', toolCalls: [{ id: 'a', function: { name: 'shell', arguments: JSON.stringify({ command: JSON.stringify({ function: 'edit', params: edit }) }) } }] }, 'Fait.'], true))[1]).toEqual([edit]);
    // Any other JSON, or another tool, is not one.
    for (const t of ['{"name":"Léa","age":30}', '{"function":"drop","params":{"command":"ls"}}', '{"name":"shell"}', '[1]', '{ ls; }']) expect(callInJson(t), t).toBe(null);
  });
  it('a model that never stops calling is asked for its words, without a tool: at once for a question, once the change is made for a work', async () => {
    // Llama 3.2 3B: a tool at each reply as long as it sees one.
    const go = async (content, { words = 'Il calcule un prix.', native = true, maxSteps = 60 } = {}) => {
      const sent = [];
      let n = 0;
      const ran = [];
      const r = await runStrict({
        messages: [{ role: 'user', content }], native, maxSteps, act: async (c, _id, e) => (ran.push(c), { observation: e ? 'Changed: app.py' : '<exit_code>0</exit_code>\n<output>\n180\n</output>' }),
        ask: async ({ messages, conclude }) => {
          sent.push(messages.at(-1).content);
          if (conclude) return { text: typeof words === 'string' ? words : (words.shift() ?? 'Fait.'), toolCalls: [] };
          const args = content.startsWith('Mets') && !n ? { path: 'app.py', old: '10', new: '20' } : { command: ['python app.py', 'cat app.py'][n % 2] };
          return native ? { text: '', toolCalls: [{ id: `c${n++}`, function: { name: args.path ? 'edit' : 'shell', arguments: JSON.stringify(args) } }] } : { text: cmd(args.command ?? "sed -i 's/10/20/' app.py", `${n++}`) };
        },
      });
      return { ...r, ran, asked: sent.filter((c) => /only words/.test(c)).length };
    };
    for (const native of [true, false]) {
      const q = await go('Que fait app.py ?', { native });
      expect([q.end, q.text, q.asked]).toEqual(['done', 'Il calcule un prix.', 1]);
      expect(q.ran.length).toBeLessThan(10);
      const w = await go('Mets la remise à 20 dans app.py', { words: 'La remise est à 20.', native });
      expect([w.end, w.text, w.asked]).toEqual(['done', 'La remise est à 20.', 1]);
      expect(w.ran.length).toBeLessThan(25);
    }
    // Something is missing: the work goes on, and it is asked again later.
    const more = await go('Mets la remise à 20 dans app.py', { words: ['NOT DONE: the tests', 'Tout est fait.'], maxSteps: 200 });
    expect([more.end, more.text, more.asked]).toEqual(['done', 'Tout est fait.', 2]);
    // A work that changed nothing is not ended this way.
    expect(await go('Corrige app.py', { maxSteps: 80 })).toMatchObject({ end: 'budget', asked: 0 });
    // A question and never a word of an answer: it ends, and says so.
    expect(await go('Que fait app.py ?', { words: '', maxSteps: 300 })).toMatchObject({ end: 'format', asked: 3 });
  });
  it('where a reply that goes on by itself has said all that is needed', () => {
    const cut = (t, blocks = true) => (endOfReply(t, blocks) < 0 ? null : t.slice(0, endOfReply(t, blocks)));
    expect(cut('Je lis.\n```bash\ncat a\n```\nLe résultat :\n')).toBe('Je lis.\n```bash\ncat a\n```');
    expect(cut('Fini.\nUser: merci\nAssistant: de rien\n', false)).toBe('Fini.\n');
    // Not yet whole, the end of the work, a file that holds such words, a block that says nothing of itself, a thought.
    for (const t of ['```bash\ncat a\n```', '```bash\necho COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n```\nFait.\n', "```bash\ncat <<'E' > a\nUser: x\nE\n", '```\na\n```\nb\n', '<think>\n```bash\nls\n```\n', 'User: moi\n']) expect(cut(t), t).toBe(null);
    expect(cut('```bash\nls\n```\nb\n', false)).toBe(null);
    expect(cut('<think>\n```bash\nrm a\n```\n</think>\n```bash\nls\n```\n')).toMatch(/ls\n```$/);
  });
  it('its last words given as a command, between quotes, end the work', async () => {
    const r = await play([cmd('ls'), cmd('"Le fichier a.txt contient une seule ligne."')]);
    expect([r.end, r.text, r.ran]).toEqual(['done', 'Le fichier a.txt contient une seule ligne.', ['ls']]);
    // A command alone, without its call, is one to run, not last words (Phi-4 mini); the name of a tool is not a command.
    const shell = (command, id) => ({ text: '', toolCalls: [{ id, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    const bare = "touch a.txt && echo 'Bonjour à tous' > a.txt";
    expect(await play([shell('ls', 'a'), shell('edit', 'b'), bare, 'Fait.'], { native: true })).toMatchObject({ end: 'done', text: 'Fait.', ran: ['ls', bare], repairs: 1 });
    // The mark it was told of: back to work once, and never shown.
    expect(await play([shell('ls', 'a'), 'NOT DONE\n\nIl reste les tests.', 'NOT DONE: les tests.'], { native: true })).toMatchObject({ end: 'done', text: 'les tests.', steps: 3 });
    // Shown with `echo`: after a change only, and when it says that it is done.
    const act = async () => ({ observation: '<exit_code>0</exit_code>\n<output>\nx\n</output>' });
    const said = cmd("echo 'Le fichier bonjour.txt est correct.'");
    expect(await play([cmd('echo Bonjour > bonjour.txt'), said], { act })).toMatchObject({ end: 'done', text: 'Le fichier bonjour.txt est correct.', steps: 2 });
    expect((await play([cmd('ls'), said], { act })).steps).toBe(3);
    for (const t of ["echo 'Le fichier n’est pas encore créé.'", "echo 'Les tests ont échoué, rien de fait.'", 'echo "Le fichier est créé." > a.txt', 'echo "I will now check that it is done"', 'echo "done"', 'echo "$HOME is done and correct"']) expect(echoedEnd(t), t).toBe('');
    // Something missing, said after other words.
    const call = (command, id) => ({ text: '', toolCalls: [{ id, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    let n = 0;
    const r2 = await runStrict({ messages: [{ role: 'user', content: 'Que fait a.py ?' }], native: true, act, ask: async ({ conclude }) => (conclude ? { text: n++ ? 'Il compte.' : 'Je regarde encore.\n\nNOT DONE\n' } : call('cat a.py', `c${n++}`)) });
    expect([r2.end, r2.text]).toEqual(['done', 'Il compte.']);
  });
  it('refused the same way at each start: it goes on in text, then ends and says so, never up to the limit', async () => {
    const act = async () => ({ observation: '<exit_code>0</exit_code>\n<output>\nx\n</output>' });
    const go = async (inText) => {
      const ways = [];
      let n = 0;
      const r = await runStrict({ messages: [{ role: 'user', content: 'Corrige app.py' }], native: true, maxSteps: 300, act, onNative: (v) => ways.push(v), ask: async ({ native }) => (native ? { text: '', toolCalls: [{ id: `c${n++}`, function: { name: 'shell', arguments: JSON.stringify({ command: `nano app.py ${n}` }) } }] } : { text: inText }) });
      return [r.end, r.steps < 20, ways];
    };
    expect(await go(cmd('vim app.py'))).toEqual(['format', true, [false]]);
    expect(await go(cmd('echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT', 'Je ne sais pas faire.'))).toEqual(['done', true, [false]]);
  });
  it('a command that would erase a file of the user is told once, then done if it is given again', async () => {
    const all = (c) => emptiedBy(c);
    expect(all('echo "def f(x):\\n    return x" > app.py')).toEqual(['app.py']);
    expect(all("cat <<'EOF' > src/a.py\nif a > b:\n  x\nEOF\necho x > \"b c.txt\"")).toEqual(['src/a.py', 'b c.txt']);
    expect(all('sed s/a/b/ app.py > app.py; ls | tee out.txt')).toEqual(['app.py', 'out.txt']);
    expect(all('Set-Content -Encoding utf8 app.py "x"')).toEqual(['app.py']);
    for (const c of ['echo x >> app.py', 'ls 2> /dev/null', 'ls > /dev/null 2>&1', 'echo "a > b"', "python -c 'print(1 > 0)'", 'ls | tee -a a.txt', 'awk "{if ($1 >= 2) print}" a', 'echo x > $F', 'Get-Content a.py', 'node -e "x => y"', 'cat app.py']) expect(all(c), c).toEqual([]);

    const folder = tempDir();
    const app = path.join(folder, 'app.py');
    fs.writeFileSync(app, 'R = 10\ndef prix(t):\n    return t\nprint(prix(2))\n');
    const once = () => erasesOnce(folder, () => true);
    const check = once();
    expect([check('echo "x = 1" > app.py'), check('echo "x = 1" > app.py')]).toEqual([{ file: 'app.py', lines: 4 }, null]);
    // Another command that erases it is held back too; not without end.
    expect(['a', 'b', 'c', 'd'].map((x) => Boolean(check(`echo ${x} | tee app.py`)))).toEqual([true, true, false, false]);
    expect(once()('cat <<EOF > app.py\nR = 20\ndef prix(t):\n    return t\nprint(prix(2))\nEOF')).toBe(null);
    expect([once()('echo a > neuf.py'), once()('echo a > ../autre.py'), erasesOnce(folder, () => false)('echo a > app.py')]).toEqual([null, null, null]);
    const lose = cmd('echo "x = 1" > app.py');
    const r = await play([lose, cmd('echo "x = 1" >> app.py')], { erases: once() });
    expect([r.end, r.ran]).toEqual(['done', ['echo "x = 1" >> app.py']]);
    expect(r.rounds[1].content).toContain('already has 4 lines');
    expect((await play([lose, lose], { erases: once() })).ran).toEqual(['echo "x = 1" > app.py']);
  });
  it('a file of the user is not deleted by a model that was not asked to', () => {
    expect(deletedBy('rm -f app.py app.pyc *.pyc\npython3 -m compileall .')).toEqual(['app.py', 'app.pyc']);
    expect(deletedBy('ls && sudo rm -rf "mes notes" 2>/dev/null; Remove-Item -Force src')).toEqual(['mes notes', 'src']);
    for (const c of ['echo rm app.py', 'git rm --help', 'cat <<EOF > a\nrm app.py\nEOF', 'rm *.pyc', 'rm -rf $TMP', 'npm run rm']) expect(deletedBy(c), c).toEqual([]);
    const folder = tempDir();
    fs.writeFileSync(path.join(folder, 'app.py'), 'x = 1\n');
    const was = (f) => f === 'app.py';
    const check = erasesOnce(folder, was, 'Ajoute une fonction dans app.py');
    expect([check('rm -f app.py'), check('rm -f app.py'), check('rm essai.py')]).toEqual([{ file: 'app.py', lines: 0, gone: true }, null, null]);
    fs.rmSync(path.join(folder, 'app.py'));
    expect(erasesOnce(folder, was, 'Ajoute')('rm -f app.py')).toBe(null); // gone already
    fs.writeFileSync(path.join(folder, 'app.py'), 'x = 1\n');
    for (const asked of ['Supprime app.py', 'Renomme app.py en main.py', 'Delete app.py']) expect(erasesOnce(folder, was, asked)('rm app.py'), asked).toBe(null);
  });
  it('with the tool, a model that only writes an impossible command goes on in text at once', async () => {
    const r = await play([cmd('edit app.py'), cmd('ls'), END], { native: true });
    expect([r.end, r.native, r.ran, r.steps]).toEqual(['done', false, ['ls'], 3]);
  });
  it('a block set in from the margin is read, and its reply stopped there too', () => {
    const t = 'Je lis :\n\n    ```bash\n    cat app.py\n    ```\n\nLe résultat :\n';
    expect(parseOneCommand(t).cmd?.body).toBe('cat app.py');
    const note = '```bash\ncat <<EOF > a.md\n- voir\n\n      ```\n      code\n      ```\nEOF\n```\nfin\n';
    expect(parseOneCommand(note).cmd?.body).toMatch(/EOF$/);
    expect(note.slice(0, endOfReply(note, true))).toMatch(/EOF\n```$/);
    expect(t.slice(0, endOfReply(t, true))).toMatch(/cat app\.py\n {4}```$/);
  });
  it('several blocks: asked again once, then the first command counts, and its real result is told', async () => {
    const two = (c) => `Voici la commande :\n\n\`\`\`bash\n${c}\n\`\`\`\n\nLe résultat :\n\n\`\`\`\n160\n\`\`\``;
    const r = await play([two('python3 app.py'), two('python3 app.py'), two('cat app.py')]);
    expect([r.end, r.ran, r.repairs]).toEqual(['done', ['python3 app.py', 'cat app.py'], 1]);
    expect(r.rounds[3].content).toMatch(/^sortie de python3 app\.py\nOnly the first block/);
    // No block says that it is a command: nothing is guessed.
    expect((await play([...Array(3)].map(() => '```\nrm a\n```\n```\nb\n```'))).ran).toEqual([]);
  });
  it('a file written by a command is known at a new start, and an empty success says so', async () => {
    expect(["echo '{\"a\":1}' > config.json", "# je crée\nprintf 'a\\n' >> notes/a.txt", 'echo x > "mon fichier.txt"', 'echo a > /dev/null', 'echo a >&2', 'echo "a > b"', 'echo a'].map(writtenBy)).toEqual(['config.json', 'notes/a.txt', 'mon fichier.txt', '', '', '', '']);
    const write = cmd("echo '{}' > config.json");
    const r = await play([write, '…', '…', '…'], { act: async () => ({ observation: observation({ code: 0, output: '' }, 60) }) });
    expect(r.rounds[0].content).toContain('You have changed: config.json');
    expect(observation({ code: 0, output: '' }, 60)).toContain('succeeded and printed nothing');
    expect(observation({ code: 1, output: '' }, 60)).toContain('(no output)');
  });
  it('a command alone, without its block, is one; a sentence is not; the mark of the end is taken off it', () => {
    const cmd = (t) => parseOneCommand(t).cmd?.body ?? null;
    expect(cmd("sed -i 's/10/20/g' app.py && echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT")).toBe("sed -i 's/10/20/g' app.py");
    expect(cmd('```bash\nls -la; echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n```')).toBe('ls -la');
    expect(cmd('cat app.py')).toBe('cat app.py');
    for (const t of ['Git est un outil de suivi.', 'Find the file app.py.', 'echo is a command', 'Je lis app.py\ncat app.py', 'node']) expect(cmd(t), t).toBe(null);
  });
  it('the command of the end, written without its block, ends the work and is never shown', async () => {
    const r = await runStrict({ messages: [{ role: 'user', content: 'Crée a.txt' }], native: false, act: async () => ({ observation: '<exit_code>0</exit_code>\n<output>\n</output>' }), ask: (() => { let n = 0; return async () => ({ text: ['```bash\ntouch a.txt\n```', 'Le fichier est créé.\necho COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT'][Math.min(n++, 1)], toolCalls: [] }); })() });
    expect([r.end, r.text]).toEqual(['done', 'Le fichier est créé.']);
  });
  it('never gives up by itself: what was changed and read goes with a new start, and « I cannot » is asked again once', async () => {
    const call = (name, args, id) => ({ text: '', toolCalls: [{ id, function: { name, arguments: JSON.stringify(args) } }] });
    const run = (command, i) => call('shell', { command }, `c${i}`);
    const go = async (replies, more = {}) => {
      let n = 0;
      const act = async (c, _id, e) => ({ observation: e ? `Changed: ${e.path}` : c.startsWith('cat') ? '<exit_code>0</exit_code>\n<output>\nx\n</output>' : '<exit_code>1</exit_code>\n<output>\nNo module named foo\n</output>' });
      return runStrict({ messages: [{ role: 'user', content: 'Corrige.' }], native: true, act, ask: async () => replies[n++] || { text: 'Fait.' }, ...more });
    };
    const r = await go([run('cat src/a.py', 0), call('edit', { path: 'src/a.py', old: 'x', new: 'y' }, 'e'), ...Array(8).fill(0).map((_, i) => run('make', i))]);
    expect(r.end).toBe('done');
    expect(r.rounds[0].content).toMatch(/You have changed: src\/a\.py\.[\s\S]*You have read: src\/a\.py\.[\s\S]*No module named foo/);
    // Replies that cannot be read, after work was done: a new start too.
    expect((await go([run('cat a.py', 0), ...Array(3).fill(call('edit', {}, 'x'))])).end).toBe('done');
    // « I cannot », and nothing changed: once more, no longer.
    const no = { text: 'Je ne peux pas ouvrir le fichier zip. Veuillez fournir le code.' };
    const twice = await go([run('cat a.py', 0), no, no]);
    expect([twice.end, twice.steps, twice.rounds.filter((m) => /it is not made yet/.test(m.content)).length]).toEqual(['done', 3, 1]);
    expect((await go([call('edit', { path: 'a.py', old: 'x', new: 'y' }, 'e'), { text: 'Corrigé. Je n’ai pas pu lancer les tests.' }])).steps).toBe(2);
    // Only the limits of the user.
    expect(await go(Array(99).fill(0).map((_, i) => run('make', i)), { maxSteps: 40 })).toMatchObject({ end: 'budget', steps: 40 });
  });
  it('a passage to change goes with its three parts, or is asked again', async () => {
    const edit = (args, id) => ({ text: '', toolCalls: [{ id, function: { name: 'edit', arguments: JSON.stringify(args) } }] });
    const done = [];
    const r = await play([edit({ path: 'a.js', old: 'x' }, 'a'), edit({ path: 'a.js', old: 'x', new: '' }, 'b'), { ...edit({}, 'c'), toolCalls: [{ id: 'c', function: { name: 'shell', arguments: '{"command":"echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT"}' } }] }], {
      native: true,
      act: async (c, _id, e) => (done.push(e), { observation: 'ok' }),
    });
    expect(done).toEqual([{ path: 'a.js', old: 'x', new: '' }]);
    expect(r).toMatchObject({ end: 'done', repairs: 1 });
    expect(r.rounds[1]).toMatchObject({ role: 'tool', name: 'edit', content: expect.stringContaining('needs new') });
    expect(r.asked.map((a) => a.tools.map((x) => x.name))).toEqual(Array(3).fill(['edit', 'shell']));
  });
  it('its last words end the work, and are not asked twice; an announced action is', async () => {
    const call = (command) => ({ text: '', toolCalls: [{ id: command, function: { name: 'shell', arguments: JSON.stringify({ command }) } }] });
    expect(await play([call('ls'), 'C’est corrigé.'], { native: true })).toMatchObject({ end: 'done', text: 'C’est corrigé.', steps: 2, repairs: 0 });
    for (const announced of ['Je corrige maintenant :', '<tool_call>{"name":"shell"}</tool_call> ok']) expect(await play([call('ls'), announced, 'Fini.'], { native: true })).toMatchObject({ end: 'done', text: 'Fini.', repairs: 1 });
    expect(await play([call('ls'), { text: 'C’est fait. Et', truncated: true }, 'Fini.'], { native: true })).toMatchObject({ text: 'Fini.', repairs: 1 });
    // A command written as text is done, as without tools.
    expect(await play([call('ls'), cmd('npm test'), 'Fini.'], { native: true })).toMatchObject({ end: 'done', text: 'Fini.', ran: ['ls', 'npm test'], repairs: 0 });
    // Nothing done yet: it must act first.
    expect((await play(['Je vais regarder.', call('ls'), 'Fini.'], { native: true })).repairs).toBe(1);
  });
  it('a call cut in its middle: said, not run, and nothing of it stays in the conversation', async () => {
    const cut = { text: '', truncated: true, looped: true, toolCalls: [{ id: 'a', function: { name: 'shell', arguments: `{"command":"${'f(1);'.repeat(900)}` } }] };
    const good = { text: '', toolCalls: [{ id: 'b', function: { name: 'shell', arguments: '{"command":"npm test"}' } }] };
    const r = await play([cut, good, 'Fini.'], { native: true });
    expect(r).toMatchObject({ end: 'done', text: 'Fini.', ran: ['npm test'], repairs: 1 });
    expect(r.rounds[0].tool_calls[0].function.arguments).toBe('{}');
    expect(r.rounds[1]).toMatchObject({ role: 'tool', tool_call_id: 'a', content: expect.stringContaining('without end') });
    const words = await play([{ text: 'ha '.repeat(3000), truncated: true }, cmd('ls')]);
    expect(words.rounds[0].content.length).toBeLessThan(700);
  });
  it('text that repeats itself without end is told from a list, a table and a ruler', () => {
    const turn = Array.from({ length: 10 }, (_, i) => `game1.roll(${i + 1});\n`).join('');
    expect(runsAway(`const g = new Bowling();\n${turn.repeat(12)}game1.ro`)).toBe(true);
    expect(runsAway(`Voici. ${'Je vérifie encore. '.repeat(90)}`)).toBe(true);
    expect(runsAway(turn.repeat(5))).toBe(false);
    expect(runsAway(Array.from({ length: 400 }, (_, i) => `game.roll(${i});`).join('\n'))).toBe(false);
    expect(runsAway(`| a | b |\n${'| --- | --- |\n'.repeat(20)}`)).toBe(false);
    expect(runsAway('='.repeat(1000))).toBe(false);
    expect(runsAway('')).toBe(false);
    // Told while it is written, whatever the size of the pieces.
    const watch = repeatWatch();
    let text = '';
    let at = 0;
    for (const c of 'début '.repeat(1) + turn.repeat(40)) if ((text += c) && !at && watch(text)) at = text.length;
    expect(at).toBeGreaterThan(1500);
    expect(at).toBeLessThan(2200);
  });
  it('after a crash in the middle of a command, that command is not run again', async () => {
    let saved;
    const crash = play([cmd('ls'), cmd('./payer.sh')], {
      checkpoint: (s) => (saved = structuredClone(s)),
      act: async (c) => {
        if (c === './payer.sh') throw new Error('coupure');
        return { observation: 'ok' };
      },
    });
    await expect(crash).rejects.toThrow('coupure');
    expect(saved.running.command).toBe('./payer.sh');
    const r = await play([cmd('git status')], { resume: saved });
    expect(r.ran).toEqual(['git status']);
    expect(r.asked[0].messages.at(-1).content).toContain('Its result is not known');
    // Closed before the crash: its output is there, and it is not done again either.
    expect(JSON.stringify(r.asked[0].messages)).toContain('```bash\\nls');
  });
  it('its instructions do not change during a session', () => {
    const p = { shell: { kind: 'bash', name: 'bash' }, folder: '/p' };
    expect(strictSystem(p)).toBe(strictSystem(p));
    expect(strictSystem(p)).not.toMatch(/\d{4}-\d\d|\d\d:\d\d/);
    expect(strictSystem({ ...p, shell: { kind: 'powershell', name: 'PowerShell 7' } })).not.toMatch(/```bash/);
  });
});

describe('a command on this computer', () => {
  const cwd = tempDir();
  it('gives its output and its exit code, without the keys of OpenLab', async () => {
    process.env.VENICE_API_KEY = 'ne-doit-pas-sortir';
    const win = detectShell().kind === 'powershell';
    const r = await runCommand({ command: win ? '"a $env:VENICE_API_KEY b"; exit 3' : 'echo "a $VENICE_API_KEY b"; exit 3', cwd });
    delete process.env.VENICE_API_KEY;
    expect(r).toMatchObject({ code: 3, timedOut: false });
    expect(r.output.trim()).toBe('a  b');
    const env = cleanEnv({ PATH: '/bin', OPENAI_API_KEY: 'x', GITHUB_TOKEN: 'y', AWS_SECRET_ACCESS_KEY: 'z', HTTPS_PROXY: 'http://u:p@h', HTTP_PROXY: 'http://h' });
    expect(Object.keys(env)).toEqual(expect.arrayContaining(['PATH', 'PAGER', 'MANPAGER', 'HTTP_PROXY']));
    expect(JSON.stringify(env)).not.toMatch(/"x"|"y"|"z"|u:p/);
  });
  it.skipIf(process.platform === 'win32')('stops with everything it started', async () => {
    const ctrl = new AbortController();
    const file = path.join(cwd, 'vivant');
    const p = runCommand({ command: `(while true; do date +%s%N > ${file}; sleep 0.05; done) & wait`, cwd, signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 400));
    ctrl.abort();
    expect(await p).toMatchObject({ aborted: true });
    await new Promise((r) => setTimeout(r, 200));
    const before = fs.readFileSync(file, 'utf-8');
    await new Promise((r) => setTimeout(r, 300));
    expect(fs.readFileSync(file, 'utf-8')).toBe(before);
    expect(await runCommand({ command: 'sleep 30', cwd, timeoutMs: 200 })).toMatchObject({ timedOut: true });
  });
  it.skipIf(process.platform === 'win32')('a server left in the background does not hold the command', async () => {
    const r = await runCommand({ command: 'sleep 20 & echo parti', cwd });
    expect(r.output.trim()).toBe('parti');
    expect(r.ms).toBeLessThan(3000);
  });
  it('what is encoded is not given to the model, what is code is', () => {
    const outputs = new Outputs(cwd);
    const b64 = Buffer.from(Array.from({ length: 6000 }, (_, i) => (i * 7919) % 256)).toString('base64');
    for (const t of [b64, b64.replace(/.{76}/g, '$&\n')]) {
      const seen = outputs.bound(`avant\n${t}\naprès`);
      expect(seen).toMatch(/^avant\n[\s\S]*caractères encodés[\s\S]*après$/);
      expect(seen.length).toBeLessThan(300);
    }
    const code = `const url = '${'a'.repeat(200)}';\n${'x = f(a, b);'.repeat(300)}`;
    expect(outputs.bound(code)).toBe(code);
  });
  it('a long output is cut, and can be read again by parts', () => {
    const outputs = new Outputs(cwd);
    const long = Array.from({ length: 5000 }, (_, i) => `ligne ${i + 1}`).join('\n');
    const short = outputs.bound(long, { owner: 'conv' });
    expect(short.length).toBeLessThan(10_400);
    const id = short.match(/"id": "([a-f0-9]+)"/)[1];
    expect(outputs.read('conv', id, { offset: 2500, limit: 2 }).text).toBe('ligne 2500\nligne 2501');
    expect(() => outputs.read('autre', id)).toThrow();
    expect(() => outputs.read('conv', '../../x')).toThrow();
    outputs.forget('conv');
    expect(() => outputs.read('conv', id)).toThrow();
  });
});
