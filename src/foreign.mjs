// What a posting in German, French, Spanish, Portuguese, Italian, Dutch, Polish, Swedish, Danish, Norwegian or Finnish
// states (R-4.1-25): the same facts src/taxonomy.mjs and src/posting.mjs read from an English one, in the same shape, by
// fixed rules per language. Called by those readers when the posting's language (public/languages.mjs) is one of these;
// what is not found here is still looked for in English, since such postings mix in English lines.
//
// Everything is matched on folded text (lower case, no accents), so each word is written once. The rule for every fact: a
// wrong reading is worse than "not stated". A line about the company, its age or its benefits never counts, a wish
// ("idealerweise", "un plus") is a wish, and words that could mean something else are left out.
import { fold, plain, foreignNice } from '../public/languages.mjs';
import { sectionsOf } from '../public/skills.mjs';

const clip = (s, n = 160) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
const re = (src, flags = '') => new RegExp(src, flags);
// a sentence ends at a stop, not at a short form ("mind. 3 Jahre", "min. 2 lata", "z. B. SAP")
const CUT = /(?<=[.!?;])(?<!(?:^|[\s(/])(?:mind|min|max|ca|bzw|inkl|evtl|ggf|z|b|d|h|approx|aprox|env|ex|nr|resp|sog|vgl|m\.in|np|tj|bl\.a|t\.ex|f\.eks|bijv|o\.a|o|a|incl|evt|p\.ej|p|j|abgeschl|od|u|dt|engl|std|jr|sr|st)\.)\s+(?=[\p{Lu}\d¿¡])|\s•\s/iu;
const EXP_HEAD = /experien|erfahrung|ervaring|esperienz|doswiadcz|erfaren|erfaring|kokemus/;
const lineMemo = new Map();
/** The posting's lines with their kind, each cut into sentences with its folded text: [{ kind, was, head, s: [{ t, f }], exp }]. */
function linesOf(text, company = '') {
  const key = `${company}\n${text}`; let r = lineMemo.get(key); if (r) return r;
  let exp = false; r = [];
  for (const x of sectionsOf(text, { company })) {
    if (x.head) { exp = EXP_HEAD.test(plain(x.line)); continue; }
    r.push({ kind: x.kind, was: x.was || '', exp: exp || !!x.of && EXP_HEAD.test(plain(x.of)), s: x.line.split(CUT).filter(Boolean).map(t => ({ t, f: plain(t) })) });
  }
  if (lineMemo.size > 12) lineMemo.delete(lineMemo.keys().next().value);
  lineMemo.set(key, r); return r;
}
const role = l => l.kind === 'role' || l.kind === 'required' || l.kind === 'optional';

// ---------------------------------------------------------------- is it only a wish?
// words that make what FOLLOWS them a wish ("idealerweise Erfahrung mit SAP"): never what stands before them
const WISH = { German: 'idealerweise|im idealfall|bestenfalls|bevorzugt|optional|gern(?:e)?', French: "idealement|de preference|preferablement|preferentiellement|dans l'ideal", Spanish: 'idealmente|preferible(?:mente)?|preferente(?:mente)?|de preferencia', Portuguese: 'preferencialmente|de preferencia|idealmente', Italian: 'preferibilmente|preferibile|idealmente', Dutch: 'bij voorkeur|idealiter|liefst', Polish: 'najlepiej|idealnie|preferowan\\w*', Swedish: 'garna', Danish: 'gerne|ideelt', Norwegian: 'gjerne|ideelt', Finnish: 'mielellaan' };
const WISH_RE = Object.fromEntries(Object.entries(WISH).map(([l, w]) => [l, re(`\\b(?:${w})\\b`, 'g')]));
const IS = /\b(?:ist|sind|ware|waren|est|sont|serait|sera|seraient|seront|es|son|seria|serian|e|sao|serao|is|zijn|ar|er|on|jest|beda|bedzie|sara|sono|constitue(?:nt)?|costituisce)\s+(?:[\w']+\s+){0,3}$/;
const NICE_COLON = /\b(?:mile widzian\w*|von vorteil|wunschenswert|de plus|un plus|souhaite\w*|deseable\w*|desejave\w*|gradit\w*|pre|meriterande|fordel)\s*:[^]*$/;
const NICE_NEXT = /^[,(]\s*(?:(?:e|est|es|is|ist|ar|er|sera|considerat\w|considerad[oa]|ritenut\w|mais|aber|ma|pero|maar|men|c'est)\s+)?(?:(?:un|um|ein|een|en|et|ett|als|de|von|som)\s+)?(?:(?:vrai|reel|gros|grand|gran|grosser|grote|grande|dicker?)\s+)?(?:plus|atout|appreciee?s?|souhaitee?s?|vorteil|wunschenswert|optional|vorteilhaft|deseables?|valorables?|valorad[oa]|diferencia(?:l|is)|desejave(?:l|is)|gradit[aoie]|preferenzial[ei]|pre|pluspunt|gewenst|mile widzian\w*|atut\w*|meriterande|fordel|pluss|eduksi|bonus|facultatif|optionnel)\b/;
const LIST_END = /\b(?:oder|und|bzw|et|ou|y|e|o|u|ed|en|of|i|lub|oraz|och|eller|og|ja|tai)\b/;
/** Is the fact at [at, end) of this folded sentence only wished for? */
function wished(f, lang, at, end) {
  const from = Math.max(f.lastIndexOf(',', at), f.lastIndexOf(';', at), f.lastIndexOf('(', at), f.lastIndexOf(')', at), f.lastIndexOf(': ', at)) + 1;
  if (foreignNice(f.slice(from, at), lang)) return true;
  // ("Mile widziane: Google Ads" after the fact is about what comes after it)
  const after = f.slice(end).replace(WISH_RE[lang], ' ').replace(NICE_COLON, ' '); const next = after.search(/[,;()]/); const to = next < 0 ? after.length : next;
  if (foreignNice(after.slice(0, to), lang)) return true;
  if (next >= 0 && NICE_NEXT.test(after.slice(next)) && foreignNice(after.slice(next, next + 40), lang)) return true; // "3 ans (atout)", ", considerata un plus"
  // "Kenntnisse in SAP, Oracle oder Navision sind von Vorteil": the list before the verb is the wish
  const rest = after.slice(to).split(/[;()]/)[0];
  for (const m of rest.matchAll(/\b(?:von vorteil|wunschenswert|ein plus|un (?:vrai |reel |gros |petit )?(?:plus|atout)|appreciee?s?|souhaitee?s?|deseables?|valorables?|(?:um )?diferencia(?:l|is)|desejave(?:l|is)|gradit[aoie]|een pre|een plus(?:punt)?|mile widzian\w*|atutem|meriterande|en fordel|et pluss?|eduksi)\b/g)) if (IS.test(rest.slice(0, m.index)) && LIST_END.test(rest.slice(0, m.index))) return true;
  return false;
}

// ---------------------------------------------------------------- years of experience (R-4.1-09)
const NUMBERS = {
  German: 'ein(?:em|er|e|es|en)?=1 zwei=2 drei=3 vier=4 funf=5 sechs=6 sieben=7 acht=8 neun=9 zehn=10', French: 'une?=1 deux=2 trois=3 quatre=4 cinq=5 six=6 sept=7 huit=8 neuf=9 dix=10',
  Spanish: 'uno?=1 dos=2 tres=3 cuatro=4 cinco=5 seis=6 siete=7 ocho=8 nueve=9 diez=10', Portuguese: 'um=1 dois=2 tres=3 quatro=4 cinco=5 seis=6 sete=7 oito=8 nove=9 dez=10',
  Italian: 'uno?=1 due=2 tre=3 quattro=4 cinque=5 sei=6 sette=7 otto=8 nove=9 dieci=10', Dutch: 'een=1 twee=2 drie=3 vier=4 vijf=5 zes=6 zeven=7 acht=8 negen=9 tien=10',
  Polish: 'jeden=1 dwa=2 trzy=3 cztery=4 piec=5 szesc=6 siedem=7 osiem=8 dziesiec=10', Swedish: 'ett=1 tva=2 tre=3 fyra=4 fem=5 sex=6 sju=7 atta=8 nio=9 tio=10',
  Danish: 'et=1 to=2 tre=3 fire=4 fem=5 seks=6 syv=7 otte=8 ni=9 ti=10', Norwegian: 'ett=1 to=2 tre=3 fire=4 fem=5 seks=6 sju=7 syv=7 atte=8 ni=9 ti=10',
  Finnish: 'yhden=1 yksi=1 kahden=2 kaksi=2 kolmen=3 kolme=3 neljan=4 nelja=4 viiden=5 viisi=5 kuuden=6 kuusi=6',
};
const YEAR = { German: '(?:berufs)?jahre?n?', French: 'ans?|annees?', Spanish: 'anos?', Portuguese: 'anos?', Italian: 'ann[io]', Dutch: 'jaar|jaren', Polish: 'lat|lata|roku|rok|letni\\w*', Swedish: 'ars?', Danish: 'ars?', Norwegian: 'ars?', Finnish: 'vuotta|vuoden|vuosien|vuosi|v\\.?' };
const EXPERIENCE = { German: 'erfahrung|praxis|berufsjahr|gearbeitet|\\btatig', French: 'experience|exerce|\\bpratique\\b|\\bxp\\b', Spanish: 'experiencia|trabajando|desempenando', Portuguese: 'experiencia|atuacao|atuando|vivencia', Italian: 'esperienz|anzianita', Dutch: 'ervaring|gewerkt|werkzaam', Polish: 'doswiadczen|stazu pracy|praktyk', Swedish: 'erfarenhet|arbetat|jobbat', Danish: 'erfaring|arbejdet', Norwegian: 'erfaring|jobbet|arbeidet', Finnish: 'kokemu' };
// right after the figure: it counts something else (age, study, a contract, the company's history)
const NOT_AFTER = { German: 'alt\\b|jung\\b|ausbildung|studium|befrist|garantie|laufzeit|vertrag|betriebszug|in folge|unternehmensg|tradition|firmeng|\\)?\\s*befrist', French: "d'age|d'etude|de (?:formation|garantie|cdi|cdd|contrat|these)|apres|avant|renouvelable|revolus|consecutif|d'existence|d'histoire", Spanish: 'de (?:edad|estudio|carrera|garantia|historia|vida|contrato|antiguedad del)|cumplido|consecutivo|en el mercado', Portuguese: 'de (?:idade|mercado|historia|existencia|estrada|garantia|contrato|fundacao)|completo|no mercado|consecutivo', Italian: 'di (?:eta|storia|studio|contratto|attivita|garanzia)|compiuti|consecutiv', Dutch: 'oud\\b|studie|opleiding|contract|garantie|bestaan|geleden|jong\\b|of ouder', Polish: 'na rynku|temu|umow|gwarancj|tradycj|histori|studiow', Swedish: 'gamm?al|sedan|garanti|av historia|gymnasi|studier', Danish: 'gammel|siden|garanti', Norwegian: 'gammel|siden|garanti', Finnish: 'ika|sitten|takuu' };
// right before a single figure: a stretch of time that is not the person's own ("seit 20 Jahren", "au cours des 3 ans")
const NOT_BEFORE = { German: 'befristet (?:auf|fur)|(?:zunachst )?(?:auf|fur)|seit (?:uber|mehr als|rund|fast|knapp|ca\\.)?|alter von|in den(?: letzten| nachsten| vergangenen| kommenden| ersten)?|alle|nach|vor|innerhalb von|unter|dauer(?: von)?|laufzeit(?: von)?', French: "motivee?s? par une experience de|depuis(?: plus de| pres de)?|il y a|dans les|au cours des|ces|age de|contrat de|duree de|pendant|formation de|moins de 2[0-9]|tous les|sur|en", Spanish: 'desde hace(?: mas de)?|hace(?: mas de)?|(?:mayor(?:es)?|menor(?:es)?) de|edad|en los|durante|cada|contrato de|ultimos', Portuguese: 'ha(?: mais de)?|(?:maior(?:es)?|acima) de|idade|nos ultimos|durante|a cada', Italian: 'da (?:oltre|piu di)|eta|negli ultimi|ogni', Dutch: 'al(?: meer dan| ruim| bijna)?|sinds|voor|na|binnen|elk|leeftijd(?: van)?|contract (?:van|voor)|(?:afgelopen|komende|laatste)', Polish: 'od ponad|ukonczone|w wieku|przez|za|w ciagu', Swedish: 'fyllt|i(?: over| mer an)|sedan|alder|varje|senaste|under', Danish: 'fyldt|i(?: over| mere end)|siden|hvert|seneste', Norwegian: 'fylt|i(?: over| mer enn)|siden|hvert|siste', Finnish: 'yli' };
const UP_TO = { German: 'bis zu|maximal|max\\.?|hochstens|weniger als', French: "jusqu'a|maximum|max\\.?|moins de|au plus|inferieure a", Spanish: 'hasta|maximo(?: de)?|menos de|no mas de', Portuguese: 'ate|(?:no )?maximo(?: de)?|menos de', Italian: 'fino a|(?:al )?massimo|meno di', Dutch: 'maximaal|tot|hooguit|minder dan', Polish: 'do|maksymalnie|max\\.?', Swedish: 'upp till|max\\.?|hogst', Danish: 'op til|max\\.?|maks\\.?', Norwegian: 'opptil|inntil|maks\\.?', Finnish: 'enintaan|korkeintaan|max\\.?' };
const TO = '-|/|bis(?: zu)?|und|oder|a|et|ou|y|o|e|ate|ed?|en|of|tot|do|lub|och|eller|till|til|og|ja|tai|to|i';
// "we" lines are the company's; a line that speaks to the person, or asks for something, is about the person
const WE = { German: '\\b(?:wir|uns|unser\\w*)\\b', French: '\\b(?:nous|notre|nos)\\b', Spanish: '\\b(?:somos|nuestr\\w+|contamos|tenemos)\\b', Portuguese: '\\b(?:somos|noss\\w+|temos|contamos)\\b', Italian: '\\b(?:siamo|nostr\\w+|abbiamo)\\b', Dutch: '\\b(?:wij|we|ons|onze)\\b', Polish: '\\b(?:jestesmy|nasz\\w*|mamy)\\b', Swedish: '\\b(?:vi|var|vara)\\b', Danish: '\\b(?:vi|vores)\\b', Norwegian: '\\b(?:vi|var|vare)\\b', Finnish: '\\b(?:me|meilla|olemme)\\b' };
const ASKS = {
  German: 'mindestens|mind\\.|minimum|min\\.|erforderlich|vorausgesetzt|voraussetz|verfug|bringst|bringen sie|mitbring|\\bhast\\b|\\bhaben sie|suchen|notwendig|erwarten|\\bdu\\b|\\bdeine?r?\\b|\\bsie\\b|bewerber|kandidat|sammel',
  French: "minimum|au moins|requis|exige|justifi|dispos(?:ez|es)|possed(?:ez|es)|\\bavez\\b|\\btu as\\b|necessaire|recherch|\\bdote|\\bvous\\b|\\btu\\b|\\bvotre\\b|\\bton\\b|candidat|profil|premiere",
  Spanish: 'minim|al menos|requer|requisit|necesari|indispensable|imprescindible|excluyente|buscamos|contar con|\\btienes\\b|\\btener\\b|aport|candidat|\\btu\\b|acredit|demostr|mas de',
  Portuguese: 'minim|pelo menos|requer|requisit|necessari|obrigatori|buscamos|procuramos|possuir|\\bter\\b|voce|candidat|comprovad|a partir|mais de',
  Italian: 'minim|almeno|richiest|requisit|necessari|cerchiamo|possied|\\bhai\\b|\\baver|candidat|maturat|pregress|consolidat|di almeno', Dutch: 'minimaal|minstens|ten minste|minimum|vereist|je hebt|heb je|jij hebt|beschik|\\bjij\\b|\\bje\\b|zoeken|kandidaat|aantoonbar',
  Polish: 'minimum|min\\.|co najmniej|wymag|oczekuj|posiada|\\bmasz\\b|szuka|kandydat|twoj', Swedish: 'minst|krav|kravs|\\bdu\\b|\\bdin|soker', Danish: 'minimum|mindst|krav|\\bdu\\b|\\bdin|soger', Norwegian: 'minimum|minst|krav|kreves|\\bdu\\b|\\bdin|soker', Finnish: 'vahintaan|edellyt|vaadi|sinulla|\\bolet\\b|odotamme|etsimme',
};
const NONE = {
  German: '(?:keine|kein\\w*) (?:(?:spezielle\\w*|besondere\\w*|fachliche\\w*|berufliche\\w*|einschlagige\\w*|vorherige\\w*|praktische\\w*|spezifische\\w*) )?(?:(?:vor|berufs)?erfahrung(?:en)?|vorkenntnisse)\\w* (?:\\w+ ){0,2}(?:erforderlich|notwendig|notig|vorausgesetzt|benotigt)|(?:vorkenntnisse|(?:berufs|vor)?erfahrung(?:en)?) (?:ist |sind |werden )?(?:hierfur |dafur )?(?:nicht|kein muss|keine voraussetzung)(?! (?:nur|zwingend im))|(?:auch|gerne|ganz) ohne (?:\\w+ )?(?:vor|berufs)?(?:erfahrung|kenntnisse)|berufs(?:einsteiger|anfanger)\\S* (?:\\w+ ){0,4}(?:willkommen|geeignet)|(?:auch |gerne |sowohl )(?:\\w+ ){0,3}berufs(?:einsteiger|anfanger)|absolvent\\S* (?:\\w+ ){0,3}willkommen',
  French: "aucune experience (?:[\\w'-]+ ){0,5}(?:n'est |requise|necessaire|exigee|prealable)|sans experience|experience (?:[\\w'-]+ ){0,5}(?:n'est pas|non) (?:\\w+ )?(?:requise|necessaire|exigee|obligatoire|indispensable)|debutant\\S* (?:\\w+ )?(?:accepte|bienvenu)|ouvert\\S* aux (?:profils )?(?:debutant|jeunes diplome)|jeunes? diplome\\S* (?:\\w+ )?(?:accepte|bienvenu)|fraichement diplome",
  Spanish: '(?:no (?:se )?(?:requiere|necesita|exige|es necesari[ao]|hace falta)(?: \\w+){0,3} experiencia|sin experiencia|experiencia (?:\\w+ )?no (?:es )?(?:requerida|necesaria|indispensable|excluyente)|recien (?:egresad|graduad|titulad)\\w+)', Portuguese: '(?:nao (?:e |sao )?(?:necessari|exig|precisa|obrigatori)\\w*(?: \\w+){0,3} experiencia|sem experiencia|experiencia (?:previa )?nao (?:e )?(?:necessaria|obrigatoria|exigida)|recem[- ]formad\\w+|(?:esta|estao|estar) (?:no|em) inicio d[ae] (?:sua )?carreira)',
  Italian: '(?:anche (?:alla )?prima esperienza|non (?:e |sono )?(?:richiest\\w+|necessari\\w+)(?: \\w+){0,3} esperienz\\w+|(?:anche )?senza esperienza|esperienza non (?:richiesta|necessaria)|neolaureat\\w*)', Dutch: 'hoeft (?:\\w+ )?geen (?:\\w+ )?(?:werk)?ervaring(?! met)|(?:geen|zonder) (?:\\w+ )?(?:werk)?ervaring (?:\\w+ )?(?:nodig|vereist|noodzakelijk)|ervaring is (?:geen|niet) (?:must|vereist\\w*|noodzak\\w+|nodig)|(?:ook )?zonder (?:werk)?ervaring|starters? (?:\\w+ ){0,3}welkom',
  Polish: 'nie wymaga(?:my|na|ne)?(?: \\w+){0,2} doswiadczeni\\w+|(?:rowniez |takze )?bez doswiadczenia|doswiadczenie nie jest (?:wymagane|konieczne)', Swedish: '(?:ingen|inga) (?:\\w+ )?erfarenhet\\w* (?:\\w+ )?(?:kravs|behovs)|erfarenhet (?:kravs inte|ar inget krav)|behover (?:du )?inte ha (?:\\w+ )?erfarenhet(?! (?:av att|med))|i borjan av (?:din|sin) karriar|nyexaminerad', Danish: '(?:ingen|uden) (?:\\w+ )?erfaring (?:\\w+ )?(?:kraeves|nodvendig)|erfaring er ikke (?:et krav|nodvendig)|nyuddannet', Norwegian: '(?:ingen|uten) (?:\\w+ )?erfaring (?:\\w+ )?(?:kreves|nodvendig)|erfaring er ikke (?:et krav|nodvendig)|trenger ikke (?:a )?ha (?:\\w+ )?erfaring(?! med)|nyutdannet', Finnish: '(?:emme|ei) (?:valttamatta )?(?:edellyt\\w+|vaadi\\w*) (?:\\w+ ){0,2}kokemusta|(?:aiempaa |aikaisempaa )?kokemusta (?:\\w+ )?ei (?:vaadita|edellyteta|tarvita)|vastavalmistunu',
};
const pack = l => {
  const words = NUMBERS[l].split(' ').map(x => x.split('=')); const val = w => words.find(([src]) => re(`^(?:${src})$`).test(w))[1];
  const y = `(?:${YEAR[l]})(?![a-z])`;
  return {
    num: re(`\\b(${words.map(w => w[0]).join('|')})\\b(?=\\s*(?:\\([^)]{1,4}\\)\\s*)?(?:(?:${TO}|\\+)\\s*(?:\\d{1,2}|${words.map(w => w[0]).join('|')})\\s*)?(?:volle[ns]? |ganze |jaar)?${y})`, 'g'), val,
    range: re(`(?<![\\d.,]|\\bbac ?\\+ ?)(\\d{1,2})\\s*\\+?\\s*(?:${y}\\s*)?(?:${TO})\\s*(?:los |les |i |de |plus de |mas de |mais de |piu di |meer dan |mehr als |uber )?(\\d{1,2})\\s*\\+?\\s*${y}`, 'g'),
    one: re(`(?<![\\d.,/])(\\d{1,2})\\s*(?:\\([^)]{1,4}\\)\\s*)?(?:\\+|plus|oder mehr|ou plus|o mas|ou mais|of meer|lub wiecej)?\\s*${y}`, 'g'),
    exp: re(EXPERIENCE[l]), after: re(`^['’]?\\s*(?:${NOT_AFTER[l]})`), before: re(`(?:^|[\\s(])(?:${NOT_BEFORE[l]})\\s*$`), upTo: re(`(?:^|[\\s(])(?:${UP_TO[l]})\\s*$`), upToAfter: re(`^\\s*(?:maximum|maxi\\b|max\\b|maximo|maximal\\b|maximaal|massimo)`),
    we: re(WE[l]), asks: re(ASKS[l]), none: re(NONE[l]),
  };
};
const PACK = Object.fromEntries(Object.keys(YEAR).map(l => [l, pack(l)]));
// "Erfahrung im Lager ist von Vorteil, aber keine Voraussetzung": the job's own experience, not a tool's ("Erfahrung mit SAP …")
const NOT_NEEDED = /(?:(?:berufs)?erfahrung(?:en)?(?! (?:mit|in der (?:nutzung|anwendung)))|\bexperience(?! (?:avec|sur|d'utilisation|des outils))|\bexperiencia(?! (?:con|com|usando))|\besperienza(?! con)|\b(?:werk)?ervaring(?! met)|\bdoswiadczenie(?! (?:z|w pracy z)\b)|\berfarenhet(?! (?:av|med))|\berfaring(?! med))[^.;]{0,90}?\b(?:(?:aber|jedoch|allerdings) (?:kein\w* (?:muss|voraussetzung|bedingung)|nicht (?:zwingend |unbedingt )?(?:notwendig|erforderlich|notig|voraussetzung))|mais (?:n'est |ce n'est )?(?:non|pas) (?:obligatoire|indispensable|necessaire|requise?|exigee?)|pero no (?:es |son )?(?:indispensable|imprescindible|excluyente|necesari[ao]|obligatori[ao])|mas nao (?:e )?(?:obrigatori[ao]|necessari[ao]|eliminatori[ao]|indispensavel)|ma non (?:e )?(?:essenziale|necessaria|indispensabile|obbligatoria|fondamentale)|maar (?:geen|niet) (?:must|vereiste?|voorwaarde|noodzak\w+|nodig)|ale nie(?: jest)? (?:niezbedne|konieczne|wymagane)|men (?:inget|ingen|inte ett|ikke et|intet) (?:krav|maste|must))/;
// one more field or sector on top of the job's own experience: says nothing about the years asked
const FACET = /zusatzliche\w* erfahrung|erfahrung(?:en)? in (?:der|einer|dieser) (?:\w+ )?\w*(?:branche|industrie)\b|weitere erfahrung|experience dans (?:l'univers|le (?:secteur|domaine) d)|esperienza nel settore|experiencia (?:en el sector|no setor)/;
const MONTHS_BEFORE = /\d+\s*(?:meses|mois|monaten?|maanden|mesi|manader|maneder|miesiecy)\s*(?:a|-|bis|tot|et|y|e|ou|o|till|do)\s*$/;
function yearsIn(f, P, exp, lang) {
  if (!/\d/.test(f = f.replace(P.num, w => P.val(w)))) { if (lang !== 'Polish') return []; }
  // "3-jährige Berufserfahrung", "2-jarige ervaring", "2-letnie doświadczenie", "minimum rok doświadczenia"
  if (lang === 'German') f = f.replace(/\b(zwei|drei|vier|funf)jahrige/g, (_, w) => `${{ zwei: 2, drei: 3, vier: 4, funf: 5 }[w]} jahre`).replace(/(\d)\s?-?\s?(?:jahrige[nrsm]?)\b/g, '$1 jahre');
  if (lang === 'Dutch') f = f.replace(/(\d)\s?-?\s?jarige?\b/g, '$1 jaar');
  if (lang === 'Swedish') f = f.replace(/(\d)\s?-?\s?arig\b/g, '$1 ar');
  if (lang === 'Polish') f = f.replace(/\b(min\w*\.?|co najmniej)\s+(?:rok(?:u)?|roczne\w*)\b/g, '$1 1 rok').replace(/\bdwuletni\w*/g, '2 lata').replace(/\btrzyletni\w*/g, '3 lata').replace(/(\d)\s?-?\s?letni\w*/g, '$1 lata');
  if (!exp && !P.exp.test(f)) return [];
  const out = [];
  const add = (m, min, max) => {
    const end = m.index + m[0].length, pre = f.slice(Math.max(0, m.index - 30), m.index), post = f.slice(end, end + 30);
    if (min > 20 || (max && max > 25) || out.some(o => m.index < o.end && end > o.at) || P.after.test(post) || MONTHS_BEFORE.test(pre)) return;
    if (max === undefined && P.before.test(pre)) return;
    // the experience word belongs to this figure: within reach on either side
    if (!exp && !P.exp.test(f.slice(Math.max(0, m.index - 90), end + 90))) return;
    out.push({ min, max: max ?? null, maxOnly: max === undefined && (P.upTo.test(pre) || P.upToAfter.test(post)), at: m.index, end });
  };
  for (const m of f.matchAll(P.range)) if (+m[1] <= +m[2]) add(m, +m[1], +m[2]);
  for (const m of f.matchAll(P.one)) add(m, +m[1]);
  return out.sort((a, b) => a.at - b.at).map(o => ({ ...o, f }));
}
/** The years of experience asked, in the shape yearsOf (src/taxonomy.mjs) gives, or null. */
export function foreignYears(lang, title, text) {
  const P = PACK[lang]; if (!P) return null;
  const G = { required: [], role: [], optional: [] };
  for (const l of linesOf(text)) {
    if (!role(l)) continue; const where = l.was || l.kind;
    for (const s of l.s) for (const y of yearsIn(s.f, P, l.exp && s.f.length < 90, lang)) {
      const mine = P.asks.test(s.f);
      if (where !== 'required' && !mine && (P.we.test(s.f) || y.min >= 10)) continue; // "Wir haben 20 Jahre Erfahrung"
      if (where !== 'required' && P.we.test(s.f) && y.min >= 10) continue;
      G[where].push({ ...y, t: s.t, mine, pref: where === 'optional' || wished(y.f, lang, y.at, y.end) });
    }
  }
  for (const y of yearsIn(plain(title), P, false, lang)) G.required.unshift({ ...y, t: title, mine: true, pref: false });
  for (const [where, found] of Object.entries(G)) {
    if (!found.length) continue;
    const mins = found.filter(x => !x.maxOnly).sort((a, b) => a.pref - b.pref);
    if (!mins.length) { const x = found[0]; return { min: null, max: x.min, sure: where === 'required' ? 'stated' : 'unsure', quote: clip(x.t) }; }
    const first = mins[0]; const max = first.max ?? found.find(x => x.maxOnly && x.t === first.t)?.min ?? null;
    let sure = first.pref ? 'preferred' : where === 'role' && !first.mine ? 'unsure' : 'stated';
    // two different figures in the requirement lines: unsure which one is meant, as in English
    if (sure === 'stated' && where === 'required' && new Set(mins.filter(x => !x.pref).map(x => x.min)).size > 1 && mins.filter(x => !x.pref).every((x, i) => i === 0 || x.t !== first.t)) sure = 'unsure';
    return { min: first.min, max: max !== null && max < first.min ? null : max, sure, quote: clip(first.t) };
  }
  for (const l of linesOf(text)) if (role(l)) for (const s of l.s) if (!FACET.test(s.f) && (P.none.test(s.f) || NOT_NEEDED.test(s.f))) return { min: 0, max: null, sure: 'stated', quote: clip(s.t) };
  return null;
}

// ---------------------------------------------------------------- degree asked (R-4.1-13)
const PHD = "\\bph\\.?\\s?d\\b|doctorat\\b|\\bdoctorant|doktorat|doktortitel|doktorgrad|abgeschlossene promotion|promotion (?:in|im) |\\bpromoviert|dottorato|doutorado|doctorado|gepromoveerd|doktorsexamen|tohtori";
// per language: a master's (3), a bachelor's or a university degree with no level named (2), and training below that, which
// when it is an equal choice ("Ausbildung oder Studium", "Bac+2 à Bac+5") means that no degree is asked
const DEGREE = {
  German: ['\\bmaster(?!ing)\\w*|\\bdiplom(?:studi\\w+|abschluss)?\\b|magister', 'bachelor\\w*|\\b(?:hochschul|fachhochschul|universitats)(?:studi\\w*|abschluss|ausbildung|absolvent\\w*)|studienabschluss|akademische\\w* (?:abschluss|ausbildung|hintergrund|grad)|(?:abgeschlossen\\w*|erfolgreich\\w*|absolvier\\w*|technisch\\w*|naturwissenschaftlich\\w*|wirtschafts\\w*|kaufmannisch\\w*|einschlagig\\w*|relevant\\w*) (?:[\\w-]+,? (?:und |oder )?){0,5}(?:studium|studiengang)|\\b(?:studium|studiengang) (?:der|des|im|in|mit|oder|bzw|\\(|einer|an|aus)|\\bdu studierst\\b|\\bstudent\\S* (?:der|im|in|einer|mit|\\()|\\bstudierende\\S* (?:der|im|in|einer|mit)|immatrikuliert|studium eingeschrieben|eingeschriebene\\w* student', '\\bausbildung|\\blehre\\b|berufsausbildung|\\btechniker|\\bmeister|fachwirt|fachinformatiker|kaufmann|kauffrau'],
  French: ["bac\\s?\\+\\s?[5-8]|bac\\s?\\+?\\s?5|\\bmaster(?:e)?s?\\b|\\bm[12]\\b|ecoles? d'ingenieur\\S*|diplome d'ingenieur|(?:formation|cursus|cycle|etudes|niveau|diplome|titre) (?:d'|en )?(?:ecole )?(?:d')?ingenieur|ecoles? de commerce|grandes? ecoles?|ingenieur\\S* (?:de formation|diplome)", "bac\\s?\\+\\s?[34]|\\blicence(?! (?:logiciel|iv|de (?:logiciel|marque|taxi)))\\b|\\bbachelor\\b|(?:formation|etudes|diplome|cursus|enseignement) (?:\\w+ )?(?:superieure?s?|universitaires?)|diplome universitaire|baccalaureat (?:en|universitaire)", "bac\\s?\\+\\s?[12](?!\\d)|\\bbts\\b|\\bdut\\b|\\bcap\\b|\\bbep\\b|bac pro|\\bdeug\\b|\\bbac(?:calaureat)?\\b(?! ?\\+| (?:en|universitaire))|\\bdiplome d'etat\\b|\\btitre professionnel|\\bdec\\b|\\bdep\\b"],
  Spanish: ['\\bmaster\\b|\\bmaestria|\\bpos(?:t)?grado', "\\bgrado (?:en|universitari|de ingenier)|licenciatura|\\blicenciad|\\bbachelor|diplomatura|(?:titul|formacion|carrera|estudio|educacion|nivel|grado|profesional)\\w* (?:\\w+ ){0,2}universitari|carreras? (?:de|en|afin(?:es)?|universitaria)\\b|carreras profesionales (?:en|de)\\b|carrera profesional (?:en|de) (?!el |la |un|nuestr|tus? |sus? |mis? )|(?:^|estudi\\w+ (?:de|en) |egresad\\w+ (?:de|en) |formacion en |titulad\\w+ (?:de|en) |profesional en )(?:la )?ingenieria\\b|\\bbachiller (?:en|o|universitari|de las carreras)|\\bing\\. |\\bun grado\\b|\\bingenier[oa] (?:en|de|informatic|industrial|civil|mecanic|electr|quimic|comercial|agronom|titulad)|(?<!recien )\\begresad|egresad\\w+ (?:de |en )?(?:las? )?carreras? |(?<!(?:crecimiento|desarrollo|carrera|experiencia|formacion|trayectoria|practica) )profesional(?:es)? (?:en|titulad|universitari|de las carreras)|\\btitulad[oa]s? (?:en|universitari|superior)|estudiantes? (?:universitari|de (?!secundari|bachiller))|universitari[oa]s?\\b", '\\bgrado (?:medio|superior)|ciclo formativo|\\bfp\\b|formacion profesional|\\btecnic[oa]s? (?:superior|medio|en |universitario)|\\btecnolog[oa]\\b|bachillerato|secundari|preparatoria|carrera tecnica|\\btsu\\b'],
  Portuguese: ['mestrado|\\bmestre\\b|\\bmba\\b|\\bpos-?\\s?graduacao', '(?:ensino|curso|formacao|nivel|educacao|graduacao) (?:\\w+ )?superior(?! a \\d)|formacao (?:academica |concluida )(?:em|na|nas|no|nos)\\b|\\bsuperior (?:completo|em|cursando|incompleto)|(?<!pos)(?<!pos[- ])\\bgraduacao|(?<!pos-)\\bgraduad|\\bbacharel|licenciatura|\\bformad[oa]s? em|formacao (?:academica )?(?:completa )?em|curso universitario|cursando (?!ensino medio|tecnico)', 'ensino (?:medio|fundamental)|(?:curso|nivel|ensino|formacao) tecnic|\\btecnico (?:completo|em)|nivel medio|12\\.?o ano|curso profissional'],
  Italian: ['laurea in medicina|titolo di specializzazione|laurea (?:magistrale|specialistica|di secondo livello)|\\bmagistrale\\b|\\bmaster\\b', 'laurea(?! (?:magistrale|specialistica|di secondo))|\\blaureat[oaie]|laureand|(?:titolo|formazione|percorso|studi|corso) (?:di studi[o]? )?(?:universitari|accademic)', '\\bdiploma(?! di laurea)|\\bperito\\b|maturita|\\bits\\b|qualifica professionale'],
  Dutch: ['\\b(?:wo[- ]?)?master(?:diploma|opleiding|graad|titel|studie)?\\b', '\\bhbo\\b|\\bhbo[-+/]|\\bbachelor\\w*|hogeschool|(?<!master[a-z]* [(]?)\\bwo\\b(?![- ]?master)|\\bwo-(?!master)|universitair\\w*|academisch\\w*', '\\bmbo\\b|\\bmbo[-+/ ]|\\bvmbo|\\bhavo\\b|\\bvwo\\b'],
  Polish: ['magister\\w*|\\bmgr\\b', 'wyksztalceni\\w+ (?:[\\w,/]+ ){0,4}wyzsz\\w+|wyzsz\\w+ wyksztalceni\\w+|wyksztalceni\\w+ (?:w kierunku|kierunkow\\w+|techniczn\\w+|ekonomiczn\\w+|informatyczn\\w+)|studia (?:wyzsze|i stopnia|licencjackie|inzynierskie)|licencja\\w+|absolwent\\w* (?:\\w+ )?(?:studiow|uczelni|kierunk)|student\\w*(?:/\\w+)? (?:[\\w,]+ ){0,5}(?:kierunk\\w*|studiow|roku|uczelni)', 'wyksztalceni\\w+ (?:[\\w,]+ ){0,3}(?:sredni\\w+|zawodow\\w+)|technikum'],
  Swedish: ['civilingenjor|\\bmaster\\w*|magister', 'hogskole\\w*|kandidatexamen|\\bkandidat\\b|universitets\\w*|akademisk (?:examen|utbildning)|\\bhogskola|\\buniversitet', 'gymnasi\\w*|yrkeshogskol\\w*|\\byh\\b|eftergymnasial'],
  Danish: ['kandidat(?:grad|uddannelse|studerende)\\b|\\bcand\\.|civilingenior|\\bmaster', 'bachelor|diplomingenior|videregaende uddannelse|uddannelse som (?:\\w+ )?ingenior|uddannet (?:\\w+ )?ingenior|akademisk (?:baggrund|uddannelse)|universitet', 'faglaert|erhvervsuddannelse|\\beud\\b|kontoruddann'],
  Norwegian: ['\\bmaster\\w*|sivilingenior|hovedfag', 'bachelor\\w*|hoyere (?:utdanning|teknisk)|hoyskole\\w*|\\bhogskole\\w*|universitet\\w*|ingeniorutdann|laererutdann', 'fagbrev|videregaende|fagskole|fagutdann'],
  Finnish: ['diplomi-?insinoori|\\bmaisteri|ylempi (?:korkeakoulu|amk)', '(?:ammatti)?korkeakoulu\\w*|\\bamk\\b|\\binsinoori(?:n|na|tutkinto\\w*)?\\b|tradenomi|kandidaatti|yliopisto\\w*', 'ammattikoulu|toisen asteen|ammatillinen'],
};
const DEG = Object.fromEntries(Object.entries(DEGREE).map(([l, [m, b, v]]) => [l, { list: [[4, re(PHD, 'g')], [3, re(m, 'g')], [2, re(b, 'g')]], less: re(v) }]));
// "oder vergleichbare Qualifikation", "ou expérience équivalente", "o experiencia equivalente", "of vergelijkbaar"
// ("oder einem vergleichbaren Studiengang" is another subject, not another way in)
const SAME_FIELD = /\b(?:vergleichbar|ahnlich|verwandt|equivalent|similar|vergelijkbar|pokrewn|motsvarande|tilsvarende)\w* (?:\w+ )?(?:[\w-]*(?:studien|studium|fach|bereich|richtung|gebiet|feld|disziplin|studie|opleiding|vakgebied|carrera|area|domaine|filiere|specialite|kierunk|dziedzin|utbildning|uddannelse|utdanning))/;
const EQUAL = /\b(?:vergleichbar|gleichwertig|ahnlich|equivalent|equipara|comparable|similar|gelijkwaardig|vergelijkbar|aequivalent|zblizon|pokrewn|motsvarande|tilsvarende|vastaav)\w*|\bou experience\b|\boder (?:entsprechende |einschlagige |mehrjahrige )?(?:berufs)?erfahrung\b/;
const LESS_ALIKE = /\b(?:vergleichbar|gleichwertig|ahnlich|entsprechend)\w* (?:\w+ )?(?:ausbildung|qualifikation)/g;
const NAMES_LEVEL = new Set(['French', 'German', 'Italian', 'Dutch']);
const LEVEL_2 = /bachelor|\blicence|bac ?\+|triennale|\bhbo|baccalaureat/;
const APART = /,|\/|\b(?:ou|oder|o|of|bzw|und|et|e|en)\b/;
const NO_DEGREE = /nie musisz|\b(?:auch )?ohne (?:abgeschlossenes )?studium|kein (?:abgeschlossenes )?studium|sans diplome|quel que soit (?:votre|ton) diplome|sin titulacion|no (?:se )?(?:requiere|necesita) (?:titulacion|estudios)|geen (?:diploma|opleiding) (?:nodig|vereist)|\bvous [a-z']+(?:erez|irez|drez)\b/;
const OR = /\b(?:oder|bzw|ou|o|u|of|lub|eller|tai|or|a|bis)\b|\/|,/;
const NOT_STUDY = /\bduales? studium\b|studien?(?:forder|kredit|gebuhr)|(?:neben|wahrend|begleitend zu|nach) (?:de[mrin]\w* |deine\w* |ihre\w* )?studium|studienfinanz|werkstudent|collegegeld/;
/** The lowest degree asked ({ l, q, alt }); null when training below a degree is enough, undefined when it says nothing. */
export function foreignDegree(lang, job) {
  const D = DEG[lang]; let best;
  for (const l of linesOf(job.description, job.company)) {
    if (l.kind !== 'required' && !l.was && l.kind !== 'role') continue; const req = l.kind === 'required' || l.was === 'required';
    for (const s of l.s) {
      if (s.f.length > 420 || NOT_STUDY.test(s.f) && lang === 'German') continue;
      const P = PACK[lang]; const asked = P.asks.test(s.f) || ENROLLED[lang].test(s.f);
      const hits = D.list.flatMap(([v, r]) => [...s.f.matchAll(r)].map(m => ({ v, at: m.index, end: m.index + m[0].length }))).filter(h => !wished(s.f, lang, h.at, h.end))
        // outside the requirements: a line that asks for it, or that opens with it ("Ensino superior completo em …")
        .filter(h => req || asked || (h.at < 45 && s.f.length < 260 && !P.we.test(s.f)));
      const plain = s.f.replace(LESS_ALIKE, ' '); const less = D.less.test(plain);
      if (less && (!hits.length || OR.test(plain))) { if (hits.length || req) { if (hits.length) return null; } continue; }
      if (!hits.length || NO_DEGREE.test(s.f)) continue;
      // "formation supérieure de niveau Bac+5", "Hochschulstudium (Master)": the level named beside it is the one asked
      const named = NAMES_LEVEL.has(lang) && hits.length > 1 && hits.filter(h => h.v > 2 || LEVEL_2.test(s.f.slice(h.at, h.end + 12)));
      const v = Math.min(...hits.filter(h => !(named && !named.includes(h) && named.some(n => n.at > h.at && !APART.test(s.f.slice(h.end, n.at))))).map(h => h.v)); if (best && v >= best.l) continue;
      best = { l: v, q: clip(s.t), ...(EQUAL.test(s.f.replace(SAME_FIELD, ' ')) ? { alt: 1 } : {}) };
    }
  }
  return best;
}

// ---------------------------------------------------------------- still a student (R-4.5-08)
const ENROLLED_SRC = {
  German: 'immatrikul|eingeschriebene?[:*]?[rn]? student|eingeschrieben (?:an|bist|sein)|\\bdu studierst\\b|sie studieren\\b|\\bdu bist (?:[\\w-]+ ){0,4}(?:student|studierende|eingeschrieben)|\\bstudent\\S* (?:der|im|in|einer|mit|an|\\()|\\bstudierende\\S* (?:der|im|in|einer|mit|an|aus)|laufende[sn]? (?:\\w+ )?(?:\\w*studium|studiengang)|aktuelle?s? (?:\\w+ )?studium|\\d\\. (?:fach)?semester|im rahmen (?:deines|ihres|des) studiums|wahrend deines studiums|vorgeschriebenes praktikum',
  French: "convention de stage|stages? sont conventionnes|poursuite (?:actuelle )?d'un diplome|(?:formation|etudes|cursus|diplome) en cours|derniere annee (?:de|d') ?(?:cycle|etude|ecole|master|cursus|formation)|\\bstage (?:[\\w().-]+ ){0,6}conventionne|en voie d'obtenir|(?:vous|tu) (?:etes|es) (?:actuellement )?(?:en (?:derniere|\\d|fin|cours|master|ecole|m[12]|bac|cesure)|(?:un(?:\\.?e)? |une )?etudiant)|etudiant\\S* (?:en|a|au|dans|inscrit|actuellement|de|recherch)|(?:vous|tu) prepare[sz]|en cours (?:de |d')(?:etudes|formation|cursus|master|scolarite)|actuellement en (?:master|ecole|formation|cursus|bac|cours|derniere|\\d)|annee de cesure|en cesure|stage de fin d'etudes|fin d'etudes|inscrit\\S* (?:a|en|dans|au) ",
  Spanish: 'convenio (?:de (?:practicas|cooperacion|colaboracion|pasantia)|con (?:la |tu |el )?(?:universidad|centro))|estudiantes? (?:de|en|universitari|activ|matricul|regular)|cursando|matriculad|practicas de fin de|(?:trabajo|proyecto) (?:de )?fin de (?:grado|master|carrera)|(?:ultimos?) (?:anos?|cursos?|semestres?|ciclos?)\\b|en curso\\b',
  Portuguese: 'cursando|matriculad[oa]|estudantes? (?:de|do|em|a partir|univers)|graduacao em (?:andamento|curso)|vinculo (?:com|ativo)|a partir do \\d|\\d\\S? semestre|frequentar',
  Italian: 'iscritt[oaie] |student(?:e|essa|i) |tirocinio curriculare|stage curriculare|laureand[oai]|frequent(?:i|ante|are)|stage curricolare|tirocinio curricolare',
  Dutch: 'je studeert|studeer je|je bent (?:[\\w-]+ ){0,4}student|(?:derde|vierde|laatste)[- ]?jaars|je volgt (?:[\\w-]+ ){0,6}(?:[\\w-]+-)?(?:opleiding|studie)|volg je|bezig met (?:[\\w-]+ ){0,3}(?:opleiding|studie|afstud)|stageovereenkomst|afstudeer(?:der|opdracht|stage|onderzoek)|afstuderen|ingeschreven (?:bij|aan|staan)|student(?:en)? (?:van|aan|in|die|met)|(?:hbo|wo|mbo)-?student',
  Polish: 'student\\w*\\b|status\\w* studenta|studiuj|w trakcie studiow', Swedish: 'studerar|studerande|\\bstudent\\b|pagaende (?:studier|[\\w-]*utbildning)|laser (?:till|sista|en)', Danish: 'studerende|studerer|indskrevet|i ?gang med (?:en|din)', Norwegian: 'studerer|\\bstudent\\b|under utdanning', Finnish: 'opiskelij|opiskelet|opintojen|opintoihin',
};
const ENROLLED = Object.fromEntries(Object.entries(ENROLLED_SRC).map(([l, s]) => [l, re(s)]));
// said so plainly that the job's own type does not matter
const ENROLLED_SURE = /immatrikul|convention de stage|stage (?:[\w().-]+ ){0,6}conventionne|status\w* studenta|stageovereenkomst|convenio de practicas/;
const EITHER = /freiwillig|\boder (?:du )?hast\b|absolvent|extracurricul|recien egresad|egresad[oa]s? o|ou diplome|jeunes? diplome|pas etudiant|afgestudeerd|recem[- ]formad|absolwent|keine? (?:immatrik|student)|abgeschlossen/;
const STUDENT_TITLE = /student|studierende|etudiant|estudiante|estagi|becari|praktyk|opiskelij/;
/** Does it ask that you are still a student? Only for an internship, an apprenticeship or a student job, or when said plainly. */
export function foreignEnrolled(lang, job) {
  const E = ENROLLED[lang]; if (!E) return 0;
  const student = job.type === 'Internship' || job.type === 'Apprenticeship' || STUDENT_TITLE.test(plain(job.title));
  for (const l of linesOf(job.description, job.company)) {
    if (l.kind === 'optional' && !l.was) continue;
    for (const s of l.s) if (E.test(s.f) && !EITHER.test(s.f) && (ENROLLED_SURE.test(s.f) || (student && role(l)))) return 1;
  }
  return 0;
}

// ---------------------------------------------------------------- languages asked (R-4.5-14)
const T = s => s.split(' ').map(x => x.split('='));
const TONGUE = {
  German: T('deutsch=German englisch=English franzosisch=French spanisch=Spanish italienisch=Italian portugiesisch=Portuguese niederlandisch=Dutch hollandisch=Dutch polnisch=Polish russisch=Russian turkisch=Turkish arabisch=Arabic chinesisch=Mandarin mandarin=Mandarin japanisch=Japanese tschechisch=Czech ungarisch=Hungarian rumanisch=Romanian schwedisch=Swedish danisch=Danish norwegisch=Norwegian finnisch=Finnish griechisch=Greek ukrainisch=Ukrainian koreanisch=Korean hebraisch=Hebrew'),
  English: T('english=English french=French german=German spanish=Spanish italian=Italian portuguese=Portuguese dutch=Dutch polish=Polish swedish=Swedish danish=Danish norwegian=Norwegian finnish=Finnish russian=Russian'),
  French: T('francais=French anglais=English allemand=German espagnol=Spanish italien=Italian portugais=Portuguese neerlandais=Dutch polonais=Polish russe=Russian turc=Turkish arabe=Arabic chinois=Mandarin mandarin=Mandarin japonais=Japanese tcheque=Czech hongrois=Hungarian roumain=Romanian suedois=Swedish danois=Danish norvegien=Norwegian finnois=Finnish grec=Greek ukrainien=Ukrainian coreen=Korean hebreu=Hebrew'),
  Spanish: T('espanol=Spanish castellano=Spanish ingles=English inglesa=English francesa=French alemana=German portuguesa=Portuguese italiana=Italian frances=French aleman=German italiano=Italian portugues=Portuguese holandes=Dutch neerlandes=Dutch polaco=Polish ruso=Russian turco=Turkish arabe=Arabic chino=Mandarin mandarin=Mandarin japones=Japanese checo=Czech hungaro=Hungarian rumano=Romanian sueco=Swedish danes=Danish noruego=Norwegian griego=Greek coreano=Korean hebreo=Hebrew'),
  Portuguese: T('portugues=Portuguese ingles=English inglesa=English espanhola=Spanish francesa=French alema=German espanhol=Spanish frances=French alemao=German italiano=Italian holandes=Dutch neerlandes=Dutch polaco=Polish polones=Polish russo=Russian turco=Turkish arabe=Arabic chines=Mandarin mandarim=Mandarin japones=Japanese tcheco=Czech checo=Czech hungaro=Hungarian romeno=Romanian sueco=Swedish dinamarques=Danish noruegues=Norwegian finlandes=Finnish grego=Greek coreano=Korean hebraico=Hebrew'),
  Italian: T('italiano=Italian italiana=Italian inglese=English francese=French tedesco=German tedesca=German spagnolo=Spanish spagnola=Spanish portoghese=Portuguese olandese=Dutch polacco=Polish russo=Russian russa=Russian turco=Turkish arabo=Arabic cinese=Mandarin giapponese=Japanese ceco=Czech ungherese=Hungarian rumeno=Romanian svedese=Swedish danese=Danish norvegese=Norwegian finlandese=Finnish greco=Greek'),
  Dutch: T('nederlandse?=Dutch engelse?=English duitse?=German franse?=French spaanse?=Spanish italiaanse?=Italian portugees=Portuguese portugese=Portuguese poolse?=Polish russisch=Russian turkse?=Turkish arabisch=Arabic chinees=Mandarin mandarijn=Mandarin japanse?=Japanese tsjechisch=Czech hongaarse?=Hungarian roemeense?=Romanian zweedse?=Swedish deense?=Danish noorse?=Norwegian finse?=Finnish griekse?=Greek'),
  Polish: T('polsk\\w*=Polish angielsk\\w*=English niemieck\\w*=German francusk\\w*=French hiszpansk\\w*=Spanish wloski\\w*=Italian portugalski\\w*=Portuguese niderlandzki\\w*=Dutch holenderski\\w*=Dutch rosyjski\\w*=Russian ukrainski\\w*=Ukrainian czeski\\w*=Czech wegierski\\w*=Hungarian rumunski\\w*=Romanian szwedzki\\w*=Swedish dunski\\w*=Danish norweski\\w*=Norwegian finski\\w*=Finnish turecki\\w*=Turkish'),
  Swedish: T('svenska=Swedish svenskan=Swedish engelska=English engelskan=English tyska=German franska=French spanska=Spanish italienska=Italian portugisiska=Portuguese nederlandska=Dutch hollandska=Dutch polska=Polish ryska=Russian turkiska=Turkish arabiska=Arabic kinesiska=Mandarin japanska=Japanese finska=Finnish danska=Danish norska=Norwegian'),
  Danish: T('dansk=Danish engelsk=English tysk=German fransk=French spansk=Spanish italiensk=Italian portugisisk=Portuguese hollandsk=Dutch nederlandsk=Dutch polsk=Polish russisk=Russian tyrkisk=Turkish arabisk=Arabic svensk=Swedish norsk=Norwegian finsk=Finnish'),
  Norwegian: T('norsk=Norwegian engelsk=English tysk=German fransk=French spansk=Spanish italiensk=Italian portugisisk=Portuguese nederlandsk=Dutch polsk=Polish russisk=Russian tyrkisk=Turkish arabisk=Arabic svensk=Swedish dansk=Danish finsk=Finnish'),
  Finnish: T('suom(?:i|en|ea)=Finnish suomenkieli\\w*=Finnish englan(?:ti|nin|tia)=English ruots(?:i|in|ia)=Swedish saksa(?:n|a)?=German ranska(?:n|a)?=French espanja(?:n|a)?=Spanish venaja(?:n|a)?=Russian viro(?:n|a)?=Estonian norja(?:n|a)?=Norwegian tanska(?:n|a)?=Danish'),
};
// how well a language is spoken, or that it is one: a name counts only next to one of these
const SKILL_WORD = {
  German: 'kenntnis|fliess|verhandlungssicher|muttersprach|wort und schrift|sprach|beherrsch|sprichst|sprechen|kommuni[kz]|schriftlich|mundlich|niveau|\\bsicher|\\bgut|\\bsehr gut', English: 'fluen|proficien|advanced|native|bilingual|written|spoken|verbal|\\blevel|command of|intermediate|language|good|excellent|strong', French: 'courant|couramment|bilingue|maitris|\\bparl|niveau|ecrit|\\boral|professionnel|langue|natif|native|maternel|operationnel|\\bavance|fluent|toeic|toefl|intermediaire|\\bbon(?:ne|s)?\\b|excellent|solide|exige|requis|imperatif|indispensable|obligatoire|notion|\\blu\\b|\\blire\\b|echanger|communiquer|technique',
  Spanish: 'nivel|fluid|avanzad|intermedi|conversacion|bilingue|nativ|idioma|domin|hablad|escrit|\\bhabl|certificad|\\boral|profesional|basic|tecnic|\\balto\\b|excelente|\\bbuen|comunicar|lectura|imprescindible|indispensable|obligatorio|conocimiento', Portuguese: 'fluen|avancad|intermediari|nivel|idioma|conversac|dominio|\\bfala|escrit|nativ|bilingue|tecnic|leitura|basic|comunicar|excelente|obrigatorio|conhecimento|\\bbom\\b',
  Italian: 'conoscenz|fluen|ottim|\\bbuon|livello|lingua|lingue|madrelingua|parlat|scritt|padronanza|comunicar', Dutch: 'uitdruk|vlot|vloeiend|\\btaal|\\btalen|\\bgoede?\\b|uitstekend|spreek|schrij|beheers|woord en|moedertaal|niveau|communic|mondeling|machtig|\\bsterk|kennis van',
  Polish: 'jezyk|komunikuj|porozumiew|mowisz|znajomosc|biegl|poziom|komunikatywn|plynn|\\bznasz', Swedish: 'flytande|\\btalar?\\b|skrift|skriv|sprak|kunskap|obehindrat|beharsk|uttryck|kommunic|formuler|\\bgod', Danish: 'flydende|\\btaler?\\b|skriv|skrift|\\bsprog|behersk|kommunik|formuler|mundtlig|niveau|\\bgod', Norwegian: 'flytende|snakk|skriv|skrift|muntlig|sprak|behersk|kommunis|formuler|\\bgod', Finnish: 'taito|taido|sujuv|kiel|hallits|osaat|osaamin|kirjallis|suullis',
};
const LEVEL = '\\b(?:a[12]|b[12]|c[12])\\b(?!\\s*(?:fuhrerschein|c1|c1e))';
// the name as an adjective ("la réglementation française", "Nederlandse markt", "svenska marknaden") says nothing about speaking it
const NOT_TONGUE = {
  German: '(?:e[nrsm]?)?\\s+(?:markt|staats|bundes|unternehm|recht|gesellschaft|kund|standort|wirtschaft|normen|gesetz|post|bahn|bank|telekom|mittelstand|arbeits|fuhrer|konzern|regelwerk)', French: '\\s+(?:de souche|et europeen)', Spanish: '', Portuguese: '', Italian: '\\s+(?:e internazional)', Dutch: '\\s+(?:markt|bedrij|recht|wet|rijbewijs|paspoort|nationalit|overheid|klant|economie|bank|werkverg|samenleving|vestiging|organisatie|onderneming)\\w*', Polish: '\\s+(?:ryn|praw|firm|klient)\\w*', Swedish: '\\s+(?:marknad|foretag|stat|lag|samhall|skog|medborg|kund|bolag|armen|kraftn|elnat|standard)\\w*', Danish: '\\s+(?:virksomhed|marked|kund|lov|statsborg|samfund|natur)\\w*', Norwegian: '\\s+(?:virksomhet|marked|kund|lov|statsborg|samfunn|naeringsliv|bedrift|selskap)\\w*', Finnish: '\\s+(?:markkin|laki|suurin|johtav)\\w*',
};
const NOT_TONGUE_BEFORE = { French: "(?:marche|territoire|droit|leader|groupe|entreprise|societe|sol|etat|gouvernement|public|client\\w*|numero 1|championn?e?|start-?up|fiscalite|reglementation|normes?|ecosysteme|parc|tissu|constructeur|editeur|specialiste|industriel|acteur) $", Spanish: '(?:mercado|derecho|territorio|empresa|grupo|gobierno|equipo|cliente|estado|lider) $', Portuguese: '(?:mercado|direito|territorio|empresa|grupo|governo|equipa|equipe|cliente|estado|lider) $', Italian: '(?:mercato|diritto|territorio|azienda|gruppo|governo|cliente|stato|leader|panorama) $' };
const LANGS = Object.fromEntries(Object.entries(TONGUE).map(([l, list]) => {
  const names = list.map(x => x[0]).join('|'); const tail = l === 'Norwegian' || l === 'Danish' ? '(?:-|kunnskap\\w*|kundskab\\w*|sprak\\w*|sprog\\w*)?' : l === 'Swedish' ? '(?:-|kunskap\\w*|sprak\\w*)?' : l === 'German' ? '(?:e[nrsm]?)?(?:-|sprach\\w*|kenntnis\\w*)?' : l === 'French' ? 'e?s?' : '';
  return [l, { one: re(`\\b(${names})${tail}(?![a-z])`, 'g'), names: list.map(([s, n]) => [re(`^(?:${s})$`), n]), skill: re(`${SKILL_WORD[l]}|${LEVEL}`), not: NOT_TONGUE[l] ? re(`^${NOT_TONGUE[l]}`) : null, notBefore: NOT_TONGUE_BEFORE[l] ? re(NOT_TONGUE_BEFORE[l]) : null }];
}));
const LANG_HEAD = /^\W*(?:sprach\w*|langues?|idiomas?|lingue|talen|jezyki|sprak|sprog)\b/;
/** Human languages a posting requires ({ r }) or only prefers ({ p }), as languagesOf (src/posting.mjs) gives them. */
export function foreignLanguages(lang, job) {
  const r = new Set(), p = new Set();
  for (const l of [lang, 'English']) tongues(l, job, r, p); // such postings ask for "Advanced English" too
  for (const x of r) p.delete(x);
  return r.size || p.size ? { ...(r.size ? { r: [...r] } : {}), ...(p.size ? { p: [...p] } : {}) } : null;
}
const MUST = /\bkrav\b(?! men)|zwingend|voraussetzung|obligatoire|imperatif|imprescindible|indispensable|obrigatori|vereist|wymagan|obbligatori|necessaria|edellyt/;
const COURSE = /\bkurs|cours\b|clases|\bcurso|\baula|lessen|\bcorso|\blekcj|course|dofinansowan|sprachangebot|formation en|unterricht|training|zuschuss|apprendre|aprender|lernen/;
const LEVEL_ASKED = /(?:kenntnisse|fliessend|verhandlungssicher|muttersprach|courant|bilingue|langues? de travail|niveau|nivel|livello|poziom|fluen|vloeiend|madrelingua|flytande|flydende|flytende|obehindrat|sujuv)/;
function tongues(lang, job, r, p) {
  const L = LANGS[lang]; if (!L) return;
  const lines = [{ kind: 'role', was: '', s: [{ t: job.title || '', f: plain(job.title) }] }, ...linesOf(job.description, job.company)];
  for (const l of lines) {
    for (const s of l.s) {
      const f = s.f; if (f.length > 500 || /find more english speaking jobs/.test(f) || !role(l) && !(f.length < 160 && LEVEL_ASKED.test(f) && !COURSE.test(f) && !PACK[lang]?.we.test(f))) continue; const hits = [];
      for (const m of f.matchAll(L.one)) {
        const end = m.index + m[0].length; if (L.not?.test(f.slice(end)) || L.notBefore?.test(f.slice(Math.max(0, m.index - 24), m.index))) continue;
        // an inflected German name counts only before "Sprache" or "Kenntnisse" ("deutsche Kunden" is no language)
        if (lang === 'German' && /^[a-z]+isch(?:e[nrsm]?)$|^deutsche[nrsm]?$/.test(m[0]) && !/^\s*(?:-|und|oder|&|,)?\s*(?:[\w-]+\s+){0,3}(?:sprach|kenntnis)/.test(f.slice(end)) && !/^(?:englischer?|deutsches)$/.test(m[0])) continue;
        if (lang === 'French' && /e$/.test(m[0]) && !/^(?:arabe|russe|tcheque)$/.test(m[0]) && !/\blangue\s+$/.test(f.slice(Math.max(0, m.index - 10), m.index))) continue;
        if ((lang === 'Spanish' || lang === 'Portuguese') && /a$/.test(m[0]) && !/\b(?:lingua|lengua|idioma) $/.test(f.slice(Math.max(0, m.index - 8), m.index))) continue;
        if (lang === 'Polish' && !/(?:jezyk\w*(?:\s+[\w-]+){0,3}\s*(?:,|i|oraz|lub|\/)?\s*|\bpo )$/.test(f.slice(Math.max(0, m.index - 60), m.index)) && !re(LEVEL).test(f.slice(end, end + 25)) && !/poziom|plynn|biegl/.test(f.slice(end, end + 25))) continue;
        const n = L.names.find(([x]) => x.test(m[1]))?.[1]; if (n) hits.push({ n, at: m.index, end, whole: /kenntnis/.test(m[0]) }); // ("Englischkenntnisse, Deutschkenntnisse sind von Vorteil" are two)
      }
      if (!hits.length) continue;
      // names in one list ("Deutsch- und Englischkenntnisse", "anglais, espagnol ou italien") stand or fall together
      const groups = []; for (const h of hits) { const g = groups[groups.length - 1]; if (g && !(g.ends && /[,/;]/.test(f.slice(g.end, h.at))) && /^\s*(?:,|\/|&|\+|-|\(|und|oder|sowie|et|ou|y|e|o|u|ed|en|of|i|lub|oraz|och|eller|og|ja|tai|and|or|und gute[sn]?|et (?:de |d'|l'|en |du )|and\/or|comme|ainsi que|como|cosi come|sowie|als auch|wie auch|zowel|som)?\s*(?:(?:und|oder|et|ou|y|e|o|en|of|och|og)\s+)?(?:sehr )?(?:gute[sn]?\s+|fliessende[sn]?\s+|de l'|du |de |d'|l'|el |o |het |in |em |en )?$/.test(f.slice(g.end, h.at))) { g.h.push(h); g.end = h.end; g.ends = h.whole; } else groups.push({ h: [h], at: h.at, end: h.end, ends: h.whole }); }
      for (const [i, g] of groups.entries()) {
        const from = i ? groups[i - 1].end : 0, to = i + 1 < groups.length ? groups[i + 1].at : f.length;
        const near = f.slice(Math.max(i ? from : 0, g.at - 70), Math.min(f.length, g.end + 70));
        const bare = f.replace(/[^a-z]+/g, ' ').trim().split(' ').length <= 3 && l.kind === 'required'; // "Anglais" alone on a line of the requirements
        if (!L.skill.test(near) && !L.skill.test(f.slice(g.at, g.end)) && !bare && !LANG_HEAD.test(f)) continue;
        const wish = l.kind === 'optional' && !l.was && !MUST.test(f) || /\b(?:ook|auch noch|aussi|tambien|tambem|anche)\b[^?]*\?\s*$/.test(f) || wished(f.slice(0, to), lang, g.at, g.end);
        for (const h of g.h) (wish ? p : r).add(h.n);
      }
    }
  }
}

// ---------------------------------------------------------------- where the work is done (R-4.1-14)
const HYBRID_WORD = /\bhybrid(?:e[nrsm]?|a|o|es|os|as|i|t|na|nie|ow\w*)?\b|\bhibrid[oa]s?\b|\bibrid[oa]\b|\bhybrydow\w*/;
const REMOTE_WORD = /\bteletravail (?:total|complet|a 100)|\b100 ?% (?:en )?(?:teletravail|remoto|remota|remote|home-?office|teletrabajo|teletrabalho|da remoto|thuis)|\b(?:full|fully|completamente|totalmente|completement|vollstandig|komplett|volledig|calkowicie|w pelni|helt) (?:en )?(?:remote|remot[oa]|teletravail|a distancia|zdaln\w+|pa distans)\b|\bvollzeit remote\b/;
// said of a place or a title ("Lisboa · Híbrido", "Développeur (télétravail)")
const PLACE_MODE = [['Hybrid', HYBRID_WORD], ['Remote', /\b(?:teletravail|teletrabajo|teletrabalho|telelavoro|remot[oa]|a distancia|zdaln\w+|praca zdalna|thuiswerk\w*|distansarbete|etatyo)\b/], ['On-site', /\b(?:presencial|en presencial|in presenza|stacjonarn\w+|sur site|vor ort)\b/]];
/** A work mode named in a title or a location in another language, or ''. */
export const foreignModeWord = s => { const f = plain(s); for (const [m, r] of PLACE_MODE) if (r.test(f)) return m; return ''; };
// (one plain search first: the patterns below are long, and most lines say nothing of the kind)
const MODE_HINT = /h[iy]br|\bibrid|home|mobile[ns]? arb|teletra|remot|presenci|presentiel|presenza|thuis|smart ?work|zdaln|z domu|w biurze|z biura|hemifr|hjemm|distan|casa\b|vor ort|im buro|im office|au bureau|sur site|oficina|escritorio|kantoor|kontoret|ufficio|in sede|stacjon/;
const DAYS = '(?<!\\d)(?:\\d|ett par|nagra|ein(?:en)?|zwei|drei|vier|une?|deux|trois|quatre|uno?|dos|tres|cuatro|dois|quatro|due|tre|een|twee|drie|en|tva|to|tre)(?: ?(?:-|bis|a|ou|o|tot|of) ?(?:\\d|zwei|drei|vier|deux|trois|quatre|dos|tres|dois|twee|drie))?';
const DAY = '(?:feste |jours?|dias?|giorn[io]|dagen|tage?n?|dag(?:ar|er|e)?|dni)\\b';
const HOME = "(?:home-?\\s?office|mobile[ns]? arbeiten|remote|teletravail(?:ler)?|teletrabajo|teletrabalho|(?:en |em )?remot[oa]|en casa|em casa|desde casa|da casa|smart ?working|da remoto|thuis\\w*|zdaln\\w+|z domu|hemifran|hjemmefra|distans)";
const OFFICE = '(?:im (?:buro|office)|vor ort|au bureau|sur site|(?:de |en )(?:la )?oficina|no escritorio|presencia(?:l|is)|op kantoor|(?:ons |het )?hoofdkantoor|w biurze|z biura|pa kontoret|in ufficio|in sede)';
// "2 Tage Homeoffice", "télétravail jusqu'à 2 jours par semaine", "3 Tage pro Woche im Büro", "60 % mobiles Arbeiten"
const SOME_DAYS = `${DAYS} ?${DAY}(?: [\\w./']+){0,4} ${HOME}|${HOME}(?: [\\w(.:']+){0,4} [(]?${DAYS} ?${DAY}|${DAYS} ?${DAY}(?: [\\w./']+){0,4} ${OFFICE}|\\b[1-9]\\d(?: (?:bis|a|-) \\d\\d)? ?% ${HOME}|teletravail partiel|teletrabajo parcial|op kantoor (?:[\\w-]+ ){0,3}en (?:vanuit huis|thuis)\\b`;
const MODES = [
  ['Hybrid', { test: f => HYBRID_OFFER.test(f) }],
  ['Remote', REMOTE_WORD],
  ['On-site', /\b(?:100 ?% (?:presencial|en presentiel|vor ort|sur site)|(?:trabajo|modalidad|modelo|puesto|trabalho|atuacao|regime|formato|vaga|contratacao)(?: de (?:trabajo|trabalho|atuacao))?:? (?:es |e |sera |100% )?(?:\w+ )?presencial|presencial(?: en | em )|teletravail (?:non |pas |n'est pas |impossible)|poste (?:non|pas) (?:eligible au )?teletravail|kein(?:e)? (?:home-?office|remote)|nicht im home-?office|thuiswerken is niet|niet mogelijk om thuis|(?:100 ?% )?en presentiel\b|in presenza\b|stacjonarn\w+)/],
];
const WORK = '(?:arbeits?|arbeiten|arbeits(?:modell|weise|platz|kultur|umgebung|form|moglichkeit|zeit|umfeld|organisation)\\w*|modell|homeoffice|work|working|workplace|travail|teletravail|mode|modele|organisation|rythme|fonctionnement|trabajo|modalidad|modelo|esquema|formato|trabalho|regime|lavoro|modalita|modello|werken|werk(?:vorm|model|wijze|week|omgeving|plek|beleid)\\w*|model|prac[ayei]|pracuj\\w*|tryb\\w*|system pracy|wspolprac\\w*|arbete|arbets(?:satt|modell|plats|miljo|form)\\w*|arbejd\\w*|arbeid\\w*|dagligdag|hverdag|tyo\\w*)';
const HYB = String.raw`\bhybrid\b`, HYBRIDS = new RegExp(HYBRID_WORD.source, 'g'); // (the word is put into one form first: its forms four times over made the largest pattern of all)
const HYBRID_JOB = `(?:${HYB}) (?:(?:und|et|y|e|en|i|zu|te) )?(?:\\w+ )?${WORK}\\b|\\b${WORK} (?:(?:de|du|di|en|em|w|i|und|in|est|es|e|ist|is|:) )?(?:(?:pracy|travail|trabajo|trabalho|lavoro|modelu|formato|modalita|mode|modo|modelo) )?["“”]?(?:${HYB})|\\b(?:arbeitest|arbeiten|werkt|werk je|werken|travaill\\w+|trabaj\\w+|trabalh\\w+|lavor\\w+|pracuj\\w+|jobbar|arbetar|arbejder|jobber|stelle|position|rolle|puesto|vacante|vaga|posicion|posicao|functie|baan)(?: \\w+){0,2} (?:${HYB})(?! a )|(?:^|[(|·•:,;/"“”-] ?)(?:${HYB})(?= ?(?:$|(?:en|em|in|w|i|a) |[)|·•,;:/"“”.-]|\\((?:\\d|2|3)|(?:mit|avec|con|com|met|z|med) ))|${SOME_DAYS}`;
const HYBRID_JOB_AT = re(HYBRID_JOB), HYBRID_OFFER = { test: f => HYBRID_JOB_AT.test(HYBRID_WORD.test(f) ? f.replace(HYBRIDS, 'hybrid') : f) };
// some weeks a year from another country is a perk, not how the job is done
const ABROAD = /ausland|etranger|extranjero|buitenland|abroad|estrangeiro|estero|zagranic|utland|udland|par an\b|pro jahr|im jahr|per jaar|al ano|por ano|all'anno|rocznie|workation/;
const NOT_MODE = /hybrid(?:e[nrs]?|es|a|o|as|os)? (?:cloud|such|search|projekt|modellier|fahrzeug|antrieb|vehicul|motor|app|anwendung|infrastruktur|infrastructure|umgebung|it\b|systeme?|multi|netz|kraftwerk|meeting|event|veranstaltung|auto|team|mitarbeit|publi|architekt|architectu|it-)|(?:cloud|vehicul\w+|voiture\w*|automovel|motor\w*|moteur\w*|fahrzeug\w*) hybrid|cloud(?:s)? hibrid|nube hibrida|nuvem hibrida|(?:gestion|management|animation) .{0,20}hybride|(?:agile|agil|methodologie|metodologia|methoden)\w*[^.]{0,30}hybrid/;
/** Where the work is done, from the role, requirement and place lines: 'Hybrid', 'Remote', 'On-site' or ''. Never from the company's lines or its benefits. */
export function foreignMode(lang, text) {
  const got = [];
  for (const l of linesOf(text)) for (const s of l.s) {
    const place = /^\W*(?:standort|arbeitsort|einsatzort|arbeitsmodell|lieu|localisation|teletravail|ubicacion|modalidad|lugar|localizacao|local|modelo|modalidade|regime|formato|locatie|werklocatie|modalita|sede|luogo|miejsce|lokalizacja|tryb|ort|plats|sted|sijainti|regime de trabalho?)[^:]{0,24}:/.test(s.f);
    if (!role(l) && !place || NOT_MODE.test(s.f) || ABROAD.test(s.f) && !HYBRID_WORD.test(s.f)) continue;
    if (MODE_HINT.test(s.f)) for (const [m, r] of MODES) if (r.test(s.f)) { got.push(m); break; }
    if (!place && !got.length && l.s.length === 1 && l.kind === 'role' && /^\W*(?:100 ?% )?[a-z]+(?: 100 ?%)?\W*$/.test(s.f)) { const m = foreignModeWord(s.t); if (m) got.push(m); }
    if (place && !got.length) { const m = foreignModeWord(s.t.slice(s.t.indexOf(':'))); if (m) got.push(m); }
  }
  if (got.length) return got.includes('Hybrid') ? 'Hybrid' : got[0];
  // "Hybrides Arbeitsmodell" stands among what is offered nearly everywhere in Europe. Only that, in words about the work
  // itself; "remote" and "on site" are never taken from there (R-4.1-14)
  for (const l of linesOf(text)) if (!role(l)) for (const s of l.s) if (MODE_HINT.test(s.f) && HYBRID_OFFER.test(s.f) && !NOT_MODE.test(s.f) && (HYBRID_WORD.test(s.f) || !ABROAD.test(s.f))) return 'Hybrid';
  return '';
}

// ---------------------------------------------------------------- pay (R-4.1-16)
const NUM = "(?:\\d{1,3}(?:[ .,']\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?:,-)?";
const CUR = '(?:€|eur(?:os?)?\\b|chf\\b|pln\\b|zl\\b|gbp\\b|£|usd\\b|sek\\b|nok\\b|dkk\\b|mxn\\b|r\\$|\\$)';
const K = '\\s?(?:k\\b|k(?=€|e|\\s?€)|mil\\b(?! mil))?';
const JOIN = "\\s?(?:-|bis(?: zu)?|a|et|y|e|en|tot|do|till|til|und|to)\\s?(?:de |los |les |i |de los )?";
const GROSS = "(?:brut(?:to|s|os|es|e|o)?|gross|netto|nets?|net|neto|lord[oi]|liquid[oa]s?)";
const PER = "(?:/|par|pro|por|al|per|im|je|na|a la|a l'|de l'|all'|p\\.|a)\\s?(?:an\\b|ano\\b|annee|anno|jahr|jaar|rok|ar\\b|year|mois|monat|mes\\b|mese|maand|miesiac|mies\\b|manad|maned|month|h\\b|heure|stunde|std|hora|ora\\b|uur|godz\\w*|timme|time\\b|hour|jour|tag\\b|dia\\b|dag\\b|semaine|woche|semana|settimana|week)|annuel\\w*|mensuel\\w*|anual\\w*|mensual\\w*|mensa(?:l|is)|annu[oi]|mensil[ei]|jahrlich|monatlich|maandelijks|miesiecznie|rocznie|horaire";
const AMOUNT = re(`(?:${CUR}\\s?${NUM}${K}(?:\\s?${GROSS})?(?:${JOIN}${CUR}?\\s?${NUM}${K})?|${NUM}${K}\\s?${CUR}?(?:\\s?${GROSS})?${JOIN}${NUM}${K}\\s?${CUR}|${NUM}${K}\\s?${CUR})(?:\\s?${CUR})?(?:\\s?\\+)?(?:\\s*(?:${GROSS}|${PER}|de base|fixe)){0,3}`, 'g');
const CUR_RE = re(CUR), PER_RE = re(PER), PLAIN_LINE = re(`^\\W*(?:${AMOUNT.source})\\W*(?:${CUR})?\\W*$`);
// the period said near the amount and not on it, in English, since that is what the card shows beside the amount
const PERIOD = [[' per hour', /taux horaire|horaire|stundenlohn|uurloon|por hora|orari[ao]\b/], [' per month', /mensuel\w*|mensual\w*|mensal|mensil[ei]|monatlich\w*|monatsgehalt|maandelijks|maandsalaris|miesieczn\w+/], [' per year', /annuel\w*|jahresgehalt|jahrlich(?!\w* (?:steiger|erhoh))\w*|jaarsalaris|anual\w*|annu[oa]\b|\bral\b/]];
const LEAST = { ' per hour': 3, ' per month': 150, ' per year': 3000 }; // below that it is a perk ("50 € a month on a card"), whatever the currency
const PAY_LINE = /\b(?:gehalt\w*|\w+gehalt|vergut\w*|\w+vergutung|stundenlohn|lohn|entgelt|bezahl\w*|verdien\w*|brutto\w*|salaires?|remuneration|gratification|\w*brut\b|bruts|indemnite de stage|taux horaire|package|salari[oa]s?|sueldo|remuneracion|remunerad[oa]|retribucion|bruto\w*|brutos|banda salarial|ingresos|pago por hora|remuneracao|bolsa(?:[- ]auxilio)?|bolsa de estagio|faixa salarial|ral|retribuzione|stipendio|compenso|rimborso spese|lord[oi]|salaris\w*|\w+salaris|stagevergoeding|uurloon|wynagrodzeni\w*|stawka|pensja|lon|manadslon|arslon\w*|timlon|lonn|palkka\w*)\b/;
const PERK_NEAR = /gutschein|zuschuss|essens|sachbezug|bonus|pramie|empfehl|fahrtkost|budget|weiterbildung|vermogenswirk|urlaubsgeld|weihnachts|ticket|titre|mutuelle|\bprimes?\b(?! incluse)|transport|cooptation|parrainage|forfait|\bvale\b|\bvales\b|cheque|ayuda|\bbono|auxilio (?!estagio)|refeicao|alimentacao|\bplano\b|convenio|subsidio|saldo|cartao|buoni pasto|welfare|reiskosten|toeslag|zuschlag|opleidings|\bfiets|vakantiegeld|thuiswerk|telefoon|allowance|kilomet|dofinansowan|\bkart|premia|poleceni|referid|recomend|rabatt|einkauf|abondement|abonnement|sportif|\bpanier|supermercado|deslocamento|mobilidade|extra\b|bezuschuss|erstatt|\bje kind|kita|kreditkarte|guthaben|zusatzlich zum gehalt|trajet\b|mobiliteit|vergoedt/;
const BIG = /^\s?(?:millionen|mio|mrd|milliard|million|millones|milhoes|bilhoes|mil mill|trilh|miljoen|miljard|milion|miliard|miljon|bn\b|m€)/;
const MONEY_BEFORE = /umsatz|chiffre d'affaires|facturacion|faturamento|fatturato|omzet|kapital|capital|investi|levee|levantad|captam|valorad|valuad|avaliad|volum/;
/**
 * An amount written the way much of Europe writes it, in plain figures and English periods, for payOf (src/taxonomy.mjs):
 * "42.000 €" -> "42000 €", "15,70 € brut/heure" -> "15.70 € brut per hour". English amounts come out as they went in.
 */
export function plainAmounts(s) {
  s = String(s).replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/(\d),-+/g, '$1');
  if (/€|eur|chf|pln|z[lł]|sek|nok|dkk|fr\b|kr|francs?\b|franken|franchi/i.test(s)) s = s.replace(/(\d{1,3})((?: \d{3})+)(?!\d)/g, (_, a, b) => a + b.replaceAll(' ', ''));
  s = s.replace(/(\d{1,3})((?:[.'’]\d{3})+)(?!\d)(?:,(\d{1,2})(?!\d))?/g, (_, a, b, c) => a + b.replace(/\D/g, '') + (c ? `.${c}` : '')).replace(/(\d),(\d{1,2})(?![\d,])/g, '$1.$2');
  if (!/[a-zł]/i.test(s)) return s;
  return s.replace(PER_HOUR, ' per hour ').replace(PER_MONTH, ' per month ').replace(PER_YEAR, ' per year ');
}
const EACH = "(?:\\/|\\b(?:par|pro|por|al|per|im|je|na|za|a la|i|om) |all'|a l')\\s?";
const PER_HOUR = re(`${EACH}(?:heure|stunde|std|hora|ora|uur|godz\\w*|timme|time)\\b\\.?|\\bhoraires?\\b`, 'gi');
const PER_MONTH = re(`${EACH}(?:mois|monat|mes|mese|maand|miesi[aą]c|mies|m[aå]nad|m[aå]ned)\\b\\.?|\\b(?:mensuel(?:le)?s?|mensual(?:es)?|mensa(?:l|is)|mensil[ei]|monatlich|maandelijks|miesi[eę]cznie)\\b`, 'gi');
const PER_YEAR = re(`${EACH}(?:an|ann[eé]e|anno|a[nñ]o|jahr|jaar|rok|[aå]r)(?![a-zé])\\.?|\\b(?:annuel(?:le)?s?|anual(?:es)?|anuais|annu[oi]|j[aä]hrlich|rocznie)\\b`, 'gi');
/** The pay a posting states: { s: the amount as written, q: its line }, or null. A bare "$" is left alone: it is a dollar in one country and a peso in another. */
export function foreignPay(lang, text, company = '') {
  const all = sectionsOf(text, { company }); const said = all.map(x => { if (x.head || !/\d/.test(x.line)) return false; const l = fold(x.line); return PAY_LINE.test(l) || (l.length < 50 && PLAIN_LINE.test(l.replace(/[–—‑]/g, '-'))); });
  const lines = [...all.filter((x, i) => !x.head && x.kind === 'pay'), ...all.filter((x, i) => said[i] && x.kind !== 'pay')];
  for (const { line } of lines) {
    if (!/\d/.test(line) || !/[€£$]|eur|chf|pln|zł|gbp|usd|sek|nok|dkk|mxn/i.test(line)) continue;
    const raw = line.normalize('NFC').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[–—‑]/g, '-'); const f = [...raw].map(c => { const x = fold(c); return x.length === 1 ? x : c; }).join('');
    for (const m of f.matchAll(AMOUNT)) {
      const end = m.index + m[0].length, before = f.slice(Math.max(0, m.index - 45), m.index), after = f.slice(end, end + 26);
      if (BIG.test(after) || MONEY_BEFORE.test(before) || PERK_NEAR.test(before.split(/[.;+|]\s/).pop()) || PERK_NEAR.test(after.split(/[.,;+|)]| (?:e|et|und|en|y|plus|og|och|i|mais|sowie) /)[0])) continue;
      const cur = m[0].match(CUR_RE)?.[0]; if (cur === '$' && !/\b(?:usd|mxn)\b/.test(m[0] + after)) continue;
      let s = raw.slice(m.index, end).replace(/\s+/g, ' ').trim();
      // "Gratification mensuelle : 693 euros", "Taux horaire de 15,40 €"
      const per = PER_RE.exec(m[0])?.[0] || '';
      let p = per ? '' : PERIOD.find(([, r]) => r.test(`${before} ${after}`))?.[0] || '';
      const n = Number(plainAmounts(s).match(/\d+(?:\.\d+)?/)?.[0] || 0) * (/\d ?k(?![a-z])|\d ?mil\b/i.test(s) ? 1000 : 1);
      const least = LEAST[p || (/h\b|heure|stund|std|hora|ora\b|uur|godz|tim/.test(per) ? ' per hour' : /m[aeio]|month/.test(per) ? ' per month' : per ? ' per year' : '')];
      if (least ? n < least : n < 10 || n >= 60 && n < 300) { if (p !== ' per year' || n < 300) continue; p = ''; }
      s += p;
      return { s, q: line.slice(0, 200) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- unpaid (R-4.5-17)
const UNPAID = /\b(?:non remuneree?s?|sans remuneration|unverguetet\w*|unvergutet\w*|(?:praktikum|praktika|stelle) (?:ist |sind |wird )?(?:\w+ )?(?:unbezahlt|nicht vergutet)|unbezahlte[sn]? praktik\w+|(?:practicas?|pasantia|beca) no remunerad\w+|no remunerad[oa]s?|nao remunerad[oa]s?|onbetaalde stage|stage is onbetaald|geen stagevergoeding|(?:stage|tirocinio) non retribuit[oa]|non retribuit[oa]|bezplatn\w+ (?:staz|praktyk\w*)|oavlonad (?:praktik)|ulonnet praktik|ulonnet internship|palkaton harjoittelu)\b/;
const LEAVE = /\b(?:conge\w*|urlaub|freistell\w*|permiso|licenca|licencia|ferie|aspettativa|verlof|urlop\w*|ledighet|orlov|vacaciones|dias?|days?)\b/;
export const foreignUnpaid = (job, lang) => { const s = lang ? `${job.title || ''}\n${job.description || ''}` : job.title || ''; if (!/r[eé]mun[eé]r|verg[uü]|unbezahlt|onbetaald|stagevergoeding|retribuit|bezp[lł]atn|avl[oö]nad|l[oø]nnet|palkaton/i.test(s)) return 0; for (const l of s.slice(0, 9000).split(/\n|(?<=[.;!?])\s/)) { const f = fold(l); if (UNPAID.test(f) && !LEAVE.test(f)) return 1; } return 0; };

// ---------------------------------------------------------------- who may apply (R-4.1-12, R-4.5-05, R-4.5-06)
const PERMIT = /arbeitserlaubnis|arbeitsgenehmigung|aufenthaltserlaubnis|aufenthaltstitel|arbeitsberechtig|permis de travail|autorisation de travail|titre de sejour|autorise\S* a travailler|permiso de (?:trabajo|residencia)|autorizacion (?:de|para) (?:trabaj|residen)|permissao (?:de|para) trabalh|autorizacao (?:de|para) (?:trabalh|residencia)|visto de trabalho|permesso di (?:lavoro|soggiorno)|werkvergunning|verblijfsvergunning|tewerkstellingsvergunning|zezwoleni\w+ na prace|pozwoleni\w+ na prace|arbetstillstand|uppehallstillstand|arbejdstilladelse|opholdstilladelse|arbeidstillatelse|oppholdstillatelse|tyolupa|rett til (?:a )?arbeid|ret til at arbejde|ratt att arbeta/;
const HAVE_IT = /gultig|unbefristet|uneingeschrankt|vorhanden|vorausgesetzt|voraussetz|erforderlich|\bbesitz|verfug|notwendig|valide|en regle|requis|obligatoire|\betre\b|\bavoir\b|disposer|detenir|vigente|contar con|\btener\b|en regla|imprescindible|necesari|valid[oa]|possuir|\bter\b|obrigatori|in possesso|regolare|geldig|beschik|\bbezit|waz[nk]|giltig|gyldig|gaeldende|kravs|kreves|kraeves|voimassa|lovlig|laglig|\bma\b/;
const HR_WORK = /unterstutz|beantrag|verwalt|gestion|gerer|bearbeit|prozess|organis|tramit|gestionar|begleit|kummer|coordin|suivi|accompagn|naleving|afhandel|controle|\bvisa(?:s|a)? (?:des|de)\b|mitarbeiterjubila/;
const HELPS = /(?:unterstutz\w*|hilfe|helfen|support)[^.]{0,50}\b(?:visum|visa|aufenthaltstitel|arbeitserlaubnis|arbeitsgenehmigung)|\bvis(?:a|um)\w*[- ]?(?:sponsoring|unterstutzung|support)|(?:aide|accompagnement|prise en charge|sponsoris\w+|parrain\w+)[^.]{0,50}\b(?:visa|permis de travail|titre de sejour)|(?:ayuda|apoyo|patrocin\w+|gestionamos)[^.]{0,40}\b(?:visado|visa|permiso de trabajo)|(?:apoio|patrocin\w+|ajuda)[^.]{0,40}\b(?:visto|visa)\b|(?:supporto|sponsorizza\w+)[^.]{0,30}\b(?:visto|visa)\b|(?:hulp|ondersteuning|sponsor\w*)[^.]{0,30}\b(?:visum|werkvergunning)/;
const REFUSES = /\b(?:kein\w*|nicht|leider|aucun\w*|pas|sans|ne|no|sin|nao|sem|non|geen|niet|zonder|nie|bez|inte|ingen|ikke|ei)\b/;
const COUNTRY_SAID = [['Germany', /deutschland/], ['Austria', /osterreich/], ['Switzerland', /schweiz|suisse|svizzera/], ['France', /\bfrance\b/], ['Canada', /canada/], ['Netherlands', /nederland/], ['Spain', /\bespana\b/], ['Portugal', /\bportugal\b/], ['Italy', /\bitalia\b/], ['Belgium', /belgi(?:e|que|en)\b/], ['Poland', /\bpols(?:ka|ce)\b/], ['Sweden', /\bsverige\b/], ['Denmark', /\bdanmark\b/], ['Norway', /\bnorge\b/], ['Finland', /\bsuome(?:ssa|en)\b/], ['Brazil', /\bbrasil\b/], ['Mexico', /\bmexico\b/]];
/**
 * What it says about the right to work: { v: 'Sponsors visa' | 'No sponsorship' | 'must', c: the country it names or '', q },
 * or null. Never from a line about the job's own work ("Du unterstützt bei Visumsverfahren").
 */
export function foreignPermit(lang, text) {
  if (!/visum|visa|visado|visto|permi|perme|erlaubnis|genehmigung|aufenthalt|titre de s|autoris|autoriz|vergunning|zezwol|pozwol|tillst[aå]nd|tilladelse|tillatelse|ty[oö]lupa|til arbeid|att arbeta|at arbejde/i.test(text)) return null;
  for (const l of linesOf(text)) for (const s of l.s) {
    const f = s.f; const permit = PERMIT.test(f);
    if (/\bcarte visa|\bvisa (?:premier|infinite|et mastercard)|cartao/.test(f)) continue;
    const helps = HELPS.test(f) && !(l.kind === 'role' && /^\W*(?:du|sie|vous|tu|je|unterstutz|begleit|bearbeit|gerer|gestion|accompagn|suivi)\b/.test(f));
    if (helps && l.kind !== 'required') { if (REFUSES.test(f)) return { v: 'No sponsorship', c: '', q: clip(s.t) }; if (!HR_WORK.test(f.replace(/unterstutz\w*|accompagnement|gestionamos/g, ' ')) || l.kind === 'company') return { v: 'Sponsors visa', c: '', q: clip(s.t) }; }
    if (!permit || l.kind === 'company' && !/bewerbung|candidature|application|lebenslauf|soker|sokande/.test(f) || HR_WORK.test(f) || (l.kind === 'role' && !HAVE_IT.test(f)) || foreignNice(f, lang)) continue;
    if (REFUSES.test(f) && !/zonder werkvergunning|sans restriction|ohne einschrank/.test(f)) continue;
    return { v: 'must', c: COUNTRY_SAID.find(([, r]) => r.test(f))?.[0] || '', q: clip(s.t) };
  }
  return null;
}
const CITIZEN = [['Germany', /deutsche[nr]? (?:staatsangehorigkeit|staatsburgerschaft)/], ['Austria', /osterreichische[nr]? staatsburgerschaft/], ['Switzerland', /schweizer (?:burger|staats)\w*/], ['France', /(?:de )?nationalite francaise|citoyen(?:nete)? francais/], ['Spain', /nacionalidad espanola/], ['Portugal', /nacionalidade portuguesa/], ['Italy', /cittadinanza italiana/], ['Netherlands', /nederlandse nationaliteit/], ['Poland', /obywatelstwo polskie|polskie obywatelstwo/], ['Sweden', /svenskt? medborgar\w*/], ['Denmark', /dansk statsborger\w*/], ['Norway', /norsk statsborger\w*/], ['Finland', /suomen kansalais\w*/], ['Canada', /citoyennete canadienne|citoyen canadien/]];
const VETTING = /sicherheitsuberprufung|\bsu ?[23]\b|\bu[123]\b.{0,20}(?:sug|sicherheits)|sicherheitsfreigabe|habilitation(?:s)? (?:secret|confidentiel|defense|tres secret|de securite)|habilitable|enquete administrative|habilitacion (?:personal )?de seguridad|nulla osta|veiligheidsonderzoek|\bvgb\b|verklaring van geen bezwaar|poswiadczenie bezpieczenstwa|sakerhetsprov|sakerhetsklass|sikkerhedsgodkend|sikkerhetsklarer|turvallisuusselvit/;
/**
 * A nationality it demands ({ k: 'citizen', c, q }), or an official security check ({ soft: { k: 'vetting', q } }): open to
 * more than citizens and usually done after the offer, so it is something to check, never a reason to leave a role out.
 */
export function foreignCitizenship(lang, job) {
  const text = `${job.description || ''}`; if (!/staats|national|nacional|cittadin|nationalit|obywatel|medborgar|statsborger|kansalais|citoyen|sicherheits|s[uü] ?[23]|habilita|nulla osta|veiligheids|vgb|bezwaar|po[sś]wiadcz|s[aä]kerhets|sikkerh|turvallisuus|enqu[eê]te/i.test(text)) return null;
  let soft = null;
  for (const l of linesOf(text, job.company)) for (const s of l.s) {
    const f = s.f; const c = l.kind !== 'company' && CITIZEN.find(([, r]) => r.test(f))?.[0];
    if (c && !/unabhangig|ungeachtet|quel\w* que soi|sans distinction|sin distin|independ|ongeacht|oavsett|uavhengig|uanset|niezaleznie/.test(f)) {
      // "or a permanent residence", "or a work permit": not only citizens (a permit is read by foreignPermit)
      if (PERMIT.test(f)) continue;
      if (/\b(?:ou|oder|of|o|eller|lub|tai)\b[^.]{0,60}(?:permis|resident|erlaubnis|vergunning|permiso|autoriz|tillstand|tillatelse|tilladelse|eu\b|eea|eer)/.test(f) || foreignNice(f, lang)) soft ||= { k: 'vetting', q: clip(s.t) };
      else return { k: 'citizen', c, q: clip(s.t) };
    }
    const v = VETTING.exec(f);
    if (v && !/schwachstell|bedrohung|flughafen|passagier/.test(f) && !(l.kind === 'role' && /durchfuhr|audits|kontrollier/.test(f)) && !(v[0] === 'veiligheidsonderzoek' && /uitvoer/.test(f))) soft ||= { k: 'vetting', q: clip(s.t) };
  }
  return soft ? { soft } : null;
}
