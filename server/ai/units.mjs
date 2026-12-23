// Small models mix up units: 15 mm of water on 20 m² became 3,000 litres. The exact conversions between the units of a
// question are given with it; nothing is said when there is nothing to convert.
import { tr } from '../i18n.mjs';

const of = (...words) => new RegExp(`(?<![\\p{L}])(?:${words.join('|')})(?![\\p{L}\\d²³])`, 'iu');
const UNITS = {
  m2: of('m²', 'm2', 'm[èe]tres? carr[ée]s?', 'square met(?:er|re)s?', 'sqm'),
  ha: of('ha', 'hectares?'),
  mm: of('mm', 'millim[èe]tres?', 'millimet(?:er|re)s?'),
  l: of('l', 'litres?', 'liters?'),
  m3: of('m³', 'm3', 'm[èe]tres? cubes?', 'cubic met(?:er|re)s?'),
  ms: of('m\\/s', 'm[èe]tres? par seconde', 'met(?:er|re)s? per second'),
  kmh: of('km\\/h', 'kilom[èe]tres? (?:par|\\/) ?heure', 'kilomet(?:er|re)s? per hour', 'kph'),
  mph: of('mph', 'miles? (?:per hour|par heure)'),
  mile: of('miles?'),
  km: of('km', 'kilom[èe]tres?', 'kilomet(?:er|re)s?'),
  bit: of('[kmgt]bits?(?:\\/s|ps)?', '[MG]bps', 'm[ée]gabits?', 'gigabits?'),
  byte: of('[kmgt]o', '[kmgt]b(?!ps)', 'm[ée]ga-?octets?', 'giga-?octets?', 'megabytes?', 'gigabytes?'),
  w: of('w', 'watts?', 'kw', 'kilowatts?'),
  kwh: of('kwh', 'wh', 'kilowatt-?heures?', 'kilowatt[- ]?hours?'),
  c: of('°\\s?c', 'celsius'),
  f: of('°\\s?f', 'fahrenheit'),
  inch: of('pouces?', 'inch(?:es)?'),
  cm: of('cm', 'centim[èe]tres?', 'centimet(?:er|re)s?'),
  lb: of('lbs?', 'pounds?'),
  kg: of('kg', 'kilo(?:gramme|gram)?s?'),
};
const FACTS = [
  [['m2', 'mm'], () => tr('une hauteur de 1 mm sur 1 m² fait 1 litre : litres = m² × mm', 'a depth of 1 mm over 1 m² is 1 litre: litres = m² × mm')],
  [['ha', 'mm'], () => tr('une hauteur de 1 mm sur 1 hectare fait 10 m³', 'a depth of 1 mm over 1 hectare is 10 m³')],
  [['ha', 'm2'], () => tr('1 hectare = 10 000 m²', '1 hectare = 10,000 m²')],
  [['m3', 'l'], () => tr('1 m³ = 1 000 litres', '1 m³ = 1,000 litres')],
  [['ms', 'kmh'], () => tr('1 m/s = 3,6 km/h', '1 m/s = 3.6 km/h')],
  [['mph', 'kmh'], () => tr('1 mph = 1,609344 km/h', '1 mph = 1.609344 km/h')],
  [['mile', 'km'], () => tr('1 mile = 1,609344 km', '1 mile = 1.609344 km')],
  [['bit', 'byte'], () => tr('1 octet = 8 bits : 100 Mbit/s = 12,5 Mo/s', '1 byte = 8 bits: 100 Mbit/s = 12.5 MB/s')],
  [['w', 'kwh'], () => tr('kWh = watts × heures ÷ 1 000', 'kWh = watts × hours ÷ 1,000')],
  [['c', 'f'], () => tr('°F = °C × 1,8 + 32', '°F = °C × 1.8 + 32')],
  [['inch', 'cm'], () => tr('1 pouce = 2,54 cm', '1 inch = 2.54 cm')],
  [['lb', 'kg'], () => tr('1 livre (lb) = 0,45359237 kg', '1 pound = 0.45359237 kg')],
];

/** @returns {string} one line for the model, or '' */
export function unitFacts(asked) {
  const text = String(asked || '').slice(0, 4000);
  if (!/\d/.test(text)) return '';
  const facts = FACTS.filter(([units]) => units.every((u) => UNITS[u].test(text))).map(([, say]) => say());
  return facts.length
    ? tr(`Conversions exactes, à utiliser telles quelles : ${facts.join(' ; ')}.`, `Exact conversions, to be used as they are: ${facts.join('; ')}.`)
    : '';
}
