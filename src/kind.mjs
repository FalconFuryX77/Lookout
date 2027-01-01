// What a role is (RULES.md 4.2): one decision gives the kind of work and whether it is computing work, yes, no or
// unsure (cs: true | false | null). Every kind is computing or not (public/filters.mjs FIELDS), so a role can never be
// "Sales" and computing at once.
//
// The order, first rule that settles it wins:
//   R-4.2-02 clean the title and cut it into the primary part (the first part with a job noun) and the qualifier;
//   R-4.2-03 Rule A, another profession in the primary part: not computing (a computing job noun after it wins);
//   R-4.2-04 Rule B, a computing job noun: computing, with the most specific kind;
//   R-4.2-05 Rule C, a physical or other professional domain: not computing (a strong computing word beats it);
//   R-4.2-06 Rule D, a bare computing word with a job noun that can carry it, then the qualifier;
//   R-4.2-07 Rule E, business words with a desk or manager job noun: not computing;
//   R-4.2-08 Rule F, pre-sales and solutions roles: software words or physical words in the title;
//   R-4.2-09 Rule G, the posting's department line or word balance;
//   R-4.2-10 Rule H, sure skills from the title or requirement lines, then the company's other roles;
//   R-4.2-11 Rule I, unsure, with the best-guess kind.
// Only rules that read the title may answer no (ruling H): the posting, the skills and the company may only move a
// role to computing or leave it unsure. Every answer carries a reason line ("why").
//
// Built from the design review's measured classifier, with its later concession (rule H) and what
// the interim filter (commit 6e10665) got right: "front end" of a wafer line, selling titles, the trades list.
import { FIELDS, COMPUTING_KINDS } from '../public/filters.mjs';
import { skillInfo } from '../public/skills.mjs';
import { englishTitle } from './titles.mjs';

export const FIELD_OF = Object.fromEntries(Object.entries(FIELDS).flatMap(([f, l]) => l.map(k => [k, f])));
/** Raised whenever the rules below change, so stored roles are labelled again and the scope re-run (src/store.mjs). */
export const CS_RULES = 4;

// ---------------------------------------------------------------- R-4.2-02 cleaning the title
const SWAPS = [
  [/\b(ingenieur|ingeniero|ingegnere|engenheir[oa]|ingenieur\(e\)|ingenieure?|inzynier|ingenjor|ingenior)s?\b/g, 'engineer'],
  [/\b(developpeur|developpeuse|desarrollador[a]?|sviluppatore|ontwikkelaar|entwickler(in)?|programmeur|programmeuse|programador[a]?|desenvolvedor[a]?)\b/g, 'developer'],
  [/\b(logiciel|logiciels)\b/g, 'software'], [/\b(donnees|datos|dados)\b/g, 'data'],
  [/\b(securite|seguridad|seguranca|sicherheit|cybersecurite)\b/g, 'security'], [/\b(informatique|informatica|informatik)\b/g, 'it'],
  [/\b(stagiaire|praktikant(in)?|werkstudent(in)?|estagi[oa]rio|estagio|pasante|tirocinio|tirocinante|alternance|alternant|stage|stagiair)\b/g, 'intern'],
  [/\b(analyste|analista|analist)\b/g, 'analyst'], [/\b(architecte|arquitecto|architetto)\b/g, 'architect'], [/\b(chef de projet|gestor de proyectos)\b/g, 'project manager'],
  [/\b(technicien|tecnico|techniker)\b/g, 'technician'], [/\bia\b/g, 'ai'], [/\b(consultor|consulente|berater(in)?)\b/g, 'consultant'],
];
/** The title in lower case, accents and gender tags gone, job nouns in English, short forms written out. */
export const cleanTitle = (title = '') => clean(englishTitle(lower(title))); // (R-4.1-25)
const lower = title => String(title).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function clean(t) {
  t = t.replace(/\((?:m|w|f|h|d|x|nb|all genders?|mensch|human)(?:\s*[/|,]\s*(?:m|w|f|h|d|x|nb|div))*\)|\b[mfhwdx]\s*\/\s*[mfhwdx](?:\s*\/\s*[mfhwdx])?\b|\b(?:cdi|cdd)\b|\[[^\]]*\d[^\]]*\]|\br\d{3,}\b/g, ' ');
  for (const [re, to] of SWAPS) t = t.replace(re, to);
  t = t.replace(/\bsr\b\.?/g, 'senior').replace(/\bjr\b\.?/g, 'junior').replace(/\beng\b\.?|\bengr\b\.?/g, 'engineer').replace(/\bdev\b(?!\w)/g, 'developer').replace(/\bswe\b|\bsde\b/g, 'software engineer');
  // "front end" and "back end" of a wafer fab line are not web work (the interim filter's tradeSense)
  if (/\b(wafer|fab|fabrication|semiconductor process|assembly and test|packaging)\b/.test(t)) t = t.replace(/\b(?:front|back)[- ]?end\b(?!\s+(?:engineer|developer|software|web))/g, ' ');
  return t.replace(/[–—]/g, ' - ').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- word lists
