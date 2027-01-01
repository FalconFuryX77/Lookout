// Copied from public/countries.mjs by sync-shared.mjs. Edit the original, not this file.
// Country names: the "Country you live in" list on a profile, the countries a role can be done from, and who may
// work where without a visa. Shared by the server, the window and the extension (public/outcome.mjs reads it).
// Each country's name as Lookout writes it, the short forms people write, and its phone code. Free text is matched
// against it; anything else is left as written and never used by a rule.
export const COUNTRIES = [
  ['United States', ['us', 'u.s.', 'u.s', 'usa', 'u.s.a.', 'u.s.a', 'united states of america', 'america', 'the united states', 'the us', 'the u.s.'], ''], // +1 is shared with Canada
  ['Canada', ['ca'], ''],
  ['United Kingdom', ['uk', 'u.k.', 'u.k', 'great britain', 'britain', 'gb', 'england', 'scotland', 'wales', 'northern ireland', 'the uk', 'the u.k.'], '44'],
  ['India', ['in', 'bharat', 'republic of india'], '91'],
  ['Germany', ['de', 'deutschland'], '49'], ['France', ['fr'], '33'], ['Netherlands', ['nl', 'the netherlands', 'holland'], '31'],
  ['Ireland', ['ie', 'republic of ireland'], '353'], ['Spain', ['es', 'españa'], '34'], ['Portugal', ['pt'], '351'], ['Italy', ['it', 'italia'], '39'],
  ['Poland', ['pl', 'polska'], '48'], ['Sweden', ['se', 'sverige'], '46'], ['Switzerland', ['ch', 'schweiz', 'suisse'], '41'], ['Austria', ['at', 'österreich'], '43'],
  ['Belgium', ['be'], '32'], ['Denmark', ['dk', 'danmark'], '45'], ['Norway', ['no', 'norge'], '47'], ['Finland', ['fi', 'suomi'], '358'],
  ['Czech Republic', ['czechia', 'cz'], '420'], ['Romania', ['ro'], '40'], ['Greece', ['gr'], '30'], ['Hungary', ['hu'], '36'], ['Estonia', ['ee'], '372'],
  ['Lithuania', ['lt'], '370'], ['Latvia', ['lv'], '371'], ['Luxembourg', ['lu'], '352'], ['Slovakia', ['sk'], '421'], ['Slovenia', ['si'], '386'],
  ['Croatia', ['hr'], '385'], ['Bulgaria', ['bg'], '359'], ['Cyprus', ['cy'], '357'], ['Malta', ['mt'], '356'], ['Iceland', ['is'], '354'],
  ['Serbia', ['rs'], '381'], ['Ukraine', ['ua'], '380'], ['Georgia', ['ge'], '995'], ['Armenia', ['am'], '374'],
  ['Australia', ['au'], '61'], ['New Zealand', ['nz'], '64'], ['Singapore', ['sg'], '65'], ['Japan', ['jp'], '81'], ['South Korea', ['korea', 'republic of korea', 'kr'], '82'],
  ['China', ['cn', 'prc'], '86'], ['Hong Kong', ['hk'], '852'], ['Taiwan', ['tw'], '886'], ['Israel', ['il'], '972'],
  ['UAE', ['united arab emirates', 'u.a.e.', 'uae', 'emirates'], '971'], ['Saudi Arabia', ['ksa', 'sa'], '966'], ['Qatar', ['qa'], '974'],
  ['Pakistan', ['pk'], '92'], ['Bangladesh', ['bd'], '880'], ['Sri Lanka', ['lk'], '94'], ['Nepal', ['np'], '977'],
  ['Philippines', ['ph'], '63'], ['Malaysia', ['my'], '60'], ['Indonesia', ['id'], '62'], ['Vietnam', ['viet nam', 'vn'], '84'], ['Thailand', ['th'], '66'],
  ['Brazil', ['brasil', 'br'], '55'], ['Mexico', ['méxico', 'mx'], '52'], ['Argentina', ['ar'], '54'], ['Colombia', ['co'], '57'], ['Chile', ['cl'], '56'],
  ['Peru', ['pe'], '51'], ['Uruguay', ['uy'], '598'], ['Costa Rica', ['cr'], '506'],
  ['Nigeria', ['ng'], '234'], ['Kenya', ['ke'], '254'], ['South Africa', ['za'], '27'], ['Egypt', ['eg'], '20'], ['Turkey', ['türkiye', 'turkiye', 'tr'], '90'],
  ['Morocco', ['ma'], '212'], ['Kazakhstan', ['kz'], '7'], ['Albania', ['al'], '355'], ['Moldova', ['md'], '373'], ['North Macedonia', ['macedonia', 'mk'], '389'],
  ['Montenegro', ['me'], '382'], ['Bosnia and Herzegovina', ['bosnia', 'ba'], '387'], ['Belarus', ['by'], '375'], ['Azerbaijan', ['az'], '994'], ['Uzbekistan', ['uz'], '998'],
];
/** Every country name Lookout knows, in the order of the "Country you live in" list. */
export const COUNTRY_NAMES = COUNTRIES.map(c => c[0]).sort((a, b) => a.localeCompare(b));
const BY_WORD = new Map();
for (const [name, alts] of COUNTRIES) for (const w of [name, ...alts]) BY_WORD.set(w.toLowerCase(), name);
/** The country a profile's free text names, as Lookout writes it, or '' when it is not one Lookout knows. */
export function countryName(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,;]+$/, '');
  return s ? BY_WORD.get(s) || BY_WORD.get(s.replace(/\./g, '')) || '' : '';
}
// Countries whose people may work in each other's without a visa: the EU, the EEA and Switzerland; the UK and Ireland
// (the Common Travel Area); Australia and New Zealand.
export const FREE = [
  ['Germany', 'France', 'Netherlands', 'Ireland', 'Spain', 'Portugal', 'Italy', 'Poland', 'Sweden', 'Switzerland', 'Austria', 'Belgium', 'Denmark', 'Norway', 'Finland', 'Czech Republic', 'Romania', 'Greece', 'Hungary', 'Estonia',
    'Lithuania', 'Latvia', 'Luxembourg', 'Slovakia', 'Slovenia', 'Croatia', 'Bulgaria', 'Cyprus', 'Malta', 'Iceland'],
  ['United Kingdom', 'Ireland'], ['Australia', 'New Zealand'],
];
/** May someone who lives and may work in `home` work in `there` without a visa? Same country, or one of the groups above. */
export const mayWorkIn = (home, there) => !!home && !!there && (home === there || FREE.some(g => g.includes(home) && g.includes(there)));
/** "Every other country": all the countries that are not on the list of where the person may work. */
export const EVERY_OTHER = 'Every other country';
/** What a profile says for the questions application forms ask about work permission and sponsorship. `work`: where the
 * person may work (the country lived in, the ones added, their citizenships, and `opened`: what a citizenship opens, the
 * groups above). `sponsor`: where they would need a sponsor, as they said it (EVERY_OTHER included). A country can be on
 * both: they may work there now and would need a sponsor later. One on neither is not known, and is never guessed. */
