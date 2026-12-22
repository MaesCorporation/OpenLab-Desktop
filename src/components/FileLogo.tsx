// What kind of file it is, at a glance: a page of its own colour, a sign, and its extension written on it.
import React from 'react';
import { Archive, Braces, Code2, Database, FileQuestion, Film, Globe, Image, Music, Presentation, ScrollText, Table2, Type } from 'lucide-react';
import { extOf, familyOf, type FileFamily } from '../lib/sandbox';

const SIGN: Record<FileFamily, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  sheet: Table2,
  word: Type,
  pdf: ScrollText,
  slides: Presentation,
  image: Image,
  sound: Music,
  film: Film,
  archive: Archive,
  code: Code2,
  web: Globe,
  data: Braces,
  base: Database,
  text: ScrollText,
  other: FileQuestion,
};

/** `small`: for a line of text, without the extension. The type is always written beside it, for those who cannot see it. */
export const FileLogo: React.FC<{ name: string; small?: boolean }> = ({ name, small }) => {
  const family = familyOf(name);
  const Sign = SIGN[family];
  const ext = extOf(name).toUpperCase();
  const ink = { color: `var(--file-${family})` };
  if (small)
    return (
      <span className="grid place-items-center shrink-0 w-5 h-5 rounded-[5px] file-logo" style={ink} data-family={family} aria-hidden="true">
        <Sign className="w-3.5 h-3.5" strokeWidth={2.2} />
      </span>
    );
  return (
    <span className="relative shrink-0 w-9 h-11 flex flex-col file-logo rounded-md rounded-tr-[14px] overflow-hidden" style={ink} data-family={family} data-testid="file-logo" aria-hidden="true">
      <span className="flex-1 grid place-items-center">
        <Sign className="w-[18px] h-[18px]" strokeWidth={2} />
      </span>
      <span
        className="block text-center font-bold leading-[14px] tracking-wide text-[var(--bg-main)]"
        style={{ background: ink.color, fontSize: ext.length > 4 ? 7 : ext.length > 3 ? 8.5 : 9.5 }}
      >
        {ext.slice(0, 6) || '…'}
      </span>
    </span>
  );
};
