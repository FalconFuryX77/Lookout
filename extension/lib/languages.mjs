// Copied from public/languages.mjs by sync-shared.mjs. Edit the original, not this file.
// The language a posting is written in, and what its headings and "nice to have" lines look like in the languages Lookout
// reads (R-4.1-25). Fixed word lists, no AI. The facts inside a posting in those languages are read by src/foreign.mjs,
// its title by src/titles.mjs. Everything here works on folded text (lower case, accents gone: "Prácticas" is "practicas"),
// so one spelling covers a word with and without its accents and \b works.
//
// READ: the languages whose postings are read. The others below are only recognised ("written in Czech"): too few real
// postings to check the reading on.
export const READ = ['German', 'French', 'Spanish', 'Portuguese', 'Italian', 'Dutch', 'Polish', 'Swedish', 'Danish', 'Norwegian', 'Finnish'];

const LONE = { ß: 'ss', ł: 'l', ø: 'o', æ: 'ae', œ: 'oe', đ: 'd', ı: 'i', '’': "'", '‘': "'", '´': "'", '`': "'", '–': '-', '—': '-', '‑': '-', '\u00a0': ' ', '\u202f': ' ' };
/** Lower case, accents gone, one kind of apostrophe, dash and space. */
export const fold = s => { const t = String(s || '').toLowerCase(); return /^[\x00-\x7f]*$/.test(t) ? t : t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ßłøæœđı’‘´`–—‑\u00a0\u202f]/g, c => LONE[c]); };

/**
 * fold, with what is left beyond the Latin letters gone too (bullets, curly quotes, emoji; one sign for one sign). Such
 * a text takes the JavaScript engine one byte a letter, and it then makes each search pattern once instead of twice:
 * past a limit it stops making any of them fast, for English postings as well.
 */
export const plain = s => { const t = fold(s).replace(/[^\x00-\xff]/g, c => (c === '“' || c === '”' || c === '„' ? '"' : c === '•' ? '·' : ' ')); return typeof Buffer === 'undefined' ? t : Buffer.from(t, 'latin1').toString('latin1'); };

// ---------------------------------------------------------------- which language
// the short words each language uses most. A word of two languages counts for both; a few (weight 2) are one language's own.
const WORDS = {
  English: 'the and with for you your our are will this that have from by an or be we they their who what',
  German: 'und* der die das mit für wir sie ist eine einen ein zu von auf bei ihre ihr werden oder* sowie* deine du dich den dem im wird nicht uns unser unsere',
  French: 'et les des une pour avec* vous* nous* est dans* sur votre* vos du au aux sont être* ou le la notre nos au sein cette',
  Spanish: 'y* los las una para con que del por nuestro nuestra tu sus es en como más el nuestros nuestras años* experiencia trabajo equipo* al',
  Portuguese: 'e os as uma* para com* que não* nosso nossa você* seu sua em* como mais são* do da nos ao dos das experiência* trabalho* nossos nossas',
  Italian: 'e il* gli* una per con che del della* nostro nostra sei sono* nel* come più* di* le dei delle* alla* siamo* nostri',
  Dutch: 'en het* een* van* voor* met wij* jij* je bent* zijn* naar* ons onze* bij ook als de aan op dat* te* wordt* jouw*',
  Polish: 'i w* z na do oraz* się* jest* nie dla* lub* pracy* twoje* praca* oferujemy* nas* naszego* przez* od* ze',
  Swedish: 'och* att* är* för som* av* med på* du vi dig din inte* också* samt* våra* ett* eller* till* har en i den det om',
  Danish: 'og* at af* til du vi er med på dig din ikke hvor* også samt vores* vil* hos en et for som det har kan* i den eller*',
  Norwegian: 'og* å av til du vi er med på deg* din ikke også samt våre* vår* vil hos en et for som det har kan i den eller* jobbe* erfaring*',
  Finnish: 'ja* on* sekä* tai* että* olet* myös* meillä* sinulla* työ* kanssa* sinun* ovat* mukaan* joka* kuin* tehtävä* osaaminen* kokemusta*',
  Czech: 'na se* je pro* že* jsme* nebo* práce* jste* jako* našeho* práci* zkušenosti* vám* máte* náš* do nás*',
  Slovak: 'na sa* je pre* že sme* alebo* práce ste* ako* skúsenosti* vám máte náš si* práca* aj* do',
  Hungarian: 'és* az* hogy* egy* nem* vagy* is* csapat* munka* való* tapasztalat* számára* meg* mint*',
  Romanian: 'și* în* de la cu* pentru* care* este* sunt* sau* din* noastră* echipa* experiență* pe* nu*',
  Lithuanian: 'ir* su* į* kad* mes* yra* tai* bei* arba* jūsų* darbo* patirtis* mūsų* iki* apie* už*',
  Latvian: 'un* ar* par* no* vai* mēs* ir uz* pieredze* darba* mūsu* kas* lai*',
  Turkish: 've* bir* için* ile* olarak* bu* veya* deneyim* çalışma* ekip* olan*',
};
const TONGUES = Object.keys(WORDS);
const BY_WORD = new Map();
TONGUES.forEach((l, i) => { for (const w0 of WORDS[l].split(' ')) { const w = w0.replace('*', ''); if (!BY_WORD.has(w)) BY_WORD.set(w, []); BY_WORD.get(w).push(i, w0.endsWith('*') ? 2 : 1); } });
const TOKEN = /[a-zà-ɏ]+/g; // (a run of letters: Latin, with the accented ones)
const add = (n, t) => { TOKEN.lastIndex = 0; for (let m; (m = TOKEN.exec(t));) { if (m[0].length > 11) continue; const hit = BY_WORD.get(m[0]); if (hit) for (let i = 0; i < hit.length; i += 2) n[hit[i]] += hit[i + 1]; } };
const most = n => { let best = 1; for (let i = 2; i < n.length; i++) if (n[i] > n[best]) best = i; return best; };
/**
 * How often each language's own words come up in a text's first 6,000 characters: { l: language, n } of the one with most,
 * and English apart as en. Most postings are English, so five short pieces of it are looked at first: another language has
 * to be some two fifths of a text to count, and could not miss all five.
 */
function counts(text) {
  const t = String(text || '').slice(0, 6000);
  if (t.length > 1500) {
    const n = new Array(TONGUES.length).fill(0); for (let i = 0; i < 5; i++) { const at = Math.floor((t.length - 220) * i / 4); add(n, t.slice(at, at + 220).toLowerCase()); }
    if (n[0] >= 12 && n[most(n)] <= n[0] * 0.3) return { l: '', n: 0, en: n[0] };
  }
  const n = new Array(TONGUES.length).fill(0); add(n, t.toLowerCase()); const best = most(n);
  return { l: TONGUES[best], n: n[best], en: n[0] };
}
const langMemo = new Map(); // the readers ask for the same posting one after another
const countsOf = text => { let c = langMemo.get(text); if (!c) { c = counts(text); if (langMemo.size > 128) langMemo.delete(langMemo.keys().next().value); langMemo.set(text, c); } return c; };
/** The language a text is written in, by the words it uses most: '' for English, and when it says too little to tell. */
export const textLanguage = text => { const c = countsOf(text); return c.n >= 15 && c.n > c.en * 1.5 ? c.l : ''; };
/**
 * The language to read a posting in, or '' to read it as English. A job in German under a company story in English is
 * read in German: over the stored postings, one written in English stays below 0.6 foreign words for each English one.
 */
export const readingLanguage = text => { const c = countsOf(text); return c.n >= 15 && c.n > c.en * 0.75 && READ.includes(c.l) ? c.l : ''; };

/** The lines of a posting in another language that are written in English: a reader of English words looks at these only. */
export function englishLines(text) {
  if (text === lastLines.of) return lastLines.is; // (asked several times for one posting, one after another)
  const is = String(text || '').split('\n').filter(l => { const c = counts(l); return c.en >= c.n; }).join('\n'); lastLines = { of: text, is }; return is;
}
let lastLines = {};

// ---------------------------------------------------------------- headings
// Per language, on the folded heading with its marks and numbers gone, tried in this order. Each pattern starts at the
// heading's first word. A word that also opens an ordinary bullet ("Erfahrung mit Python") counts only when it is the
// whole heading ($), never with more after it.
const H = src => new RegExp(`^(?:${src})`);
const HEADS = {
  German: [
    ['optional', H(String.raw`(?:auch )?(?:von vorteil|wunschenswert|pluspunkte?|bonuspunkte|idealerweise|optional|on top)\b|nice[- ]to[- ]haves?\b|(?:das )?(?:ist |sind |ware |waren )?ein (?:plus|bonus)\b|schon,? wenn\b|zusatzlich (?:von vorteil|wunschenswert)|das ware (?:toll|super|schon)`)],
    ['pay', H(String.raw`(?:dein(?:e)? |ihr(?:e)? |unsere? )?(?:vergutung|gehalt|gehaltsspanne|entlohnung|bezahlung|verdienst|entgelt)\b(?! und benefits)`)],
    ['required', H(String.raw`(?:dein|ihr|unser|das|gesuchtes|wunsch)? ?(?:anforderungs|qualifikations|wunsch)?profil\b|(?:deine |ihre |unsere |fachliche |die |personliche )?(?:anforderungen|voraussetzungen|qualifikation(?:en)?|kompetenzen|fahigkeiten|erfahrung(?:en)? (?:&|und) |skills|starken|kenntnisse(?: (?:und|&) .*)?$|must[- ]haves?)\b|das (?:bringst du|bringen sie|bringt ihr|solltest du|sollten sie|zeichnet dich|zeichnet sie|bist du|setzen wir voraus|wunschen wir|erwarten wir|brauchst du|hast du)\b|was (?:du|sie) (?:mitbring|idealerweise mitbring|bei uns mitbring|haben sollte|brauch|auszeichnet)|was (?:dich|sie) (?:personlich )?auszeichnet|was wir (?:uns |von (?:dir|ihnen) |erwarten|suchen|brauchen)|damit (?:uberzeugst|begeisterst|passt|punktest)|wen wir suchen|wir suchen\b(?:.*:$|$)|uber dich\b|must[- ]haves?\b|(?:du|sie) (?:bringst|bringen) (?:das )?mit\b|du passt zu uns|so (?:passt du|uberzeugst du)|berufserfahrung$|erfahrung$|sprachkenntnisse$|ausbildung(?: und erfahrung)?$|dein (?:background|hintergrund)|wer du bist|wer (?:sie sind|zu uns passt)`)],
    ['role', H(String.raw`(?:(?:deine|ihre|die|unsere|diese|das sind (?:deine|ihre)|zu (?:deinen|ihren)|uber (?:deine|ihre)|dein|ihr) )?(?:neuen? |ersten |konkreten )?(?:haupt)?(?:aufgaben|aufgabengebiet|aufgabenbereich|tatigkeit(?:en|sbereich)?|verantwortung(?:sbereich)?(?:en)?|verantwortlichkeiten|herausforderung(?:en)?|spielfeld|einsatz(?:gebiet|bereich)?|rolle|mission|neue rolle|neuer job|job|impact|arbeitsalltag|ersten monate|team)\b|das (?:erwartet|bewegst|machst|lernst|gestaltest|tust|sind deine)|was (?:dich|sie|euch) .*erwartet|was erwartet (?:dich|sie)|was (?:du|sie) .*(?:machst|bewegst|tust|lernst|tun|machen|bewirkst|bewegen)|(?:stellen|job|rollen|positions|tatigkeits)beschreibung|rollenverantwortung|uber (?:die (?:rolle|stelle|position|aufgabe)|den job|das team)\b|(?:generelle )?rahmenbedingungen|in dieser (?:rolle|position|funktion)|so sieht dein|worum geht|darum geht|arbeitszeit(?:en)?$|(?:arbeits|einsatz|dienst)ort`)],
    ['company', H(String.raw`(?:uber|about) (?!dich|deine|ihre|die (?:rolle|stelle|position|aufgabe)|den job|das team)\S|wer (?:wir sind|sind wir)|wir (?:bieten|sind|uber uns|freuen)|(?:und )?(?:was|das) (?:wir )?(?:dir |ihnen |euch )?(?:bieten|bekommst|bekommen|haben wir|spricht fur uns)|(?:was|das) (?:du|sie) (?:bei uns )?(?:bekomm|von uns)|das kannst du von uns|(?:deine|ihre|unsere|weitere|die|deine tollen) (?:benefits|vorteile|leistungen|entwicklung|perspektiven?|bewerbung|zukunft|gesundheit|werte|kultur|mission)|benefits|vorteile|unser(?:e)? (?:angebot|versprechen)|unternehmensbeschreibung|warum\b|darauf (?:kannst|konnen)|freue dich auf|damit punkten wir|(?:so )?(?:bewirb|bewerbung|bewirbst)|(?:dein(?:e)? )?ansprechpartner|kontakt|klingt|interess|haben wir (?:dein|ihr)|weitere informationen|zusatzliche informationen|noch fragen|du hast (?:noch )?fragen|bereit\b|werde teil|gemeinsam|vielfalt|chancengleichheit|datenschutz|hinweis|kommen sie|jetzt bewerben|nachste schritte`)],
  ],
  French: [
    ['optional', H(String.raw`(?:les )?(?:petits? )?(?:un |des )?plus$|(?:un |les |des )?(?:plus|atouts?) (?:apprecie|:|souhaite)|(?:un |des |les )?atouts?$|(?:competences|certifications|qualites|connaissances|experiences?|profil|formations?|diplomes?) (?:appreciee?s?|souhaitee?s?|bonus|complementaires|optionnelles)|idealement$|nice[- ]to[- ]haves?|bonus|(?:ce qui (?:fera|ferait) la difference)|serai(?:en)?t un plus|(?:les )?\+$`)],
    ['pay', H(String.raw`(?:la |votre |ta )?(?:remuneration|salaire|fourchette salariale|gratification|package(?: salarial)?|indemnites?)\b(?! et avantages)`)],
    ['company', H(String.raw`pourquoi\b|qui sommes|a propos (?!de (?:toi|vous|la mission|l'offre|ce (?:poste|role|stage))|du (?:poste|role|stage|job))|(?:et )?ce que (?:nous|on) (?:vous |te |t')?(?:offr|propos|fai)|ce que nous t'offrons|(?:nos |les |vos |tes |des )?avantages|(?:notre |le |les )?(?:process(?:us)?|etapes)(?: (?:de |du )?recrutement)?$|(?:notre |le )?process(?:us)? (?:de |d')(?:recrutement|embauche|selection)|deroulement|notre (?:entreprise|vision|mission|histoire|culture|societe|engagement|ambition|ecosysteme)|(?:informations?|infos) (?:complementaires?|supplementaires?|additionnelles)|donnees personnelles|(?:nous )?(?:rejoindre|rejoignez|rejoins)|pret(?:e|s)?\b|l'entreprise|(?:description|presentation) de (?:l'entreprise|la societe|l'etablissement)|nos (?:engagements|valeurs|benefices)|diversite|(?:vous |tu )(?:beneficierez|beneficieras)|ce que (?:vous|tu) (?:y )?(?:gagner|trouver)|et si|interesse|(?:comment )?postuler|candidature|benefits|egalite|bien[- ]etre|la societe|le groupe`)],
    ['required', H(String.raw`(?:(?:votre|ton|le|notre|les) )?(?:profils?)\b|(?:(?:vos|tes|les|nos) )?competences?(?: (?:techniques?|requises?|attendues?|recherchees?|cles?|personnelles?|comportementales?|relationnelles?|fonctionnelles?|professionnelles?|necessaires?|(?:et|&) .*|\/.*))?$|(?:(?:vos|tes|les) )?qualites\b|savoir[- ](?:etre|faire)\b|(?:votre |ton )?experiences?(?: (?:requise|professionnelle|souhaitee|(?:et|&) .*))?$|(?:votre )?formation(?: (?:requise|souhaitee|initiale|(?:et|&) .*))?$|exigences|pre-?requis|ce que (?:nous|on) (?:recherch|atten|cherch)|ce que (?:vous|tu) (?:nous )?apport|votre parcours|qui (?:etes|es)[- ](?:vous|tu)|(?:vous|tu) (?:etes|es|avez|as)(?: .{0,24})?$|indispensable|langues?$|soft skills|hard skills|(?:vos|tes) atouts|connaissances(?: .{0,16})?$|qualifications?\b|(?:on|nous) recherch|et (?:vous|toi)\b|expertise technique|a propos de (?:toi|vous)|votre personnalite|aptitudes|diplomes?$|conditions? requises?`)],
    ['role', H(String.raw`(?:(?:vos|tes|les|nos|exemples de|votre|ta|ton|la|le|principales|futures?) )*(?:missions?|responsabilites|activites|taches|roles?|quotidien|impact|contribution|poste|stage|equipe|environnement|perimetre|sujet)\b|principales (?:missions|responsabilites|activites)|(?:description|descriptif|apercu|resume|intitule|detail)s? (?:du |de la |de l')?(?:poste|mission|offre|role)|(?:le )?contexte|objectifs?\b|a propos (?:du|de la|de ce|de l') ?\S|ce que (?:vous ferez|tu feras|vous allez|tu vas)|ce dont (?:vous|tu)|une journee type|livrables|travaux a|stack|dans ce cadre|conditions\b|informations? pratiques?|infos pratiques|duree|lieu|localisation|au quotidien|concretement|modalites|horaires`)],
  ],
  Spanish: [
    ['optional', H(String.raw`(?:requisitos |conocimientos |competencias |aspectos |habilidades )?(?:deseables?|deseados?|valorables?|adicionales|no excluyentes)\b|se valorara|valoraremos|valoramos|(?:sera |es )?un plus\b|plus$|suma(?:n|ria)?$|nice[- ]to[- ]haves?|ideal(?:mente)?$|(?:te )?(?:suma|sumaria)`)],
    ['pay', H(String.raw`(?:el |tu )?(?:sueldo|salario|remuneracion|compensacion(?: economica)?|rango salarial|banda salarial|retribucion|paquete salarial)\b`)],
    ['company', H(String.raw`(?:que|lo que|que te|y que) (?:te |le )?(?:ofrec|encontraras)|(?:te )?ofrecemos|(?:nuestros |tus |los )?beneficios|(?:que|cuales).*beneficios|quienes somos|sobre (?!el (?:puesto|rol|cargo|trabajo)|la (?:posicion|vacante|oferta|oportunidad)|ti\b)\S|(?:el |nuestro )?proceso de seleccion|(?:.{0,3})por ?que (?:unirte|trabajar|elegir|unirse|nosotros|en )|desarrollo profesional|descripcion de (?:la empresa|la compania)|te interesa|quieres|proximos pasos|estafas|privacidad|declaracion|uso de ia|acerca de (?:nosotros|la empresa)|nuestr[oa]s? (?:valores|cultura|empresa|mision|equipo)|vida en|igualdad|diversidad|informacion adicional|como aplicar`)],
    ['required', H(String.raw`(?:los |tus |nuestros |principales |cuales son los )*(?:requisitos|requerimientos)\b|experiencia(?: (?:requerida|previa|laboral|minima|profesional|necesaria|y .{0,30}))?$|(?:tus )?habilidades(?: (?:tecnicas|blandas|requeridas|clave|interpersonales|importan|y .{0,24}))?$|conocimientos?(?: (?:tecnicos|requeridos|necesarios|especificos|y .{0,24}))?$|competencias(?: (?:tecnicas|clave|requeridas|personales|y .{0,24}))?$|formacion(?: (?:academica|requerida|excluyente|minima|y .{0,24}))?$|educacion$|(?:tu |el )?perfil\b|(?:.{0,3})(?:que|lo que) (?:buscamos|necesitas|esperamos|necesitamos|pedimos|aportas)|idiomas?$|cualificaciones\b|sobre ti\b|imprescindible|indispensable|excluyente|buscamos(?:.*:$|$)|destrezas|aptitudes|escolaridad|estudios$|titulacion|quien eres|eres$`)],
    ['role', H(String.raw`(?:las |tus |principales |sus |cuales (?:son|seran) (?:las |tus ))*(?:principales )?(?:responsabilidades|funciones|tareas|actividades)\b|(?:que|lo que) (?:haras|vas a hacer|harias)|como sera tu dia|cual sera tu|(?:tu |la )?mision\b|(?:sobre|acerca de) (?:el (?:puesto|rol|cargo|trabajo)|la (?:posicion|vacante|oferta|oportunidad))|(?:descripcion|resumen|proposito|objetivo) (?:del (?:puesto|cargo|rol|trabajo)|de (?:la posicion|funciones|la vacante))|en este (?:rol|puesto)|tu (?:rol|dia a dia|impacto)|(?:el )?objetivo|detalles?$|condiciones|ubicacion|lugar de trabajo|horario|modalidad|impacto|el (?:puesto|rol)|la posicion|dia a dia`)],
  ],
  Portuguese: [
    ['optional', H(String.raw`(?:os |nossos )?diferencia(?:l|is)\b|(?:e |sera |serao |seria |pode ser )?(?:considerad[oa]s? )?(?:um |como )?(?:grande )?diferencia(?:l|is)\b|(?:sera |serao )?considerad[oa]s? (?:um )?diferencia|(?:requisitos |conhecimentos |habilidades |competencias |experiencias? )?(?:desejave(?:l|is)|desejad[oa]s?|opcionais)\b|.{0,24}conta como diferencial|o que aumenta|valorizamos|valorizado|plus$|nice[- ]to[- ]haves?|para realcar`)],
    ['pay', H(String.raw`(?:a |nosso )?(?:remuneracao|salario|faixa salarial)\b(?! e beneficios)`)],
    ['company', H(String.raw`(?:nossos |os |seus |alguns |confira .{0,12}|nosso pacote .{0,20})?beneficios\b|(?:o que )?(?:te |nos |a gente )?oferec|sobre (?!(?:a (?:vaga|posicao|oportunidade|funcao|area|equipe|equipa|sua|role)|o (?:cargo|papel|time|desafio|trabalho)|voce)\b)\S|quem somos|(?:.{0,3})por ?que\b|nossa (?:cultura|empresa|historia|missao)|nossos valores|informacoes adicionais|proximos passos|diversidade|(?:o |nosso )?processo seletivo|(?:as )?etapas|saude|seguro|conheca|queres|interessou|todas as nossas|como se candidatar|sustentabilidade`)],
    ['required', H(String.raw`(?:os |nossos |pre-?)?requisitos\b|(?:.{0,3})(?:o )?que (?:buscamos|voce precisa|esperamos|procuramos|precisamos|e necessario|e preciso)|buscamos\b|competencias\b|formacao(?: (?:academica|necessaria|e .{0,24}))?$|experiencia(?: (?:necessaria|minima|profissional|e .{0,24}))?$|qualificac(?:ao|oes)\b|obrigatorios?$|escolaridade|(?:o |seu |teu )?perfil\b|para (?:esse desafio|este desafio|participar|trabalhar|essa vaga|se destacar)|habilidades(?: .{0,24})?$|conhecimentos?(?: (?:tecnicos|necessarios|obrigatorios|e .{0,24}))?$|sobre voce|idiomas?$|ingredientes|quem (?:e voce|procuramos|buscamos)|voce (?:tem|e)\b.{0,20}$`)],
    ['role', H(String.raw`(?:principais |suas |as |tuas |quais serao as suas )*(?:responsabilidades|atribuic(?:ao|oes)|atividades|funcoes|tarefas)\b|funcao$|sobre (?:a (?:vaga|posicao|oportunidade|funcao|area|equipe|equipa|role)|o (?:cargo|papel|time|desafio|trabalho))|o que (?:voce|vais) (?:vai |ira )?(?:fazer|fara)|(?:n?o )?(?:seu )?dia a dia|como sera (?:o )?seu dia|(?:o )?seu (?:impacto|papel|desafio|cardapio)|a (?:oportunidade|vaga|area|funcao)|(?:a |sua )?missao|descricao|(?:local|modelo|jornada|horario|regime) (?:de trabalho)?|localizacao|desafios?|da uma olhada`)],
  ],
  Italian: [
    ['optional', H(String.raw`(?:costitui\w+ )?titol[oi] preferenzial\w|(?:requisiti |competenze )?(?:preferenziali|preferibil[ie]|gradit[ie]|opzionali)\b|(?:sara |sono |e )?(?:considerat[oi] )?un plus|plus$|nice[- ]to[- ]haves?|(?:sara |saranno )?(?:apprezzat|valutat)`)],
    ['pay', H(String.raw`(?:la )?(?:retribuzione|stipendio|ral|compenso|inquadramento)\b`)],
    ['company', H(String.raw`chi siamo|(?:che )?cosa (?:ti )?offriamo|(?:ti )?offriamo|(?:i nostri |i tuoi )?(?:benefit|vantaggi)|perche\b|l'azienda|su di noi|la nostra|informazioni aggiuntive|(?:il )?processo di selezione|i nostri valori|pari opportunita|come candidarsi|entra a far parte`)],
    ['required', H(String.raw`(?:i )?requisiti\b|(?:le tue )?competenze\b|(?:il |tuo |il tuo )?profilo\b|(?:che )?cosa (?:cerchiamo|porti|ti serve)|chi (?:cerchiamo|sei)|(?:stiamo )?cerc(?:hiamo|ando)(?:.*:$|$)|esperienza(?: .{0,24})?$|formazione$|qualifiche|conoscenze(?: .{0,24})?$|lingue$|titolo di studio|(?:il )?candidat[oa]|istruzione|capacita$`)],
    ['role', H(String.raw`(?:principali |maggiori |le tue |le )*(?:responsabilita|attivita|mansioni|compiti)\b|(?:che )?cosa farai|(?:il )?(?:tuo )?ruolo|descrizione|di cosa ti occuperai|la (?:posizione|risorsa)|luogo di lavoro|sede\b|orario|obiettiv|la tua giornata|scopo`)],
  ],
  Dutch: [
    ['optional', H(String.raw`(?:een )?pre$|(?:dit is )?een pre\b|pluspunt(?:en)?|bonuspunten|nice[- ]to[- ]haves?|(?:het is )?(?:mooi )?meegenomen|heb je meer ervaring|wat (?:handig|mooi) is`)],
    ['pay', H(String.raw`(?:je |jouw )?(?:salaris|stagevergoeding|beloning|vergoeding)\b(?! en )`)],
    ['company', H(String.raw`(?:dit |en )?(?:wat|dit) (?:bieden wij|bieden we|krijg je|krijg jij|kun je van ons|kan je van ons|kan je verwachten|kun je .*verwachten|ontvang je|mag je|wij (?:je |jou )?bieden|we (?:je |jou )?bieden)|wij bieden|over (?!(?:jou|de (?:functie|rol|afdeling|stage|vacature)|het team)\b)\S|(?:wat )?(?:bieden wij|bieden we)|interesse|(?:ben je )?enthousiast|geinteresseerd|meer weten|solliciteren|sollicitatie|waarom\b|(?:onze |de |een .{0,30})?arbeidsvoorwaarden|onze\b(?! (?:ideale|gezochte))|veelgestelde|klinkt dit|wie (?:zijn (?:wij|we)|wij zijn|we zijn)|zo zorgen|jij & het|(?:het |ons )aanbod|doorgroeimogelijkheden|pak het|hier gebeurt|wat krijg|contact|diversiteit`)],
    ['required', H(String.raw`wie (?:ben jij|ben je|zoeken|jij bent|je bent)|wat (?:breng|neem) (?:je|jij)|dit (?:breng je|neem je|ben jij|ben je|heb je)|wat (?:vragen|zoeken|verwachten) (?:wij|we)|wat (?:wij|we) (?:van je )?(?:vragen|zoeken|verwachten|belangrijk vinden)|functie-?eisen|functievereisten|(?:jouw |je |het )?profiel\b|over jou|(?:daarnaast|verder) breng je|(?:onze |de |jij bent onze )?(?:ideale|gezochte) (?:kandidaat|collega)|voor deze (?:vacature|functie|rol) (?:neem|breng|heb)|jij (?:hebt|bent)$|wat je mee(?:brengt|neemt)|kwalificaties|(?:de )?vereisten|must[- ]haves?|herken jij|(?:jouw |je )?(?:kwaliteiten|competenties|vaardigheden)$|ben jij\b|opleiding(?: en ervaring)?$|ervaring$`)],
    ['role', H(String.raw`(?:dit |wat )(?:ga|gaat) (?:je|jij)|wat (?:je|jij) gaat doen|wat ga je|(?:je |jouw |de |een greep uit (?:jouw |de |je )?)?(?:belangrijkste )?(?:werkzaamheden|taken|verantwoordelijkheden|deelverantwoordelijkheden|dagelijkse taken)\b|jouw (?:rol|team|impact|werkgebied|functie|werkdag|baan)|je (?:rol|functie|houdt je|kunt je)|over (?:de (?:functie|rol|afdeling|stage|vacature)|het team)|(?:.{0,3})locatie|de (?:stageopdracht|functie|rol|opdracht|stage)|functie(?:omschrijving|inhoud|beschrijving)|hier kom je|samenvatting|wat is het doel|wat maakt|hoe ziet jouw|verder zijn jouw|als .{0,40}$|(?:de )?(?:werktijden|werkplek|werklocatie)`)],
  ],
  Polish: [
    ['optional', H(String.raw`mile widzian|dodatkow\w+ (?:atut|plus)|(?:dodatkowym )?atutem|nice[- ]to[- ]have|docenimy|bedzie plusem`)],
    ['pay', H(String.raw`(?:twoje )?wynagrodzenie|widelki`)],
    ['company', H(String.raw`(?:to |co |co ci |w zamian )?oferujemy|(?:nasze )?benefity|o (?:nas|firmie)\b|o [a-z]+ (?:media|group|polska)|dlaczego\b|jak wyglada (?:nasz )?proces|(?:etapy |proces )rekrutacji|dolacz|nasza oferta|kim jestesmy|co zyskasz|dofinansowanie|aplikuj`)],
    ['required', H(String.raw`(?:nasze |twoje |glowne )?(?:wymagania|oczekiwania|kwalifikacje|umiejetnosci)|(?:twoj |idealny )?profil|(?:czego|od ciebie) oczekujemy|oczekujemy|co przyda|od kandydat|kogo szukamy|szukamy\b|co powinien|wymagamy|jestes\b.{0,20}$`)],
    ['role', H(String.raw`(?:twoje |twoj |glowne )?(?:zadania|obowiazki)|zakres (?:obowiazkow|zadan|odpowiedzialnosci)|(?:twoja )?rola|na co dzien|jak bedzie wygladal|opis stanowiska|czym (?:bedziesz|sie)|co bedziesz|(?:twoja )?odpowiedzialnosc|miejsce pracy|lokalizacja`)],
  ],
  Swedish: [
    ['optional', H(String.raw`(?:det ar |extra |sarskilt )?meriterande|merit(?:er)?$|vi ser (?:garna|det som)|nice[- ]to[- ]have|onskvart|plus$`)],
    ['pay', H(String.raw`(?:din )?lon\b`)],
    ['company', H(String.raw`(?:vad )?vi (?:erbjuder|kan erbjuda)|(?:detta |vad )erbjud|om (?:oss|foretaget|[a-z]+$)(?<!rollen|dig|jobbet|tjansten|uppdraget|befattningen|arbetet)|darfor\b|varfor\b|kontakt|(?:mer|ovrig|ytterligare) information|hur och nar|later (?:det|detta)|[a-z]+ erbjuder|(?:sa )?ansok|(?:vara |dina )?formaner|vilka ar|(?:sa har )?gar det till`)],
    ['required', H(String.raw`vi soker(?: dig| en)?\b|kvalifikationer|(?:din |onskad )?(?:kompetens|kompetenser)?profil\b|krav\b|(?:formella )?kompetens(?:er|krav)?|om dig\b|vem (?:ar|soker)|vi (?:tror|ser|soker|onskar)(?: aven| ocksa)? att du|for att (?:lyckas|vara aktuell|trivas)|personliga egenskaper|(?:din )?bakgrund|du har|utbildning$|erfarenhet$|(?:din )?erfarenhet och|dina (?:kvalifikationer|kompetenser)`)],
    ['role', H(String.raw`(?:dina |huvudsakliga |exempel pa |ansvarsomraden och |vanliga )*(?:arbetsuppgifter|ansvarsomraden|uppgifter)|om (?:rollen|jobbet|tjansten|uppdraget|befattningen|arbetet)|(?:din )?(?:roll|tjanst)\b|mal och syfte|(?:placerings|arbets)ort|vad (?:du|kommer du)|tidplan|mojliga inriktningar|i rollen|som [a-z]+ (?:kommer|kan) du`)],
  ],
  Danish: [
    ['optional', H(String.raw`(?:det er )?(?:en |et )?(?:fordel|plus)\b|onskelig|nice[- ]to[- ]have|vi ser gerne`)],
    ['pay', H(String.raw`lon(?:nen)?\b`)],
    ['company', H(String.raw`(?:hvad )?vi (?:tilbyder|kan tilbyde)|(?:hvad )?tilbyder vi|om (?:os|virksomheden)|hvem er vi|interesseret|hvorfor|(?:yderligere|flere) oplysninger|ansogning|kontakt|vil du (?:vide|vaere)|din udvikling|personaleforening|fleksibilitet$`)],
    ['required', H(String.raw`(?:vi )?forestiller (?:vi )?os|din (?:baggrund|profil)|(?:faglige |personlige |dine )?(?:kompetencer|kvalifikationer)|vi (?:leder efter|soger|forventer|ser)|kvalifikationer|krav|hvem er du|om dig|du har|erfaring$|uddannelse$`)],
    ['role', H(String.raw`(?:dine |primaere |de |centrale )*(?:arbejds)?opgaver|ansvarsomrader|(?:du|her) kommer (?:du )?|om (?:stillingen|jobbet|rollen)|din rolle|yderligere om stillingen|arbejdstid|arbejdssted|hvad skal du|stillingen|jobbet`)],
  ],
  Norwegian: [
    ['optional', H(String.raw`(?:det er )?(?:en |et )?(?:fordel|pluss)\b|onskelig|nice[- ]to[- ]have|vi ser gjerne`)],
    ['pay', H(String.raw`lonn\b(?! og )`)],
    ['company', H(String.raw`(?:hva )?vi (?:tilbyr|kan tilby)|(?:hva )?tilbyr vi|om (?:oss|selskapet)|hvem er vi|interessert|hvorfor|(?:mer|ytterligere) informasjon|soknad|kontakt|sokn`)],
    ['required', H(String.raw`(?:din |onsket )?(?:bakgrunn|profil|kompetanse)\b|(?:onskede |faglige |personlige |dine )?(?:kvalifikasjoner|egenskaper|kompetanse)|vi (?:ser etter|leter etter|soker|forventer|onsker)|krav|hvem er du|om deg|du har|erfaring$|utdanning$|hva (?:ser vi|trenger du)`)],
    ['role', H(String.raw`(?:dine |sentrale |viktigste )*(?:arbeids)?oppgaver|(?:arbeidsoppgaver|ansvarsomrader)|du (?:vil|kommer|skal)\b|om (?:stillingen|jobben|rollen)|din rolle|hva (?:du|skal du)|arbeidssted|stillingen|jobben`)],
  ],
  Finnish: [
    ['optional', H(String.raw`(?:katsom\w+ )?(?:myos )?eduksi|eduksi (?:katsom|luet)|plussaa|arvostamme`)],
    ['pay', H(String.raw`palkka`)],
    ['company', H(String.raw`miksi\b|tyosuhde-?edut|vastuullisuus|kiinnost|(?:me )?tarjoamme|mita tarjoamme|(?:tietoa )?meista|hae\b|yhteystiedot|lisatietoja|nain haet`)],
    ['required', H(String.raw`etsimall\w+|edellyt\w+|odot\w+|vaatimukset|millainen (?:olet|sina)|(?:toivottu )?osaaminen|kuka olet|onnistu\w+|haemme sinua|sinulla on|toivomme`)],
    ['role', H(String.raw`(?:tyo)?tehtava\w*|millainen tehtava|mita (?:teet|paaset)|vastuualue|toimenkuva|roolissa|tyopaikka`)],
  ],
};
/** Is this line of a posting in that language a heading? Then its kind ('role', 'required', 'optional', 'pay', 'company'), else ''. */
export function foreignHeading(line, lang) {
  const heads = HEADS[lang]; if (!heads || !line || line.length >= 80) return '';
  const l = plain(line).replace(/[*_#]+/g, '').replace(/^[^a-z0-9]+/, '').trim(); const colon = /[:?]\s*$/.test(l) || /:\s*$/.test(line);
  const t = l.replace(/[^a-z0-9)]+$/, ''); if (!t || (!colon && (/[.,;!]\s*$/.test(l) || t.split(/\s+/).length > 7)) || t.split(/\s+/).length > 11) return '';
  for (const [k, re] of heads) { const m = re.exec(t); if (m && (colon || m[0].length >= t.length * 0.5)) return k; }
  return '';
}

// ---------------------------------------------------------------- "nice to have" wording
const NICE = {
  German: /\b(?:von vorteil|vorteilhaft|wunschenswert|idealerweise|im idealfall|bestenfalls|(?:ist|sind|ware|waren|als) (?:ein(?:en)? )?(?:gro(?:ss)?es )?(?:plus|bonus|pluspunkt)|ein plus|pluspunkte?|nice[- ]to[- ]have|gern(?:e)? gesehen|kein muss|bevorzugt|optional|schon ware|hilfreich|willkommen, aber|wunschen wir uns idealerweise|nicht (?:zwingend )?(?:erforderlich|notwendig|vorausgesetzt))\b/,
  French: /\b(?:un (?:vrai |reel |gros |petit |serieux |veritable |grand |important |precieux |fort )?(?:plus|atout|avantage)|(?:des|vos) atouts|idealement|(?<!\b(?:qui|tu|on|il|elle|nous|se|je) )(?:appreciee?s?|souhaitee?s?)|de preference|preferablement|preferentiellement|dans l'ideal|l'ideal serait|nice to have|bonus|optionnel(?:le)?s?|facultati(?:f|ve)s?|pas (?:obligatoire|indispensable|necessaire))\b/,
  Spanish: /\b(?:deseables?|deseadas?|deseados?|un (?:plus|extra)|valora(?:remos|ble|bles|ra|ran|mos)|se valora[nr]?|preferible(?:mente)?|idealmente|de preferencia|preferente(?:mente)?|(?:es|sera|seria) (?:una )?ventaja|no (?:es |son )?(?:excluyentes?|indispensables?|imprescindibles?|necesari[ao]s?)|suma(?:ra)? puntos|nice to have)\b/,
  Portuguese: /\b(?:diferencia(?:l|is)|desejave(?:l|is)|desejad[oa]s?|(?:e|sera|seria) (?:um )?plus|preferencialmente|de preferencia|preferivel|idealmente|valorizad[oa]s?|valoriza-?se|valorizamos|(?:e|sera) (?:uma )?vantagem|nice to have|nao (?:e )?obrigatori[oa]|opcional)\b/,
  Italian: /\b(?:un (?:forte |ulteriore |valido )?(?:plus|vantaggio)|preferibil(?:e|i|mente)|titol[oi] preferenzial[ei]|preferenzial[ei]|gradit[aoie]|idealmente|apprezzat[aoie]|auspicabile|nice to have|non (?:e )?(?:obbligatori[oa]|indispensabile|necessari[oa]))\b/,
  Dutch: /\b(?:een (?:grote |dikke |mooie |belangrijke? |echte? )?(?:pre|plus|pluspunt|voordeel)|meegenomen|bij voorkeur|idealiter|pluspunt|nice[- ]to[- ]have|liefst|wenselijk|gewenst|optioneel|bonus|geen (?:must|vereiste|harde eis)|niet (?:vereist|noodzakelijk))\b/,
  Polish: /\b(?:mile widzian\w*|(?:dodatkowym |duzym )?(?:atutem|plusem)|(?:dodatkowy |duzy )?(?:atut|plus)|nice to have|preferowan\w*|najlepiej|idealnie|nie(?:jest)? (?:jest )?(?:konieczn|wymagan)\w*)\b/,
  Swedish: /\b(?:meriterande|en merit|(?:som|ar) merit|garna|(?:en|till din) fordel|onskvart|ett plus|inget krav|inte ett krav)\b/,
  Danish: /\b(?:(?:en |som en |klar |stor )?fordel|et plus|gerne|onskelig\w*|ideelt|ikke et krav|intet krav)\b/,
  Norwegian: /\b(?:(?:en |som en |stor )?fordel|et pluss|gjerne|onskelig\w*|ideelt|ikke et krav|ikke krav|intet krav|ingen krav)\b/,
  Finnish: /\b(?:eduksi|plussaa|etua|arvostamme|toivomme|mielellaan|ei ole valttamat\w*)\b/,
};
/** Does this folded line or sentence say that what it names is only a plus? */
export const foreignNice = (folded, lang) => !!NICE[lang] && NICE[lang].test(folded);

// ---------------------------------------------------------------- the level and the sort of job, in a title (R-4.1-25)
// Each with the English word the title rules know (src/enrich.mjs, titleLevel in public/outcome.mjs). Words that could
// mean two levels are left out: "Responsable", "Gerente", "Jefe", "Chef", "expérimenté", "Experte".
const SIGNS = [
  ['internship', String.raw`(?<!buenas |mejores |(?:oficial|especialista|coordinadora?|gerente|jef[ea]|lider|analista) (?:de|en) )practicas?|practicantes?|becari[oa]s?|pasantes?|pasantias?|tirocin\w+|stagist[ai]|staz|stazyst\w+|praktyk[ai]?|praktykant\w*|harjoittelij\w+|harjoittelu|gyakornok\w*|stagiaires?|stagiairs?|estagiari\w+|examensarbeten?|(?:bachelor|master|diplom|abschluss)arbeit(?:en)?|afstudeer\w*|afstuderen|praktikplats|praktikplads|\w*praktik(?:um|ums|ant|anten|antin|antinnen)|studentische\w* (?:hilfskraft|mitarbeit\w+|aushilfe)|studenter?medhja?elper|studentermedarbejder|job etudiant\w*|(?:offre|sujet|poste|contrat|convention)s? de stage|en stage|(?<=(?:^| )- ?|[|:(/] ?)stage(?= ?(?:$|[-|:,)/(]|\d+ ?mois|20\d\d|h/f|f/h|m/f|pfe))`],
  ['apprentice', String.raw`(?<!(?:dozent\w*|trainer\w*|ausbilder\w*|lehrkraft|formateur|formatrice)\b.*)(?:umschulung|berufsausbildung|lehrausbildung|ausbildungsplatz)|apprenti(?:e|s|es)?|apprentissage(?! (?:automatique|profond|machine|par|statistique|supervise))|aprendiz(?:es)?|apprendist\w+|duale[ns]? (?:studium|studiengang)|dual(?:er|e|es)? studi?e(?:nt|ntin|nten|rende|render|renden)|lehrlinge?|lehre (?:als|zu[mr]?)|auszubildende\w*|azubis?|larling\w*|laerling\w*|leerling\w*|in opleiding|opleiding tot|werken (?:&|en) leren|leerwerk\w*|bbl`],
  ['mid-level', String.raw`semi[- ]?senior|pleno|plena|confirme(?:e|s|es)?|medior`],
  ['senior', 'starsz[yae]|seniora'],
  ['junior', String.raw`debutant(?:e|s|es)?|berufseinsteiger\w*|(?:hochschul|universitats)?absolvent(?:en|in|innen)?|jeunes? diplome\w*|recien (?:graduad|titulad|egresad)\w+|recem[- ]formad\w+|neolaureat\w+|neodiplomat\w+|nyexaminera\w*|nyuddannet\w*|nyutdannet\w*|mlodsz[yae]|vastavalmistu\w*`],
  ['director', String.raw`(?<!(?:assist\w*|assistenz|sekret\w*|secret\w*|segret\w*)\b.*)(?:directeur|directrice|directora|diretora?|direttore|direttrice|dyrektor|direktor(?:in)?|\w*johtaja|geschaftsfuhrer(?:in)?|bereichsleit(?:er|erin|ung)|abteilungsleit(?:er|erin|ung))`],
  ['part-time', String.raw`(?<!(?:vollzeit|voll-|voltijds?|voltijd|temps plein|completo|completa|heltid|full[- ]?time).*)(?:teilzeit|temps partiel|tiempo parcial|media jornada|medio tiempo|meio periodo|tempo parcial|deeltijds?|parttime|deltid|minijob(?:ber)?|geringfugig)(?!.*\b(?:vollzeit|temps plein|completo|completa|heltid|voltijds?|full[- ]?time)\b)`],
  ['fixed-term', String.raw`(?<!cdi ?[/|] ?|kyc ?[/&,] ?)cdd(?! ?[/|] ?cdi| ?[/&] ?kyc| (?:operations|analyst|knowledge|specialist|manager|officer|associate|reviewer|investigator|team|lead))|befristete?[rsnm]?|contrato temporal|\(temporal\)|- temporal$|temporari[oa]|tempo determinato|tijdelijke?|tidsbegransad\w*|vikariat|visstid\w*`],
].map(([to, src]) => [to, new RegExp(`(?<![a-z0-9])(?:${src})(?![a-z0-9])`)]);
// one of these is in every title with such a word: nearly every English title stops at this quick look
const MAY = /practic|becari|pasant|tirocin|stagi|staz|praktyk|harjoittel|gyakornok|estagiari|examensarb|(?:bachelor|master|diplom|abschluss)arb|afstude|praktik|studenti|studentm|studenterm|etudiant|stage|umschul|ausbildung|apprenti[^c]|apprenti$|apprend|aprendi|dual|lehr|auszubild|azubi|la?erling|larling|leerling|opleiding|leren|leerw|bbl|semi|plen[oa]|confirme|medior|starsz|seniora|debutant|absolvent|einsteig|jeune|recien|recem|neolaur|neodipl|nyexam|nyudd|nyutd|mlods|vastavalm|directeur|directric|directora|diret|dyrek|direktor|johtaja|geschaftsf|sleit|teilzeit|partiel|parcial|jornada|medio t|meio p|deeltijd|parttime|deltid|minijob|gering|cdd|befrist|temporal|temporari|determinato|tijdel|tidsbeg|vikar|visstid/;
const ACCENTED = [['senior', /\bsenior\b/, /\bsenior\b/i], ['junior', /\bjunior\b/, /\bjunior\b/i]]; // "Sênior", "Júnior"
/**
 * A title with the English words for its level and sort of job added at the end ("Prácticas Marketing" ->
 * "Prácticas Marketing internship"), or null when it has none in another language. said: English word -> the title's own.
 */
export function titleSigns(title) {
  const t = String(title || ''), f = fold(t), accents = f.length && f !== t.toLowerCase();
  if (!MAY.test(f) && !(accents && /\b(?:senior|junior)\b/.test(f))) return null;
  const said = new Map(); let text = t;
  for (const [to, re] of SIGNS) { const m = re.exec(f); if (m) said.set(to, t.length === f.length ? t.slice(m.index, m.index + m[0].length).trim() : m[0]); }
  if (said.has('apprentice') && f.search(SIGNS[1][1]) < f.search(SIGNS[0][1])) said.delete('internship'); // "Umschulung … mit Praktikum"
  if (accents) for (const [w, folded, own] of ACCENTED) if (!said.has(w) && folded.test(f) && !own.test(t)) said.set(w, t.length === f.length ? t.slice(f.indexOf(w), f.indexOf(w) + w.length) : w);
  if (said.has('mid-level')) { text = text.replace(/\bsemi[- ]?s[eé]nior\b/gi, ' '); if (/^semi/i.test(said.get('mid-level'))) said.delete('senior'); }
  return said.size ? { text: `${text} ${[...said.keys()].join(' ')}`, said } : null;
}
