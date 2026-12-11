// Outreach helpers with no AI in them. Lookout never talks to an AI service: it builds a prompt by fixed rules from
// what it already has (the role, the company, your profile), and you paste that into whichever AI you use yourself.
// What the AI then writes is the AI's, not Lookout's, and Lookout cannot check it.
//
// Also here: who an email is addressed to, and when a role is waiting on the "Any reply?" question.

const DAY = 864e5;
export const REPLY_AFTER_DAYS = 7;
const list = v => (Array.isArray(v) ? v : String(v || '').split('\n')).map(s => String(s).trim()).filter(Boolean);
const skillName = s => (typeof s === 'string' ? s : s?.name || '');
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();

/** The founder an email can be addressed to: the first one whose name is not marked as possibly misread. */
export function recipient(contacts) {
  return (contacts?.founders || []).find(f => f?.name && !f.caution) || null;
}

/**
 * Is this pipeline entry waiting on "Any reply?" It is when the role has sat in Applied or Contacted for a week
 * with no reply recorded, counting from the last time the question was answered "not yet".
 */
export function awaitingReply(t, now = Date.now()) {
  if (!t || !['applied', 'contacted'].includes(t.status) || t.replied) return false;
  const since = Math.max(Date.parse(t.at) || 0, Date.parse(t.askedAt) || 0);
  return since > 0 && now - since > REPLY_AFTER_DAYS * DAY;
}

/**
 * The prompt to paste into an AI. `have` is the skills the posting names that the profile lists.
 * With `followUp` it asks for a short second email instead of a first one.
 * No email address, phone number or link to a private file is put in it.
 */
export function outreachPrompt({ job = {}, profile = {}, contacts = null, have = [], followUp = false, daysSince = null, now = Date.now() } = {}) {
  const to = recipient(contacts); const unsure = (contacts?.founders || []).filter(f => f?.name && f.caution).map(f => f.name);
  const skills = (job.skills || []).map(skillName).filter(Boolean);
  const mine = list(profile.skills); const haveSet = new Set(have.map(s => s.toLowerCase()));
  const others = mine.filter(s => !haveSet.has(s.toLowerCase())).slice(0, 25);
  const link = profile.link || profile.portfolio || profile.github || '';
  const fundDays = job.funding?.at ? Math.max(0, Math.round((now - Date.parse(job.funding.at)) / DAY)) : null;
  const posting = String(job.description || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
  const L = [];
  if (followUp) {
    L.push(`Write a short follow-up email from me about the ${job.title} role at ${job.company}.`,
      `I wrote to them${daysSince != null ? ` ${daysSince} days ago` : ' earlier'} and have had no reply.`, '',
      'Rules:', '- Use only the facts below. Do not invent anything about me or about the company.',
      '- Under 70 words, plain text. Polite, no pressure, no guilt, no flattery.',
      '- Start with a subject line. End with my name.',
      '- If a fact you need is missing, leave a [gap in square brackets] for me to fill in.');
  } else {
    L.push(`Write a short first email from me about the ${job.title} role at ${job.company}.`, '',
      'Rules:', '- Use only the facts below. Do not invent projects, numbers, employers, or anything about the company.',
      '- Under 130 words, plain text, no buzzwords, no flattery.',
      '- Start with a subject line. End with my name.',
      '- Mention at most two things from my background: the ones closest to what the role asks for.',
      '- If a fact you need is missing, leave a [gap in square brackets] for me to fill in.');
  }
  L.push('', 'THE ROLE', `Title: ${oneLine(job.title)}`, `Company: ${oneLine(job.company)}`);
  if (job.location) L.push(`Location: ${oneLine(job.location)}`);
  if (job.funding?.label) L.push(`Funding news: ${oneLine(job.funding.label)}${fundDays != null ? `, reported ${fundDays} day${fundDays === 1 ? '' : 's'} ago` : ''}`);
  if (skills.length) L.push(`Skills the posting names: ${skills.slice(0, 20).join(', ')}`);
  if (posting && !followUp) L.push('From the posting:', '"""', posting, '"""');
  L.push('', 'WHO I AM WRITING TO');
  if (to) L.push(`Name: ${oneLine(to.name)}${to.role ? ` (${oneLine(to.role)})` : ''}`);
  else L.push(`No confirmed name. Address it to the ${oneLine(job.company)} team.`);
  if (!to && unsure.length) L.push(`A name that may be a founder's, not confirmed, so do not use it: ${unsure.slice(0, 3).map(oneLine).join(', ')}`);
  L.push('', 'ABOUT ME', `Name: ${oneLine(profile.name) || '[my name]'}`);
  if (profile.headline) L.push(`Headline: ${oneLine(profile.headline)}`);
  if (profile.pitch) L.push(`In my own words: ${oneLine(profile.pitch)}`);
  if (have.length) L.push(`Skills I have that the posting names: ${have.join(', ')}`);
  if (!followUp) {
    if (others.length) L.push(`My other skills: ${others.join(', ')}`);
    const exp = list(profile.experience).slice(0, 6), proj = list(profile.projects).slice(0, 6), edu = list(profile.education).slice(0, 3);
    if (exp.length) L.push('Experience:', ...exp.map(x => `- ${x}`));
    if (proj.length) L.push('Projects:', ...proj.map(x => `- ${x}`));
    if (edu.length) L.push('Education:', ...edu.map(x => `- ${x}`));
  }
  if (link) L.push(`My work: ${oneLine(link)}`);
  return L.join('\n');
}
