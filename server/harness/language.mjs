// A small model that worked in English says its last words in English, to someone who asked in French, whatever its
// instructions say of it. Seen on two of four things made by a 26B model; asked again at the end, it is one short reply.
const count = (text, re) => (text.match(re) || []).length;
const FRENCH = /(?<![\p{L}'’])(?:le|la|les|des|une|est|et|pour|dans|avec|sur|qui|que|par|vous|votre|du|au|ce|cette|sont)(?![\p{L}])|[ldnscj]['’]\p{L}/giu;
const ENGLISH = /(?<![\p{L}'’])(?:the|and|for|with|this|that|you|your|has|have|is|are|was|were|it|of|to|in|now|from)(?![\p{L}])/giu;

/** Code, names and quoted words are of no language. */
const prose = (text) => String(text || '').replace(/```[\s\S]*?(?:```|$)|`[^`]*`|["«“][^"»”]*["»”]|https?:\S+/g, ' ');

/** @returns {string} what to ask when a request in French got its last words in English, or in both, or '' */
export function inTheirLanguage(asked, said) {
  const [a, s] = [prose(asked).slice(0, 4000), prose(said)];
  const french = count(a, FRENCH) >= 3 && count(a, FRENCH) > 2 * count(a, ENGLISH);
  const english = count(s, ENGLISH) >= 4 && count(s, ENGLISH) > count(s, FRENCH);
  return french && english && !/\b(?:anglais|english)\b/i.test(a) ? 'The work is done: change nothing more. The user reads French: say your last message again, in French, without a tool.' : '';
}