// Rule A: professions that are not computing whatever the title mentions. [kind, pattern]
const PROFESSION = [
  ['HR / Recruiting', /\b(recruit\w*|sourcer|talent (?:acquisition|partner|advisor|lead|manager|specialist|scout)|(?<![/\d])hr\b|human resources|people (?:ops|operations|partner|generalist|business partner|specialist)|payroll)\b/],
  ['Sales', /\b(account executive|acount executive|account manager|account director|sales\b(?! engineer| solutions? engineer| operations engineer| systems engineer| engineering)|sdr|bdr|business development|business developer|inside sales|channel (?:manager|partner)|partner manager|key account|client director|client partner|relationship manager|gtm (?:academy|lead|manager|specialist)|vendas|ventas|vertrieb)\b/],
  ['Marketing', /\b(paid search|(?<!technical )writer\b|marketing|marketer|seo\b(?! engineer)|content (?:creator|writer|strategist|manager|specialist|marketing|designer|editor|lead)|copywriter|social media|community (?:manager|lead|specialist|support)|communications(?! (?:systems|engineer|network))|public relations|\bpr\b|brand (?:manager|strategist|lead|director)|growth (?:marketing|manager|lead|strategist|specialist|associate|hacker)|videographer|filmmaker|journalist|reporter|editor\b|influencer|events? (?:manager|coordinator))\b/],
  ['Customer Success', /\b(customer (?:success|support|service|care|experience)(?! engineer)|client (?:success|services|support)|call center|contact center|kundenservice|service client|patient experience)\b/],
  ['Finance', /\b(accountant|accounting|tributari\w*|fiscal\b|bookkeep\w*|fp&a|financial (?:analyst|planning|controller|reporting|manager|advisor)|treasury|controller|controlling|tax\b|auditor\b|audit (?:analyst|associate|manager|senior)|credit (?:analyst|analytics|risk|policies|policy|strategy)|fraud|investigat\w+|underwriter|actuar\w*|investment (?:analyst|banking|associate)|banker|wealth|private equity|venture capital|cost control|revenue analyst|billing specialist|collections|cfo\b|finance\b(?! engineer| systems| data| platform))\b/],
  ['Legal', /\b(lawyer|attorney|counsel\b|paralegal|legal\b|litigation|privacy counsel|contracts manager)\b/],
  ['Biotech / Life Sciences', /\b(surgical|(?:medical|dispute|billing|clinical) coding|coding and billing|coder\b|nurse|nursing|physician|doctor|dentist|dental|pharmacist|pharmacovigilance|therapist|pediatrician|clinician|medical (?:coder|dispatcher|assistant|director|science liaison|writer)|caregiver|clinical (?:research|trial|associate|specialist|nurse)|lab (?:technician|assistant)|biologist|pharmacolog\w*|chemist\b|microbiolog\w*|veterinar\w*)\b/],
  ['Operations', /\b(executive assistant|administrative assistant|office (?:manager|coordinator|administrator)|receptionist|chief of staff|procurement|purchasing|buyer|sourcing (?:manager|specialist|lead|director)|supply chain (?:manager|planner|analyst|specialist|intern)|logistics|warehouse|inventory|fulfillment|dispatcher|scheduler|planner\b|catering|cook|chef|barista|cashier|retail|store (?:manager|associate)|driver\b(?! (?:engineer|developer|development|software))|courier|(?<!service )delivery associate|janitor|housekeep\w*|(?<!\b(?:information|it|cyber|systems|data|cloud|application|network)\s(?:systems\s)?)security (?:guard|officer)|teacher|tutor|lecturer|coach\b|translator|interpreter|transcription|data entry|product data|patrol|cleaning|cleaner|operative|labou?rer|groundworker|(?<!data |cyber |it |network )guard\b|(?:logistics|fulfillment|supply chain|transportation) network|non-it|real estate|property manager|insurance agent|groomer|escort|streife|security agent|residential security)\b/],
  ['Design', /\b((?:product|ux|ui|ui\/ux|ux\/ui|visual|graphic|brand|interaction|motion|web|game|level|narrative|conversational|service|industrial|interior|fashion|instructional|sound) designer|designer\b(?! engineer)|ux (?:research|writer)|animator|animation|artiste|illustrator|3d artist|concept artist|artist\b|art director|creative director)\b/],
  ['Product', /\b(product (?:manager|owner|lead|director|management)(?!.*\b(?:technical|platform|api|developer|data|ai|ml|machine learning|infrastructure)\b)|head of product|vp,? product|\bapm\b)\b/],
];
const PROFESSION_MORE = [
  // paid AI work: people paid to write, rate or record for AI models; computing only when the domain is code (D9)
  ['Other', /\b(language specialist|l2 expertise|native \w+ speakers?|\w+ speakers?\b|ai (?:data |research )?(?:contributor|trainer|tutor|rater|evaluator|annotator)|evaluator\b|data contributor|research contributor|labell?ing|annotat\w+|quality rater|rater\b|ai training|train ai|help train|record videos?|ai expert|subject matter expert|creative intelligence|voice data|data collection)\b/],
  ['Operations', /\b((?:physical|transportation|aviation|national|homeland|global health|health|food|loss prevention|corporate|global|site|campus|event|executive|facility) security|(?<!\b(?:information|it|cyber|systems|data|cloud|application|network)\s(?:systems\s)?)security (?:guard|officer|supervisor|patrol|screener|shift|director|manager)(?!.*\b(?:cyber|information|it|cloud|application|engineering)\b)|field supervisor|transformation (?:lead|partner|consultant|manager|director|associate|analyst|specialist)|management consultant|strategy (?:consultant|manager|director|lead|associate|analyst)|strategist|industry executive|head of talent|program officer|coordinator|co-ordinator|environmental health|health,? safety|\behs\b|sustainability|cutover manager(?!.*\b(?:sap|erp|it)\b)|job fair|governance (?:manager|director|lead|officer))\b/],
  ['Product', /\b(program manager(?!.*\b(?:technical|engineering|software|it|cloud|data|ai|infrastructure|platform|security)\b)|project manager(?!.*\b(?:technical|engineering|software|it|cloud|data|ai|infrastructure|platform|security|sap|erp|digital|technology|systems?)\b))\b/],
];
const JOB_NOUN = /\b(engineer\w*|developer|scientist|analyst|architect|programmer|administrator|technician|designer|specialist|consultant|manager|researcher|recruiter|accountant|executive|representative|assistant|coordinator|officer|director|lead|associate|partner|agent|buyer|planner|clerk|nurse|teacher|writer|editor|marketer|controller|auditor|underwriter|banker|lawyer|attorney|counsel|investigator|trainer|tutor|rater|evaluator|annotator|contributor|expert|speakers?)\b/;
const JOB_NOUN_END = /(engineer\w*|developer|scientist|analyst|architect|programmer|administrator|technician|researcher)$/;
const CODE_DOMAIN =/\b(coding|code|software|programming|python|javascript|typescript|java|c\+\+|golang|rust|sql|developer|engineer)\b/;
// Rule B: job nouns that are computing whatever else the title says. [kind, pattern]
const SURE = [
  ['AI / ML', /\b(machine learning (?:engineer|scientist|researcher|developer|intern|infrastructure|platform)|ml (?:engineer|scientist|researcher|ops|infrastructure|platform|intern)|mlops|ai (?:\/ ?ml )?(?:engineer|developer|researcher|scientist|architect|software engineer|platform engineer|infrastructure engineer|engineering)|aiml (?:engineer|lead|developer)|ai\/ml|llm (?:engineer|developer|researcher)|(?:genai|generative ai|agentic ai|applied ai|conversational ai) (?:engineer|developer|specialist|architect)|deep learning|computer vision|\bnlp\b|natural language processing|reinforcement learning|robot learning|foundation models?|prompt engineer\w*|inference engineer|applied scientist)\b/],
  ['Data Science', /\b(data scien\w*|decision scien\w*|bioinformatic\w*|computational (?:biolog\w*|chemist\w*|scientist|science))\b/],
  ['Data Engineering', /\b(data engineer\w*|big data|data architect|database (?:engineer|administrator|developer|architect|designer)|\bdba\b|analytics engineer|etl (?:developer|engineer)|data (?:platform|infrastructure|pipeline|integration|warehouse|warehousing) (?:engineer|architect|developer|lead))\b/],
  ['Data Analytics', /\b(data governance|data management|data analyst|data analytics|bi (?:analyst|developer|engineer)|business intelligence|power bi|tableau developer|product analyst|product analytics|reporting analyst|analytics (?:analyst|intern|manager|lead)|insights analyst)\b/],
  ['Security', /\b(cyber\s?security|cyber\b|appsec|infosec|information security|security (?:engineer|architect|analyst|researcher|operations|consultant|specialist|administrator|software|delivery|grc)|(?:cloud|application|network|product|offensive|endpoint|identity|it|data|ai|platform|infrastructure|detection) security|penetration test\w*|pentest\w*|red team|soc (?:analyst|team|lead|engineer|manager)|threat (?:intel\w*|hunt\w*|detection|research)|security compliance|vulnerability|cryptograph\w*|devsecops|iam engineer|grc\b|governance,? risk,? (?:and |& )?compliance)\b/],
  ['DevOps / Cloud', /\b(devops|site reliability|\bsre\b|cloud (?:engineer|architect|infrastructure|platform|operations|solutions? architect|developer|administrator|consultant)|platform engineer\w*|release engineer|kubernetes|infrastructure (?:engineer|architect|developer)(?! (?:civil|energy|transport))|production engineer, (?:infra|cloud)|observability engineer|build (?:and|&) release)\b/],
  ['QA / Testing', /\b(qa (?:engineer|automation|analyst|tester|lead|intern)|sdet|software (?:test|tester|qa|quality)|test automation|automation test\w*|quality assurance engineer|developer in test|qa (?:manual|engineer\w*|analyst|tester|specialist|automation|lead|intern|pleno|senior|junior))\b/],
  ['Mobile', /\b(ios|android|mobile (?:engineer|developer|software|application developer|app)|react native|flutter)\b/],
  ['Frontend', /\b(front[- ]?end (?:engineer|developer|software|web|ui|architect|lead|intern)|ui engineer|ui developer|web developer|web engineer|react developer|angular developer|frontend\b)\b/],
  ['Backend', /\b(back[- ]?end|api engineer|server[- ]side)\b/],
  ['Full-stack', /\b(full[- ]?stack)\b/],
  ['Embedded / Firmware', /\b(embedded|firmware|kernel engineer|device drivers?|bsp\b|linux kernel)\b/],
  ['Chip Design', /\b(rtl|asic|fpga|vlsi|soc (?:design|architect|verification)|design verification|\bdv engineer|physical design|post[- ]silicon|pre[- ]silicon|silicon (?:design|validation|architect\w*|engineer)|chip design|digital (?:ic )?design|computer architect\w*|cpu (?:design|architect)|gpu (?:design|architect)|\bdft\b|emulation engineer|verilog)\b/],
  ['Robotics & Autonomy', /\b(robotics (?:software|engineer|developer|scientist|researcher|intern)|autonomy (?:engineer|intern|software)|perception|motion planning|state estimation|sensor fusion|slam\b|self-driving|autonomous (?:vehicle|driving|systems) (?:engineer|software|developer))\b/],
  ['Quant', /\b(quant (?:developer|researcher|trader|analyst|engineer|dev|research|trading)|quantitative (?:developer|engineer|researcher|research|trader|trading|strategist|analyst)(?! (?:intelligence|consumer|user|ux))|algo(?:rithmic)? trad\w*|systematic trading|trading systems)\b/],
  ['IT & Support', /\b(fachinformatiker\w*|it (?:support|specialist|engineer|administrator|technician|analyst|manager|director|operations|service|infrastructure|systems|helpdesk|help desk|lead|intern|project manager|coordinator)|head of it|help ?desk|service desk|desktop support|systems? administrator|sysadmin|linux administrator|(?:cloud|azure|aws|windows|database|m365) administrator|(?:computer|pc|desktop|it|hardware) technician|it field services?|network (?:engineer|administrator|admin|architect|technician)|technical support (?:engineer|specialist|analyst)|support engineer|servicenow|active directory|endpoint (?:engineer|management)|data cent(?:er|re) (?:technician|engineer|operations)|noc (?:engineer|analyst|technician)|information systems|information technology|gitlab administrator|identity management)\b/],
  ['Tech Consulting', /\b((?:sap|erp|oracle|salesforce|servicenow|workday|dynamics|d365|netsuite|guidewire|opentext|ecm|genesys|cloud|data|database|cyber\s?security|security|it|technology|technical|digital|integration|devops|aws|azure|gcp|crm|mdm|master data|data migration|software|systems?|bi|analytics|ai|tech) (?:(?!sales|recruit\w*|talent|vendas|ventas)\w+ )?(?:consult\w*|advis\w*)|technical consultant|technology consultant|functional consultant|techno[- ]functional|oracle fusion|implementation (?:engineer|consultant|specialist|analyst|lead)|(?:salesforce|sap|oracle|servicenow|workday|dynamics|crm|erp|it|systems|technical|digital) (?:business )?analyst|sap\b|abap|d365\b|salesforce (?:developer|administrator|admin|architect)|dynamics 365|ms dynamics)\b/],
  ['Solutions & Pre-sales', /\b(sales engineer|solutions? engineer|pre-?sales|presales|solutions? consultant|customer engineer|technical account manager|forward[- ]deployed|developer (?:advocate|relations|experience)|devrel|field (?:cto|engineer)|account engineer|value engineer)\b/],
  ['Technical Program / Product', /\b(technical (?:program|product|project) manager|tpm\b|product manager,? (?:technical|platform|api|developer|data|ai|ml|machine learning|infrastructure)|(?:platform|api|developer|data|ai|ml|infrastructure) product manager)\b/],
  ['Software Engineering', /\b(software|developer|programmer|programming|member of (?:the )?technical staff|technical staff|founding engineer|engineering manager|head of engineering|vp,? engineering|director,? (?:of )?engineering|cto\b|tech lead|solutions? architect|software architect|enterprise architect|technical architect|application architect|game (?:engineer|programmer)|gameplay (?:engineer|programmer)|graphics (?:engineer|programmer)|compiler|web3|blockchain|smart contract|java\b|\.net\b|python\b|golang|cobol|rust (?:engineer|developer)|integration (?:developer|architect)|automation developer|rpa\b|uipath|low[- ]code|guidewire|computer scien\w*)\b/],
];
// Rule C: domains of physical or other professional work. [kind, pattern]
const PHYSICAL = [
  ['Manufacturing', /\b(wafer|fab(?:rication)?\b|weld\w*|machinist|machining|casting|composites?|assembl\w*|manufacturer|production (?:technician|operator|associate|supervisor|engineer)(?!.*\b(?:infra|cloud|sre|devops|software|dev|python|reliability)\b)|manufacturing|industrial engineer|quality (?:inspector|technician|control)|(?<!data |software |ai |ml )quality engineer|qa\/qc|qa ?& ?qc|qc (?:inspector|technician|engineer)|material inspector|technician\b|operator\b|maintenance|mechanic\b|field service|stamping|plant\b|commissioning|metrology|lithography)\b/],
  ['Civil / Construction', /\b(civil|structural|construction|geotechnical|surveyor|architectural|highway|roadway|bridge|water (?:resources|engineer)|wastewater|substations?|transportation engineer|urban|building services|site engineer|estimator|mep|piping|plumb\w*|transmission lines?|overhead lines?|bim\b|critical facilities|facilit(?:y|ies) (?:engineer|technician|manager|operations))\b/],
  ['Mechanical', /\b(mechanical|opto-?mechanical|electro-?mechanical|mechanisms?|thermal|thermo-?fluids?|aerothermal|aerodynamic\w*|hvac|cfd\b|structures? engineer|stress engineer|cad designer|solidworks|mechatronic\w*|actuation|tooling|cryogenic\w*|fluids?|hydraulic\w*|pneumatic\w*|naval|marine engineer|simulation engineer|simulation)\b/],
  ['Chemical / Materials', /\b(chemical|materials?|process engineer|metallurg\w*|polymer|battery cell|electrochemi\w*)\b/],
  ['Aerospace', /\b(aerospace|avionics(?! software)|propulsion|spacecraft|aircraft|airframe|gnc\b|guidance,? navigation|flight (?:sciences|dynamics|test)|launch (?:vehicle|engineer|site|operations|systems|pad)|rocket|orbital|hypersonic\w*|vehicle dynamics)\b/],
  ['Hardware / Electrical', /\b(electrical|electronics?|analog\w*|analogue|mixed[- ]signal|\brf\b|rfic|radio frequency|pcb|emc\b|board design|power (?:electronics|systems|engineer|hardware|supply|conversion)|circuit|semiconductor|photonic\w*|optical|optics|antennas?|signal integrity|mosfet|layout engineer|hardware|wire harness|harness design\w*|sensors? (?:engineer|& instrumentation)|instrumentation|nuclear|energy|grid|motor control|controls engineer|control systems)\b/],
  ['Research', /\b(physicist|geophysicist|mathematician|economist|geolog\w*)\b/],
];
// words for computing work itself: the only ones that beat a physical domain in the same part of the title
const STRONG_WORD = /\b(software|sw|developer|programmer|data|cloud|ml|ai|firmware|embedded|devops|cyber\w*|web|front[- ]?end|back[- ]?end|full[- ]?stack|machine learning|it|rtl|fpga|asic|verification|help ?desk|desktop|network|service desk)\b/;
// job nouns, by what they can carry (Rule D)
const ENG_HEAD = /\b(engineer\w*|developer|programmer|architect|scientist|researcher|technologist|intern|internship|co-op|apprentice|trainee|graduate|new grad|fellow|tester|technical staff|student|thesis|phd|postdoc\w*|research)\b/;
const DESK_HEAD = /\b(analyst|specialist|administrator|associate|consultant|expert|officer)\b/;
const BOSS_HEAD = /\b(manager|director|head|lead|leader|vp|vice president|chief|cto|cio|ciso|principal|supervisor|owner)\b/;
// Rule D: bare words that count only with a job noun that can carry them; deliberately not here because they are
// dual: reliability, automation, application(s), coding, mobile alone, front end alone, QA alone, simulation (D7)
const BARE = [
  ['AI / ML', /\b(machine learning|artificial intelligence|ml|ai|llms?|genai|generative ai|agentic|deep learning|nlp|speech recognition|recommendation|ranking|search relevance|model training|post[- ]training|evals?)\b/, 'eng'],
  ['Security', /\b(security|cyber|identity|authentication|iam|grc|privacy engineering|trust (?:and|&) safety engineering)\b/, 'engdesk'],
  ['DevOps / Cloud', /\b(cloud|devops|infrastructure|platform|kubernetes|terraform|aws|azure|gcp|observability|networking|network|storage|compute|hpc|systems software)\b/, 'eng'],
  ['Data Engineering', /\b(data|database|databases|warehouse|lakehouse|pipelines?)\b/, 'eng'],
  ['Data Analytics', /\b(data|analytics|insights|reporting|bi)\b/, 'desk'],
  ['QA / Testing', /\b(qa|quality assurance|test automation)\b/, 'engdesk'],
  ['IT & Support', /\b(it|information technology|technology|tech|systems|helpdesk|service desk|support|servicenow|m365|microsoft 365|intune|jira|atlassian|okta)\b/, 'desk'],
  ['Software Engineering', /\b(software|sw|web|digital|technology|tech|integration|game|games|gaming|api|apis|sdk|computer)\b/, 'eng'],
  ['Data Analytics', /\b(analytics|business intelligence|insights)\b/, 'boss'],
  ['Software Engineering', /\b(software|sw|engineering|technology|it|cloud|data engineering|data platform|devops|security|machine learning|artificial intelligence|ml|ai|genai|generative ai|llms?)\b/, 'boss'],
];
const IT_JOB = /\bit (?:internship|working student|student|apprentice(?:ship)?|trainee(?:ship)?|co-?op|architect)\b|\b(?:internship|working student|apprentice(?:ship)?|trainee(?:ship)?) (?:in )?it$/;
// Rule E: business words; with a desk or boss job noun they make the role business work
const NOT_LEAN = /\b(adoption|deployment strateg\w+|operations|strategy|strategic|planning|planner|policy|regulatory|transformation|enablement|partnerships?|commercial|revenue|business(?! (?:analyst|systems|intelligence|applications?))|sales|customer|people|workforce|supply|procurement|events?|marketing|growth|finance|financial|risk|compliance|audit|governance|legal|program|portfolio|change management|(?<!model |ai |ml |llm )training|(?<!machine |deep |reinforcement |robot |federated )learning|communications|content|community|brand|delivery|account|client|merchant|payments operations|fraud|kyc|kyb|aml|investigat\w+|claims|underwriting|pricing|real estate|facilities|hospitality|retail|store)\b/;
const TECH_PM = /\b(technical|software|sw|it|cloud|data|ai|ml|machine learning|infrastructure|infra|platform|api|apis|developer|devops|security|cyber|sap|erp|crm|digital|mobile|engineering|iaas|saas|systems)\b/;
// a more specific computing kind named anywhere in the title replaces the generic Software Engineering
const SPECIFIC = [
  ['AI / ML', /\b(machine learning|ml|ai|artificial intelligence|llms?|genai|deep learning|nlp|computer vision|inference|model)\b/],
  ['Security', /\b(security|cyber|identity|iam|appsec|trust)\b/],
  ['Data Engineering', /\b(data platform|data infrastructure|data engineering|data pipelines?|databases?|storage|warehouse)\b/],
  ['DevOps / Cloud', /\b(infrastructure|infra|cloud|devops|reliability|sre|platform engineering|kubernetes)\b/],
  ['Mobile', /\b(ios|android|mobile)\b/], ['Frontend', /\b(front[- ]?end|web|ui)\b/], ['Backend', /\b(back[- ]?end|server|apis?)\b/], ['Full-stack', /\bfull[- ]?stack\b/],
  ['Embedded / Firmware', /\b(embedded|firmware|kernel|drivers?)\b/], ['QA / Testing', /\b(test|qa|quality)\b/],
];

