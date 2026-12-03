// Language of the texts the server writes for the user (errors, notes in saved messages,
// schedule labels). It follows Settings › Appearance › Language; French by default.
let lang = 'fr';

export function setServerLang(next) {
  lang = next === 'en' ? 'en' : 'fr';
}

export const getServerLang = () => lang;

/** tr('Annuler', 'Cancel') → the text in the current language. */
export function tr(frText, enText) {
  return lang === 'en' ? enText : frText;
}
