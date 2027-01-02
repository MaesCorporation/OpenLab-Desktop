// What a program prints, as text. Two things damaged its accents: a letter of two bytes cut between two pieces, and the
// commands of Windows itself (`dir`, `echo`), that still write in the letters of DOS whatever the console is told.
import { isUtf8 } from 'node:buffer';

/** Code page 850, from 0x80: the one of a Windows in Western Europe. 437, the American one, has the same small letters. */
const DOS =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const fromDos = (b) => Array.from(b, (c) => (c < 0x80 ? String.fromCharCode(c) : DOS[c - 0x80])).join('');

/** How many bytes at the end begin a letter whose other bytes have not come yet. */
function unfinished(b) {
  for (let back = 1; back <= Math.min(3, b.length); back++) {
    const c = b[b.length - back];
    if ((c & 0xc0) === 0x80) continue;
    const size = c >= 0xf0 && c < 0xf8 ? 4 : c >= 0xe0 && c < 0xf0 ? 3 : c >= 0xc2 && c < 0xe0 ? 2 : 1;
    return size > back ? back : 0;
  }
  return 0;
}

/**
 * @param {boolean} [dos] the program may be one of Windows: a line that is not UTF-8 is read in the letters of DOS
 * @returns {{write:(chunk:Buffer) => string, end:() => string}}
 */
export function consoleText(dos = process.platform === 'win32') {
  let rest = Buffer.alloc(0);
  const text = (b) => {
    if (!dos || isUtf8(b)) return b.toString('utf-8');
    // Line by line: another program, in the same command, may write in UTF-8.
    let out = '';
    for (let from = 0; from < b.length; ) {
      const at = b.indexOf(10, from);
      const line = b.subarray(from, at < 0 ? b.length : at + 1);
      out += isUtf8(line) ? line.toString('utf-8') : fromDos(line);
      from += line.length;
    }
    return out;
  };
  return {
    write(chunk) {
      const all = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const cut = all.length - unfinished(all);
      rest = Buffer.from(all.subarray(cut));
      return text(all.subarray(0, cut));
    },
    end() {
      const last = rest;
      rest = Buffer.alloc(0);
      return last.length ? text(last) : '';
    },
  };
}