// ---------------------------------------------------------------- the vocabulary update (R-4.2-13)
// Words from starter/vocab.json and the downloaded data/vocab.json, added to the lists above without a new version.
const VOCAB = { computing: [], notComputing: [], physical: [], refine: [] };
// short words allowed in spite of the 3-character guard
const SHORT_OK = new Set(['xr', 'vr', 'zk', 'ros', 'ai', 'ml', 'ar', 'bi', 'it', 'qa']);
/** A vocabulary word as a whole-word pattern. Plain phrases get an optional trailing "s"; the shipped list's "evals?" and
 *  "context engineer\w*" keep their meaning (a letter's "?" and a final "\w*" are the only pattern marks kept). */
export function vocabPattern(word) {
  const w = String(word || '').trim().toLowerCase();
  if (!w || w.length > 60) return null;
  const plain = w.replace(/\\w\*$/, '').replace(/([a-z])\?/g, '$1');
  if (plain.replace(/[^a-z0-9]/g, '').length < 3 && !SHORT_OK.has(plain)) return null;
  let src = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    if (c === '\\' && w.slice(i, i + 3) === '\\w*' && i + 3 === w.length) { src += '\\w*'; i += 2; continue; }
    if (c === '?' && /[a-z]/.test(w[i - 1] || '')) { src += '?'; continue; }
    src += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  if (/[a-z0-9]$/.test(w)) src += 's?';
  try { return new RegExp(`(?:^|[^a-z0-9])(?:${src})(?![a-z0-9])`); } catch { return null; }
}
const entry = (x, kindDefault) => {
  const word = typeof x === 'string' ? x : x?.word; const kind = typeof x === 'object' && x?.kind ? String(x.kind) : kindDefault;
  return { word: String(word || '').trim().toLowerCase(), kind };
};
/**
 * Load the vocabulary update: { computing, notComputing, physical, refine } (each a list of words, or of { word, kind }),
 * and the older computingTitleWords list (computing words). A word that is in two lists is used in neither. Returns
 * { added, dropped: [words], refused: [words] } for the log.
 */
