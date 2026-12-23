// What a photo says of itself without showing it: the place, the date, the camera. Read on demand, never sent.
import { tx } from '../i18n';

/** @returns the label and the value of each known mark; empty when the picture holds none */
export function marksOf(data: ArrayBuffer): [string, string][] {
  const v = new DataView(data);
  if (v.byteLength < 12 || v.getUint16(0) !== 0xffd8) return [];
  let at = 2;
  while (at + 4 < v.byteLength) {
    const kind = v.getUint16(at);
    const size = v.getUint16(at + 2);
    if (kind === 0xffe1 && size > 14 && v.getUint32(at + 4) === 0x45786966) return read(v, at + 10, at + 2 + size);
    if ((kind & 0xff00) !== 0xff00 || kind === 0xffda) break;
    at += 2 + size;
  }
  return [];
}

function read(v: DataView, base: number, end: number): [string, string][] {
  const little = v.getUint16(base) === 0x4949;
  const u16 = (p: number) => (p + 2 <= end ? v.getUint16(p, little) : 0);
  const u32 = (p: number) => (p + 4 <= end ? v.getUint32(p, little) : 0);
  const out = new Map<string, string | number[]>();
  const folder = (at: number, prefix: string) => {
    const n = Math.min(200, u16(at));
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      const [tag, type, count] = [u16(e), u16(e + 2), Math.min(200, u32(e + 4))];
      const size = ({ 2: 1, 3: 2, 4: 4, 5: 8 } as Record<number, number>)[type] || 0;
      const from = size * count > 4 ? base + u32(e + 8) : e + 8;
      if (!size || from + size * count > end) continue;
      if (type === 2) out.set(`${prefix}${tag}`, Array.from({ length: count }, (_, k) => String.fromCharCode(v.getUint8(from + k))).join('').replace(/\0.*$/s, '').trim()); // prettier-ignore
      else out.set(`${prefix}${tag}`, Array.from({ length: count }, (_, k) => (type === 5 ? u32(from + k * 8) / (u32(from + k * 8 + 4) || 1) : type === 3 ? u16(from + k * 2) : u32(from + k * 4)))); // prettier-ignore
    }
  };
  folder(base + u32(base + 4), '');
  const inside = (key: string) => (out.get(key) as number[] | undefined)?.[0];
  if (inside('34665')) folder(base + inside('34665')!, 'e');
  if (inside('34853')) folder(base + inside('34853')!, 'g');
  const place = (key: string, side: string) => {
    const d = out.get(key);
    if (!Array.isArray(d) || d.length < 3) return NaN;
    return (d[0] + d[1] / 60 + d[2] / 3600) * (/[SW]/.test(String(out.get(side))) ? -1 : 1);
  };
  const [lat, lon] = [place('g2', 'g1'), place('g4', 'g3')];
  return [
    [tx('Lieu de la photo', 'Place of the photo'), Number.isNaN(lat) || Number.isNaN(lon) ? '' : `${lat.toFixed(5)}, ${lon.toFixed(5)}`],
    [tx('Prise le', 'Taken on'), String(out.get('e36867') || out.get('306') || '')],
    [tx('Appareil', 'Camera'), [out.get('271'), out.get('272')].filter(Boolean).join(' ')],
    [tx('Auteur', 'Author'), String(out.get('315') || '')],
    [tx('Logiciel', 'Software'), String(out.get('305') || '')],
  ].filter(([, value]) => value) as [string, string][];
}