export function workPlaces(p) {
  const names = v => [...new Set((Array.isArray(v) ? v : []).map(countryName).filter(Boolean))];
  const named = names(p?.needsSponsorIn), own = names(p?.citizenship);
  const said = [...new Set([countryName(p?.country), ...names(p?.mayWorkIn), ...own].filter(Boolean))];
  const opened = [...new Set(own.flatMap(c => FREE.filter(g => g.includes(c)).flat()))].filter(c => !said.includes(c) && !named.includes(c));
  return { work: [...said, ...opened], opened, sponsor: [...((p?.needsSponsorIn || []).includes(EVERY_OTHER) ? [EVERY_OTHER] : []), ...named] };
}
/** The country a phone number's international code names ("+91 98..." is India), or '' (no code, or +1, shared by two). */
export function countryFromPhone(phone) {
  const d = /^\s*(?:\+|00)\s*(\d[\d\s().-]{6,})/.exec(String(phone ?? ''))?.[1]?.replace(/\D/g, '') || '';
  if (!d) return '';
  for (const len of [3, 2, 1]) { const code = d.slice(0, len); const hit = COUNTRIES.find(c => c[2] === code); if (hit) return hit[0]; }
  return '';
}
// every name and short form, longest first, as one pattern for reading postings
export const COUNTRY_PATTERN = [...BY_WORD.keys()].filter(w => w.length > 2 || ['us', 'uk'].includes(w)).sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
export const countryOfWord = w => BY_WORD.get(String(w).toLowerCase()) || BY_WORD.get(String(w).toLowerCase().replace(/\./g, '')) || '';
// Regions a posting may name instead of countries, with the countries they hold. A region is never guessed into one
// country; it is used only to say whether a person's country is inside it.
const EU = ['Germany', 'France', 'Netherlands', 'Ireland', 'Spain', 'Portugal', 'Italy', 'Poland', 'Sweden', 'Austria', 'Belgium', 'Denmark', 'Finland', 'Czech Republic', 'Romania', 'Greece', 'Hungary', 'Estonia', 'Lithuania', 'Latvia', 'Luxembourg', 'Slovakia', 'Slovenia', 'Croatia', 'Bulgaria', 'Cyprus', 'Malta'];
const EUROPE = [...EU, 'Switzerland', 'Norway', 'Iceland', 'United Kingdom', 'Ukraine', 'Serbia', 'Turkey'];
const ME = ['UAE', 'Saudi Arabia', 'Qatar', 'Israel', 'Egypt', 'Turkey'];
const AFRICA = ['Nigeria', 'Kenya', 'South Africa', 'Egypt', 'Morocco'];
const ASIA = ['India', 'China', 'Japan', 'South Korea', 'Singapore', 'Hong Kong', 'Taiwan', 'Philippines', 'Malaysia', 'Indonesia', 'Vietnam', 'Thailand', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal'];
const LATAM = ['Mexico', 'Brazil', 'Argentina', 'Colombia', 'Chile', 'Peru', 'Uruguay', 'Costa Rica'];
export const REGIONS = {
  Europe: EUROPE, EU: [...EU, 'Norway', 'Iceland'], EMEA: [...new Set([...EUROPE, ...ME, ...AFRICA])], DACH: ['Germany', 'Austria', 'Switzerland'], Nordics: ['Sweden', 'Norway', 'Denmark', 'Finland', 'Iceland'], Benelux: ['Belgium', 'Netherlands', 'Luxembourg'],
  APAC: [...ASIA, 'Australia', 'New Zealand'], Asia: ASIA, 'Middle East': ME, Africa: AFRICA, LATAM, 'North America': ['United States', 'Canada', 'Mexico'], Americas: ['United States', 'Canada', ...LATAM],
};
/** "the United States", "India": a country's name as it reads inside a sentence. */
export const theCountry = c => (/^(?:United States|United Kingdom|Netherlands|Czech Republic|Philippines|UAE)$/.test(c) ? `the ${c}` : c);