export function setVocab(v = {}) {
  const lists = {
    computing: [...(v.computing || []), ...(v.computingTitleWords || [])].map(x => entry(x, 'Software Engineering')),
    notComputing: (v.notComputing || []).map(x => entry(x, 'Other')),
    physical: (v.physical || []).map(x => entry(x, 'Manufacturing')),
    refine: (v.refine || []).map(x => entry(x, 'Software Engineering')),
  };
  const seen = new Map(); const twice = new Set();
  for (const [k, l] of Object.entries(lists)) for (const e of l) { if (k === 'refine' || !e.word) continue; if (seen.has(e.word) && seen.get(e.word) !== k) twice.add(e.word); seen.set(e.word, k); }
  const refused = []; let added = 0;
  const KINDS = new Set(Object.keys(FIELD_OF));
  for (const k of Object.keys(VOCAB)) {
    const out = []; const done = new Set();
    for (const e of lists[k]) {
      if (!e.word || done.has(e.word) || twice.has(e.word)) continue; done.add(e.word);
      const re = vocabPattern(e.word); if (!re) { refused.push(e.word); continue; }
      let kind = KINDS.has(e.kind) ? e.kind : k === 'computing' || k === 'refine' ? 'Software Engineering' : k === 'physical' ? 'Manufacturing' : 'Other';
      if ((k === 'computing' || k === 'refine') && !COMPUTING_KINDS.has(kind)) kind = 'Software Engineering';
      if ((k === 'notComputing' || k === 'physical') && COMPUTING_KINDS.has(kind)) kind = 'Other';
      out.push({ word: e.word, kind, re }); added++;
    }
    VOCAB[k] = out;
  }
  withVocab = null;
  return { added, dropped: [...twice], refused };
}
/** The older way in: words that mark a title as computing work (kept for callers and tests). */
export function addComputingWords(words = []) { return setVocab({ computing: words }); }

