// What application forms ask, as data. One list serves three places:
//  - the form reader (autofill.js), which gets it as an argument when it is injected, and compiles the patterns;
//  - "My details" in the options page, which shows the kinds you can save, in their groups;
//  - the panel, which names each kind in plain words.
//
// Each kind:
//   key    the name used everywhere (stored details use the same keys)
//   cls    what Lookout does with it:
//            fill       saved in My details and filled
//            needs      a question only you can answer (cover letter, "why us"): never invented, listed for you
//            left       personal or legal questions (date of birth, gender, ethnicity, disability, veteran status,
//                       citizenship, marketing opt-ins): never stored, never filled, listed as "left for you"
//            agreement  terms, consent, declarations: never ticked
//            never      passwords, one-time codes, card and bank numbers, government ID numbers: never stored,
//                       never filled, and their values are never recorded
//            file       a file to attach (extensions cannot attach files): pointed at
//   ac     autocomplete tokens (https://html.spec.whatwg.org/#autofill) that mean this kind; they decide on their own
//   words  label patterns per language, matched against the label made lower-case, without accents, with every run
//          of punctuation turned into one space. Add a language by adding a key (de, fr, es, ...) to `words`.
//   weak   patterns that count half, and only in a short label (six words at most)
//   not    patterns that rule this kind out for the text they match (e.g. "referrer's first name"); in a label, for the
//          whole field. A question that only mentions a detail ("where did you hear about this position?") or asks two
//          things ("authorised to work without sponsorship?") is left to you: a wrong answer is worse than none
//   by     'countries': answered from the two country lists in My details (workCountries, sponsorCountries), for the
//          country the question asks about; such a kind has no box of its own and is never saved
//   input  for My details: text, email, tel, url, yesno, number, textarea, lines
//
// Patterns are regular expressions written as strings (so the list can be passed into a page as plain data).
import { COUNTRIES, REGIONS } from './lib/countries.mjs';

// Someone else's name, email or phone: never fill yours there.
const OTHER_PERSON = '\\breferr|referee|\\breference\\b|emergency|recruiter|hiring manager|\\bmanager\\b|supervisor|spouse|parent|guardian|next of kin|employee who|friend|contact person|family member|relative|\\btheir\\b';
// Experience of any kind, not "of cloud development" or "as a DevOps engineer".
const ANY_EXP = '((professional|relevant|related|applicable|work|working|total|overall|industry|paid|full ?time|post ?graduate|post ?qualification|commercial|prior|job|employment) )*experience';

