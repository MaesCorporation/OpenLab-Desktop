// What tells a false "it is done": did a file of the folder change?
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { folderChanged, folderNow, leavesFiles } from '../../server/harness/touched.mjs';
import { tempDir } from '../security/helpers.mjs';

describe('a folder that changed, or not', () => {
  it('written again as it was is no change; a letter, a new file, a file gone are', () => {
    const root = tempDir();
    const write = (f, t) => fs.writeFileSync(path.join(root, f), t);
    write('a.txt', 'un');
    write('big.bin', 'x'.repeat(400_000));
    const before = folderNow(root);
    write('a.txt', 'un');
    expect(folderChanged(before, root)).toBe(false);
    write('a.txt', 'dx');
    expect(folderChanged(before, root)).toBe(true);
    write('a.txt', 'un');
    write('b.txt', '');
    expect(folderChanged(before, root)).toBe(true);
    fs.rmSync(path.join(root, 'b.txt'));
    fs.appendFileSync(path.join(root, 'big.bin'), 'x');
    expect(folderChanged(before, root)).toBe(true);
    fs.rmSync(path.join(root, 'a.txt'));
    expect(folderChanged(before, root)).toBe(true);
  });

  it('a big project does not hold the program', () => {
    const root = tempDir();
    for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(root, `${i}.txt`), String(i).padEnd(200_000, 'x'));
    const before = folderNow(root);
    expect([...before.values()].filter((v) => !v.startsWith('date ')).length).toBeLessThanOrEqual(100);
    expect(folderChanged(before, root)).toBe(false);
    fs.writeFileSync(path.join(root, '299.txt'), 'y');
    expect(folderChanged(before, root)).toBe(true);
  });

  it('only a request that leaves something is held to it', () => {
    for (const t of ['Corrige le bug', 'Ajoute une fonction double', 'Crée le site', 'Fix the parser']) expect(leavesFiles(t), t).toBe(true);
    for (const t of ['Que fait app.py ?', 'Lance app.py', 'Comment ajouter un bouton ?', 'Vérifie les tests sans rien changer', 'Ne modifie rien, lis seulement', 'Bonjour']) expect(leavesFiles(t), t).toBe(false);
  });
});