// ---------------------------------------------------------------- skills as evidence (Rule H)
// strong: programming languages except SQL, R and MATLAB; frameworks; infrastructure; data-engineering tools
const WEAK_SKILLS = /^(sql|excel|tableau|power bi|looker|r|matlab|statistics|security|testing|apis|algorithms|data structures|system design|observability|networking|agile|llms|ai agents|generative ai|openai|prompt engineering|machine learning|analytics|engineering|programming|software development|embedded|robotics|computer vision|git|linux|devops|ci\/cd|sre|distributed systems|fine-tuning|rag|vector databases|blockchain|web3|amplitude|mixpanel|a\/b testing|prototyping|figma|unity|unreal|ios|android|jira)$/i;
const MAKING_SKILLS = /^(mechanical engineering|electrical engineering|cad|solidworks|pcb design|cad design|matlab)$/i;
/** { strong, making }: only skills read as sure from the title or the requirement lines count (R-4.2-10, R-4.1-03). */
export function skillEvidence(skills = []) {
  let strong = 0, making = 0;
  for (const s of skills) {
    if (!s || typeof s !== 'object' || s.sure === false || !['title', 'required'].includes(s.where)) continue;
    const i = skillInfo(s.name);
    if (MAKING_SKILLS.test(i.canonical)) { making++; continue; }
    if (!i.tech || WEAK_SKILLS.test(i.canonical) || i.group === 'Design' || i.group === 'Hardware' || i.group === 'General') continue;
    strong++;
  }
  return { strong, making };
}