export const KINDS = [
  // ---------------------------------------------------------------- never: not stored, not filled, value not recorded
  { key: 'password', cls: 'never', label: 'Password', ac: ['current-password', 'new-password'], words: { en: ['password', 'passcode', '\\bpin\\b(?! ?code)'], de: ['passwort', 'kennwort'], fr: ['mot de passe'], es: ['contrasena'] } },
  { key: 'otp', cls: 'never', label: 'One-time code', ac: ['one-time-code'], words: { en: ['one ?time (code|password|passcode)', 'verification code', 'security code', '\\b2fa\\b', 'two ?(factor|step)', 'authenticator', '\\botp\\b', 'sms code', 'confirmation code'], de: ['bestatigungscode'] } },
  { key: 'card', cls: 'never', label: 'Card number', ac: ['cc-number', 'cc-csc', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-name', 'cc-type'], words: { en: ['card number', 'credit card', 'debit card', '\\bcvv\\b', '\\bcvc\\b', '\\bcsc\\b', 'card expir'] } },
  { key: 'bank', cls: 'never', label: 'Bank details', words: { en: ['bank account', 'account number', 'routing number', '\\biban\\b', '\\bswift\\b', '\\bbic\\b', 'sort code', '\\bifsc\\b'] } },
  { key: 'govId', cls: 'never', label: 'Government ID number', words: { en: ['social security', '\\bssn\\b', '\\bsin number', 'social insurance', 'national (id|identity|insurance)', 'passport (number|no\\b|#)', '\\bpassport\\b', 'aadhaa?r', '\\bpan (card|number|no\\b)', '^pan$', 'tax (id|identification|number|file)', '\\btin\\b', 'driver s? licen[cs]e', 'driving licen[cs]e', '\\bnric\\b', '\\bcpf\\b', '\\bcurp\\b', '\\bnin\\b', 'identity (card|number|document)', '\\bid (number|no\\b|card)', 'personnummer', 'steuer ?id'] } },
  { key: 'secretQuestion', cls: 'never', label: 'Security question', words: { en: ['security question', 'secret question', 'mother s maiden'] } },

  // ---------------------------------------------------------------- left for you: personal and legal, never stored
  { key: 'dob', cls: 'left', label: 'Date of birth', ac: ['bday', 'bday-day', 'bday-month', 'bday-year'], words: { en: ['date of birth', 'birth ?date', '\\bdob\\b', 'birthday', '\\bage\\b', 'how old', 'over (the age of )?18', 'at least 18'], de: ['geburtsdatum'], fr: ['date de naissance'], es: ['fecha de nacimiento'] } },
  { key: 'birthplace', cls: 'left', label: 'Place of birth', words: { en: ['(place|country|city|town|state) of birth', 'birth ?place', 'birth country', 'born in'] } },
  { key: 'gender', cls: 'left', label: 'Gender', ac: ['sex'], words: { en: ['\\bgender\\b', '\\bsex\\b', 'transgender', 'identify as (a )?(man|woman|male|female)'], de: ['geschlecht'], fr: ['\\bgenre\\b', '\\bsexe\\b'], es: ['\\bgenero\\b', '\\bsexo\\b'] } },
  { key: 'ethnicity', cls: 'left', label: 'Race or ethnicity', words: { en: ['\\brace\\b', 'ethnic', 'hispanic', 'latin[oxa]', 'heritage', '\\bcaste\\b', 'aboriginal', 'indigenous'] } },
  { key: 'veteran', cls: 'left', label: 'Veteran status', words: { en: ['veteran', 'military (service|status)', 'armed forces', 'national guard'] } },
  { key: 'disability', cls: 'left', label: 'Disability', words: { en: ['disabilit', 'disabled', 'handicap', 'impairment', 'accommodation'] } },
  { key: 'orientation', cls: 'left', label: 'Sexual orientation', words: { en: ['sexual orientation', '\\blgbt', 'sexuality'] } },
  { key: 'religion', cls: 'left', label: 'Religion', words: { en: ['religio', '\\bfaith\\b'] } },
  { key: 'marital', cls: 'left', label: 'Marital status', words: { en: ['marital', 'married', 'civil status'] } },
  { key: 'salutation', cls: 'left', label: 'Title (Mr, Ms, …)', ac: ['honorific-prefix'], words: { en: ['salutation', 'form of address', '^(name )?prefix$', 'honorific'], de: ['anrede'], fr: ['civilite'], es: ['tratamiento'] }, options: '^(mr|mrs|ms|miss|mx|dr|herr|frau|m|mme|sr|sra)$' },
  { key: 'citizenship', cls: 'left', label: 'Citizenship or nationality', words: { en: ['citizen', 'nationality', 'permanent resident', 'green card', 'country of origin'], de: ['staatsangehorigkeit'], fr: ['nationalite'], es: ['nacionalidad'] }, not: ['sponsor'] },
  { key: 'optin', cls: 'left', label: 'Marketing or talent-pool opt-in', words: { en: ['newsletter', 'marketing', 'keep me (informed|updated|posted)', 'talent (community|network|pool)', 'job alerts?', 'future (opportunities|openings|roles)', 'contact me about', 'promotional'] } },

  // ---------------------------------------------------------------- agreements: never ticked
  { key: 'agreement', cls: 'agreement', label: 'Agreement or consent', words: { en: ['\\bi (hereby )?(agree|accept|consent|acknowledge|certify|confirm|declare|understand|attest)', '\\b(agree|consent) to', 'terms (and|&) conditions', 'terms of (use|service)', 'privacy (policy|notice|statement)', '\\bconsent\\b', 'declaration', '\\bgdpr\\b', 'data (protection|processing|retention)', 'by (checking|ticking|submitting|clicking)', 'true (and|&) (complete|correct|accurate)', 'to the best of my knowledge', 'acknowledg'], de: ['einwillig', 'datenschutz', 'zustimm'], fr: ['j accepte', 'consentement'], es: ['acepto', 'consentimiento'] } },
  { key: 'signature', cls: 'needs', label: 'Signature', words: { en: ['signature', 'sign your (full )?name', '\\be ?sign', 'type your (full )?name to (sign|confirm|certify)'] } },

  // ---------------------------------------------------------------- files: pointed at, never attached
  { key: 'resume', cls: 'file', label: 'Résumé', words: { en: ['resume', '\\bcv\\b', 'curriculum'], de: ['lebenslauf'], fr: ['\\bcv\\b'], es: ['curriculum', 'hoja de vida'] } },
  { key: 'coverLetter', cls: 'needs', label: 'Cover letter', words: { en: ['cover ?letter', 'covering letter', 'motivation(al)? letter', 'letter of motivation'], de: ['anschreiben', 'motivationsschreiben'], fr: ['lettre de motivation'], es: ['carta de (presentacion|motivacion)'] } },

  // ---------------------------------------------------------------- questions only you can answer
  { key: 'whyCompany', cls: 'needs', label: 'A question in your own words', words: { en: ['\\bwhy\\b', 'what (excites|interests|attracts|motivates|draws) you', 'tell us (about|why|more)', 'additional information', 'anything else', '\\bdescribe\\b', '\\bexplain\\b', 'walk (us|me) through', 'what makes you', 'proudest', 'favou?rite project', 'in your own words', 'share (a|an|with us)'] } },

  // ---------------------------------------------------------------- filled from My details
  // name
  { key: 'firstName', cls: 'fill', group: 'name', label: 'First name', input: 'text', ac: ['given-name'], words: { en: ['first name', 'given name', 'forename', '\\bfname\\b', 'firstname'], de: ['vorname'], fr: ['prenom'], es: ['^nombres?$', '^primer nombre'] }, not: [OTHER_PERSON, 'preferred', 'nick', 'pronunc', '\\blast name', 'surname', 'family name'] },
  { key: 'middleName', cls: 'fill', group: 'name', label: 'Middle name', input: 'text', ac: ['additional-name'], words: { en: ['middle name', 'middle initial', '^mi$'] }, not: [OTHER_PERSON] },
  { key: 'lastName', cls: 'fill', group: 'name', label: 'Last name', input: 'text', ac: ['family-name'], words: { en: ['last name', 'surname', 'family name', '\\blname\\b', 'lastname'], de: ['nachname', 'familienname'], fr: ['nom de famille', '^nom$'], es: ['apellidos?'] }, not: [OTHER_PERSON, '\\bfirst\\b', '\\bgiven\\b'] },
  { key: 'preferredName', cls: 'fill', group: 'name', label: 'Preferred name', input: 'text', ac: ['nickname'], words: { en: ['preferred (first )?name', 'nick ?name', 'goes by', 'known as', 'chosen name', 'what (would you like|should) (us to|we) call you'] }, not: [OTHER_PERSON, 'pronunc'] },
  { key: 'fullName', cls: 'fill', group: 'name', label: 'Full name (if different from first + last)', input: 'text', ac: ['name'], words: { en: ['full name', 'legal name', '^(your |candidate |applicant )?name$', '^name (as|on)', '\\bfirst (name )?(and )?last name'], de: ['vollstandiger name', '^name$'], fr: ['nom complet'], es: ['nombre completo'] }, not: [OTHER_PERSON, 'company', 'school', 'university', 'pronunc', '^(?!.*\\bfirst (name )?(and )?last\\b).*(first|last|middle|given|family|preferred)', '(first|last|middle|given|family) name only'] },
  { key: 'pronouns', cls: 'fill', group: 'name', label: 'Pronouns', input: 'text', words: { en: ['\\bpronouns?\\b'] } },
  // contact
  { key: 'email', cls: 'fill', group: 'contact', label: 'Email', input: 'email', ac: ['email'], words: { en: ['e ?mail(?!ing)'], de: ['e ?mail adresse'], fr: ['courriel'], es: ['correo'] }, not: [OTHER_PERSON, 'alternat', 'secondary', 'employee', '\\b(work|business|company|corporate|university|college|school|student) e ?mail'] },
  { key: 'phoneCountryCode', cls: 'fill', group: 'contact', label: 'Phone country code', input: 'text', hint: 'For example +91 or +1', ac: ['tel-country-code'], words: { en: ['country (phone )?code', 'dial(l?ing)? code', 'phone (country|prefix)', 'calling code', 'country phone'], de: ['landesvorwahl', 'vorwahl'], fr: ['indicatif'], es: ['codigo de pais'] }, not: ['number'] },
  { key: 'phone', cls: 'fill', group: 'contact', label: 'Phone number (without the country code)', input: 'tel', ac: ['tel', 'tel-national', 'tel-local'], words: { en: ['phone', 'mobile', '\\bcell\\b', 'telephone', 'contact (number|no\\b)', '^tel$', 'whatsapp'], de: ['telefon', 'handy', 'mobil'], fr: ['telephone', 'portable'], es: ['telefono', 'celular', 'movil'] }, not: [OTHER_PERSON, 'type', 'extension', '^ext', 'device', '^(phone )?country code$', '^phone (country|prefix|code)', 'dial(l?ing)? code', 'calling code', 'mobile (app|dev|platform|engineer|game|web|product|experience|technolog|os\\b)', '\\bapps?\\b', 'employer', 'company', 'school', 'universit'] },
  // address
  { key: 'addressLine1', cls: 'fill', group: 'address', label: 'Address line 1', input: 'text', ac: ['address-line1', 'street-address'], words: { en: ['address ?(line )?1', 'street', '^address$', 'home address', 'mailing address', 'postal address', 'residential address', '^current address'], de: ['strasse', 'anschrift'], fr: ['adresse'], es: ['direccion'] }, not: ['e ?mail(?!ing)', 'web', 'url', '\\bip\\b', 'line ?2', 'address ?2', 'city|zip|postal code|\\bcep\\b|\\bstate\\b|\\bcountry\\b'] },
  { key: 'addressLine2', cls: 'fill', group: 'address', label: 'Address line 2', input: 'text', ac: ['address-line2', 'address-line3'], words: { en: ['address ?(line )?2', 'apartment', '\\bapt\\b', 'suite', '\\bunit\\b', '\\bflat\\b'] }, not: ['business', 'which', 'full (\\w+ ){0,2}address', 'including'] },
  { key: 'city', cls: 'fill', group: 'address', label: 'City', input: 'text', ac: ['address-level2'], words: { en: ['\\bcity\\b', '\\btown\\b'], de: ['\\bort\\b', '\\bstadt\\b', 'wohnort'], fr: ['\\bville\\b'], es: ['ciudad'] }, not: ['cities', 'willing', 'prefer', 'office', 'employer', 'company', 'school', 'universit'] },
  { key: 'state', cls: 'fill', group: 'address', label: 'State or region', input: 'text', ac: ['address-level1'], words: { en: ['\\bstate\\b', 'province', '\\bregion\\b', '\\bcounty\\b', 'prefecture'], de: ['bundesland'], fr: ['departement'], es: ['provincia', 'estado'] }, not: ['united states', 'country (or )?region', 'prefer', 'willing', 'plan to', 'work (from|location)', 'statement', 'status', 'state your', 'state why', '(please|kindly) state', '\\bvisa\\b', '\\bstate (health|govern|agenc|licen|law|tax|school|universit|certif|board|exam)', 'database', 'licen[cs]e', '\\bdriv'] },
  { key: 'postalCode', cls: 'fill', group: 'address', label: 'Postal code', input: 'text', ac: ['postal-code'], words: { en: ['\\bzip\\b', 'postal', 'post ?code', 'pin ?code'], de: ['postleitzahl', '\\bplz\\b'], fr: ['code postal'], es: ['codigo postal'] } },
  { key: 'country', cls: 'fill', group: 'address', label: 'Country you live in', input: 'text', hint: 'Its name, for example India', ac: ['country', 'country-name'], words: { en: ['country', 'country of residence'], de: ['\\bland\\b'], fr: ['\\bpays\\b'], es: ['\\bpais\\b'] }, not: ['code', 'countries', 'citizen', 'national', 'birth', 'origin', 'phone', 'dial', 'work in', 'authori', 'where the (job|role|position)', 'sponsor'] },
  { key: 'location', cls: 'fill', q: true, group: 'address', label: 'Location (if not "City, Country")', input: 'text', words: { en: ['current location', '^location', 'where are you (currently )?(based|located)', 'based in', 'place of residence', 'current city'], de: ['standort', 'wohnort'] }, not: ['willing', 'prefer', 'relocat', 'office', 'job location', '^(are|do|is|will|would|can|have|did) '] },
  // links
  { key: 'linkedin', cls: 'fill', group: 'links', label: 'LinkedIn', input: 'url', words: { en: ['linked ?in'] }, not: ['hear about', '(how|where) did you', '\\bwhich\\b'] },
  { key: 'github', cls: 'fill', group: 'links', label: 'GitHub', input: 'url', words: { en: ['git ?hub'] }, not: ['experience', 'years', '\\bwhich\\b'] },
  { key: 'portfolio', cls: 'fill', group: 'links', label: 'Portfolio or website', input: 'url', hint: 'Left empty, forms get your GitHub address', ac: ['url'], words: { en: ['portfolio', 'personal (web ?)?site', 'web ?site', 'home ?page', '^(\\w+ ){0,3}blog( url| link| address)?$', '^url$', 'personal (url|link)'], de: ['webseite'], fr: ['site web'], es: ['sitio web'] }, not: ['linked ?in', 'git ?hub', 'company', 'employer s', 'other', '(how|where) did you', '\\bwhich\\b', '\\bour\\b'] },
  { key: 'otherLink', cls: 'fill', group: 'links', label: 'Other link', input: 'url', words: { en: ['other (web ?site|links?|urls?|profiles?)', 'additional (links?|urls?)', 'any other (links?|urls?)', 'twitter', '\\bx com\\b'] } },
  // work
  { key: 'currentCompany', cls: 'fill', group: 'work', label: 'Current company', input: 'text', ac: ['organization'], words: { en: ['current (company|employer|organi[sz]ation)', 'present employer', 'most recent (company|employer)', 'company name', '^employer( name)?$', '^company$', '^org$'], de: ['arbeitgeber'], fr: ['entreprise actuelle', 'employeur'], es: ['empresa actual'] }, not: ['why', 'about', 'hear', 'previous', 'past', OTHER_PERSON, 'school', 'universit', 'website', 'e ?mail', 'phone', 'address', 'notice', '\\b(with|at|from|leave|leaving) your\\b', 'how (long|many|much)', 'reason', '\\b(title|role|position)\\b'] },
  { key: 'currentTitle', cls: 'fill', group: 'work', label: 'Current job title', input: 'text', ac: ['organization-title'], words: { en: ['current (job )?(title|role|position|designation)', 'job title', 'designation', '^title$', '^(your )?role$', 'most recent (title|role|position)'], de: ['berufsbezeichnung', '^(aktuelle )?position$'], fr: ['poste actuel', 'intitule'], es: ['cargo actual'] }, weak: { en: ['\\btitle\\b', '\\bposition\\b'] }, not: ['applying', 'apply', 'applied', 'interest', 'desired', 'preferred', 'which (position|role)', '\\b(this|the|open) (position|role)', '(position|role) (type|start|date)', '\\b(in|at|during|with|from) your\\b', 'how (long|many|much)', 'reason', 'thesis', 'paper', 'publication', 'project', 'course', 'book', OTHER_PERSON, '^(mr|mrs|ms|miss|dr)\\b', 'salutation'] },
  { key: 'yearsExp', cls: 'fill', q: true, group: 'work', label: 'Years of experience', input: 'number', words: { en: ['years (of )?' + ANY_EXP, 'experience (in )?years', 'total experience', '^experience$'], de: ['berufserfahrung', 'jahre erfahrung'], fr: ['annees d experience'], es: ['anos de experiencia'] }, not: ['\\bwith\\b', '\\bwithin\\b', '\\busing\\b', '\\bas (?!per\\b|of\\b)', '\\bin (?!total|years)', '(experience|have) (of|on|at|doing|selling)\\b', 'managing', 'leading', 'managed'] },
  { key: 'noticePeriod', cls: 'fill', q: true, group: 'work', label: 'Notice period', input: 'text', hint: 'For example 30 days, or Immediately', words: { en: ['notice period', '^notice$', 'how soon can you (start|join)', 'earliest (possible )?start', 'when (can|could) you (start|join)', 'availability to start', 'joining (time|date)', 'available to start'], de: ['kundigungsfrist'], fr: ['preavis'], es: ['preaviso'] }, not: ['finish', 'end date'] },
  { key: 'currentSalary', cls: 'fill', q: true, group: 'work', label: 'Current salary', input: 'text', hint: 'With the currency, for example 12 LPA or €60,000', words: { en: ['current (annual )?(salary|ctc|compensation|pay|base|package)', 'present (salary|ctc)', '^ctc$', '^current ctc'], de: ['aktuelles gehalt'], fr: ['salaire actuel'], es: ['salario actual'] }, not: ['requirement', 'expect', 'desired', 'currency of'] },
  { key: 'expectedSalary', cls: 'fill', q: true, group: 'work', label: 'Expected salary', input: 'text', hint: 'With the currency', words: { en: ['expected (annual )?(salary|ctc|compensation|pay|package)', 'salary expectation', 'desired (salary|compensation|pay)', 'compensation expectation', 'salary requirement', 'expected ctc', '^salary$', 'what salary'], de: ['gehaltsvorstellung', 'gehaltswunsch'], fr: ['pretentions salariales', 'salaire souhaite'], es: ['expectativa salarial', 'salario deseado'] }, not: ['currency of', '(hourly|monthly|annually|yearly) or (hourly|monthly|annually|yearly)', '(does|do|if) (this|that|the) (\\w+ ){0,3}align', 'comfortable', 'does (this|that)', 'is (this|that)', 'meets? your', 'superannuation'] },
  // work authorisation
  { key: 'workCountries', cls: 'fill', group: 'auth', label: 'Countries you may work in', input: 'text', hint: 'Separated by commas. Forms are answered for the country they ask about', words: {} },
  { key: 'sponsorCountries', cls: 'fill', group: 'auth', label: 'Countries where you need visa sponsorship', input: 'text', hint: 'Or: Every other country. One on neither list is left to you', words: {} },
  { key: 'workFree', cls: 'fill', q: true, by: 'countries', label: 'Are you authorised to work there without sponsorship?', words: { en: ['\\b(are|do) you (\\w+ ){0,3}(authori[sz]ed|eligible|entitled|permitted|allowed|able|have (\\w+ ){0,4}(right|authori[sz]ation|permission|permit))\\b.*\\bwork\\b.*\\bwithout\\b.*\\bspons[oe]r'] }, not: ['without (\\w+ ){0,3}visa (or|and)\\b', 'indefinit', 'unrestricted', 'restriction', 'minimum', 'expir', 'basis', 'status', '\\bselect\\b', '\\bwhich (of|one|countr|location|state|option|statement|best)', 'citizen', 'resident', '\\b(living|located|based) in\\b', 'contractor', '\\bconfirm\\b', '\\bcertify\\b', 'acknowledge'] },
  { key: 'workAuth', cls: 'fill', q: true, by: 'countries', label: 'Are you authorised to work where the job is?', words: { en: ['authori[sz]ed to work', 'legally (authori[sz]ed|allowed|eligible|permitted|able) to work', 'eligib(le|ility) to work', 'right to work', 'work (permit|authori[sz]ation)', 'permission to work', 'entitled to work'], de: ['arbeitserlaubnis'], fr: ['autorisation de travail'], es: ['permiso de trabajo'] }, not: ['spons[oe]r', 'without', 'unrestricted', 'indefinite', '^(please )?(what|which)\\b', 'basis (of|for)', 'expir', 'validity', 'details', 'status', '(the|what|which) type of', '\\b(need|require)s? (a |an |any )?(work|employment) (permit|authori)', '\\b(are|do) you (currently |already |presently )?(live|living|reside|residing|based|located)\\b'] },
  { key: 'sponsorship', cls: 'fill', q: true, by: 'countries', label: 'Will you need visa sponsorship?', words: { en: ['spons[oe]r', 'require (a )?visa', 'need (a )?visa', 'visa support', 'immigration (support|assistance)'], de: ['visum'], fr: ['parrainage'], es: ['patrocinio'] }, not: ['^(?!.*\\b(will|do|would) you (now |or |at |any |time |will |you |in |the |future |currently |ever |later |and |point )*(require|need)\\b).*\\bwithout\\b', '^(?!.*\\b(will|do|would) you\\b).*(not|don t|doesn t) (need|require)', 'not (allowed|available|offered)', 'does your (current )?(right|visa|permit|work)', 'basis (of|for)', 'when (does|will)', '(the|what|which) type of', '^(please )?(what|which)\\b', '^if you (will |do )?(need|require)'] },
  { key: 'relocate', cls: 'fill', q: true, group: 'auth', label: 'Are you willing to relocate?', input: 'yesno', words: { en: ['relocat', 'willing to move', 'open to moving'], de: ['umzug', 'umziehen'], fr: ['demenager', 'mobilite'], es: ['reubic', 'mudarte'] }, not: ['^(?!.*\\b(willing|open|able|ready) to (relocat|move)).*relocation (assistance|support|package|help|costs?|expenses?|allowance|benefit|budget|bonus|reimburse)', '\\b(need|have|planning|plan) to (relocate|move)', '\\b(need|require) (any )?relocat', 'are you relocating', '\\bwhere\\b(?! (this|the))', '\\bwhich\\b', 'cost of'] },
  // education
  { key: 'degree', cls: 'fill', group: 'education', label: 'Highest degree', input: 'text', hint: 'For example Bachelor’s, Master’s, PhD', words: { en: ['highest (level of )?(education|degree|qualification)', '^degree', 'degree (type|level|obtained)', 'education level', 'level of education', 'highest qualification'], de: ['abschluss'], fr: ['diplome'], es: ['titulo'] }, weak: { en: ['qualification'] }, not: ['field', 'major', 'subject', 'discipline', 'school', 'universit', 'college', 'year', 'grade', '\\bgpa\\b', 'date', 'meet', 'minimum', '^(do|have|are) you', 'goals', 'programme'] },
  { key: 'school', cls: 'fill', group: 'education', label: 'School or university', input: 'text', words: { en: ['school', 'universit', 'college', 'institution', 'institute', 'alma mater'], de: ['hochschule', 'universitat'], fr: ['ecole', 'universite'], es: ['universidad'] }, not: ['graduat', 'year', '\\bgpa\\b', 'grade', 'degree', 'field', 'major', 'date', 'high school', 'secondary school', '\\bteach', 'e ?mail', 'phone', 'address', 'web ?site'] },
  { key: 'fieldOfStudy', cls: 'fill', group: 'education', label: 'Field of study', input: 'text', words: { en: ['field of study', '\\bmajor\\b', 'discipline', 'area of study', 'speciali[sz]ation', 'course of study', '^subject$', '^(branch )?stream$'], de: ['studiengang', 'studienfach'], fr: ['filiere', 'domaine d etudes'], es: ['carrera', 'especialidad'] }, not: ['degree (and|or)\\b', '(and|or) degree'] },
  { key: 'gradYear', cls: 'fill', group: 'education', label: 'Graduation year', input: 'number', words: { en: ['graduation (year|date)', 'year of (graduation|passing|completion)', 'grad(uation)? year', 'passing year', 'completion (year|date)', 'class of', 'expected graduation'], de: ['abschlussjahr'], fr: ['annee d obtention'], es: ['ano de graduacion'] }, not: ['high school', 'secondary school'] },
  { key: 'grade', cls: 'fill', group: 'education', label: 'Grade (GPA, CGPA or percentage)', input: 'text', words: { en: ['\\bc?gpa\\b', 'grade point', '^grade$', 'final grade', '^(\\w+ ){0,2}percentage( of marks| obtained| scored)?$', '\\bmarks\\b', 'class rank'], de: ['abschlussnote', '^note$'], fr: ['^mention$'], es: ['promedio'] }, not: ['high school', 'secondary school', 'minimum', 'at least'] },
  // other
  { key: 'skills', cls: 'fill', group: 'other', label: 'Skills', input: 'textarea', hint: 'Separated by commas', words: { en: ['^skills', 'key skills', 'technical skills', 'technologies', 'tech stack', 'programming languages', 'competenc'], de: ['kenntnisse', 'fahigkeiten'], fr: ['competences'], es: ['habilidades'] }, not: ['describe', 'which of', 'how many', 'years'] },
  { key: 'howHeard', cls: 'fill', q: true, group: 'other', label: 'How you heard about roles', input: 'text', hint: 'For example LinkedIn', words: { en: ['how did you (hear|find|learn|come across)', 'where did you (hear|find|see|learn)', 'hear about', 'referral source', '^source$', 'how did you discover'], de: ['wie (haben|sind) sie'], fr: ['comment avez vous'], es: ['como te enteraste'] }, not: ['name of', 'who referred', 'employee', '(job|us|role|position|opportunity) other$'] },
];

// The groups of My details, in the order the options page shows them.
export const GROUPS = [
  { id: 'name', label: 'Name' },
  { id: 'contact', label: 'Contact' },
  { id: 'address', label: 'Address' },
  { id: 'links', label: 'Links' },
  { id: 'work', label: 'Work' },
  { id: 'auth', label: 'Work authorisation' },
  { id: 'education', label: 'Education' },
  { id: 'other', label: 'Other' },
];

/** Everything the form reader is given: the kinds, and the names of countries and regions ("the EU"). */
export const FORM_VOCAB = { kinds: KINDS, countries: COUNTRIES.map(([name, alts]) => [name, alts]), regions: REGIONS };

/** The kinds you can save in My details. Everything else is refused. */
export const SAVED = KINDS.filter(k => k.cls === 'fill' && !k.by);
export const STORABLE = SAVED.map(k => k.key);
export const kindOf = key => KINDS.find(k => k.key === key) || null;
/** A plain name for a kind, for the panel and the record. */
export const kindLabel = key => kindOf(key)?.label?.replace(/ \(.*\)$/, '') || (key === 'other' ? 'Other question' : key);
/** Kinds whose values are never written into the record of what a form asked. */
export const UNRECORDED = KINDS.filter(k => k.cls === 'never' || k.cls === 'left').map(k => k.key);
