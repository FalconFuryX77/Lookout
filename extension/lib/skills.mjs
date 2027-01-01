// Copied from public/skills.mjs by sync-shared.mjs. Edit the original, not this file.
// One skill vocabulary for the scanner (reading postings and résumés) and the app (showing them).
// A skill is "technical" when it names a tool, language, framework or engineering discipline.
// Everything else ("Sales", "Operations", "Communication") is general: still filterable, shown quieter.

import { readingLanguage, foreignHeading, foreignNice, plain } from './languages.mjs';

export const SKILLS = {
  Languages: ['Python', 'JavaScript', 'TypeScript', 'Java', 'Go', 'Golang', 'Rust', 'C', 'C++', 'C#', 'Kotlin', 'Swift', 'Ruby', 'PHP', 'Scala', 'Elixir', 'Dart', 'R', 'MATLAB', 'Solidity', 'Bash', 'SQL', 'Haskell', 'Julia', 'Lua', 'Verilog', 'VHDL'],
  Frontend: ['React', 'Next.js', 'Vue', 'Nuxt', 'Angular', 'Svelte', 'Redux', 'Tailwind', 'HTML', 'CSS', 'Webpack', 'Vite', 'React Native', 'Flutter', 'SwiftUI', 'Jetpack Compose', 'Three.js', 'WebGL'],
  Backend: ['Node.js', 'Express', 'NestJS', 'Django', 'Flask', 'FastAPI', 'Rails', 'Spring Boot', '.NET', 'Laravel', 'GraphQL', 'REST', 'gRPC', 'Microservices', 'WebSockets', 'Kafka', 'RabbitMQ', 'Redis', 'Celery'],
  Data: ['PostgreSQL', 'MySQL', 'MongoDB', 'DynamoDB', 'Cassandra', 'Elasticsearch', 'Snowflake', 'BigQuery', 'Redshift', 'Databricks', 'Spark', 'Airflow', 'dbt', 'Pandas', 'NumPy', 'ETL', 'Data Pipelines', 'Tableau', 'Power BI', 'Looker', 'Excel', 'ClickHouse', 'Supabase', 'Firebase', 'Oracle Database'],
  'AI / ML': ['Machine Learning', 'Deep Learning', 'PyTorch', 'TensorFlow', 'JAX', 'scikit-learn', 'LLMs', 'LLM', 'NLP', 'Computer Vision', 'RAG', 'LangChain', 'LlamaIndex', 'Hugging Face', 'OpenAI', 'Prompt Engineering', 'Fine-tuning', 'Reinforcement Learning', 'MLOps', 'CUDA', 'Vector Databases', 'Generative AI', 'AI Agents', 'Recommendation Systems', 'Statistics'],
  Infra: ['AWS', 'GCP', 'Azure', 'Kubernetes', 'Docker', 'Terraform', 'CI/CD', 'GitHub Actions', 'Linux', 'Serverless', 'Lambda', 'Cloudflare', 'Vercel', 'Nginx', 'Observability', 'Prometheus', 'Grafana', 'Distributed Systems', 'Networking', 'Security', 'Penetration Testing', 'SRE', 'DevOps', 'Jenkins', 'Ansible', 'Unix', 'Windows Server', 'Active Directory', 'TCP/IP', 'Cisco', 'Splunk', 'SIEM'],
  // business systems that are technical work to build, run or configure (RULES.md D21)
  'Enterprise software': ['SAP', 'ServiceNow'],
  Product: ['Product Management', 'Figma', 'UX Research', 'UI Design', 'Prototyping', 'Product Design', 'A/B Testing', 'Analytics', 'Mixpanel', 'Amplitude', 'Roadmapping', 'User Research', 'Design Systems'],
  Business: ['Sales', 'Business Development', 'Marketing', 'Growth', 'SEO', 'Content Writing', 'Copywriting', 'Social Media', 'Customer Success', 'Account Management', 'Operations', 'Finance', 'Financial Modeling', 'Recruiting', 'Community', 'Partnerships', 'CRM', 'HubSpot', 'Salesforce', 'Go-to-Market'],
  Hardware: ['Embedded', 'Firmware', 'PCB Design', 'Robotics', 'ROS', 'FPGA', 'CAD', 'SolidWorks', 'Mechanical Engineering', 'Electrical Engineering', 'Arduino', 'Raspberry Pi'],
  Other: ['Git', 'Agile', 'Testing', 'Jest', 'Playwright', 'Cypress', 'Selenium', 'Blockchain', 'Web3', 'iOS', 'Android', 'Unity', 'Unreal', 'Game Development', 'Data Structures', 'Algorithms', 'System Design', 'APIs', 'Jira', 'OOP'],
};
export const SKILL_ALIASES = { Golang: 'Go', LLM: 'LLMs', Lambda: 'Serverless' };

/** Order the groups appear in; "General" is always last. */
export const SKILL_GROUPS = ['Languages', 'AI / ML', 'Backend', 'Frontend', 'Data', 'Infra', 'Enterprise software', 'Hardware', 'Tools & practices', 'Design', 'General'];
const GROUP_LABEL = { Other: 'Tools & practices', Product: 'Design', Business: 'General' };
// Dictionary entries that are really job functions or soft skills.
const GENERAL_NAMES = new Set(['product management', 'roadmapping', 'analytics', 'user research', 'ux research', 'agile', 'testing', 'excel', 'statistics'].concat(SKILLS.Business.map(s => s.toLowerCase())).filter(s => !['hubspot', 'salesforce', 'crm', 'seo', 'financial modeling'].includes(s)));
// Words sources tag roles with that say nothing about what you would build.
const GENERAL_WORDS = /^(communication|leadership|management|teamwork|team ?work|collaboration|problem[- ]solving|writing|research|strategy|planning|presentation|negotiation|organi[sz]ation|customer (?:service|support|experience)|support|training|mentoring|coaching|consulting|administration|admin|hr|human resources|legal|compliance|accounting|bookkeeping|procurement|logistics|supply chain|retail|hospitality|healthcare|education|teaching|content|editing|translation|english|spanish|german|french|hindi|mandarin|project management|program management|people management|stakeholder management|time management|data entry|microsoft office|ms office|powerpoint|word|outlook|google workspace|documentation|reporting|scheduling|quality assurance|innovation|creativity|adaptability|attention to detail|critical thinking|interpersonal skills?|public speaking|fundraising|events?|pr|public relations|branding|advertising|e-?commerce|payments|insurance|banking|real estate|non-?tech|other|general)$/i;