// ---------------------------------------------------------------- the posting (Rule G): only toward computing
const DEPT_COMPUTING = /\b(software|engineering - software|data|machine learning|ai|infrastructure|platform|security|it\b|information technology|devops|cloud|web|mobile|full[- ]?stack|front[- ]?end|back[- ]?end|embedded systems|robotics software)\b/;
/** 'computing' when a department line (or one of the first four short lines) names computing work, else null. */
export function postingLines(text = '') {
  const head = String(text).split('\n').slice(0, 4).map(l => l.trim().toLowerCase()).filter(l => l && l.length < 48);
  const cat = String(text).match(/^(?:category|department|team|function):\s*([^\n]{1,60})/im)?.[1]?.toLowerCase();
  for (const l of [cat, ...head].filter(Boolean)) if (DEPT_COMPUTING.test(l)) return 'computing';
  return null;
}
const SW_WORDS = /\b(?:software|code|codebase|ci\/cd|data pipelines?|apis?|microservices|kubernetes|docker|python|java|typescript|javascript|golang|c\+\+|rust|linux|cloud|aws|azure|gcp|sql|databases?|git|repositor(?:y|ies)|deploy\w*|back[- ]?end|front[- ]?end|full[- ]?stack|machine learning|software stack|motion planning|ros|algorithms?|embedded|firmware|react|node\.?js|programming|developers?)\b/g;
const MADE_WORDS = /\b(?:weld\w*|fabricat\w*|assembl(?:y line|e|ing)|machining|tooling|structural|shop floor|production floor|technicians?|cad|solidworks|mechanical|thermal|electrical|circuits?|pcb|wiring|hvac|concrete|site visits?|drawings|patients?|clinical|sales targets?|quota|cold calls?|pipeline of (?:prospects|deals))\b/g;
/** 'computing' when the opening of the posting names 4 or more software words and at least twice the making words. */
export function postingBalance(text = '') {
  const head = String(text).slice(0, 6000).toLowerCase(); if (head.length < 200) return null;
  const sw = new Set(head.match(SW_WORDS) || []).size; const made = new Set(head.match(MADE_WORDS) || []).size;
  return sw >= 4 && sw >= made * 2 ? 'computing' : null;
}

// ---------------------------------------------------------------- the company's other roles (Rule H)
let companyLean = new Map(); // company key -> { n, yes }: its roles settled by the title alone
const coKey = c => String(c || '').toLowerCase().replace(/\b(inc|llc|ltd|corp|co|gmbh|pvt|limited)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Set the lean from a list of { company, title } (every role the store holds, and the titles it set aside). */
export function setCompanyLean(roles = []) {
  const m = new Map(), says = new Map(), keys = new Map(); // (the same titles and companies come many times: each is read once)
  for (const r of roles) {
    let k = keys.get(r.company); if (k === undefined) keys.set(r.company, k = coKey(r.company)); if (!k) continue;
    let cs = says.get(r.title); if (cs === undefined) { const { d } = readTitle(r.title); says.set(r.title, cs = !d || !TITLE_STEPS.has(d.step) ? 'open' : d.cs === true); }
    if (cs === 'open') continue;
    const l = m.get(k) || { n: 0, yes: 0 }; l.n++; if (cs) l.yes++; m.set(k, l);
  }
  companyLean = m; return m;
}
// how much of a company's settled work is computing: 2 (85% or more of 5 or more roles), 1 (80% or more), else 0
const leaning = l => (!l || l.n < 5 ? 0 : l.yes / l.n >= 0.85 ? 2 : l.yes / l.n >= 0.8 ? 1 : 0);
/** What a company's other roles say about one more role there: all that classify takes from them. */
export const companyLeaning = company => leaning(companyLean.get(coKey(company)));
/** The vocabulary in use now, as text: two that read every title the same way are the same text. */
export const vocabWords = () => JSON.stringify(Object.entries(VOCAB).map(([k, l]) => [k, l.map(v => [v.word, v.kind])]));

// ---------------------------------------------------------------- the decision
const KIND_WORDS = { 'HR / Recruiting': 'recruiting', 'Customer Success': 'customer success', 'Biotech / Life Sciences': 'health or life sciences', Other: 'AI training or data', 'Civil / Construction': 'civil or construction', 'Hardware / Electrical': 'hardware or electrical', 'Chemical / Materials': 'chemical or materials', Product: 'product management', Research: 'scientific research' };
const kindWords = k => KIND_WORDS[k] || k.toLowerCase();
const TITLE_STEPS = new Set(['profession', 'domain', 'title', 'title-word', 'qualifier', 'business-words']);
const out = (kind, cs, step, why) => ({ kind, field: FIELD_OF[kind] || 'Other', cs, step, why });
const yes = (kind, step, why = 'The title names computing work.') => out(kind, true, step, why);
const no = (kind, step, why) => out(kind, false, step, why || (step === 'domain' || step === 'qualifier-domain' ? `The title names ${kindWords(kind)} work.` : `The job is ${kindWords(kind)} work.`));
// (the same pattern with the flag that finds every match, made once: making it for each title took longer than using it)
const GLOBAL = new WeakMap();
const lastMatch = (re, s) => { let g = GLOBAL.get(re); if (!g) GLOBAL.set(re, g = new RegExp(re.source, 'g')); g.lastIndex = 0; let last = null; for (let m; (m = g.exec(s));) { last = m; if (!m[0]) g.lastIndex++; } return last; };
const lastIndex = (re, s) => lastMatch(re, s)?.index ?? -1;
const findKind = (list, s) => { let best = null; for (const [k, re] of list) { const i = lastIndex(re, s); if (i >= 0 && (!best || i > best.i)) best = { k, i }; } return best; };
const firstKind = (list, s) => { for (const [k, re] of list) if (re.test(s)) return k; return null; };
let withVocab = null; // with the vocabulary's words; made again when it changes (setVocab)
const allLists = () => (withVocab ||= { physical: [...PHYSICAL, ...VOCAB.physical.map(v => [v.kind, v.re])], profession: [...PROFESSION, ...PROFESSION_MORE, ...VOCAB.notComputing.map(v => [v.kind, v.re])] });
const physicalList = () => allLists().physical;
const professionList = () => allLists().profession;
function refine(kind, t) {
  if (kind !== 'Software Engineering') return kind;
  for (const v of VOCAB.refine) if (v.re.test(t)) return v.kind;
  for (const [k, re] of SPECIFIC) if (re.test(t)) return k;
  return kind;
}
const HEADISH = new RegExp(`${ENG_HEAD.source}|${DESK_HEAD.source}|${BOSS_HEAD.source}|\\b(recruit\\w*|nurse|accountant|designer|writer|technician|operator|coordinator|representative|executive|assistant|agent|contributor|partner|strategist|advisor|investigator)\\b`);
function pickPrimary(t) {
  // the first part that carries a job noun is the job; a leading company or programme name is skipped
  const parts = t.split(/\s*[,|:(\[\]@)]\s*|\s+-\s+|\s+\/\s+|\s+for\s+|\s+at\s+/).map(s => s.trim()).filter(Boolean);
  const i = parts.findIndex(p => HEADISH.test(p));
  if (i < 0) return { primary: parts[0] || t, rest: parts.slice(1).join(' , ') };
  return { primary: parts[i], rest: [...parts.slice(0, i), ...parts.slice(i + 1)].join(' , ') };
}
const headClass = s => (ENG_HEAD.test(s) ? 'eng' : DESK_HEAD.test(s) ? 'desk' : BOSS_HEAD.test(s) ? 'boss' : null);
const fits = (where, cls) => cls && (where === cls || (where === 'engdesk' && (cls === 'eng' || cls === 'desk')));
const bareKind = (s, cls) => { for (const [k, re, where] of BARE) if (fits(where, cls) && re.test(s)) return k; return null; };
const vocabKind = t => VOCAB.computing.find(v => v.re.test(t));

/**
 * byTitle for a title as written. A title in another language is read twice, as it is and with its job words in English
 * (R-4.1-25). A title that names computing ("SAP", "IT", "Daten") beside another profession is never a "no" by the
 * words put into English, only "not sure"; and what is computing as it stands stays so when they say nothing.
 */
const NAMES_COMPUTING = /\b(?:it|itsm|software|sw|data|cloud|cyber\w*|ai|ml|devops|network|sap|erp|firmware|embedded|computing|computer science|computer vision|(?:artificial|machine) (?:intelligence|learning))\b/;
function readTitle(title) {
  const l = lower(title), e = englishTitle(l), t = clean(e), d = byTitle(t);
  if (e === l || d?.cs === true) return { t, d };
  const own = clean(l), plain = byTitle(own), safety = /\b(?:safety|ehs)\b/.test(t);
  if (d?.cs === false) {
    if (plain?.cs === false || (plain?.cs === true ? safety : !NAMES_COMPUTING.test(t))) return { t, d };
    const { primary, rest } = pickPrimary(t); return { t, d: { open: true, primary, rest, cls: 'eng' } };
  }
  if (plain?.cs === true && !safety) return { t, d: plain };
  return { t, d: d?.open && NAMES_COMPUTING.test(t) && !NOT_LEAN.test(own) ? { ...d, cls: 'eng' } : d }; // rule E, by the title's own words only
}
/**
 * What the title alone says (Rules A to F's title steps): { kind, cs, step, why }, or null when the title leaves it
 * open (or a pre-sales title names nothing either way: { presales: true }).
 */
function byTitle(t) {
  if (!t) return null;
  const { primary, rest } = pickPrimary(t);
  const cls = headClass(primary);
  const sureP = firstKind(SURE, primary);
  const sureM = sureP ? lastMatch(SURE.find(x => x[0] === sureP)[1], primary) : null;
  const surePos = sureM ? sureM.index : -1, sureEnd = sureM ? sureM.index + sureM[0].length : -1;
  // Rule A: another profession (a computing job noun after it, or containing it, wins: "Sales Software Engineer";
  // a profession phrase containing the computing word wins: "Business Developer")
  for (const [k, re] of professionList()) {
    const pm = lastMatch(re, primary); if (!pm) continue; const i = pm.index;
    if (k === 'Product' && TECH_PM.test(t)) return yes('Technical Program / Product', 'title', 'The title names technical product or programme work.');
    if (k === 'Operations' && /cutover|transformation/.test(primary) && /\b(sap|erp|oracle|salesforce|servicenow|workday|it|cloud|data migration)\b/.test(t)) return yes('Tech Consulting', 'title', 'The title names an IT system rollout.');
    const pEnd = i + pm[0].length;
    const profContainsSure = sureP && surePos >= i && sureEnd <= pEnd;
    if (sureP && !profContainsSure && (surePos > i || (surePos <= i && i < sureEnd))) break;
    // the computing job noun comes first and the profession word only names its domain: "Data Analyst, Supply Chain &
    // Logistics", "Data Scientist, Fraud" are computing jobs about logistics or fraud
    if (sureP && sureEnd <= i && JOB_NOUN_END.test(sureM[0]) && !JOB_NOUN.test(pm[0])) break;
    if (k === 'Other' && CODE_DOMAIN.test(primary.replace(re, ' '))) return yes('Software Engineering', 'title', 'Paid AI training work on code.');
    return no(k, 'profession');
  }
  const gig = PROFESSION_MORE[0][1];
  // (a gig word only in the qualifier counts when the job noun is not an engineering or boss noun: "Coding Expert, AI
  // Trainer" is a gig, "Engineering Lead - French speaker" is not)
  if (gig.test(cls === 'eng' || cls === 'boss' ? primary : t) && !sureP) return /\b(coding|code|software|programming|python|javascript|typescript|java|developer)\b/.test(t.replace(gig, ' ')) ? yes('Software Engineering', 'title', 'Paid AI training work on code.') : no('Other', 'profession', 'The job is paid AI training or data work.');
  // a consultant naming a technology is tech consulting, unless management, strategy, business, financial, tax, HR or marketing
  if (/\bconsult\w*/.test(primary) && /\b(cloud|ai|data|it|sap|erp|oracle|salesforce|servicenow|workday|cyber\s?security|devops|software|crm|digital|database|technology|tech)\b/.test(t) && !/\b(management|strategy|business|financial|tax|hr|marketing|sales|recruit\w*)\s+consult/.test(t) && !/\b(sales|recruit\w*|vendas|ventas)\b/.test(primary)) return yes('Tech Consulting', 'title', 'The title names consulting on a technology.');
  const phys = findKind(physicalList(), primary);
  // Rule B
  if (sureP) {
    if (phys && !STRONG_WORD.test(primary)) return no(phys.k, 'domain');
    if (sureP === 'Solutions & Pre-sales') return presalesTitle(primary, rest);
    if (sureP === 'Robotics & Autonomy' && /\b(mechanical|electrical|hardware|technician|operator|service|maintenance|coach)\b/.test(t)) return no(phys?.k || 'Manufacturing', 'domain', 'The title names robotics hardware or service work.');
    return yes(refine(sureP, t), 'title');
  }
  // Rule C ("Electronic Systems Engineer - Software" is software)
  if (phys && /^(?:.*\s)?(software|firmware|embedded software)(?:\s.*)?$/.test(rest) && !/\b(sales|marketing|product marketing)\b/.test(t)) return yes('Software Engineering', 'qualifier', 'The title names software work.');
  // "technician" and "operator" alone are job nouns, not a domain: a cloud or network technician is IT work
  if (phys && phys.k === 'Manufacturing' && /\b(technician|operator)\b/.test(primary) && !/\b(wafer|fab|weld|machin|assembl|production|manufactur|quality|maintenance|field service|plant|factory|mechanic)/.test(primary) && STRONG_WORD.test(primary)) return yes('IT & Support', 'title', 'The title names computing work.');
  // "Production Engineer (SRE/Dev - Python)": production as in running software in production
  if (phys && /\bproduction engineer\b/.test(primary) && /\b(sre|devops|software|dev|python|infra\w*|cloud|reliability)\b/.test(rest)) return yes('DevOps / Cloud', 'qualifier', 'The title names computing work.');
  if (phys) return no(phys.k, 'domain');
  // Rule D: a bare computing word the job noun can carry, then a vocabulary word with an engineering noun
  const bareP = bareKind(primary, cls);
  if (bareP && !(cls !== 'eng' && NOT_LEAN.test(primary))) return yes(refine(bareP, t), 'title-word');
  const vw = vocabKind(t);
  if (vw && (ENG_HEAD.test(t) || DESK_HEAD.test(t)) && !NOT_LEAN.test(primary)) return yes(refine(vw.kind, t), 'title-word');
  // ...then the qualifier
  if (rest) {
    const sureR = firstKind(SURE, rest); const physR = findKind(physicalList(), rest);
    const profR = professionList().find(([, re]) => re.test(rest))?.[0];
    if (sureR === 'Solutions & Pre-sales' && !physR && !professionList().some(([, re]) => re.test(primary))) return presalesTitle(rest, primary);
    if (sureR && !physR && sureR !== 'Solutions & Pre-sales') return yes(refine(sureR, t), 'qualifier');
    if (physR && !sureR) return no(physR.k, 'domain');
    if (profR && !sureR && cls !== 'eng') return no(profR, 'qualifier');
    const bareR = bareKind(rest, cls);
    if (bareR && !NOT_LEAN.test(`${primary} ${rest}`)) return yes(refine(bareR, t), 'qualifier');
  }
  // "IT Architect", "IT Working Student", "Intern, IT": plainly IT, when nothing above names the work more closely
  if (IT_JOB.test(primary) || (cls === 'eng' && rest === 'it')) return yes('IT & Support', 'title');
  // Rule E waits for the skills (fewer than 3 strong ones): the caller decides
  return { open: true, primary, rest, cls };
}
// Rule F, its title steps
function presalesTitle(primary, rest) {
  const all = `${primary} ${rest}`;
  if (/\b(software|saas|cloud|data|ai|ml|security|cyber|api|platform|devops|analytics|database|it\b|integrations?|automation)\b/.test(all) || /forward[- ]deployed|developer (?:advocate|relations|experience)|devrel/.test(all)) return yes('Solutions & Pre-sales', 'title', 'The title names technical pre-sales for software.');
  if (findKind(physicalList(), all) || /\b(heat pump|acoustics?|measurement|machinery|cctv|video ?protection|hvac|instruments?|industrial|linear technologies|robots?)\b/.test(all)) return no('Sales', 'domain', 'The title names sales engineering for physical products.');
  return { presales: true, primary, rest, cls: headClass(primary) };
}
const UNSURE_WHY = 'Not sure this is computing work: the title does not say what kind of work, and the posting does not settle it.';
const PRESALES_WHY = 'Not sure this is computing work: a pre-sales role, and nothing shows whether the product is software.';
function leanKind(t) {
  if (/\b(sales|account|client|revenue|commercial|merchant)\b/.test(t)) return 'Sales';
  if (/\b(marketing|growth|brand|content|community|communications|events?)\b/.test(t)) return 'Marketing';
  if (/\b(finance|financial|risk|audit|pricing|underwriting|claims|fraud|kyc|kyb|aml)\b/.test(t)) return 'Finance';
  if (/\b(compliance|legal|regulatory|policy|governance)\b/.test(t)) return 'Legal';
  if (/\b(people|workforce|training|learning)\b/.test(t)) return 'HR / Recruiting';
  if (/\b(customer)\b/.test(t)) return 'Customer Success';
  if (/\b(program|portfolio)\b/.test(t)) return 'Product';
  return 'Operations';
}

/**
 * The kind of work and computing yes / no / unsure for one role: { kind, field, cs, step, why }.
 * job: { title, skills (objects with where and sure, src/enrich.mjs), description, company }.
 */
// "(Non-Tech)" in the title settles it, unless it speaks of the people wanted ("non-tech backgrounds welcome")
const NON_TECH = /\bnon[- ]?tech(?:nical|nology)?\b(?!\W+(?:backgrounds?|degrees?|graduates?|majors?|students?|people|users?|founders?|stakeholders?|audiences?)\b)/i;
export function classify(job = {}) {
  const { t, d } = readTitle(job.title || '');
  if (!t) return out('Other', null, 'unsure', UNSURE_WHY);
  if (NON_TECH.test(job.title || '')) return d?.cs === false ? d : no('Other', 'qualifier', 'The title says the job is not a technical one.');
  if (d && !d.open && !d.presales) return d;
  const ev = skillEvidence(job.skills || []);
  const text = String(job.description || '');
  const cls = d?.cls ?? headClass(pickPrimary(t).primary);
  // Rule E: business words with a desk or boss noun, unless the posting asks for 3 or more strong skills
  if (d?.open && cls !== 'eng' && NOT_LEAN.test(t) && ev.strong < 3) return no(leanKind(t), 'business-words');
  // Rules F, G and H: only toward computing
  const lean = companyLeaning(job.company);
  const textSays = postingLines(text) || postingBalance(text);
  if (d?.presales) {
    if (textSays === 'computing') return yes('Solutions & Pre-sales', 'posting', 'The posting is about software work.');
    if (ev.strong >= 2) return yes('Solutions & Pre-sales', 'skills', `The posting asks for ${ev.strong} programming or infrastructure skills.`);
    if (lean >= 1) return yes('Solutions & Pre-sales', 'company', 'A pre-sales role at a company whose other roles are software roles.');
    return out('Solutions & Pre-sales', null, 'unsure', PRESALES_WHY);
  }
  const primary = d?.primary || t;
  const guess = /\banalyst\b/.test(primary) ? 'Data Analytics' : /\bconsultant\b/.test(primary) ? 'Tech Consulting' : /\b(scientist|researcher|research)\b/.test(t) ? 'AI / ML' : /\badministrator\b/.test(primary) ? 'IT & Support' : 'Software Engineering';
  if (textSays === 'computing') return yes(guess, 'posting', 'The posting is about software work.');
  const need = cls === 'eng' ? 2 : 3;
  if (ev.strong >= need && ev.strong > ev.making * 2) return yes(guess, 'skills', `The posting asks for ${ev.strong} programming or infrastructure skills.`);
  if (lean === 2 && cls === 'eng') return yes(guess, 'company', 'An engineering role at a company whose other roles are software roles.');
  return out(guess, null, 'unsure', UNSURE_WHY);
}
/**
 * The fast skip at the door (R-4.2-12): true only when another profession or a physical domain settles the title as
 * not computing, the same answer the full rules give on the title alone. Business words, pre-sales and consultants
 * are never skipped here, because the posting can still keep them.
 */
export function titleRulesOut(title = '') {
  const { t, d } = readTitle(title);
  return !!d && d.cs === false && ['profession', 'domain', 'qualifier'].includes(d.step) && !/\bconsult/.test(t);
}
export { COMPUTING_KINDS };