const BY_NAME = new Map();
for (const [group, list] of Object.entries(SKILLS)) for (const n of list) {
  const name = SKILL_ALIASES[n] || n;
  if (!BY_NAME.has(name.toLowerCase())) BY_NAME.set(name.toLowerCase(), { name, group: GENERAL_NAMES.has(name.toLowerCase()) ? 'General' : GROUP_LABEL[group] || group });
  BY_NAME.set(n.toLowerCase(), BY_NAME.get(name.toLowerCase()));
}
// Common long forms that sources use for things in the dictionary.
const LONG_FORMS = [[/amazon web services|\baws\b/i, 'aws'], [/google cloud/i, 'gcp'], [/microsoft azure/i, 'azure'], [/pytorch/i, 'pytorch'], [/postgres/i, 'postgresql'], [/\bk8s\b/i, 'kubernetes'], [/node\.?js/i, 'node.js'], [/react\.?js/i, 'react'], [/large language models?/i, 'llms'], [/natural language processing/i, 'nlp'], [/^sklearn$/i, 'scikit-learn'], [/asp\.net|\.net core/i, '.net'], [/^oracle (?:db|database|sql|pl\/sql)$/i, 'oracle database'], [/^object[- ]oriented programming$/i, 'oop']];
// Shapes that only technical names have: "Node.js", "C++", "S3", "gRPC", "OAuth2", "CI/CD".
const TECH_SHAPE = /[+#]|[A-Z]{2,}-\d|[A-Za-z]-[A-Z]{2,}|^[A-Z][A-Z0-9]{1,5}$|[a-z][A-Z]|[A-Za-z]\d|\d[A-Za-z]{2}/;
const TECH_WORDS = /baib|operating systems?|dbms|object[- ]oriented|boopb|model (?:evaluation|training|deployment|serving)|calibration|query optimi[sz]ation|cryptograph|encryption|explainab|interpretab|concurrency|multithread|parallel computing|version control|unit test|\.js$|\.net|sql|db$|\bapis?\b|script|cloud|linux|kernel|compiler|backend|frontend|full[- ]?stack|engineering|programming|software|hardware|data (?:science|engineering|modeling|warehous|analysis)|machine|neural|vision|crypto|circuit|simulation|automation|devops|infrastructure|database|algorithm|embedded|robot|ci\/cd|framework|server|network|coding|developer|web|mobile|android|ios|gpu|chip|semiconductor|analog|rf\b|signal|control systems|quantum|bioinformatics|cad\b/i;
const EXTRA_TECH = /^(spring|ruby on rails|jenkins|heroku|objective-c|erlang|transformers|diffusion models|blender|altium|photoshop|illustrator|windows|tcp\/ip|assembly|microcontrollers?|evals|opencv|bash\/shell|information security|it security|infosec|multimodal ai|device drivers|puppeteer|whisper|vector embeddings|data analytics|speech recognition|chatbots|adobe .*|autodesk .*|unreal engine|wireframing|sensor integration|fpgas|reinforcement learning.*|natural language.*|neural networks|latex|jira|postman|numpy|matplotlib|seaborn|keras|xgboost|opengl|vulkan|zustand|prisma|sqlalchemy|hadoop|hive|tailwind ?css|bootstrap|material ui|shadcn|streamlit|gradio|ollama|langgraph|pinecone|chroma|weaviate|qdrant|faiss|mlflow|wandb|weights & biases|kubeflow|ansible|helm|argo ?cd|datadog|sentry|splunk|oauth|jwt|maven|gradle|junit|pytest|mocha|vitest|storybook|expo|electron|tauri|qt|gtk|ros ?2|gazebo|simulink|labview|ansys|comsol|kicad|ltspice|autocad|fusion 360|catia|creo|plc|scada|stm32|esp32|rtos|freertos|zephyr|can bus|i2c|spi|uart|bluetooth|ble|zigbee|lora|supabase|firebase|stripe|symfony|netlify|jupyter|powershell|lua|zig|ocaml|clojure|perl|tokio|data visualization|webassembly|hibernate|expo|vitest|gin)$/i;
const NOT_TECH =/^(b2b|b2c|saas|hr|pr|kyc|esg|okrs?|kpis?|roi|p&l|m&a|gtm|smb|d2c|24\/7.*|c-suite)$/i;

const cache = new Map();
/** { name, group, tech } for any skill name, known or not. */
export function skillInfo(raw) {
  const key = String(raw || '').trim(); const hit = cache.get(key); if (hit) return hit;
  const low = key.toLowerCase();
  let known = BY_NAME.get(low);
  if (!known) for (const [re, to] of LONG_FORMS) if (re.test(key)) { known = BY_NAME.get(to); break; }
  let out;
  if (known) out = { name: key, canonical: known.name, group: known.group, tech: known.group !== 'General' };
  else if (GENERAL_WORDS.test(low) || NOT_TECH.test(low)) out = { name: key, canonical: key, group: 'General', tech: false };
  else { const tech = EXTRA_TECH.test(key) || TECH_SHAPE.test(key) || TECH_WORDS.test(key); out = { name: key, canonical: key, group: tech ? 'Tools & practices' : 'General', tech }; }
  if (cache.size > 5000) cache.clear();
  cache.set(key, out); return out;
}
export const isTechSkill = name => skillInfo(name).tech;
/** Is this a name (or a long form of one) the vocabulary knows? */
export const isKnownSkill = name => { const k = String(name || '').trim().toLowerCase(); return BY_NAME.has(k) || LONG_FORMS.some(([re, to]) => re.test(k) && BY_NAME.has(to)); };

// ── Reading skills out of a posting (RULES.md R-4.1-01 to R-4.1-07), shared by the scanner, the résumé reader and the
// browser extension ──
const ALIASES = SKILL_ALIASES;
// Words that are skills only in some places (R-4.1-04): each counts only with evidence on its line, (a) a list with
// another known skill, (b) a tech phrase next to it, or (c) its tech form in the title.
const WORD_SKILLS = new Set(['Go', 'C', 'R', 'Swift', 'Express', 'React', 'Spark', 'Unity', 'Rust', 'Ruby', 'Julia', 'Dart', 'Elixir', 'Scala', 'Lua', 'Vue', 'Angular', 'Airflow', 'Looker', 'Snowflake', 'Flask', 'Celery', 'Cypress', 'Lambda', 'Excel', 'REST', 'CAD', 'Testing', 'Security', 'Networking', 'Robotics', 'OpenAI', 'Embedded', 'Jenkins', 'Unity', 'SAP', 'Cisco', 'Oracle Database']);
// general words, read only from the title, the role and the requirement lines
const GENERAL_READ = new Set(['Operations', 'Partnerships', 'Growth', 'Sales', 'Marketing', 'Finance', 'Community', 'Customer Success', 'Recruiting', 'Analytics', 'Research', 'Statistics', 'APIs', 'Agile', 'Business Development', 'Account Management', 'Go-to-Market', 'Content Writing', 'Copywriting', 'Social Media', 'Product Management', 'Roadmapping', 'User Research', 'UX Research', 'Prototyping', 'Product Design', 'UI Design', 'Design Systems', 'A/B Testing']);
let SKILL_INDEX = [];
// This installation's own additions, from tuning reviews (src/tuning.mjs): new skills, other spellings postings use for
// a known skill, and words that show which sense an ambiguous word has. Kept apart from SKILLS so they can be taken
// away again (setSkillOverlay replaces them all at once).
const OVER = { skills: [], forms: [], yes: {}, no: {}, names: [] };
const phraseRe = p => new RegExp(`(?:^|[^a-z0-9+#.])${String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![a-z0-9+#])`, 'i');
function buildIndex() {
  SKILL_INDEX = Object.entries(SKILLS).flatMap(([group, list]) => list.map(name => ({ name: ALIASES[name] || name, group, re: skillRegex(name) })));
  for (const s of OVER.skills) SKILL_INDEX.push({ name: s.name, group: s.group, re: skillRegex(s.name) });
  // another spelling finds the same skill: a second entry under the skill's own name (postingSkills keeps one per name)
  for (const f of OVER.forms) { const k = SKILL_INDEX.find(x => x.name === f.skill); if (k) SKILL_INDEX.push({ name: k.name, group: k.group, re: phraseRe(f.form) }); }
}
function skillRegex(name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\ /g, '[\\s-]?');
  if (name === 'C') return /(?:^|[\s,(/])C(?=[\s,)/;.]|$)(?![#+])/; // case-sensitive "C" language
  if (name === 'R') return /(?:^|[\s,(/])R(?=[\s,)/;]|$)(?!&)/;
  if (name === 'Go') return /(?:^|[\s,(/])(?:Go|Golang|golang|GoLang)(?=[\s,)/;.]|$)/;
  if (name === 'Oracle Database') return /\boracle\s+(?:db|database|sql|pl\/sql)\b|\bpl\/sql\b/i;
  if (name === 'TCP/IP') return /\btcp\/ip\b/i;
  if (name === 'REST') return /(?:^|[^A-Za-z0-9+#.])(?:REST(?:ful)?|RESTful)(?![A-Za-z0-9+#])/; // capitals only: never "the rest"
  if (name === 'Networking') return /\bnetworking\b|\bnetwork (?:engineering|protocols?|infrastructure|administration|design|security|stack|fundamentals)\b|\btcp\/ip\b/i;
  if (name === 'OOP') return /\boop\b|\bobject[- ]oriented (?:programming|design)\b/i;
  // "embedded systems", "Embedded Linux", or "Embedded" as an item in a list; not "an embedded, persistent widget"
  // or "embedded with the product team"
  if (name === 'Embedded') { const a = /(?:^|[^a-z0-9+#.])embedded[\s-]+(?:systems?|software|firmware|linux|c\b|c\+\+|rust|devices?|hardware|programming|development|engineer(?:ing|s)?|electronics|controllers?|platforms?|ml|ai)\b/i, b = /(?:^|[\s,;:(/|•])Embedded(?=\s*(?:[,;/|)]|$))/m; return { test: t => a.test(t) || b.test(t) }; }
  // the long forms postings write instead of the short name (R-4.1-03)
  const LONG = { PostgreSQL: 'postgres(?:ql)?', GCP: 'gcp|google cloud(?: platform)?', AWS: 'aws|amazon web services', Kubernetes: 'kubernetes|k8s', React: 'react(?:\\.?js)?', 'Node.js': 'node\\.?js', LLMs: 'llms?|large language models?', NLP: 'nlp|natural language processing', 'scikit-learn': 'scikit-learn|sklearn', '.NET': '\\.net(?: core)?|asp\\.net', Azure: 'azure|microsoft azure' };
  if (LONG[name]) return new RegExp(`(?:^|[^a-z0-9+#.])(?:${LONG[name]})(?![a-z0-9+#])`, 'i');
  return new RegExp(`(?:^|[^a-z0-9+#.])${esc}(?![a-z0-9+#])`, 'i');
}
buildIndex();
/** Words from the vocabulary update (R-4.1-08): new skill names with their group and other spellings. */
export function addSkillWords(list = []) {
  let n = 0;
  for (const x of Array.isArray(list) ? list : []) {
    const name = String(x?.name || '').trim(); if (!name || name.length > 40) continue;
    const group = Object.hasOwn(SKILLS, x.group) ? x.group : 'Other';
    if (!BY_NAME.has(name.toLowerCase())) { SKILLS[group].push(name); BY_NAME.set(name.toLowerCase(), { name, group: GROUP_LABEL[group] || group }); n++; }
    for (const f of Array.isArray(x.forms) ? x.forms : []) if (typeof f === 'string' && f.trim().length > 1 && f.length < 40) BY_NAME.set(f.trim().toLowerCase(), BY_NAME.get(name.toLowerCase()));
  }
  if (n) { buildIndex(); cache.clear(); }
  return n;
}
/** Every skill word known now (built in, from the vocabulary, from tuning reviews), as text: two that know the same are the same text. */
export const skillWords = () => JSON.stringify([[...BY_NAME].map(([k, v]) => `${k}|${v?.name}|${v?.group}`).sort(), SKILL_INDEX.map(s => `${s.name}|${s.group}|${s.re}`).sort()]);
/** The words that are skills only in some places (R-4.1-04), for the tuning review's "ambiguous" changes. */
export const AMBIGUOUS_SKILLS = () => [...WORD_SKILLS];
/** The groups a new skill may join. */
export const SKILL_GROUP_NAMES = () => Object.keys(SKILLS);
/**
 * This installation's additions from tuning reviews, replacing the ones before: { skills: [{ name, group }],
 * spellings: [{ skill, form }], evidence: [{ skill, phrase, sense: 'skill' | 'not' }] }. Returns how many were taken.
 */
export function setSkillOverlay(o = {}) {
  for (const k of OVER.names) BY_NAME.delete(k);
  OVER.skills = []; OVER.forms = []; OVER.yes = {}; OVER.no = {}; OVER.names = [];
  const setName = (k, v) => { if (BY_NAME.has(k)) return; BY_NAME.set(k, v); OVER.names.push(k); };
  for (const x of Array.isArray(o.skills) ? o.skills : []) {
    const name = String(x?.name || '').trim(); if (!name || name.length > 40 || BY_NAME.has(name.toLowerCase())) continue;
    const group = Object.hasOwn(SKILLS, x.group) ? x.group : 'Other';
    OVER.skills.push({ name, group }); setName(name.toLowerCase(), { name, group: GROUP_LABEL[group] || group });
  }
  for (const x of Array.isArray(o.spellings) ? o.spellings : []) {
    const form = String(x?.form || '').trim(); const known = BY_NAME.get(String(x?.skill || '').trim().toLowerCase());
    if (!known || form.length < 2 || form.length > 40) continue;
    OVER.forms.push({ skill: known.name, form }); setName(form.toLowerCase(), known);
  }
  for (const x of Array.isArray(o.evidence) ? o.evidence : []) {
    const skill = String(x?.skill || ''); const p = String(x?.phrase || '').trim(); if (!WORD_SKILLS.has(skill) || p.length < 3 || p.length > 60) continue;
    (x.sense === 'not' ? OVER.no : OVER.yes)[skill] ||= []; (x.sense === 'not' ? OVER.no : OVER.yes)[skill].push(phraseRe(p));
  }
  buildIndex(); cache.clear(); secMemo.clear();
  return OVER.skills.length + OVER.forms.length + Object.values(OVER.yes).flat().length + Object.values(OVER.no).flat().length;
}

// ---------------------------------------------------------------- R-4.1-01 cutting the posting into sections
const HEAD_KIND = [
  ['optional', /\b(nice[- ]to[- ]haves?|bonus(?: points)?|preferred(?: qualifications| skills| experience)?|pluses|a plus|desired(?: skills| qualifications)?|good[- ]to[- ]haves?|desirable|extra credit|even better)\b/i],
  ['company', /\b(about us|about the company|who we are|our mission|life at|why join|why work|why you'?ll love|benefits|perks|what we offer|we offer|equal (?:employment )?opportunit\w*|eeo|accommodations?|privacy|our values|our culture|our story|the company|company overview|our team|diversity|how to apply|interview process|what'?s in it for you|compensation (?:and|&) benefits)\b/i],
  ['pay', /\b(compensation|salary|pay range|pay|stipend|base pay)\b/i],
  ['required', /\b(requirements?|qualifications?|must[- ]haves?|who you are|you have|you are|you bring|you'?ll need|you will need|what we(?:'re| are) looking for|what we look for|we(?:'re| are) looking for|who we(?:'re| are) looking for|what you(?:'ll)? need|what you bring|we expect|skills?(?: required| needed| and experience)?|about you|ideal candidate|minimum|basic qualifications|eligibility|experience|essential|what you'?ll bring|technical skills|profile)\b/i],
  ['role', /\b(responsibilit\w*|what you'?ll do|what you will do|about the (?:role|position|job|opportunity|team)|the role|your role|the job|job description|day[- ]to[- ]day|your impact|what you'?ll be doing|overview|the opportunity|position summary|role summary|key duties|duties|mission|in this role|what you will work on|projects?)\b/i],
];
const NICE_LINE = /\b(is a plus|are a plus|a big plus|nice[- ]to[- ]have|preferred|preferably|ideally|bonus|desirable|would be great|is an advantage|an asset|good to have|not required)\b/i;
const titleCase = l => { const w = l.replace(/[^A-Za-z\s&'/-]/g, ' ').split(/\s+/).filter(x => x.length > 3); return w.length > 0 && w.every(x => /^[A-Z]/.test(x)); };
/** Is this line a heading? Then its kind ('role', 'required', 'optional', 'pay', 'company'), else ''. */
export function headingKind(line) {
  if (!line || line.length >= 80) return '';
  const l = String(line || '').replace(/^#+\s*/, '').replace(/[*_]+/g, '').trim();
  if (!l || l.length >= 70) return '';
  // a sentence-shaped heading that introduces requirements ("You’re a great fit if you have", Solidgate)
  if (/^[^.!?]{0,50}\bif you(?:'re|’re| are)?\s+(?:have|bring|are)\s*:?\s*$/i.test(l)) return 'required';
  // a heading ends with a colon, or is Title Case or ALL CAPS with no full stop; a short line of four words or fewer
  // ("About the role") is one too, unless it names a skill
  const shapedLong = /:\s*$/.test(l) || ((titleCase(l) || (l === l.toUpperCase() && /[A-Z]/.test(l))) && !/[.!?]\s*$/.test(l));
  // (the short form counts only when the heading words are most of the line: "No prior experience needed" is content)
  const shapedShort = !shapedLong && l.split(/\s+/).length <= 4 && /^[A-Z]/.test(l) && !/[.!?,;]\s*$/.test(l) && !SKILL_INDEX.some(s => !GENERAL_READ.has(s.name) && s.re.test(l));
  if (!shapedLong && !shapedShort) return '';
  // a capitals line that holds a known skill and no heading word ("SQL, AWS, GCP") is content
  for (const [k, re] of HEAD_KIND) { const m = l.match(re); if (m && (shapedLong || m[0].length >= l.length * 0.5)) return k; }
  if (/^about\s+(?!the (?:role|position|job|opportunity|team)\b|you\b|this (?:role|position))\S/i.test(l)) return 'company'; // "About Phantom:"
  return '';
}
const lineSplit = text => String(text || '').split(/\n|(?:\s•\s)/).map(l => l.replace(/^\s*(?:[•\-*▪◦·●]+|\d{1,2}[.)])\s*/, '').trim()).filter(Boolean);
/**
 * Every line of a posting with the kind of the last heading above it: 'role', 'required', 'optional', 'pay',
 * 'company', or 'unknown' before the first heading (an opening paragraph naming the company is 'company', otherwise
 * 'role'). A line under a required or role heading that says it is a plus is 'optional' for that line. With no
 * headings at all, every line is 'role'. [{ line, kind }]
 */
// the same posting is cut several times in a row (skills, years, work mode, degree...), with its company's name or without.
// Kept by the text itself and then the company: one long key of both had to be made and read through on every call.
const secMemo = new Map();
export function sectionsOf(text = '', { company = '' } = {}) {
  let by = secMemo.get(text); const hit = by?.get(company); if (hit) return hit;
  const r = sectionsNow(text, company);
  if (!by) { if (secMemo.size > 64) secMemo.delete(secMemo.keys().next().value); secMemo.set(text, by = new Map()); }
  if (by.size > 8) by.clear(); // (one text at many companies: an agency's)
  by.set(company, r); return r;
}
function sectionsNow(text, company) {
  const lines = lineSplit(text); const out = []; let kind = 'unknown'; let any = false;
  // a posting in another language (R-4.1-25): its own headings and "nice to have" words first, then the English ones, which such postings use too
  const lang = readingLanguage(text);
  const heading = lang ? l => foreignHeading(l, lang) || headingKind(l) : headingKind;
  const nice = lang ? l => NICE_LINE.test(l) || foreignNice(plain(l), lang) : l => NICE_LINE.test(l);
  const co = companyIn(company);
  for (let l of lines) {
    // "Requirements: 3+ years of Python", "Experience: 2+ years": a heading and its first line on one line
    const inl = l.match(/^([^:]{3,40}):\s+(\S.*)$/); const hi = inl && heading(`${inl[1]}:`);
    // ("Salaire : 45 k€" among the requirements says one thing about that line only)
    if (hi === 'pay' && lang) { any = true; out.push({ line: l, kind: 'pay' }); continue; }
    if (hi) { kind = hi; any = true; l = inl[2]; }
    else {
      const h = heading(l);
      if (h) { kind = h; any = true; out.push({ line: l, kind: h, head: true }); continue; }
    }
    // (of: the heading that stood on the same line, "Experiencia: 2 a 3 años", for the readers of src/foreign.mjs)
    const of = lang && hi ? { of: inl[1] } : null;
    let k = kind;
    if (k === 'unknown') k = co && l.length > 120 && co.test(l) ? 'company' : 'role';
    // (was: the kind the heading gave; a reader that works sentence by sentence may read the other sentences of the line
    // as that kind, R-4.1-09)
    else if ((k === 'required' || k === 'role') && nice(l)) { out.push({ line: l, kind: 'optional', was: k, ...of }); continue; }
    out.push(of ? { line: l, kind: k, ...of } : { line: l, kind: k });
  }
  if (!any) return out.map(x => ({ line: x.line, kind: x.kind === 'company' ? 'company' : 'role' }));
  return out;
}
const CO_SUFFIX = /\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|labs?|technologies|technology|ai|plc|pvt|sa|ag|bv|group|holdings)\b\.?/gi;
// Letters and digits next to a name: then it is part of another word.
const LETTER = /[a-z0-9\u00c0-\u024f]/i;
const inWord = (s, i) => { if (i < 0 || i >= s.length) return false; const c = s.charCodeAt(i); return c < 128 ? (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) : (c >= 0xc0 && c <= 0x24f) || LETTER.test(s[i]); };
// Capitals, one for one: a letter that has none, or whose capital is two letters or an English one, stays as it is.
const upChar = c => { const u = c.toUpperCase(); return u.length === 1 && (u.charCodeAt(0) > 127 || c.charCodeAt(0) < 128) ? u : c; };
const upper = s => { const u = s.toUpperCase(); return u.length === s.length && !/[\u0131\u017f\ud801\ud803\ud806\ud81b\ud83a]/.test(s) ? u : s.replace(/[^]/g, upChar); };
const coMemo = new Map();
/**
 * Finds a company's name in a line, as a word of its own, whatever the capitals: test(line), and out(line), the line with
 * each one (and the character before it) turned into a space. Plain text search, not a pattern per company: thousands of
 * patterns fill the memory the JavaScript engine sets apart for them (16 MB), and from then on it runs every
 * pattern made later, the readers' own too, about ten times slower.
 */
export function companyIn(company) {
  const k = String(company || ''); if (coMemo.has(k)) return coMemo.get(k);
  const c = k.replace(CO_SUFFIX, ' ').replace(/[^\p{L}\p{N}&.+ -]/gu, ' ').replace(/\s+/g, ' ').trim();
  const name = upper(c), n = name.length;
  const next = (l, u, from) => { for (let i = u.indexOf(name, from); i >= 0; i = u.indexOf(name, i + 1)) if (!inWord(l, i - 1) && !inWord(l, i + n)) return i; return -1; };
  const co = n < 2 ? null : {
    test: l => next(l, upper(l), 0) >= 0,
    out: l => { const u = upper(l); let i = next(l, u, 0); if (i < 0) return l; let r = '', at = 0; for (; i >= 0; i = next(l, u, at + 1)) { r += l.slice(at, Math.max(at, i - 1)) + ' '; at = i + n; } return r + l.slice(at); },
  };
  if (coMemo.size > 5000) coMemo.clear();
  coMemo.set(k, co); return co;
}
/** Bullet-ish lines under Requirements / Qualifications style headings (kept for the role window's requirement list). */
export function requirementLines(text = '') {
  const out = [];
  for (const s of sectionsOf(text)) { if (s.head || (s.kind !== 'required' && s.kind !== 'optional')) continue; if (/^(originally posted|apply (?:now|here)|requisition|req(?:uisition)? id)/i.test(s.line) || /requisition id/i.test(s.line)) continue; if (s.line.length > 6 && s.line.length < 400) out.push(s.line); if (out.length >= 25) break; }
  return out;
}

// ---------------------------------------------------------------- R-4.1-04 evidence for word skills
// degree subjects next to a degree word are the degree's field, not a skill (R-4.1-05)
const DEGREE_FIELD = /\b(?:(?:bachelor'?s?|master'?s?|b\.?\s?s\.?c?|m\.?\s?s\.?c?|b\.?\s?tech|m\.?\s?tech|b\.?\s?e\.?|m\.?\s?e\.?|ph\.?\s?d|doctorate|degree|diploma|major(?:ing)?|pursuing|enrolled|studying|graduate)\b[^.;\n]{0,40}?\b(?:in|of)\s+)((?:(?:electrical|mechanical|computer|software|electronics?|aerospace|civil|chemical|industrial)\s+engineering|computer science|electrical|mechanical)(?:\s*(?:,|\/|or|and)\s*(?:(?:electrical|mechanical|computer|software|electronics?|aerospace|civil|chemical|industrial)\s+engineering|computer science|electrical|mechanical|related(?: field| discipline)?s?))*)/gi;
const stripDegrees = s => s.replace(DEGREE_FIELD, (m, f) => m.slice(0, m.length - f.length) + ' ');
const LIST_SEP = /[,;/|•·]|\band\b|\bor\b/;
function inList(line, name) {
  if (!LIST_SEP.test(line)) return false;
  for (const s of SKILL_INDEX) { if (s.name === name || WORD_SKILLS.has(s.name) || GENERAL_READ.has(s.name)) continue; if (s.re.test(line)) return true; }
  return false;
}
// (b) tech phrases, per word; NOT: senses that are never the skill
const EVIDENCE = {
  Go: [/\bgolang\b|\bin Go\b|\bGo (?:developer|services?|engineer\w*|programming|code|microservices|backend)\b|\bwritten in Go\b|\bGo\s*\(|\bGo,/],
  C: [/\bC\s*\/\s*C\+\+|\bC programming|\bin C\b(?![#+])|\bembedded C\b|\bANSI C\b|\bC and C\+\+|\bC\/C#/],
  R: [/\bR programming|\bRStudio\b|\bR Shiny\b|\btidyverse\b|\bin R\b(?![&])|\bR\s*(?:,|and|or|\/)\s*(?:Python|SQL|SAS|Stata|MATLAB|Julia)\b|\b(?:Python|SQL|SAS|Stata|MATLAB|Julia)\s*(?:,|and|or|\/)\s*R\b/],
  Swift: [/\bSwift\b[^.]{0,60}\b(?:iOS|Xcode|SwiftUI|Apple|Objective-C)\b|\b(?:iOS|Xcode|SwiftUI|Apple|Objective-C)\b[^.]{0,60}\bSwift\b/],
  Express: [/\bExpress\.?js\b|\bExpress\b[^.]{0,40}\b(?:Node\.?js|NestJS|TypeScript)\b|\b(?:Node\.?js|NestJS|TypeScript)\b[^.]{0,40}\bExpress\b/],
  React: [/\bReact(?: Native|\.?js| developer| Hooks| components)\b/],
  Spark: [/\bApache Spark\b|\bPySpark\b|\bSpark (?:SQL|Streaming|jobs?)\b/], Unity: [/\bUnity3D\b|\bUnity (?:engine|developer|C#)\b|\bC#[^.]{0,20}\bUnity\b/], Rust: [/\bin Rust\b|\bRust (?:developer|programming|code)\b/],
  Ruby: [/\bRuby on Rails\b|\bin Ruby\b|\bRuby (?:developer|programming)\b/], Julia: [/\bJulia (?:language|programming)\b/], Dart: [/\bDart\b[^.]{0,30}\bFlutter\b|\bFlutter\b[^.]{0,30}\bDart\b/], Elixir: [/\bElixir\b[^.]{0,30}\b(?:Phoenix|Erlang)\b/], Scala: [/\bin Scala\b|\bScala (?:developer|programming)\b/],
  Lua: [/\bLua (?:scripting|programming)\b/], Vue: [/\bVue\.?js\b|\bVue (?:3|2|developer)\b|\bNuxt\b/], Angular: [/\bAngular(?:JS| \d+| developer)\b/], Airflow: [/\bApache Airflow\b|\bAirflow (?:DAGs?|pipelines?)\b/], Looker: [/\bLooker (?:Studio|ML)\b|\bLookML\b/],
  Snowflake: [/\bSnowflake (?:data|SQL|warehouse)\b/], Flask: [/\bFlask (?:API|framework|app)\b/], Celery: [/\bCelery (?:workers?|tasks?)\b/], Cypress: [/\bCypress (?:tests?|testing|\.io)\b/], Lambda: [/\bAWS Lambda\b|\bLambda functions?\b/],
  Excel: [/\bMS Excel\b|\bMicrosoft Excel\b|\bExcel (?:spreadsheets?|models?|modell?ing|skills|macros|VBA)\b|\badvanced Excel\b/i],
  REST: [/\bREST(?:ful)?\b(?: ?API| services| endpoints)?|\bRESTful\b/],
  CAD: [/\bCAD (?:software|tools?|design|modell?ing|drawings?)\b|\b(?:SolidWorks|AutoCAD|Fusion 360|CATIA|Creo|NX)\b/],
  Testing: [/\b(?:unit|integration|automated|automation|QA|software|end-to-end|e2e|regression|load|performance|API|manual) testing\b/i],
  Security: [/\b(?:application|network|cloud|information|cyber|software|product|infrastructure|endpoint|data|web|api|container|platform|devsecops) security\b|\bsecure coding\b|\bsecurity (?:engineering|architecture|testing|best practices|tooling|controls|vulnerabilit\w*)\b/i],
  Networking: [/\bnetwork(?:ing)? (?:engineering|protocols?|infrastructure|administration|design|security|stack)\b|\bTCP\/IP\b|\brouting\b|\bCisco\b|\bnetworking (?:fundamentals|concepts|knowledge)\b|\bLAN\b|\bWAN\b|\bDNS\b|\bBGP\b/],
  Robotics: [/\brobotics\b/i], OpenAI: [/\bOpenAI (?:API|SDK|models?|GPT)\b|\bOpenAI\b[^.]{0,40}\b(?:Anthropic|LangChain|Hugging Face|LlamaIndex|Claude|Gemini)\b|\b(?:Anthropic|LangChain|Hugging Face|LlamaIndex|Claude|Gemini)\b[^.]{0,40}\bOpenAI\b/],
  Embedded: [/./], Jenkins: [/\bJenkins (?:pipelines?|CI|jobs?)\b|\bCI\/CD\b/i], SAP: [/\bSAP (?:S\/4|HANA|ERP|ABAP|BASIS|FICO|MM|SD|SuccessFactors|Fiori|modules?|BW|implementation|consultant)\b|\bABAP\b/], Cisco: [/\bCisco (?:IOS|routers?|switches|networking|ASA|Meraki|certifi\w*|CCNA|CCNP)\b|\bCCNA\b|\bCCNP\b/],
  'Oracle Database': [/./],
};
const NEVER = {
  // "Go home", "Go To Market", a sentence-opening "Go" before a lowercase word
  Go: /\bGo (?:home|on|To Market|to market|live|beyond|further|above|deep|out|back|ahead|for it|-to)\b|\bgo-to-market\b|(?:^|[.!?]\s+)Go\s+(?!developer|services?|engineer|programming|code|microservices|backend|and\b|or\b)[a-z]/i,
  C: /\b(?:Series|Grade|Type|Class|Part|Section|Plan|Vitamin|Level|Schedule|Appendix|Tier|Exhibit|Form|Note|Category|Option|Corp|Inc)\s+C\b|\bC-suite\b|\bC-level\b|\bC\.\s/,
  R: /\bR&D\b|\(R\)|\b[A-Z][a-z]+ R\b(?! programming)/,
  Swift: /\bswift (?:action|response|decision)|\bSWIFT\b/, Express: /\bAmerican Express\b|\bExpress (?:Logistics|Scripts|Employment|Entry|Lane)\b|\bexpress (?:interest|written|consent)/i,
  React: /\breact (?:quickly|to|fast)|\bReact to\b/, Unity: /\bUnity Catalog\b/, Cypress: /\bCypress,\s*(?:CA|California|TX|Texas)\b/, Vue: /\ben vue\b/i, Airflow: /\bairflow (?:routing|management|system)/i,
  Excel: /\b[Ee]xcel (?:at|in)\b|\bexcels?\b(?! ?(?:spreadsheets?|models?|skills|macros|VBA))/, REST: /\bthe rest\b|\brest (?:&|and) recharge\b|\brest of\b/i,
  CAD: /(?:\$|\bCAD\s?\$|\d)\s*CAD\b|\bCAD\s*\$?\s*\d|\bper hour\b[^.]{0,30}\bCAD\b|\bCAD\b[^.]{0,20}\b(?:per hour|salary|hourly|annually|\/hr|\/year)/i,
  Testing: /\b(?:drug|background|covid|alcohol|blood|medical|psychometric|aptitude) (?:testing|tests?)\b/i,
  Security: /\bsecurity clearance\b|\bsocial security\b|\bsecurity (?:guard|officer|deposit|patrol)\b|\bphysical security\b/i, Networking: /\bnetworking (?:events?|opportunit\w*|skills|sessions?)\b/i,
  OpenAI: /\b(?:ex-|former )OpenAI\b|\bcustomers? (?:like|include|such as)[^.]{0,60}OpenAI\b|\binvestors?[^.]{0,60}OpenAI\b|\bbacked by[^.]{0,60}OpenAI\b/i,
};
const canHave = (name, line) => (!NEVER[name] || !NEVER[name].test(line)) && !(OVER.no[name] || []).some(re => re.test(line));
// counted only when written with a capital ("never lowercase")
const CAPS_ONLY = new Set(['Swift', 'Express', 'React', 'Spark', 'Unity', 'Rust', 'Ruby', 'Julia', 'Dart', 'Elixir', 'Scala', 'Lua', 'Vue', 'Angular', 'Airflow', 'Looker', 'Snowflake', 'Flask', 'Celery', 'Cypress', 'Lambda', 'Excel']);
// counted only with their own tech phrase, never for being in a list
const PHRASE_ONLY = new Set(['Security', 'Networking', 'CAD', 'OpenAI', 'Robotics']);
/** Does this line show the word as the skill? 'sure', 'weak' (capitalised but no evidence) or ''. */
function wordEvidence(s, line, fromTitle) {
  const m = line.match(s.re instanceof RegExp ? s.re : /$^/); if (!m && !(s.name === 'Embedded' && s.re.test(line))) return '';
  if (s.name === 'Embedded') return 'sure'; // its own pattern is the test (1 wrong use in 323)
  if (CAPS_ONLY.has(s.name) && !/[A-Z]/.test(m[0])) return '';
  if (!canHave(s.name, line)) return '';
  if (fromTitle) return 'sure';
  if ((EVIDENCE[s.name] || []).some(re => re.test(line)) || (OVER.yes[s.name] || []).some(re => re.test(line))) return 'sure';
  if (!PHRASE_ONLY.has(s.name) && inList(line, s.name)) return 'sure';
  // a capitalised word with no evidence: unsure (never counted as had or missing)
  return /[A-Z]/.test(m[0]) ? 'weak' : '';
}
const WHERE_RANK = { title: 0, required: 1, role: 2, optional: 3 };
/**
 * The skills a posting names, each with where it was found (title, required, role or optional lines) and how sure
 * the reading is: [{ name, group, where, sure }]. Never read from the company's own text, benefits, pay lines or a
 * "Location:" line; the employer's own name is taken out first; degree subjects are the degree's field (R-4.1-05).
 */
export function postingSkills({ title = '', description = '', company = '' } = {}) {
  const co = companyIn(company);
  const clean = l => stripDegrees(co ? co.out(l) : l);
  const parts = { title: [clean(String(title || ''))], required: [], role: [], optional: [] };
  for (const s of sectionsOf(description, { company })) {
    if (s.head || !parts[s.kind] || /^\s*(?:location|based in|office)\s*:/i.test(s.line)) continue;
    parts[s.kind].push(clean(s.line));
  }
  const found = new Map();
  for (const where of ['title', 'required', 'role', 'optional']) {
    const lines = parts[where]; if (!lines.length) continue;
    const all = lines.join('\n');
    for (const s of SKILL_INDEX) {
      const had = found.get(s.name);
      if (had && (had.sure || WHERE_RANK[had.where] <= WHERE_RANK[where])) continue;
      if (where === 'optional' && (GENERAL_READ.has(s.name) || s.name === 'Robotics' || s.name === 'OpenAI')) continue;
      if (!s.re.test(all)) continue;
      if (!WORD_SKILLS.has(s.name)) { if (!had) found.set(s.name, { name: s.name, group: s.group, where, sure: true }); continue; }
      let best = '';
      for (const l of lines) { const e = wordEvidence(s, l, where === 'title'); if (e === 'sure') { best = 'sure'; break; } if (e === 'weak') best = 'weak'; }
      if (best === 'sure') found.set(s.name, { name: s.name, group: s.group, where, sure: true });
      else if (best === 'weak' && !had && where === 'required') found.set(s.name, { name: s.name, group: s.group, where, sure: false });
    }
  }
  // the title's tech form vouches for a word found in the lines ("Go Developer" makes "Go" in the lines sure)
  return [...found.values()];
}
/**
 * The skills a text names, read with the same word rules, from the whole text (a résumé, a page, a README): only the
 * sure readings, as [{ name, group }].
 */
export function extractSkills(text = '', title = '') {
  const lines = [String(title || ''), ...lineSplit(text)].map(stripDegrees).filter(Boolean);
  const all = lines.join('\n'); const out = [];
  for (const s of SKILL_INDEX) {
    if (out.some(x => x.name === s.name) || !s.re.test(all)) continue;
    if (!WORD_SKILLS.has(s.name)) { out.push({ name: s.name, group: s.group }); continue; }
    if (lines.some((l, i) => wordEvidence(s, l, i === 0 && !!title) === 'sure')) out.push({ name: s.name, group: s.group });
  }
  return out;
}
