# Lookout's rule book

> **Section 2 records every decision; where a decision differs from the text under it, the decision wins.** Rules marked New, Changes or Goes are built in section 7's order.

Written 2026-12-11 from the design review and the decisions recorded in section 2, including two decisions taken after the review (keep the 0 to 100 match number and the words "Strong match", later reversed in D1; a slider for alert loudness). Where a decision differs from the review's conclusions, the decision is followed. Letters such as "ruling E" name the review's conclusions. It describes every rule that decides which roles a person sees, how they are labelled, ordered, set aside and alerted on: what each rule is for, what it does, where its result shows, and whether it works that way in the app today.

## 1. How to read this

**What Lookout's rules do.** Lookout reads job postings from many boards. For every posting, fixed rules turn the text into facts (the skills it names, the years it asks for, where it is, whether it is computing work). For every person, fixed rules read the profile into facts (country, years of paid work, graduation year, skills, the kinds of work they do). Then rules compare the two and give each role one outcome for that person. An AI is never asked about a clear case. It may only look at a small number of close calls each day, and everything must work sensibly with no AI connected at all. (Since 2026-12-11 no AI reads any role for its outcome: the person's own agent reviews a batch of roles now and then, and Lookout adjusts the word lists its rules read, 4.7.)

**The three outcomes** (decided in the design review; the app today uses other words, see 4.6):

| Outcome | Meaning | Where it shows |
|---|---|---|
| **Fit** | No rule sets it aside, and every fact that matters is known and fits. | For you, and it may push an alert. |
| **Close call** | No rule sets it aside, and it would be a Fit but for exactly one open fact. The open fact is named in plain words. | For you, below recent fits. Never pushes unless an AI read it (4.8). |
| **Set aside** | A rule is sure, from a stated fact, that the role is not for this person. | Not in For you. Still in Jobs, with the reason. Never alerts. |

Roles the employer took down, and postings that may not be a real opening (a talent pool), are counted apart as **not open**. They are not "set aside for you".

**The three states of a fact.** Every fact read from a posting is one of:
- **Stated**: the posting says it, in a place that is about this role (a requirement line, the location field, the title).
- **Not stated**: the posting does not say it. A special case is **not read**: Lookout holds under 300 characters of the posting's own text, so it cannot tell.
- **Unsure**: the posting says something, but the wording leaves room for doubt (years only "ideally", a degree read from a list of options, a word that is also an ordinary word).

Only stated facts may set a role aside. Not stated and not read never set a role aside.

**Status marks** on every rule:
- **In the app**: works this way today.
- **Changes**: in the app, but the agreed rule differs. The block says how.
- **New**: agreed, not built.
- **Goes**: to be removed.

"Today" means the repository at commit 999b554 (which the design review read) plus the work committed just after it as 6e10665 in `src/taxonomy.mjs`, `src/store.mjs`, `server.mjs` and `public/app.js` (an interim tightening of the computing filter, "Tech Consulting" as a kind, fixes for going back between screens, and set-aside counts that follow the current settings). Where that interim work matters, the rule says so. Line numbers are as at 999b554 unless a rule says otherwise; `src/taxonomy.mjs` has grown since, so search by the function name there.

**Contents**
1. How to read this
2. Decisions (D1 to D24)
3. The principles every rule follows
4. The rules, by area
   - 4.1 Reading a posting into facts
   - 4.2 What a role is
   - 4.3 One role, one company
   - 4.4 Reading the person
   - 4.5 Who can take a role
   - 4.6 How well it fits, and what For you shows
   - 4.7 Close calls, and keeping the rules sharp
   - 4.8 Alerts
   - 4.9 Your keywords and your rules, and what an agent may change
5. Known wrong readings today
6. What success looks like
7. Build order
8. Where the numbers come from, and what was not tested

A note on words used throughout: "an early-career profile" means a made-up early-career profile (a student in India with no paid work, graduating in 2027). Unless a rule says otherwise, numbers were measured on 28,242 stored postings, December 2026. "Kind" means the kind of work (Backend, Mobile, Sales...). "Text" means the posting's own words, not the company's About section.

---

## 2. Decisions

Each item gives the question, the recommendation, the alternative, and what changes for a person. Items D1 to D5 are the main points the design review left open; the rest are smaller questions the review did not settle.

### Decided (2026-12-11)

The review's conclusions stand, with the decisions below. Where a decision differs from the recommendation printed under an item, **this table is what is built**; the items underneath are kept as the record of what was asked.

| # | Decision |
|---|---|
| D1 | **Remove the 0 to 100 number altogether**, because it does not measure one clear thing and can mislead. This reverses an earlier decision and matches the review's recommendation. In its place: the outcome (Fit, Close call, Set aside) and the sentence "You have h of the n skills it names. Not on your profile: ..."; a role alerts when it is a Fit by the rules, with no skills minimum, and a Fit naming few skills still alerts (the alert says "Names few skills"); Apply for me may send only for a Fit, with the daily cap and "the first 10 come to me" kept; lists order by Fits first, the person's kinds first, more of the named skills, then newer; "Best chance" and "Strong / Good / Partial match" go. |
| D2 | **Count nice-to-have skills in "h of n"**, each marked "(nice to have)". Not the recommendation. |
| D3 | **Yes: roles abroad leave For you by default** and stay in Jobs, labelled "Outside <country>". A remote role stays in For you when the person has said they want remote roles and the role is open to them; a role marked remote for one other country ("Remote - US") is that country's role unless its text says it is open to the person's country or to anywhere. A saved view or filter that names a place shows that place's roles. The same holds for any country (for a person in the US, roles outside the US are labelled and kept out of For you unless remote and wanted). |
| D4 | **3 years, non-students only**, and the person can switch internships back on. |
| D5 | Yes, rename to "Computing". |
| D6 to D9 | Yes, as recommended. |
| D10 | Yes, and **every "Not computing work" correction can be undone** from one place in Settings. |
| D11 to D13 | Yes, as recommended. |
| D14 | Yes: an answer on a Close call is a visible profile edit, never a hidden exception. |
| D15 | Yes, with one change: **a person who has some of the required languages but not all is a Close call, not set aside.** Set aside only when they list none of the languages required. |
| D16 | Yes, ordered **fits first, then the company's other roles**, with a choice inside that section: fits only, or all roles. |
| D17 | **Keep the agent's one word** (apply / consider / stretch / skip), labelled "Your agent's suggestion", shown only on roles the agent was asked to prepare, and never used for ordering, alerts or what counts as a Fit. |
| D18 | Yes. |
| D19 | Work modes: a Jobs filter only. **Remove the must-haves box and the typed deal-breakers box.** What rules can check (clearance, citizenship, sponsorship, degree, place) are plain rules, not things to type. |
| D20, D21 | Yes. |
| D22 | **Quiet hours off by default**, and editable. Not the recommendation. |
| D23 | **Divisions are separate companies** (Samsung Research America is not Samsung). Never merged on a similar name. |
| D24 | **The wider band: a senior, lead or staff title with no years is a Close call from 2 to under 4 years**, and the years number **stays editable**. Not the recommendation. |
| Level not stated | **A Fit when nothing else is open** (decided 2026-12-11): a role with no years, no level word in the title and nothing from the source is never a Close call for that reason; it shows "Level not stated". |

**Decided 2026-12-11. Nothing is still open.** Building follows section 7's order.

---

**D1. The 0 to 100 match number: what it is made of, and where it is never shown.**

An earlier decision kept the number and the words "Strong match" (kept when a person meets a majority of the criteria), leaving the review's view for later; the decision table above later removed the number (D1). The review's reasons are in the box in R-4.6-06. What was asked:

- **D1a. What the number is made of.** The framing: it reflects how many of the role's criteria the person meets. Proposal: the criteria are (1) each skill the posting names in its title, role and requirement lines (nice-to-haves apart, see D2), and (2) the other facts the rules check for the person: place, level and years, degree, graduation year, right to work, kind of work. The number is the share of those criteria met, out of those that are known. A criterion that is not stated in the posting is left out, never counted as met or missed. Alternative: skills only, as today (every named skill counts, the count shrinks for long lists, see the box).
- **D1b. What "Strong match" means.** Proposal: a clear majority of the known criteria met, with every hard rule passed (a role that is Set aside is never called a strong match). Suggested line: two thirds or more. Alternative: today's line (75 or more) or "Strong only with no skill missing" (one review's proposal).
- **D1c. Where the number is never shown (the review's safeguards, which still apply):** a role whose posting text was not read shows "Skills not known" and no number; a role naming fewer than three skills says "Names few skills" and no number; the number is never followed by "%" and never called a chance, and the sort "Best chance" is renamed; the sentence "You have h of the n skills it names. Not on your profile: ..." always stands next to it, so the number can be checked.
- **D1d. Its uses.** The earlier decision kept the number as the alert threshold (today 60) and the Apply for me limit (today 80). Proposal: those apply only to roles that are a Fit or a Close call by the rules, so a set-aside role can never alert or be applied to because its number is high. Say whether the thresholds stay at 60 and 80, and whether a Fit that has no number (it names fewer than three skills, or its text was not read) may still alert. Recommendation: yes, because early-career postings often name few skills, and the push then shows "Names few skills" or "Skills not known" instead of a number.
- **D1e. The other words.** Keep "Good match" (50 to 74 today) and "Partial match" (25 to 49), or only "Strong match" and the number? Recommendation of this book: only "Strong match", to keep choices few.

**D2. Leave nice-to-have skills out of the count?**
- Recommendation: yes. They are shown on their own line ("Also nice to have: Kubernetes (you have it), Terraform") and never counted as missing. Measured on 28,242 stored postings, December 2026: 11.6% of all skill mentions (18,763 of 161,156) are named only as nice to have.
- Alternative: count them in "h of n" like any other named skill (one review's position, marking them "(nice to have)").
- What changes: a posting that lists Python as required and Kubernetes as "a plus" reads "1 of 1" for a Python person, not "1 of 2".

**D3. Roles abroad leave For you by default?**
- Recommendation: yes, with one switch, "Also show roles in other countries". They stay in Jobs, labelled "Outside India". For an early-career profile (a student in India with no paid work) this takes about 83% of all roles out of For you (measured on 28,242 stored postings, December 2026: 23,572 roles; a per-place reading: 23,393; a more cautious count: about 14,000 of 15,482 abroad roles not flagged remote).
- Alternative: show them, labelled and ranked lower. Measured on the same postings: For you fits would rise from 771 to 3,491, only 375 of them in India, and the AI close calls from 0.73% to 2.41% of roles.
- What changes: the US on-site internship that started this would not reach For you or the phone. The rule needs a country on the profile; without one it does not run (see R-4.5-04). A profile saved before the country field was added has no country until the person types one.

**D4. Internships for experienced people: set aside from 3 years of paid work, or from 2?**
- Recommendation (adopted by the review): 3 years, and only for someone who is not a student.
- Alternative: 2 years.
- What changes: a non-student with 2 years would or would not see internships.

**D5. Rename the field "Software & IT" to "Computing"?**
- Recommendation: yes, and move Robotics & Autonomy and Chip Design into it. Needs saved views, filters and fit profiles migrated together (`fields: ['Software & IT']` becomes `['Computing']`, `Robotics` becomes `Robotics & Autonomy`), or old values are rejected as invalid.
- Alternative: keep the old name.
- What changes: the Field filter then equals the computing scope exactly.

**D6. Is a plain "Product Manager" computing?**
- Recommendation: no. Technical program and product managers (a technical word in the title: technical, software, IT, cloud, data, AI, platform, API, infrastructure...) are computing, kind Technical Program / Product. Plain "Product Manager" is Product, not computing.
- Alternative: count every product manager as computing (many computing graduates move into product).

**D7. Are GNC, controls and simulation engineers computing?**
- Recommendation: no, unless the title says software ("Flight Software Engineer", "Simulation Software Engineer").
- Alternative: yes, because they write code.

**D8. Is a plain "Business Analyst" computing?**
- Recommendation: computing when the title names an IT system (ERP, SAP, Salesforce, CRM, IT, digital) or the posting settles it; otherwise unsure (123 roles today). In India it is often an IT-services entry role.
- Alternative: always computing, or never.

**D9. Paid AI-training gigs ("Coding Expert, AI Trainer", "AI Data Rater").**
- Recommendation: coding ones are computing (Software Engineering); all others are not (Other).

**D10. May a person mark a role "Not computing work"?**
- Recommendation: one action in the role's menu that sets it aside; after the same correction on 3 roles of one title pattern, Lookout logs it as a vocabulary suggestion for you. No per-person rule editing.
- Alternative: no correction; only vocabulary updates fix labels.

**D11. When the profile names no citizenship, may the country the person lives in stand in for it?**
- Recommendation: yes, with words that say so ("Your profile says you live in India and names no citizenship: add it in Profile if you are a US citizen."). Measured: 106 citizens-or-clearance roles survive the place rule for an early-career profile (a student in India with no paid work); without the stand-in they all stay in For you.
- Alternative: never infer citizenship; such roles show with a caution only.

**D12. Unpaid roles: label only, or hide?**
- Recommendation: label "Unpaid" only, plus a switch "Hide unpaid roles", off.

**D13. A Summer internship in the person's graduation year (Summer 2027 for a 2027 graduate).**
- Recommendation: Close call with the line "A Summer 2027 internship; you graduate in 2027. Many of these want people still studying afterwards."
- Alternative: Fit.

**D14. One-tap answers on a Close call.**
- Recommendation: the person may answer a check ("My internships count", "I speak German") and it becomes a visible profile edit, never a hidden exception.

**D15. Required languages.**
- Recommendation: a role that requires a language the person does not list is set aside; "preferred" is a Close call; a posting written in another language is a Close call for someone who does not list that language. Profile gets a "Languages" line, default English.
- Alternative: set aside postings written in another language outright.

**D16. Followed companies in For you.**
- Recommendation: a pill on rows, and a small last section "From companies you follow" holding their computing roles at your level that are not fits. No setting.

**D17. The agent's written view of a role while preparing an application (`save_evaluation`).**
- Recommendation: keep the text (it is application preparation) but drop its apply / consider / stretch / skip word, so no screen shows an AI verdict on a role outside close-call reading.

**D18. "Best match learns from you" (the learned nudge).**
- Recommendation: keep it only as a tie-break inside one section of For you, never moving a Close call above a Fit.

**D19. Work modes and must-haves, which only the AI ever weighed.**
- Recommendation: drop must-haves. Work modes stay only as a Jobs filter, never a For you rule, never inferred from a résumé.

**D20. Show "Not stated" instead of guessed values.**
- Recommendation: yes. About 15,600 roles change from a guessed "On-site" to "Work mode: not stated", and roles whose level is unknown change from "Mid" to "Level: not stated". Filters get "include not stated" switches, on by default.
- Alternative: keep the guesses, which read as facts.

**D21. New skill vocabulary, including SAP and ServiceNow.**
- Recommendation: add Jira, Jenkins, Ansible, Unix, Windows Server, Active Directory, TCP/IP, Cisco, Splunk, SIEM, Oracle Database, OOP, and a new technical group "Enterprise software" holding SAP and ServiceNow.

**D22. Quiet hours on by default (22:00 to 07:00)?**
- Recommendation: yes, shown and editable; held roles go into the 07:00 roundup. Settings must say the computer has to be on for anything to be held or sent.

**D23. Company divisions (Honeywell Aerospace, Samsung Research America, Coupang Internal): one company or several?**
- Recommendation: separate records, linked as a group only for suggestions ("Also block Honeywell Aerospace?"), never merged silently.

**D24. Title seniority close-call band, and whether one years number stays editable.**
- The review left these slightly apart. For a title with "senior", "lead" or "staff" and no years: one proposal makes it a Close call from 2 years to under 4; another from 2 to under 3 (measured: the wider band would make 34 of 71 such good roles a Close call for a UK analyst with 3 years). Separately, two proposals keep one editable number ("Show roles asking up to N more years than I have"); the review's conclusions have no such setting.
- Recommendation of this book: the narrower band (2 to under 3), because close calls must stay few; and no editable number, to keep choices few. Both were left for a decision (see the table above).

---

## 3. The principles every rule follows

These come from rulings B and H and from the review of how postings are read. Every rule in chapter 4 obeys them.

**3.1 What may set a role aside.** Only:
- a rule that reads the **title** (another profession, a physical trade, a senior title with no years stated);
- a **structured field** from the source (the location, the source's own type where the title agrees, a taken-down flag);
- a **quoted required sentence** from a posting of which Lookout holds at least 300 characters of its own text, compared with a fact **the profile states**.

**3.2 What may never set a role aside.**
- word counts or word balances in the text;
- the company's other roles;
- unsure or nice-to-have skills; "Skills not known"; "Names few skills";
- years marked preferred, ideally or a plus;
- a degree read from a list of options or from "preferred";
- "may sponsor" or "may require" visa wording;
- a guessed work mode (the "On-site" that today is filled in whenever a location exists);
- a place that is not stated or cannot be read;
- the default level "Mid";
- any fact from text under 300 characters;
- a fact missing from the profile.

These may only move a role toward computing, toward Fit, or mark it unsure.

**3.3 When a fact is missing.**
- Missing from the **posting**: the role is shown, with the fact named as "not stated". It is never a Close call for that reason alone and never set aside.
- Missing from the **profile**: the rule that needs it does not run. The person sees **one banner line** at the top of For you, not a line on every role. Example: "Add the country you live in: 412 roles ask for a right to work that could not be checked."

**3.4 The order rules run in.** Measurements depend on it (ruling B): place, then eligibility (graduation year, right to work, citizenship, degree), then level and years, then kind and skills, then close-call counting. The first set-aside reason found is the headline reason; every other reason found is listed as "Also: ...".

**3.5 AI only for close calls.** An AI is never asked about a clear case. It may read a Close call only when the open fact is one the posting could answer, the posting text is at least 300 characters, the role was first seen in the last 72 hours, and the day's budget (30 by default) is not spent. Every answer must quote the posting, or it is thrown away. With no AI, nothing is waiting: the rules' own answer is shown, honestly labelled. AI stays for other jobs only: a company's reputation and preparing an application. AI reading of résumés is removed.

**3.6 Words.** The 0 to 100 match number and "Strong match" stay (an earlier decision, reversed by D1), but never with a percent sign, never for a role whose text was not read, never for a role naming fewer than three skills, and never called a chance; no "Best chance", no "picked for you" for something the rules merely did not set aside, no "Not judged yet", no "AI says apply". A count says what it counts ("628 entries, 681 roles"). A match is never presented as a likelihood of being hired.

**3.7 One function per idea.** One company key, one title key, one list of kinds, one seniority table, one experience rule: shared by For you, Jobs, alerts, blocking and the agent tools. Today several of these exist twice with different limits.

**3.8 Two limits no keyword, rule or switch can cross** (decided 2026-12-11; 4.9). A role the employer took down, or that may not be a real opening, is never shown as open: these two rules cannot be switched off. "Apply for me may not send it" always beats "Apply for me may send it". With them: a rule never touches where an agent must stop and hand over to the person (a sign-in, a bot check, a password, a consent, a payment, an ID), and holds no setting, so it cannot change any of the five below.

**3.9 Five settings only the person changes, at the computer** (decided 2026-12-11; R-4.9-07). An agent can change everything a person can in Settings except: (1) Ask me first or Apply for me, and Apply for me's limits and pause; (2) Let Lookout start your agent, and its run limits; (3) Other devices, the tunnel address and the device key; (4) API keys, the agent's own key, and the browser program path; (5) clearing a profile, deleting data, importing or restoring a backup. The contact-details switch stays the person's too. The reason: an agent reads postings and web pages written by strangers, which can carry instructions; these five would let such text raise the agent's own power or open the computer.

---

## 4. The rules, by area

Every rule block has the same fields. "Reads" is the input. "Decides" is the exact behaviour. "Missing" is what happens when the input is absent. "Sees" is the words on screen. "Used in" is where the result goes. "Code today" is the file and function. "Status" is one of the four marks. "Measured" is the evidence from the design review (both figures, when two measurements differ). "Examples" are real postings.

### 4.1 Reading a posting into facts

Reading never uses AI. For each fact it gives stated, not stated (or not read), or unsure, and keeps the quote the fact came from, so the person can always check why.

#### R-4.1-01 Cutting the posting into sections
- **For:** knowing where each word sits, so a word in "About us" is not read as a requirement.
- **Reads:** the posting text, line by line.
- **Decides:** each line takes the kind of the last heading above it: **role** (responsibilities, what you'll do, about the role), **required** (requirements, qualifications, must have, who you are, you have, skills), **optional** (nice to have, bonus, preferred, pluses, desired, good to have), **pay** (compensation, salary, pay range, stipend), **company** (about us, who we are, our mission, life at, why join, benefits, perks, what we offer, equal opportunity, EEO, accommodation, privacy, our values), or **unknown** (before the first heading). A heading is a line under 70 characters that ends with a colon, or is Title Case or ALL CAPS with no full stop, and contains one of those words. One line inside required or role that says "is a plus", "nice to have", "preferred", "ideally", "bonus", "desirable" or "would be great" is optional for that line only. An opening paragraph naming the company with no list shape is company; otherwise role. A capitals line holding a known skill ("SQL, AWS, GCP") is never dropped as a heading.
- **Missing:** no headings at all: the whole text is role; if under 300 characters, every fact from it is unsure.
- **Sees:** nothing directly; it decides what the other readers may read.
- **Used in:** every reader below.
- **Code today:** `public/skills.mjs` `requirementLines` (lines 84 to 100): `REQ_HEAD` switches reading on, `NEXT_HEAD` off; capitals lines matching `^[A-Z0-9 &/,:-]{3,40}$` are skipped (which drops "SQL, AWS, GCP"); cap 25 lines of 7 to 399 characters.
- **Status:** **In the app** (2026-12-11: `public/skills.mjs` `sectionsOf` and `headingKind`; a sentence-shaped heading such as "You're a great fit if you have" is read as requirements too).
- **Measured:** 14,020 of 28,242 roles (50%) have no requirement lines by today's rule. About 10% of skill mentions (4,665 of 47,142, a floor) sit only after an About, benefits or EEO heading.
- **Examples:** "About Phantom: ... $150M Series C" then "Requirements: Python, Go": today gives C as a skill; the rule gives Python and Go only. "Benefits: $1.5K monthly meal stipend": today becomes pay; the rule reads no pay.

#### R-4.1-02 Text read or not read
- **For:** never judging skills or requirements from a posting Lookout never really read.
- **Reads:** length of the posting's own text (not its company part).
- **Decides:** under 300 characters gives `skillsRead: 'not read'`. Such a role gets no skill count, cannot be set aside on any text fact, and cannot be a Close call that goes to an AI.
- **Missing:** no text gives not read.
- **Sees:** "Skills not known: the posting's text was not available."
- **Used in:** skills sentence (4.6), close calls (4.7), alerts (4.8), every text set-aside (4.5).
- **Code today:** `src/posting.mjs` `ownTextLength`, `readPosting` (`pf.rd`); `public/outcome.mjs` `skillsOf`. Build step 16 (`src/fulltext.mjs`): a role under 300 characters whose link is a posting on a careers platform Lookout reads (SmartRecruiters, Greenhouse, Lever, Ashby, Workable, Oracle, Workday on myworkdaysite.com, and from 2026-12-23 Microsoft's own careers site, and Apple's while that experimental source is on) has that one posting's text read through the platform's public interface, in the background (3 requests a minute per host, one every 3 minutes for Microsoft and one a minute for Apple, 1,500 a day, a host that answers "too many" rests), roles in or near the person's country and internships first; the role is then read again (`Store.rereadText`). Each role tried keeps a note (read, gone, too short, bot check, failed: tried again after 1 day, then 3, then given up). The role window says "Posting text read on {date}", "Posting text not read yet" or "Posting text not available", with the link; Settings, Sources has the count and a pause switch.
- **Status:** **In the app.** Left unread: YC job pages (an experimental source whose terms forbid automated reading), Workday's myworkdayjobs.com (answers with a bot check), and Amazon's and Apple's roles while those experimental sources are off, employer sites Lookout has no reader for (Meta, iCIMS, Eightfold, UltiPro, Jobvite...), plus Startup.jobs rows whose feed gives only a summary.
- **Measured (2026-12-11, step 16, on the 28,242 postings):** 8,077 roles hold under 300 characters of their own text (7,938 under 300 characters in all); 4,501 (56%) have a link step 16 can read (SmartRecruiters 3,901, Greenhouse 249, Oracle 137, Ashby 129, Lever 45, Workable 30, Workday 10); of 2,352 such internships, 555. Left: 1,073 YC, 984 myworkdayjobs.com, 1,049 other employer sites (iCIMS 139 and Eightfold 50 among them), 244 list short links (go.vansh.nyc) not followed in that copy of the data, 206 Startup.jobs, 20 others.
- **Measured:** 7,771 roles (27.5%) in a first count, 7,938 (28%) in a second, have under 300 characters; 1,678 of the 1,735 zero-skill internships are such stubs; of 5,877 zero-skill roles, 5,116 (87%) are stubs. Another count gives 5,116 (18%) with no text and no skills; the rest have some skills from the title or source tags, and those show the count.
- **Examples:** texts like "Category: software", "Information Technology", "Analyst". LinkedIn "Software Engineer - Fullstack (HRIS)", Bengaluru, entry: today "skip" at 0; under the rule it is a Fit with "Skills not known".

#### R-4.1-03 Recognising a skill
- **For:** listing the tools, languages and disciplines the posting asks for, each with where it was asked and how sure the reading is.
- **Reads:** title, role, required and optional lines only; the skills vocabulary (`SKILLS`, 10 groups, about 200 names: Languages, Frontend, Backend, Data, AI / ML, Infra, Product, Business, Hardware, Other shown as "Tools & practices").
- **Decides:** first removes the company's own name (with Inc, Labs and the like stripped) and any "Location:" line. Matches vocabulary names case-blind, not inside a longer word. Each skill gets `where`: title, else required, else role, else optional; and `sure: true` unless it is a word-skill that passed only its weak test (R-4.1-04). Long forms count: Postgres to PostgreSQL, Google Cloud (Platform) to GCP, Amazon Web Services to AWS, K8s to Kubernetes, ReactJS / React.js to React, NodeJS to Node.js (bare "Node" only next to JavaScript or TypeScript), "large language models" to LLMs, "natural language processing" to NLP, sklearn to scikit-learn, ASP.NET and .NET Core to .NET. Aliases kept: Golang to Go, LLM to LLMs, Lambda to Serverless.
- **Missing:** not read: the list keeps only what the title gives.
- **Sees:** skill chips; an unsure skill has a dotted underline and "This word may not mean the skill here." and never counts as had or missing.
- **Used in:** skills sentence (4.6), computing evidence (4.2), search, the skills filter, agent tools `skillsOnProfile` / `skillsNotOnProfile`, Grow and niches counts.
- **Code today:** `public/skills.mjs` `extractSkills` (line 72) reads title plus the whole text; `LONG_FORMS` (line 34) is used only to name a skill already found, never to find one; `SKILL_ALIASES` (line 17).
- **Status:** **In the app** (2026-12-11: `postingSkills` reads by section with where and how sure; long forms find skills).
- **Measured:** never found today because only the long form appears: Postgres 328 postings, "Google Cloud" 636, "large language models" 647, "Amazon Web Services" 137.
- **Examples:** "Strong Postgres skills": today nothing; the rule reads PostgreSQL. "Category: software" as the only text: not read, no count.

#### R-4.1-04 Words that are skills only in some places
- **For:** a short word that is also ordinary English (or French, or a company or place) counts only with positive evidence.
- **Reads:** the line the word sits in.
- **Decides:** evidence is (a) the word sits in a list with another known skill on the same line, (b) a tech phrase next to it, or (c) its tech form in the title. Per word:
  - **Go:** "Golang", a list, "in Go", "Go developer / services", "written in Go". Never "Go home", "Go on", "Go To Market", a sentence-opening "Go" before a lowercase word, lowercase "go".
  - **C:** a list, "C/C++", "C programming", "in C", "embedded C", "ANSI C". Never after Series, Grade, Type, Class, Part, Section, Plan, Vitamin, Level; never "C-suite".
  - **R:** a list with Python, SQL, SAS, Stata, MATLAB or Julia; "R programming", "RStudio", "R Shiny", "tidyverse". Never a capital inside a name ("Terran R"), "(R)", acrostics, "R&D".
  - **Swift:** capital S with a list or iOS, Xcode, SwiftUI, Apple, Objective-C. Never "swift action", never "SWIFT" (banking).
  - **Express:** "Express.js", or in a list with Node.js, NestJS or TypeScript. Never "American Express", "Express Logistics", lowercase.
  - **React:** capital R with a list, "React Native", "React.js", "React developer". Never "react quickly", "React to".
  - **Spark, Unity, Rust, Ruby, Julia, Dart, Elixir, Scala, Lua, Vue, Angular, Airflow, Looker, Snowflake, Flask, Celery, Cypress, Lambda:** capitalised with a list or their tech phrase ("Apache Spark", "Vue.js", "Unity3D"). Never lowercase, never "Unity Catalog", "en vue de", "airflow routing", "Cypress, California", or the company's own name.
  - **Excel:** "MS Excel", "Excel spreadsheets", or a list. Never "excel at".
  - **REST:** uppercase "REST", "RESTful", "REST API". Never "the rest", "rest & recharge".
  - **CAD:** "CAD software / tools / design", or a list with SolidWorks, AutoCAD, Fusion, CATIA. Never next to an amount, "$", "per hour" or "salary" (Canadian dollars).
  - **Testing:** "unit / integration / automated / QA / software testing", or a list. Never "drug / background / COVID testing".
  - **Security:** required lines with an engineering phrase ("application / network / cloud security", "secure coding"). Never "security clearance", "social security".
  - **Networking:** "network engineering", "TCP/IP", "routing", "Cisco". Never "networking events / opportunities".
  - **Robotics:** asked for in role or required lines. Never the company's name ("Bedrock Robotics").
  - **OpenAI:** "OpenAI API / SDK", or a list of LLM tools in required or role lines. Never customers, investors, "ex-OpenAI", the employer.
  - **Embedded:** today's rule stays (1 wrong use in 323).
  - General words (Operations, Partnerships, Growth, Sales, Marketing, Finance, Community, Customer Success, Recruiting, Analytics, Research, Statistics, APIs, Agile) are read only from title, required and role lines.
- **Missing:** a capitalised word in required lines with no evidence: `sure: false`.
- **Sees:** unsure words carry the dotted underline.
- **Used in:** as R-4.1-03. The résumé reader must use the same word rules (4.4).
- **Code today:** `public/skills.mjs` `SHORT_AMBIGUOUS` (line 59) and `skillRegex` (lines 61 to 70). Ambiguous names longer than 2 letters are read from title plus requirement lines; **C, R and Go are read from the whole text, boilerplate included**.
- **Status:** **In the app** (2026-12-11: `WORD_SKILLS`, `EVIDENCE`, `NEVER`, `CAPS_ONLY`, `PHRASE_ONLY`, shared with the résumé reader).
- **Measured (re-running today's reader on 13,611 texts; orders of size):** wrong-sense share: Express 132 of 182 (73%, 97 from "American Express" alone), OpenAI 95 of 202, R up to 84 of 219, Swift 18 of 76, Vue 17 of 73, Go about 1 in 6 of 456, CAD 114 of 547, Spark 35 of 190, Unity 22 of 156, REST 24 of 197, Networking 43 of 353, Security 82 of 887, Excel 62 of 839, React 31 of 563.
- **Examples:** Lyft "Software Engineer Intern, Backend": stored skills are exactly "Go, CAD", from "Go home knowing..." and "$34-$36/hour CAD". Phantom SRE: "$150M Series C" gives C. Relativity Space: "Our Terran R vehicle" gives R. Chubb AI/ML Engineer: "React to shifting priorities" gives React.

#### R-4.1-05 Degree subjects are not skills
- **For:** "BS in Electrical Engineering" is a degree, not a skill.
- **Reads:** "Electrical Engineering", "Mechanical Engineering", "Computer Science" next to degree words (degree, bachelor, master, BS, MS, PhD, pursuing, enrolled, major in, "or related field").
- **Decides:** read as the degree's field by R-4.1-13, not as a skill. Outside a degree phrase in required lines ("electrical engineering fundamentals") it stays a skill.
- **Missing:** none.
- **Sees:** the field in the degree line.
- **Used in:** skills sentence, computing evidence (these count against computing in Rule H).
- **Code today:** both are Hardware-group skills in `public/skills.mjs`, read anywhere.
- **Status:** **In the app** (2026-12-11: `DEGREE_FIELD` / `stripDegrees`).
- **Measured:** Electrical Engineering found in 822 postings, every occurrence a degree subject in 600 (73%); Mechanical Engineering 312 of 510 (61%).
- **Examples:** GHD "Technical Director, Electrical": skill from "A bachelor's degree in Electrical Engineering". Zoox "Software Systems Engineer": the same.

#### R-4.1-06 Source tags
- **For:** a board's own tags ("Product & Technology", "EMEA Field Sales") are not skills the posting asks for.
- **Reads:** tags merged in with group `Listed`.
- **Decides:** kept for display and search; count in the skills sentence only when the vocabulary knows them or `skillInfo` calls them technical. An unknown general tag never counts.
- **Missing:** none.
- **Sees:** the tag as a quiet chip.
- **Used in:** skills sentence.
- **Code today:** `src/enrich.mjs` `mergeSkills` (line 201).
- **Status:** **In the app** (2026-12-11: `readSkills` keeps source tags apart, sure only when known or technical).
- **Examples:** Octopus Energy "Data Protection Analyst": "Product & Technology" counts as a missing skill today. Zscaler: "EMEA Field Sales". "Remote" appears as a skill from a tag.

#### R-4.1-07 Technical or general
- **For:** telling a tool apart from a business function.
- **Reads:** the skill name.
- **Decides:** `skillInfo` (line 43) keeps its order: a known name takes its group, technical unless the group is General; else `GENERAL_WORDS` or `NOT_TECH` make it general; else `EXTRA_TECH`, `TECH_SHAPE` (`+`, `#`, CamelCase, letter next to digit, 2 to 6 capitals) or `TECH_WORDS` (sql, cloud, engineering, software, web, mobile, robot, network, signal...) make it technical. Changes: Security and Networking become general unless they pass the engineering test in R-4.1-04; Electrical and Mechanical Engineering become degree fields (R-4.1-05). A general skill never makes a role computing. `GENERAL_NAMES` (line 23) stays: product management, roadmapping, analytics, user research, agile, testing, excel, statistics, and every Business name except HubSpot, Salesforce, CRM, SEO, Financial Modeling.
- **Missing:** an unknown word with no tech shape is general.
- **Sees:** technical chips loud, general chips quiet ("General" group).
- **Used in:** skills sentence, computing evidence, Grow.
- **Code today:** `public/skills.mjs` `skillInfo`, `GENERAL_NAMES`, `GENERAL_WORDS` (line 25), cache cap 5,000.
- **Status:** **In the app** (2026-12-11: Security and Networking count only with an engineering phrase; EE and ME are degree fields). `skillInfo` still files them under Infra / Hardware for display.
- **Measured:** "Security" is the third most common skill, on 4,812 roles.
- **Examples:** a sales posting saying "security, legal and procurement processes" counts Security as an Infra skill today.

#### R-4.1-08 Vocabulary additions
- **For:** skills that postings name often and Lookout never reads.
- **Decides:** add Jira (Tools), Jenkins, Ansible, Unix, Windows Server, Active Directory, TCP/IP, Cisco (Infra), Splunk, SIEM (Infra, security tools), Oracle Database (only as "Oracle DB / Database / SQL / PL/SQL"), OOP (Tools & practices), and SAP and ServiceNow in a new technical group "Enterprise software". The vocabulary update file should be able to carry new skill names and long forms, not only computing title words.
- **Sees:** new chips.
- **Used in:** skills sentence, computing evidence.
- **Code today:** absent from `SKILLS`.
- **Status:** **In the app** (2026-12-11, D21: the listed skills and the group "Enterprise software" in `SKILLS`).
- **Measured (postings naming each):** Jira 1,109; Oracle 796; OOP 678; Jenkins 592; Ansible 552; TCP/IP 498; SAP 436; SIEM 405; ServiceNow 324; Active Directory 316; Splunk 299; Unix 279; Cisco 241; Windows Server 175; .NET Core 123.
- **Examples:** Fuku "Vessel IT Engineer" names IT infrastructure, Windows and networks: no skill read today.

#### R-4.1-09 Years of experience asked
- **For:** the fewest years of work the posting says a person must have.
- **Reads:** title, required and role lines, and a YC "Experience:" line. Never company or benefits lines.
- **Decides:** order today: YC Experience line; "entry-level to N years" gives 0 to N; five patterns ("A-B years", "minimum / at least N years", "N+ / N or more years", "+N years", "N years ... experience" within 5 words), earliest wins; numbers over 25 dropped; number words one to fifteen read as digits; `BAD_AFTER` (of age, old, ago, in business, of funding, runway, history) and `BAD_BEFORE` (over the past, founded, with over, boasting) drop a match. Changes:
  - the number must start at a word boundary ("110+ year legacy" is not 10);
  - a match needs an experience word in the same sentence (experience, industry, professional, working, hands-on, in a role, as a, building, shipping, "years of X") and no company word (we, our, founded, since, history, customers, clients, anniversary);
  - "studying", "of school", "of coursework", "years of study" are not experience;
  - alternatives by degree ("10+ with a Bachelor's, or 4+ with a Master's, or 3+ with a PhD"): `yearsMin` is the smallest, `yearsByDegree` is kept for the person's degree;
  - "5+ years overall, including 2+ in Go": the overall figure;
  - "up to N", "less than N", "no more than N" are a maximum, never a minimum; a line that states both a minimum and an "up to" ("at least 2 years ... and up to 4 years in total") asks for the minimum, and the "up to" is only its ceiling (2026-12-11; a "plus" elsewhere in the same line no longer makes the minimum a preference);
  - "preferred", "ideally", "a plus", "nice to have", or an optional section: `yearsSure: 'preferred'`;
  - found outside required lines, or two different overall figures in required lines: `unsure`;
  - "Experience: Any (new grads ok)" gives 0 and no maximum.
  - Years implied by level (Intern gives 0 to 0, Entry or "new grad" anywhere gives 0 to 1) become a separate `yearsImplied`, shown as "Not stated (an internship)", never used to set aside.
  - In another language: R-4.1-25.
- **Missing:** null; "Experience: not stated".
- **Sees:** "Asks for 5+ years ('5+ years of experience in backend development')." or "Prefers 8+ years ('Ideally 8+ years ...'); not a requirement."
- **Used in:** years rule (R-4.5-10), level reading, the experience filter, agent search.
- **Code today:** `src/taxonomy.mjs` `yearsOf` (lines 93 to 128), every line with "year" or "yrs" is read.
- **Status:** **In the app** (2026-12-11: `yearsOf` / `figuresIn`; a preference word in brackets about something else, "2+ years ... (Node.js/TypeScript preferred, but ...)", no longer makes the years a preference, and "The ideal candidate will have at least two years" is a requirement).
- **Measured:** stated on 20,116 of 28,242 roles. Minimum taken from a preferred line: one count gives 770 roles (540 of them asking 3 or more, 248 in India or remote); another, with a narrower pattern, gives 314 (245 asking 3 or more). "Up to N" read as a minimum: 16. Degree-dependent postings: 21. Internships with a minimum of 2 or more: 41; entry titles asking 3 or more: 82, mostly misreads.
- **Examples:** a "Software Engineer Intern" stored as needing 10 years from "Backed by a 110+ year legacy". MongoDB "Senior Solutions Architect": "Ideally 8+ years" stored as a hard 8. ASM "Senior Engineer II": stored 10 though a Master's needs 4. "Software Engineer Intern, Machine Learning (Toronto)": "less than 2 years" stored as minimum 2.

#### R-4.1-10 Level
- **For:** how senior the role is, from what the posting says, and "not stated" otherwise.
- **Reads:** title, then source hint, then years, then text phrases.
- **Decides:** title word lists in `src/enrich.mjs`: `INTERN_TITLE` (intern, co-op, working student, summer analyst, stagiaire, estágio, werkstudent, praktikum...), `APPRENTICE_TITLE` (apprentice, trainee, alternance, ausbildung, azubi), `SENIOR_PLUS_TITLE` (principal, distinguished, staff except "technical staff" and "staff accountant / nurse", director, head of, VP, chief, president, senior manager, engineering manager, leading co-founder or CxO), `SENIOR_TITLE` (senior, sr, expert, III, IV, "engineer 3/4/5"), `MID_TITLE` (mid-level, "engineer II/2"), `ENTRY_TITLE` (new grad, graduate, entry level, junior, fresher, early career, campus hire, "associate engineer / developer / analyst", "engineer I/1"). Source hints via `normLevel`, the lowest wins. Years: 0 to 1 Entry, 2 to 3 Mid, 4 to 6 Senior, 7+ Senior+. Changes: "lead" alone is Senior (Senior+ only with principal, staff, director...); "Lead Associate" is decided by years; "architect" alone is Senior, "Associate Architect" Mid; **when nothing says, the level is "Not stated", not "Mid"**. How sure: title and source are stated, years and text are unsure. The label is shown, but no rule sets a role aside on the label alone (ruling D); the seniority rules read the title words and stated years directly (R-4.5-10, R-4.5-11), through one tier table shared with this reader.
- **Missing:** "Level: not stated".
- **Sees:** the level on the card; the level filter includes "not stated" by default.
- **Used in:** level filter, agent tools, display.
- **Code today:** `src/enrich.mjs` `inferLevel` (line 65), `relevel` (line 82, Internship always Intern).
- **Status:** **In the app** (2026-12-11: `inferLevel`, "Not stated" in place of "Mid", the level filter's "not stated").
- **Measured:** title alone gives Mid for all 6,568 stored Mid roles. 3,153 of 20,139 non-intern roles in the 17 November data are Mid only by default; about 11% in the later text file.
- **Examples:** MongoDB "Associate Solutions Architect" and Tekion "Associate Architect Fullstack": Senior+ today, Mid under the rule. WNS "Tester ... Lead Associate, 1-3 yrs exp": Senior+ today. Lawrence Livermore "Full Stack Software Engineer": Mid by default today, "not stated" under the rule.

#### R-4.1-11 Type of employment
- **For:** internship, apprenticeship, part-time, contract or full-time.
- **Decides:** today in order: intern title; source intern hint unless the title is senior; apprentice title or hint; "this is a ... internship" in the first 800 characters; "part-time"; "contract / contractor / freelance / temporary / fixed-term" in title or hint; "part-time / contract position" or "N-month contract" in the first 800 characters; else Full-time. Changes: "contract" in the title counts only as an employment word ("(Contract)", "Contractor", "contract role / basis", "N-month contract", "FTC", "fixed-term", "temp", "freelance"), never "Contract Specialist / Manager / Analyst / Attorney" or "Government Contracts". A title with New Grad, Graduate, Entry Level, Junior or Associate and no intern word is Full-time and Entry whatever an intern list says. "Full Time Role:" in the title is Full-time.
- **Missing:** Full-time.
- **Sees:** the type on the card and filter.
- **Used in:** type filter, internship rules (R-4.5-08), alert kind `intern`.
- **Code today:** `src/enrich.mjs` `inferType` (line 25).
- **Status:** **Changes** (still to do on 2026-12-11: `inferType` is unchanged; a bare "contract" still makes "Contract Specialist" a contract role, a junior title with an intern hint is not forced to full-time, "Full Time Role:" is not read).
- **Examples:** Shield AI "Software Development Engineer, New Graduate" and GE Aerospace "Entry Level FPGA Design/Verification Engineer" are stored as Internship today because an intern list said so. Alimentiv "Site Contract Specialist" is stored as Contract.

#### R-4.1-12 Visa, citizenship and clearance
- **For:** stating what the posting says about who may apply, so the right-to-work and citizenship rules can act.
- **Reads:** title, text and (new) the location field.
- **Decides:** values: **Sponsors visa** (with `sponsorsIn` when limited: "We can sponsor visas to Germany"), **No sponsorship** (does not sponsor, or must already be authorised), **Citizens only (country)**, **US persons only** (citizen or green card; ITAR or export control), **Security clearance (country)** (held or obtainable; a US clearance counts as US citizens only for set-aside purposes), **Not stated**. A heading alone ("Visa Sponsorship") is never a statement; the sentence under it decides. Add to the "no" wording: "will not sponsor", "not sponsor applicants", "unable to sponsor", "is not available", "we are not able to sponsor at this time". "No clearance required", "clearance not required", "no security clearance needed" are Not stated. UK DV and SC, NATO Secret, Australian NV1 and NV2 and Canadian Reliability or Secret carry their own country. BPSS and plain background checks are not clearances. Unsure: "may sponsor", "sponsorship may be available for some roles", "may require eligibility to obtain a clearance", "an H-1B eligible for transfer". Each value keeps `visaQuote`.
- **Missing:** Not stated.
- **Sees:** "Does not sponsor visas: 'Employer will not sponsor applicants for employment visa status.'" / "US persons only (citizens or green card holders), for export control." / "Needs an Australian security clearance."
- **Used in:** R-4.5-05, R-4.5-06, the visa filter, rank facets.
- **Code today:** `src/taxonomy.mjs` `visaOf` (lines 130 to 145): YC lines, "will sponsor" at a line start, a citizens / clearance pattern, about 20 "no sponsorship" phrasings, then a "sponsors" pattern that **matches a line that is only "visa sponsorship"**.
- **Status:** **Changes**, mostly built (2026-12-11: a heading alone is no statement, "no clearance needed" wording, more "no sponsorship" phrasings, `citizenshipOf` with a country per clearance). Still to do: `sponsorsIn` and `visaQuote`.
- **Measured:** stored on 28,242: Not stated 24,220; No sponsorship 1,728; Citizens / clearance only 1,708 (secret / top secret 666, US citizen 554, other clearance wording 381, ITAR or US person 98); Sponsors visa 586. "No clearance required" read as clearance: 2 real postings. Requirements missed: 65. Clearance words only in the location field: 16.
- **Examples:** Boeing "Associate Software Application Developer": heading "Visa Sponsorship", then "Employer will not sponsor applicants": stored Sponsors visa, so the right-to-work check switches off. Verkada: "U.S. Citizen or Permanent Resident" stored as citizens only. "Oracle Developer": "Must be a United States citizen." not caught. IRS CAS developer: "No clearance is required" stored as clearance only.

#### R-4.1-13 Degree asked
- **For:** the lowest degree that qualifies, and whether it is required.
- **Reads:** title, required and role lines (optional lines go to `degreePreferred`).
- **Decides:** recognises BS, BA, BSc, B.S., BE, BEng, B.Tech; MS, MA, MSc, ME, MEng, M.Tech, MBA; PhD, DPhil, doctorate; "undergraduate", "graduate degree", "advanced degree". Bare MS / MA only next to "in", "degree", "/", "or" or a list of degrees (not "MS Office"). Options ("BS, MS, or PhD", "MS or PhD", "Bachelor's or Master's"): `degreeMin` is the lowest named. "Or equivalent (practical) experience" sets `degreeOrExperience`. "Currently pursuing a Bachelor's, Master's or PhD": lowest, `enrolled: true`. Team and founder biographies and company lines are never read. "No degree required" gives none. Stated: required lines naming one level. Unsure: loose wording ("advanced degree preferred or equivalent").
- **Missing:** "Degree: not stated".
- **Sees:** "Asks for at least a Master's ('MS or PhD in ...')." / "Lists a PhD as nice to have."
- **Used in:** R-4.5-09, the degree filter.
- **Code today:** `src/taxonomy.mjs` `degreesOf` (lines 158 to 167) scans the first 8,000 characters and returns every level mentioned; the bare forms BS, BA, BE are not read; titles are not read.
- **Status:** **In the app** (2026-12-11: `src/posting.mjs` `degreeOf`; the old `degreesOf` remains for the degree filter only).
- **Measured:** 243 of 657 "PhD only" roles also name MS, BS, Master or Bachelor; 181 of 962 "Master's or PhD only" also name BS or BA. 38 roles carry a PhD from a team biography.
- **Examples:** NVIDIA "Research Scientist, Nemotron India": "MS or PhD ... (or equivalent experience)" stored as PhD only. Echodyne: "BS, MS, or PhD" stored PhD only. Omnifold: "AI PhDs from MIT and Stanford" (the team) stored PhD. Celero "ASIC Design Engineer (Entry)": "BS or MS" stored Master's only.

#### R-4.1-14 Work mode
- **For:** where the work is done, only as stated.
- **Decides:** trust in this order: a title tag ("(Remote)", "(Hybrid)", "Onsite"); the location field's words; a sentence in role, required or location lines ("This role is hybrid", "3 days a week in the office", "must be based in"); the source's structured flag. A higher one beats a lower one; the source flag never beats an explicit sentence. Never "On-site" only because a location exists. "Remote-first company" in boilerplate is unsure at best.
- **Missing:** "Work mode: not stated".
- **Sees:** "Work mode: Hybrid ('3 days in the office per week')."
- **Used in:** work-mode filter (with an "include not stated" switch), display. The place rule never reads the guessed value (R-4.5-04).
- **Code today:** `src/taxonomy.mjs` `workModeOf` (lines 147 to 156), step 5: **any non-empty location that does not say remote gives On-site**. `src/enrich.mjs` `isRemote` (line 143) also reads "fully remote" from the first 2,000 characters, which is often boilerplate.
- **Status:** **In the app** (2026-12-11, D20: "Not stated" instead of a guessed On-site; the filter's "not stated").
- **Measured:** stored On-site 19,336, Remote 7,598, Hybrid 1,307, Not stated 1. 15,647 of the On-site roles have no on-site words anywhere (15,709 in a later count). 125 Remote roles say otherwise in their text.
- **Examples:** Clera "Founding Forward Deployed Engineer": "LOCATION: On-site in New York City" stored Remote. OpenAI "Sales Enablement Lead (Singapore)": "3 days in the office" stored Remote.

#### R-4.1-15 Places and countries
- **For:** every place a role can be done from, as countries, with remote scope where stated.
- **Decides:** split the location on ";", "|", " / " between places, " or " and "·"; read each part; `countries[]` holds every distinct country (`country` stays as the first, for old screens). **One country list:** today's `COUNTRY_RULES` merges into `src/countries.mjs`, each country with its cities and two-letter codes; regions (Europe, EMEA, LatAm, APAC, North America) stay regions. Spain, Ireland and Poland become themselves, not "Europe (other)". Fix the US pattern ("U.S." followed by a non-word character, "US-based", "U.S. Remote"). "Remote - US", "Remote in Canada", "US Remote" give that country plus remote. **Bare "Remote" gives "Remote, place not stated"**, not "Remote (global)". Only "anywhere", "worldwide", "global", "work from anywhere", "any country" give Remote (anywhere). An empty location reads only a "Location:" or "Based in:" line, never free text or the company's name. Lowercase feed codes extend to every code in the list (ge, lt, ua, bg, ma, lu, nz, sa, tw...). Each country carries sure or guess (the résumé and profile rules need this); the place rule uses only sure.
- **Missing:** "Place: not stated".
- **Sees:** the places on the card; "Outside India" labels come from R-4.5-04.
- **Used in:** place rule, right-to-work rule, countries filter, alerts' place list, duplicate matching (`locationsConflict`).
- **Code today:** `src/enrich.mjs` `inferCountry` (lines 105 to 142) gives **one country for the whole location string**, in a fixed order (India, Canada, US states, ...), falling back to "Remote (global)" or "Unknown"; when the location is empty it reads the first 600 characters of the text. `src/countries.mjs` is a second list of 60 countries that disagrees with it.
- **Status:** **Changes**, mostly built (2026-12-11: per-place reading `placesOf`, `j.countries`, bare "Remote" as scope not stated). Still to do: `COUNTRY_RULES` in `enrich.mjs` still differs from `countries.mjs`; `inferCountry` still gives one label; no sure-or-guess flag per country.
- **In the Location filter (2026-12-26):** the list offers every country `countries[]` names, a role in several under each, and the number beside an option is what it gives. A role whose place says no more than a part of the world stands under "Europe, country not named" (or Latin America, Southeast Asia). A saved filter that names "Europe (other)", "Latin America" or "Southeast Asia" gives the same roles as before, by `country`, which is stored as it was. A country left out leaves out the roles that are only there (`placeNames`, `placeOptions` in `public/filters.mjs`).
- **Two names that are in two places (2026-12-26):** Georgia is the country only where the text makes it plain: a Georgian city, "Georgia (country)", "Republic of Georgia", or a place of its own beside at least two other countries with no US state or city in the list; everywhere else it is the state. A city with a US state after it ("Vienna, VA", "Dublin, Ohio") is not the one abroad, unless the letters are that country's own ("Medellín, CO") or a country follows them ("Barcelona, CT, ES"). Measured on 34,191 roles: the filter offers 82 countries where it offered 15; 64 roles are read differently, 58 of them in US cities that also counted abroad, and 6 whose list of countries holds Georgia.
- **Measured:** 4,325 roles list several places; 471 span several countries but get one. Unknown 1,920, mostly real places (Taipei, Riyadh, Kyiv, Auckland, Vilnius, Tbilisi). Region labels no rule can use: 5,740 roles. "Remote in the U.S." and similar read as global: 16. Per-place reading for an India profile: 2,303 in India, 23,393 only known places abroad, 1,028 remote with no country, 1,518 no readable place.
- **Examples:** ClickHouse "United States; Canada" stored Canada. Mistral AI "Munich; Luxembourg; Amsterdam" stored Germany. Palo Alto Networks role with no location stored United States from the company's name. Stardex "CO / AR / CL / IN / MX / PE / PL / Remote" stored India.

#### R-4.1-16 Pay
- **For:** what this role pays, only from text about its pay.
- **Decides:** read the pay section first, then required or role lines with a pay word (salary, pay, base, compensation, range, hourly rate, OTE, CTC, LPA, stipend for an internship); never benefits lines. Drop an amount with a perk word within 40 characters before or 20 after (stipend except an internship's own, budget, allowance, reimbursement, wellness, meal, gym, fertility, HRA, 401k, match, cap, equipment, home office, relocation, sign-on, referral, open source, insurance...). Ranges accept hyphen, en dash, em dash, double hyphen, "to", "and"; a number split by a space after a comma ("200, 000") is joined. Keep `payQuote` and the original currency; convert only for the filter. "Up to X" is a maximum, "From X" a minimum. Kept from today: an LPA, lakh or crore value is in rupees; hour times 2,080, month times 12, week times 52; a ratio of 6 or more between figures gives nothing; a bare figure under 10k a year gives nothing except an intern figure of 1k to 15k read as monthly; `NOT_PAY_BEFORE` (raised, funding, valuation, revenue, series, backed, budget...) stays.
- **Missing:** "Pay: not stated".
- **Sees:** the pay in its own currency.
- **Used in:** pay filter, rank `pay` facet, push "Where" line.
- **Code today:** `src/enrich.mjs` `extractPay` (2026-12-11): the pay section, then any line with a pay word, an amount with its currency and period, or a range with its currency code; perk words within 40 characters before or 20 after drop an amount (an internship's own stipend is pay); long dashes, double hyphens, "and" and "200, 000" keep both figures; a figure the source sent is kept. `cleanSalary`, `src/taxonomy.mjs` `payOf` and the fixed FX rates are used only for the pay filter (since 2026-12-27 with currencies written as words, R-4.1-25). A dollar sign with a country's letters is that country's dollar (2026-12-29): "CA$", "C$", "A$", "AU$", "NZ$", "S$" at their rates; "MX$", "HK$", "NT$" and "R$" count as no pay, since there is no rate for them. The letters and both figures are kept when pay is taken from the text ("CA$107,000–CA$165,000" was kept as "$107,000"); stored roles were read again once (`languagesRead`). Pay in a currency with no rate is shown as written, only not counted; reais and the codes in `NOT_SHOWN` are not shown at all, as before. The role shows the pay as written, in its own currency, or "Pay: Not stated"; stored roles were read again once (`payRules`).
- **Status:** **In the app**, except: "Up to X" and "From X" are not yet kept as a maximum and a minimum, and the quote is not stored. Measured on the 28,242 postings: 6,256 roles with pay (6,025 before), 248 readings dropped (most next to a perk), ranges that lost their second figure now keep it.
- **Measured:** 206 of 6,025 pay readings sit next to a perk word; 201 postings write a range with an em dash or double hyphen and lose the second figure.
- **Examples:** Mercor: "$1.5K monthly meal stipend" becomes 18k a year. Ramp: "Fertility HRA (up to $10,000 per year)" becomes pay. Anduril intern: "$28 [em dash] $45" gives nothing. Monzo: "£150,000 - £200, 000" gives nothing.

#### R-4.1-17 Terms (season and year)
- **For:** the internship or programme term ("Summer 2027").
- **Decides:** "Season 20xx" in a "Terms:" line or the first 400 characters, and (new) in the title.
- **Missing:** no term.
- **Used in:** terms filter, closed-role matching (`termsConflict`), cohort in the role key (R-4.3-03), internship timing (R-4.5-08).
- **Code today:** `src/taxonomy.mjs` `termsOf` (line 200).
- **Status:** **Changes** (2026-12-11: `termsOf` still does not read the title; only the outcome's internship check and `cohortOf` read terms in titles, the outcome now in both orders, "Summer 2027" and "2027 Summer").
- **Measured:** among 4,009 internships: no term 3,179; Summer 2027 645; Summer 2026 48; Spring 2027 46.

#### R-4.1-18 Posted date and how exact it is
- **For:** never saying "minutes ago" from a date.
- **Decides:** precision is `minute` only when the time is not exactly midnight UTC, or the source documents the field as a publish time (Greenhouse `first_published`, Lever `createdAt`, HN `created_at_i`). Google's careers site gives three unnamed times for a role: the earliest is used, since the others move when Google refreshes it. A remote role's places on those four sites are written "Remote, Poland", from what the site states, so R-4.5-04 reads the limit. On Microsoft's, a time on an exact hour or half hour is midnight somewhere (India, Redmond), so it is a `date`, that day there. Amazon's gives a day in words: a `date`. Apple's gives a real time, except that its list writes the moment of the request on roles it keeps open all year (`managedPipelineRole`): those are `unknown` unless the role's own page was read, which has the real one. Midnight UTC strings and epoch numbers are `date`. The GitHub lists, Simplify, startup-jobs, internscan and vansh give `date` unless they carry a real time. When copies merge, the earliest date wins only at equal precision; a minute time beats a date only when it falls on or after that date. Undated is `unknown`.
- **Missing:** "First seen by Lookout on 3 Dec; the posting has no date."
- **Sees:** "Posted 2 hours ago" (minute); "Posted on 3 Dec" (date).
- **Used in:** alert freshness (R-4.8-03), push age line, freshness ordering, the age filter (windows of 6 hours or less need an exact time).
- **Code today:** `src/util.mjs` `precisionOf` (lines 94 to 104): **any string with hh:mm is `minute`**, including midnight.
- **Status:** **In the app** (2026-12-11: `precisionOf`, `honestPrecision`, the merge rule in `mergeInto`).
- **Measured:** 1,198 roles stored as minute-exact at exactly midnight UTC (two separate counts agree); 43 of them would pass the 24-hour alert test and say "Posted N min ago" wrongly. 74 more are exactly on the hour and are left alone.

#### R-4.1-19 Freshness
- **For:** a single "when" for ordering and alerts.
- **Decides:** an exact time gives the earlier of posted and first seen; a date gives noon that day; undated and seen on a later poll gives first seen minus one day; undated on a source's first pass gives 30 days back.
- **Used in:** For you buckets (posted in the last 3 days, 4 to 14 days, 15 to 30 days, older or unknown), alerts, the doubt "open for N weeks" line.
- **Code today:** `public/filters.mjs` `freshness` (line 66).
- **Status:** **In the app.**

#### R-4.1-20 May not be a real opening
- **For:** marking talent pools and general applications.
- **Decides:** strong when the title matches `EVERGREEN_TITLE` (talent pool / community / network / pipeline, general application, open / spontaneous application, future opportunities, expression of interest, always hiring, submit your resume, evergreen) or the first 600 characters match `EVERGREEN_TEXT` ("not tied to a specific opening", "this posting is for future opportunities"...). Add "Pipeline" at the end of a title. A repost (the employer took it down and posted it again) is a caution only, never strong; a repost within 3 days of closing is a refresh and shows nothing. Never doubtful for being open long or posted in many cities. The "open for N weeks" line stays context only (ATS, minute-exact, 45 days or more, not an internship, only beside another reason).
- **Missing:** not doubtful.
- **Sees:** "It reads like a talent pool or a general application, not one specific opening." / "The employer took it down on D and posted the same role again on D2."
- **Used in:** counted as not open (R-4.5-02); badge on the card.
- **Code today:** `src/doubt.mjs` `assessListing`; `public/filters.mjs` line 148 hides every doubtful role (strong or some) from Jobs unless "Show listings that may not be a real opening" is on.
- **Status:** **Changes** (still to do on 2026-12-11: "Pipeline" at the end of a title, the 3-day repost guard, and Jobs still hides "some" doubts as well as strong ones).
- **Measured:** all 54 strong labels in the 17 November data are real pools ("Expert Talent Pool", YC "General Application", Netflix "(For Talent Pooling)"). No false label found.

#### R-4.1-21 Taken down
- **For:** never offering a role the employer removed.
- **Decides:** kept: full-list boards (Greenhouse, Lever, Ashby, Workable, Recruitee, YC, and SmartRecruiters when it fits on one page) note a missing link; after `CLOSE_AFTER` 20 minutes it is closed, or after 3 hours (`CLOSE_AFTER_BULK`) when more than half of a board of 4 or more vanished at once; at most 500 missing links kept per board; Workday and Oracle are never closed; Google's, Microsoft's, Amazon's and Apple's own careers sites do not show every open role at each read, so a role no list has shown for a day (Google), 30 hours (Amazon, Apple) or two days (Microsoft) is asked after by its number, the pipeline first, and is closed when the site no longer has it (Amazon: believed only when a role known to be open came back in the same answer) (`src/careers.mjs` `dueChecks`, `settleChecks`); a role in a pipeline is marked closed, others removed; remembered `CLOSED_KEEP_DAYS` 60 days; LinkedIn-only roles rechecked every 12 hours or within 30 minutes when opened. New: (1) text saying "This position has been filled", "no longer accepting applications" or "applications are closed" closes it (`by: 'posting'`); (2) a role from a board Lookout reads page by page, older than 30 days, carries "Lookout cannot see whether this is still open" (a caution, not a set-aside); (3) "LinkedIn says it no longer takes applications."; (4) a stated application deadline that has passed closes it ("applications close", "apply by", "last date to apply", "Application closing date"). Never close because a board read failed.
- **Sees:** "The employer took this role down on D." / "Applications closed on {date}."
- **Used in:** not open (never in For you or alerts); kept in the person's pipeline marked.
- **Code today:** `src/listing.mjs`, `server.mjs` lines 566 to 626, `src/store.mjs` lines 284 to 324, `src/linkedin.mjs` line 80.
- **Status:** **In the app**, with four **New** additions still to do on 2026-12-11 (filled or closed wording in the text, the page-by-page caution, the LinkedIn line, a passed deadline).
- **Measured:** 146 postings state a deadline; one ("20 th November 2026") had passed and was still offered.
- **Examples:** Agoda "Software Engineer Internship 2027 Gurgaon" (closed) must never appear.

#### R-4.1-22 How long a role is kept
- **For:** a list without roles that are long over, that still holds the internships employers leave up for months.
- **Decides:** (2026-12-24) a role goes 60 days after it was posted (`MAX_AGE_DAYS`; after it was first seen when no date is known), unless it is in someone's pipeline. An internship stays past that for as long as its employer lists it: `listedAt` on it is the last day the employer's own list showed it (its careers board, or the careers sites of Google, Microsoft, Amazon and Apple), and that counts for 14 days before the newest day any list was read, so a computer that was off for a month drops none, and a board that is gone or switched off stops counting. One dropped for its age before comes back while it is listed. When there are more early-career roles than are kept (20,000, newest first), one that was cut comes back only when there is room again, or when it is newer than the oldest one kept, so the same internships are not taken in as new at every read. A copy on LinkedIn, a community list or a job board says nothing about it, and every other kind of role keeps the 60 days. It is taken in quietly: no alert, no "new roles" line, not counted in the niches or as news of its board.
- **How it is known:** boards that hand over every role say it at each read. Workday, Oracle and SmartRecruiters boards of more than 100 roles are read a page at a time, so their whole list is walked once a day for its internships, by title (`internWalk` in `src/ats.mjs`); one older than 60 days that two such walks did not show goes. Microsoft's and Apple's lists are read back to 60 days and Amazon's up to the 10,000 it gives out, so each site's own internship list is read beside them, whole (`internsOf` in `src/careers.mjs`). Google's searches give the newest 20 internships of a country.
- **Missing:** an internship Lookout knows only from a job board or a list goes at 60 days.
- **Sees:** the real posting date, with its year when it is more than half a year back.
- **Measured:** (2026-12-26) 4,262 of the 5,788 employer boards in a copy of real data were read once: they still list 3,094 internships older than 60 days that Lookout would leave out before (1,628 computing work, 1,466 not sure), 1,782 of them on SmartRecruiters boards and 1,135 more than a year old. Greenhouse asked to slow down after 969 of its 2,429 boards, so the rest of its boards are not in these numbers.
- **Code today:** `src/store.mjs` `ingest`, `sawListed`, `notListed`, `earlyRoom`, `prune`; `src/ats.mjs` `internWalk`; `src/careers.mjs`; `server.mjs` `knownLink`, `longListed`.
- **Status:** **In the app** since 2026-12-26 (not released).

#### R-4.1-23 An employer that is not in someone's country
- **For:** the careers sites read country by country (Google, Microsoft, Amazon, Apple): most employers are not in most countries, so that is a normal case and never a breakdown.
- **Decides:** (2026-12-26) the countries every profile names are read, each as a list of its own, and the employer's remote roles beside them always. (1) No roles there today: zero is an answer, said in words, and the country keeps its turn. (2) The site does not know the country (Google answers with an error in place of the list; Apple does not name the place back): nothing more is asked for it for 30 days. Microsoft and Amazon answer such a country as one with no roles. (3) Every role that comes back is checked against the country asked for, by the country the site itself puts on the role; one that is elsewhere is not taken from that list. (4) A list that cannot be read (no answer in time, an empty page, one of another shape) is named in the row, asked for again at its next turn, and holds up no other: the next list is read in its place. When nothing at all could be read, that is the source's error. A refusal or a bot check rests the whole site. (5) None of these closes a role: only its own page does. (6) A role in several countries, or in a country's list and among the remote ones, is one role with all its places. (7) A country taken off the profile keeps what is known of it; back within three days its list goes on where it was, after that from the top.
- **Missing:** no country in any profile, or none from Lookout's list: the remote roles only, and the row says why.
- **Sees:** "Google lists no roles in Nepal now." / "Apple's job search does not know Kazakhstan, so nothing is read there; its remote roles are read all the same." / "The last read of Germany did not work (the site did not answer); it is asked for again at its next turn."
- **Code today:** `src/careers.mjs` `listsFor`, `askable`, `one`, `firstOf`, `isThere`, `emptyWords`.
- **Status:** **In the app** since 2026-12-26 (not released).

#### R-4.1-24 Many countries at once
- **For:** the same four careers sites. A profile may name the country it lives in and 20 more, and the pace of each site stays what it is, so the countries take turns.
- **Decides:** (2026-12-26) whose newest page is read next. (1) The first reads are the country somebody lives in, then the remote roles. (2) From then on the home country has at least every fourth turn (home countries of several profiles share it), the remote roles every sixth but not more often than every three hours, and the others take the rest in order, those never read first. This holds in the first round too, when most countries were never read. With up to four countries that is no different from strict turns. (3) Of the pages further down, every other one is the home country's while its list is not read whole. (4) A refusal is the site's and not the country's, so the country asked for keeps its turn, once. Google's other searches (internships, early career, remote anywhere) follow the same order among themselves, every sixth pass; a country's own come at once when it is new, and do not put that turn off. The row says in words how often each is read, worked out from the same order.
- **Measured:** the readers' real code on a clock run ahead by eight days, against made-up sites, 21 countries (Germany, and 20 more in Europe). Newest roles at home, elsewhere, remote; in brackets with strict turns, as it was before. Google: every 2 hours, 13.4 hours, 6 hours (10.5, 10.5, 39). Microsoft, refusing half the requests a little more than it does: 1.5, 10.5, 3.3 (7.1, 7.5, 7.5); the longest single wait there was 30 hours, both ways. Amazon: 1.9, 10.5, 2.8 (7.9, 7.8, 7.9). Apple: 1.8, 10.5, 2.8 (8.1, 7.7, 7.7). As many requests a day as before (Google: 607 in eight days where it was 600). The first look at the last of the 21 comes after 13 hours on Google, about 10 on Microsoft, 3 on Amazon and 5.5 on Apple; the home country does not wait for it.
- **Sees:** "The countries take turns: the newest roles in Germany are read about every 2 hours, those in each of the other 20 countries about every 10 hours, the remote roles about every 3 hours."
- **Code today:** `src/careers.mjs` `turnsOf`, `furtherOf`, `one`, `waitsOf`, `turnWords`, `wideWords`; `theirHomes` in `server.mjs`.
- **Status:** **In the app** since 2026-12-26 (not released).

#### R-4.1-25 Postings in other languages
- **For:** a posting in German, French, Spanish, Portuguese, Italian, Dutch, Polish, Swedish, Danish, Norwegian or Finnish is read for the same facts as an English one. No AI and no translation service: fixed word lists, on this computer.
- **Reads:** the title and the posting's text.
- **Decides:** (2026-12-27)
  - *Which language.* The short words each language uses most are counted in the first 6,000 characters. A text with 15 or more such words of a language, and more than three for every four English ones, is read in that language; so a job in German under a company story in English is read in German. Anything else is read as English, by the old rules, unchanged. Czech, Slovak, Hungarian, Romanian, Lithuanian, Latvian and Turkish are only recognised (R-4.5-14): there are too few real postings to test a reading on. Other alphabets are not read.
  - *Sections* (R-4.1-01): the headings of each language ("Dein Profil", "Vos missions", "Se valorará"), and its words for a wish ("von Vorteil", "serait un plus", "een pre", "mile widziane").
  - *Years* (R-4.1-09): the figure must stand by a word for experience. The company's own age, a contract's length, an age and years of study are not experience. "No experience needed" is 0. "Bac+2 et 5 ans" is 5.
  - *Degree* (R-4.1-13): the lowest that qualifies. Where training below a degree is an equal choice ("Ausbildung oder Studium", "Bac+2 à Bac+5"), no degree is asked.
  - *Still a student* (R-4.5-08): "immatrikuliert", "convention de stage", "cursando", "je volgt een opleiding", for an internship, an apprenticeship or a student job, or where it is said plainly.
  - *Languages asked* (R-4.5-14): the name of a language next to a word for how well it is spoken. "Deutsche Kunden", "le marché français" name none.
  - *Work mode* (R-4.1-14): "hybrides Arbeiten", "2 jours de télétravail par semaine", "presencial". Hybrid is also taken from the list of what is offered, since that is where most European postings say it; remote and on-site never are.
  - *Pay* (R-4.1-16): "42.000 € bis 55.000 €", "45 000 € brut par an", "15,70 €/heure". A dot, a space or an apostrophe in thousands is not a decimal point, in English postings too. A bare "$" is not read: it is a peso in one country and a dollar in another. In the pay filter a currency written as a word is that currency ("1200 euros brut/mois", "35 000 kronor", "85'000 Franken", "50,000 pounds"). A name that several currencies share ("kroner", "francs", "pesos"), or a currency there is no rate for (Czech, Hungarian, Romanian, Chilean and others), counts as no pay there, never as dollars; this holds in English postings too.
  - *Right to work* (R-4.1-12): "gültige Arbeitserlaubnis", "permis de travail". A nationality asked for sets aside as in English; an official security check ("Sicherheitsüberprüfung", "säkerhetsprövning") is only something to check (R-4.5-06), since it is open to more than citizens and is done after the offer.
  - *Unpaid* (R-4.5-17): "non rémunéré", "onbetaalde stage". A posting that only says nothing about pay is not unpaid.
  - *Title* (R-4.2-02): its job words are put into the English ones the title rules know ("Mitarbeiter Lagerlogistik" is a warehouse employee, "Ingénieur logiciel" a software engineer), also inside words written together ("Softwareentwickler"). A word that could mean two kinds of work is left alone, and the title is then "not sure". A title gets the answer its English twin gets: an internship or an apprenticeship in IT ("Meewerkstage IT", "APRENDIZ - TI") is computing like "IT Intern", and "KI-Spezialist" is "not sure" like "AI Specialist". Where the English rules have no word for a plain IT job, the other language is still read as one ("IT-Architekt", "IT-Mitarbeiter", "Netzwerkspezialist", "Applicatiebeheerder"). `tests/computing-titles.mjs` holds the everyday computing titles of each language that have to be read, and the ones that stay open. An English title is not touched, unless it is written the way these languages write it ("IT-Support", "Linux-Administrator").
  - *Level and type* (R-4.1-10, R-4.1-11): "Prácticas", "Tirocinio", "Staż", "Pflichtpraktikum" are internships; "Duales Studium", "Ausbildung", "Apprenti" apprenticeships; "débutant", "Júnior" entry; "Pleno", "Semi Senior", "confirmé" mid; "Sênior" senior; "Direktor", "Directeur" senior+; "Teilzeit" part-time; "CDD", "befristet" contract. The window shows the word the title has.
- **Missing:** as for each fact: "not stated".
- **Sees:** the same words as for an English posting, with the posting's own line as the quote, and "The posting is written in German." (R-4.5-14).
- **Used in:** every rule those facts are used in. Stored roles are read again once after the update.
- **Code today:** `public/languages.mjs` (which language, headings, wishes, level and type words; copied to the extension by `extension/sync-shared.mjs`), `src/foreign.mjs` (the facts), `src/titles.mjs` (titles); called from `yearsOf`, `workModeOf`, `visaOf`, `readPosting`, `extractPay`, `inferType`, `inferLevel`, `titleLevel` and `classify`; `languagesRead` in `src/store.mjs`.
- **Status:** **In the app** since 2026-12-27 (not released).
- **Measured:** on the stored postings of 26 December 2026 (34,194; about 3,100 in these languages: German 1,235, French 1,230, Spanish 252, Portuguese 234, Dutch 211, Swedish 71, Polish 27, Italian 26, Finnish 11, Danish 10, Norwegian 5). Two samples read by hand. The second, 106 postings, was drawn after the rules were written, and these are its first results (right / wrong / missed):

  | Fact | Before | Now |
  | --- | --- | --- |
  | Language | 89 / 5 / 11 | 105 / 0 / 0 |
  | Computing or not | 35 / 2 / 69 | 77 / 1 / 28 |
  | Years | 0 / 0 / 41 | 32 / 1 / 9 |
  | Degree | 2 / 1 / 41 | 36 / 7 / 4 |
  | Still a student | 0 / 0 / 20 | 12 / 1 / 8 |
  | Pay | 3 / 0 / 12 | 15 / 0 / 0 |
  | Work mode | 11 / 5 / 31 | 35 / 2 / 10 |
  | Languages asked | 2 / 5 / 46 | 45 / 2 / 4 |

  "Missed" for computing means "not sure". What that sample showed was then corrected too, so what is true now should be a little better, and has not been measured on a third. Italian, Polish, Danish, Norwegian and Finnish rest on 5 to 27 postings each: read them as untested beyond that. Every English posting was read before and after: of 20,187, about 20,050 are the same to the letter, and every difference was looked at (pay in European figures put right, titles in another language on an English text).
- **Not done:** grades and backlogs, start dates and programmes for one group (R-4.5-15, 16, 18) are still read in English only. Experience in months ("18 mois") is not read.

#### R-4.1-26 Application forms in other languages
- **For:** the browser extension knows the questions of a form in the 11 languages of R-4.1-25 as it does in English, and leaves to the person whatever it is not sure of. A wrong answer is worse than none. Fixed word lists, no AI, no translation.
- **Reads:** the labels, options and buttons of the open form.
- **Decides:** (2026-12-29)
  - *Filled* from My details, as saved: names, contact, address, links, work now, years in all, notice, expected pay, right to work, sponsorship, moving, education, skills, how you heard.
  - *Left to the person:* years with one tool, in one field or in one role; pay per month, hour or day; two things asked at once ("Do you live here and have a permit?"); which kind of permit; whether a named degree is held; somebody else's name, e-mail or phone; where one wants to work.
  - *Never filled, in any language on any form:* passwords and codes, ID, card and bank numbers; birth date and place, gender, origin, nationality, disability, religion, family; consents and declarations.
  - *Buttons:* signing in, accepting, deleting and paying are never pressed. A Submit button is known as one ("Bewerbung absenden"), so Ask me first holds. Pressing Next, Submit or Apply by Lookout's own rules still goes by the English words or a known careers system.
- **English, put right at the same time:** "authorised to work without sponsorship?" was answered No from the sponsorship answer; "How did you hear about this position?" and "salary expectations for this position" got the job title; "Do you need a work authorisation?" was answered Yes; "Country of birth" got the country lived in; "relocation support?" was answered Yes; "Are you living and eligible to work in ...?" was answered Yes. The first three now go by what is asked or are left; the others are left.
- **Code today:** `extension/vocab-langs.js` (the words), `extension/vocab.js` (the kinds), `extension/autofill.js` `languagesOf`, `classify`, `whoseName`, `btnKind`; `extension/hands.js` `pressId`, `outcome`; `secretElsewhere` in `src/agent.mjs` and `src/applysend.mjs`. Tests: `tests/form-langs.mjs`, `tests/autofill.test.mjs`, `tests/formhands.test.mjs`.
- **Status:** **In the app** since 2026-12-29 (not released).
- **Measured:** 651 real public forms, opened on this computer with their scripts taken out and filled with made-up details; nothing was sent. 405 of them ask in these languages (Portuguese 89, French 77, Spanish 45, German 43, Danish 36, Finnish 28, Norwegian 26, Dutch 24, Swedish 21, Italian 13, Polish 3), with 4,779 questions: answers written 1,840 before and 2,219 now, wrong ones 52 before and 3 now (all three are questions put in English, wrong before too); personal, secret or consent questions known as such 234 before and 680 now. 125 of the 405 were not looked at while the words were written; the first result on them: 573 answers before, 7 wrong; 619 now, none found wrong, one that asks two things and gets one. Every answer was judged by eye. Polish is close to untested; European Portuguese forms were in English. The Danish and Italian forms were almost all seen while the words were written, so their figures are the kinder ones. On 246 forms in English from these countries, and on English questions elsewhere, every change was looked at: apart from the kinds above, they are consents now known as such and a few questions that now get their right answer.
- **Not done:** answers are not translated and written answers are still in English (the next piece). Czech, Slovak, Hungarian, Romanian and other languages are not read on forms.

### 4.2 What a role is

One decision gives the kind of work, and every kind is either computing or not, so a role can never again be "Sales" and computing at once. Computing has three answers: yes, no, unsure. Only rules that read the title may answer no (ruling E).

**Interim state today.** The uncommitted `src/taxonomy.mjs` (`CS_RULES = 2`) already tightens the old filter: a `titleVerdict` step reads the title first (selling and hiring titles such as "Sales Development Representative" and "Account Executive" are not computing unless an engineer or developer noun is present; a `TRADE` word such as mechanical, civil, structural, substation, wafer, fab, thermal, HVAC, welding or construction makes a title not computing unless a `STRONG_COMPUTING` word such as software or developer is there; another profession is not computing unless a strong computing word is); `tradeSense` removes "front end" and "back end" from wafer and fab titles; "mobile" counts only next to a job noun; "business developer" is not a developer; a `NOT_COMPUTING_FIELDS` list stops skills alone from making a Sales, Marketing, Finance, Mechanical, Civil, Aerospace or Manufacturing labelled role computing; GRC joined Security; "Tech Consulting" is a kind. `src/store.mjs` re-runs the scope once when `CS_RULES` changes. This interim work was not measured in the design review, still has no "unsure" answer, and still lets skills decide undecided titles (4 or more computing skills, or 3 with a language). The agreed rules below replace it.

#### R-4.2-01 The list of kinds
- **For:** a small fixed set of labels a person can filter by, each with a fixed computing answer.
- **Decides:** **Computing:** AI / ML, Data Science, Data Engineering, Data Analytics, Frontend, Backend, Full-stack, Mobile, Software Engineering, DevOps / Cloud, Security, QA / Testing, Embedded / Firmware, **Chip Design** (RTL, ASIC, FPGA, design verification, physical design, SoC, computer architecture), **Robotics & Autonomy** (robotics software, perception, autonomy; moved from Core Engineering), IT & Support, **Tech Consulting** (technology, IT, SAP / ERP, Salesforce, ServiceNow, Workday, Dynamics, Oracle, cloud, data, cybersecurity consulting and implementation), **Solutions & Pre-sales** (sales, solutions and customer engineers, pre-sales, forward deployed engineers, developer relations, for software products only), **Technical Program / Product**, Quant. **Not computing:** Core Engineering (Hardware / Electrical, Mechanical, Civil / Construction, Chemical / Materials, Aerospace, Manufacturing), Product & Design (Product, Design), Business (Sales, Marketing, Customer Success, Operations, Finance, HR / Recruiting, Legal), Science & Research (Research, Biotech / Life Sciences), Other (including paid AI-training and data-labelling work). The field "Software & IT" becomes "Computing" (D5).
- **Missing:** a role with nothing to go on is Other and unsure.
- **Sees:** "Role: Software Engineering" on the card (Other is not shown); " (not sure)" appended for unsure roles.
- **Used in:** Field and Role filters, filter chips, command palette shortcuts ("Software & IT only", "AI / ML roles", "Hide core engineering"), the default saved view "Just-funded startups" (excludes Core Engineering), the learned nudge features, the person's kinds (4.4), company history and "new kinds hired" prediction, search.
- **Code today:** `src/taxonomy.mjs` `FIELDS` (lines 5 to 12, six fields, 37 kinds plus Tech Consulting in the working copy), `FIELD_OF`; copied by hand in `public/filters.mjs` (lines 7 to 14) and `extension/lib/filters.mjs`. Robotics is in Core Engineering but counted computing through `COMPUTING_SPECIALTIES`.
- **Status:** **In the app** (2026-12-11: `public/filters.mjs` `FIELDS` is the one list, "Computing" with its migration).
- **Measured:** stored labels today: Other 3,112 (11%), Operations 747, Sales 501, Design 294, Marketing 255, Finance 72, all marked computing. Under the proposal Other falls to 500 (1.8%), all not computing; 1,036 Solutions & Pre-sales (617 moved out of Software Engineering), 471 Technical Program / Product, 158 Chip Design, 614 Tech Consulting. The proposal keeps the same kind for 18,190 of 28,252 roles (64%).
- **Examples:** "Staff Software Engineer, AI Platform" is AI / ML in one place and Software Engineering in another today. "Join our Machine Learning Talent Network" is HR / Recruiting today.

#### R-4.2-02 Cleaning the title
- **For:** titles in any language and format read the same.
- **Decides:** lower-case, strip accents; remove gender tags ("(m/w/d)", "H/F", "(all genders)"), contract tags, requisition codes in brackets; put a title in another language into English job words (R-4.1-25); expand sr, jr, eng, engr, dev, swe, sde. Then cut the title at a comma, " - ", "|", ":", "/", a bracket, " for ", " at ". The **primary part** is the first part with a job noun; the rest is the **qualifier**.
- **Missing:** no title: Other, unsure.
- **Used in:** every rule below. Decides nothing by itself.
- **Reads:** the raw title.
- **Sees:** nothing directly.
- **Measured:** not measured on its own; part of the computing proposal, judged as a whole on the samples in R-4.2-11.
- **Code today:** none (titles are searched as a bag of words).
- **Status:** **In the app** (2026-12-11: `src/kind.mjs` `cleanTitle`; 2026-12-27: `englishTitle` in `src/titles.mjs`, 11 languages).
- **Examples:** "GE Vernova - Project Engineer Intern" reads "project engineer intern".

#### R-4.2-03 Another profession (Rule A)
- **For:** a job whose work is not computing stays out, whatever tools or industry it names.
- **Reads:** the primary part of the title.
- **Decides:** not computing when the primary part names a profession: recruiting and HR (recruiter, talent acquisition, people partner, payroll); sales (account executive / manager, sales except "sales / solutions / systems engineer", SDR, BDR, business development, business developer, partner manager); marketing (marketing, SEO specialist, content, copywriter, social media, community manager, communications, PR, brand, videographer); customer success or support (not "... engineer"); finance (accountant, FP&A, treasury, controller, tax, auditor, credit analyst, fraud, investigator, underwriter, actuary, banker); legal; health (nurse, physician, medical coder, medical / billing coding, clinical research); operations and services (executive assistant, procurement, buyer, logistics, warehouse, planner, catering, retail, driver unless "driver engineer", teacher, coach, translator, data entry, product data, patrol, security officer / guard, physical security, management consultant, strategy, coordinator, EHS, "non-IT"); design (product / UX / graphic designer, animator); product, program and project managers with no technical word; paid AI work (AI trainer, rater, annotation, evaluator, language specialist, "AI expert" gigs). Exceptions in order: a computing job noun after or containing the profession word wins ("Sales Software Engineer"), but a profession phrase containing the computing word wins ("Business Developer"); a product, program or project manager with a technical word anywhere is Technical Program / Product (D6); paid AI work whose domain is code is Software Engineering (D9); a consultant naming a technology is Tech Consulting unless it says management, strategy, business, financial, tax, HR or marketing.
- **Missing:** does not fire.
- **Sees:** the kind; reason line "The job is recruiting work." (R-4.2-11).
- **Used in:** computing scope (set aside), kinds.
- **Code today:** `OTHER_PROFESSION`, `BUSINESS_HEAD`, `TECH_HEAD` in `src/taxonomy.mjs` searched anywhere in the title; interim `titleVerdict` and `SELLING`.
- **Status:** **In the app** (2026-12-11: `src/kind.mjs` `PROFESSION`). May set aside (a title rule).
- **Examples (review tests):** "Technical Recruiter, Software": HR, no. "Senior FP&A Analyst" with Python, SQL, Power BI: Finance, no (computing today through skills). "Medical Coder": no (computing today through the word "coder"). "Mobile Catering Assistant": no (computing today through "mobile"). "E-Commerce Business Developer" (Sika): Sales, no. "Software Engineer, Payments Sales": yes.

#### R-4.2-04 A computing job noun (Rule B)
- **For:** titles that name computing work are computing, with the most specific kind.
- **Decides:** phrase lists per kind in the primary part, for example machine learning / ML / AI engineer, applied scientist, computer vision; data scientist; data engineer, database administrator, analytics engineer; data analyst, BI analyst; security engineer / analyst, penetration testing, SOC analyst; DevOps, SRE, cloud / platform / infrastructure engineer; QA engineer, SDET; iOS, Android, mobile developer; front-end, back-end, full stack; embedded, firmware, kernel, device drivers; RTL, ASIC, FPGA, VLSI, design verification, physical design (Chip Design); robotics engineer, autonomy, perception, motion planning, SLAM; quant developer / researcher / trader, quantitative developer / engineer / analyst (not "quantitative consumer research"); IT support, help desk, system administrator, network engineer, data center technician; SAP, ABAP, Salesforce developer, Dynamics 365, ERP / CRM / IT business analyst, implementation consultant; sales engineer, solutions engineer, customer engineer, forward deployed, developer advocate (through Rule F); technical program / product manager; software, developer, programmer, member of technical staff, founding engineer, engineering manager, CTO, tech lead, software architect, game programmer, compiler, blockchain, RPA. Then a generic Software Engineering title is refined by a specific word anywhere in it (AI, ML, LLM to AI / ML; security to Security; data platform to Data Engineering; infrastructure, cloud, SRE to DevOps / Cloud; iOS, Android to Mobile; front end, web, UI to Frontend; back end, API to Backend; embedded, firmware; test, QA). Exceptions: a physical domain (Rule C) in the same primary part beats a weak computing noun (support / test / systems engineer) unless a strong word is there (software, developer, programmer, data, cloud, ML, AI, firmware, embedded, DevOps, cyber, web, front / back end, full stack, IT, RTL, FPGA, ASIC, verification, help desk, network); robotics with mechanical, electrical, technician, operator, service, maintenance or coach is not computing.
- **Plain IT jobs (2026-12-29):** "IT Architect", "IT Apprentice", "IT Trainee", "IT Working Student", "IT Internship" and "Intern, IT" are IT & Support, computing, when no other rule names the work more closely ("IT Internship - AI Engineer" stays AI / ML). They were "not sure".
- **Sees:** "The title names computing work."
- **Missing:** does not fire; later rules decide.
- **Used in:** kind on the card, computing scope, kinds filter, the person's kinds ordering.
- **Measured:** the title settles 17,278 roles; a bare computing word with a fitting job noun 1,632; the qualifier part 2,132.
- **Code today:** `SURE_COMPUTING`, `COMPUTING_TITLE_WORDS` (about 150 bare words including `mobile`, `web`, `api`, `ai`, `ml`, `cloud`, `infrastructure`, `coder`, `soc`, `chip`, `sales engineer`), the 34 ordered `RULES` in `classifyRole` (first match wins; `Quant` first and matching "quantum"; `Frontend` matching "front end" anywhere).
- **Status:** **In the app** (2026-12-11: `src/kind.mjs` `SURE` and the job nouns).
- **Examples:** "Front End Wafer Fabrication Manager" (HRL): Frontend and computing today; under the rule "front end" has no computing noun after it, so Rule C gives Manufacturing, no (the interim `tradeSense` already removes "front end" here). "Staff Quantum Solution Engineer, Chemistry" (IonQ): Quant today. "Robotics Service Technician": Manufacturing, no. "Data Center Technician": IT & Support, yes.

#### R-4.2-05 A physical or other professional domain (Rule C)
- **For:** engineering of things, places and materials is not computing, even with tech words around it.
- **Decides:** not computing when the primary part names: manufacturing (wafer, fab, welding, machining, assembly, production technician, industrial engineer, quality inspector, QA/QC, technician, operator, maintenance, field service, plant); civil (civil, structural, construction, geotechnical, surveyor, substation, water, estimator); mechanical (mechanical, thermal, HVAC, CFD, stress, CAD designer, SolidWorks, mechatronics, tooling, cryogenic, fluids); chemical and materials (process engineer, metallurgy, polymer, battery cell); aerospace (avionics unless "avionics software", propulsion, spacecraft, GNC, flight dynamics, launch, rocket, vehicle dynamics); hardware and electrical (electrical, electronics, analog, mixed-signal, RF, PCB, power electronics, semiconductor, photonics, antenna, signal integrity, sensors, nuclear, energy, grid, controls engineer); research (physicist, geophysicist, mathematician, economist, geologist). Exception: a qualifier that is just "software" or "firmware" makes it Software Engineering. If the primary part names no domain, the qualifier is read the same way (Rule D).
- **Sees:** "The title names civil / construction work."
- **Missing:** does not fire.
- **Used in:** computing scope (sets aside), kinds.
- **Measured:** a physical domain settles 756 roles.
- **Code today:** `HARDWARE` (line 18); interim `TRADE`.
- **Status:** **In the app** (2026-12-11: `src/kind.mjs` `PHYSICAL`). May set aside (a title rule).
- **Examples:** "Principal Engineer - Civil & Structural Substation" (WSP): Software Engineering today; Civil, no. "Staff Thermal Engineer" with Python, MATLAB: Mechanical, no. "Electronic Systems Engineer - Software": Software Engineering, yes. "Sr. GNC Engineer (Starship)": Aerospace, no (D7).

#### R-4.2-06 Bare words with the right job noun, then the qualifier (Rule D)
- **For:** titles like "Cloud Landing Zone Engineer", "Technology Intern", "Engineer, Machine Learning".
- **Decides:** the primary part's job noun is an engineering noun (engineer, developer, programmer, architect, scientist, researcher, intern, co-op, apprentice, trainee, graduate, fellow, tester, technical staff), a desk noun (analyst, specialist, administrator, associate, consultant, expert, officer) or a boss noun (manager, director, head, lead, VP, chief, principal, supervisor). A bare domain word counts only with the right noun: with an engineering noun, machine learning, AI, LLM, NLP, ranking (AI / ML); cloud, DevOps, infrastructure, platform, Kubernetes, AWS, network, storage, HPC (DevOps / Cloud); data, database, pipelines (Data Engineering); software, web, digital, technology, integration, game, simulation, API, computer (Software Engineering). With engineering or desk nouns: security, cyber, identity, IAM, GRC; QA, test automation. With desk nouns: data, analytics, BI (Data Analytics); IT, technology, systems, help desk, ServiceNow, Intune, Okta (IT & Support). With boss nouns: analytics, BI (Data Analytics); software, engineering, IT, cloud, data platform, DevOps, security, machine learning, AI (Software Engineering, refined). Deliberately not in the lists because they are dual: reliability, automation, application(s), coding, mobile alone, front end alone, QA alone. For desk and boss nouns, business words (Rule E) block a bare word. Then the qualifier: a Rule B phrase there is computing; a Rule C domain is not; a Rule A profession is not unless the primary noun is an engineering noun. A title that says "non-tech" or "non-technical" is not computing, unless it speaks of the people wanted ("non-tech backgrounds welcome").
- **Reads:** the primary part's job noun and the qualifier part.
- **Missing:** no job noun: the role goes to the posting text (Rule G).
- **Sees:** the kind and its reason line.
- **Used in:** computing scope, kinds.
- **Measured:** part of the 1,632 roles settled by a bare word with a fitting job noun.
- **Code today:** none (bare words count anywhere).
- **Status:** **In the app** (2026-12-11: `src/kind.mjs` `BARE` with its job nouns). May set aside only through its Rule A and C parts (title rules).
- **Examples:** "Cloud Landing Zone Engineer": DevOps / Cloud, yes. "Senior Manager, Performance Analytics": Data Analytics, yes. "Reliability Engineering Intern" (aerospace): not decided by the title. "Design Manager - Infrastructure" (WSP, civil): computing today through "infrastructure".

#### R-4.2-07 Business words with a desk or manager noun (Rule E)
- **For:** "Senior Program Manager - Audit Ops", "Director, AI Strategy & Enablement".
- **Decides:** not computing when the job noun is not an engineering noun, the title has a business word (adoption, operations, strategy, planning, policy, regulatory, transformation, enablement, partnerships, commercial, revenue, business except "business analyst / systems / intelligence", sales, customer, people, supply, procurement, marketing, growth, finance, risk, compliance, audit, governance, legal, program, portfolio, change management, training, communications, content, community, delivery, account, client, fraud, KYC, AML, claims, underwriting, pricing, facilities, retail), and the posting asks for fewer than 3 strong skills. Kind by the word (Sales, Marketing, Finance, Legal, HR, Customer Success, Product, Operations). The review warns this rule carries the most risk of a wrong set-aside; GRC and security delivery must be listed as Security first (GRC is in the interim code).
- **Sees:** "The job is operations work."
- **Missing:** does not fire.
- **Used in:** computing scope (sets aside), kinds.
- **Measured:** business words settle 537 roles; on a random 70 of all set-asides, "Security GRC Manager" and "Security Delivery Lead" were arguable.
- **Code today:** `BUSINESS_HEAD` and `TECH_HEAD` skip computing kinds in `classifyRole`.
- **Status:** **In the app** (2026-12-11: `src/kind.mjs` Rule E). May set aside (title rule; the "fewer than 3 strong skills" check only ever keeps a role in).
- **Examples:** "Senior AI adoption lead" (Writer): computing today through "ai"; Operations, no. "Platform Partnerships Lead, AI Labs": Operations, no.

#### R-4.2-08 Pre-sales and solutions roles (Rule F)
- **For:** technical pre-sales is computing for software products and a sales job for physical ones.
- **Decides:** in order: a software word in the title (software, SaaS, cloud, data, AI, ML, security, cyber, API, platform, DevOps, analytics, database, IT, integrations, automation) or forward deployed / developer relations: Solutions & Pre-sales, computing. A physical-product word (any Rule C word, heat pump, acoustics, machinery, CCTV, HVAC, instruments, industrial, robots): Sales, not computing. Then the posting's department line or word balance (Rule G), then 2 or more strong skills (computing), then the company lean (Rule H). Else unsure, with its own words.
- **Sees:** "Not sure this is computing work: a pre-sales role, and nothing shows whether the product is software."
- **Missing:** no product evidence: unsure (R-4.2-11).
- **Used in:** computing scope, kind Solutions & Pre-sales.
- **Code today:** "sales engineer" is a computing title word.
- **Status:** **In the app** (2026-12-11: `presalesTitle`). Only the title steps may set aside (ruling H).
- **Measured:** of 996 unsure roles, 132 are pre-sales titles with no product evidence.
- **Examples:** "Heat Pump Sales Engineer": computing today; Sales, no. "Solutions Engineer, Cloud Security": yes. "Senior Sales Engineer - Eastern Canada" (Zscaler): was wrongly set aside by evidence rules in the first computing proposal; under ruling H evidence cannot set it aside.

#### R-4.2-09 The posting text (Rule G)
- **For:** settling dual-use titles (Staff Engineer, Systems Engineer, Product Engineer, Build Engineer, Analyst, Consultant) from what the posting says.
- **Decides:** only for roles Rules A to F left open. (1) Structured lines first: a `Category:`, `Department:`, `Team:` or `Function:` line, or one of the first four short lines (under 48 characters), naming software, data, machine learning, AI, infrastructure, platform, security, IT, DevOps, cloud, web, mobile, embedded systems, robotics software: computing. (2) Otherwise the word balance in the first 6,000 characters (at least 200 needed): distinct software words (software, code, CI/CD, APIs, microservices, Kubernetes, Docker, Python, Java, TypeScript, Go, C++, Rust, Linux, cloud, AWS, SQL, databases, Git, deploy, machine learning, algorithms, embedded, firmware, React...) against distinct making words (welding, fabrication, assembly, machining, tooling, structural, shop floor, CAD, SolidWorks, mechanical, thermal, circuits, PCB, wiring, HVAC, concrete, drawings, patients, clinical, quota, cold calls). Computing if software words are 4 or more and at least twice the making words. **Under ruling H this rule may only move a role to computing or leave it unsure, never to not computing.** A department line that names a non-computing department also only leaves it unsure. Missing or short text: skip to Rule H.
- **Sees:** "The posting is about software work."
- **Missing:** under 200 characters or no text: no answer from this rule.
- **Used in:** computing scope (only toward computing), kinds.
- **Code today:** the "ambiguous title" rule (product / application / staff / principal / lead / systems engineer: one of 16 software words anywhere in the first 4,000 characters is enough) and the special "build engineer" word count (first 6,000 characters), `CATEGORY_HINT` (lines 57 to 60), first three short lines (under 40 characters).
- **Status:** **In the app** (2026-12-11: `postingLines` / `postingBalance`, only toward computing).
- **Measured:** settles 2,406 roles; settles 889 of the 1,885 roles title, skills and company could not (47%). The review found 199 of its set-asides came from this word count; judged at random, about 8% of evidence set-asides were clearly wrong, which is why it may no longer set aside.
- **Examples:** "Sr. Principal Engineer, MEMS Development" (SiTime): Software Engineering today because one software word appears. "Build Engineer (Starship)" (welding): DevOps / Cloud before the build-engineer rule; making words now outweigh.

#### R-4.2-10 Skills and the company's other roles (Rule H)
- **For:** the last rule-based evidence before "unsure".
- **Decides:** strong skills (programming languages except SQL, R and MATLAB; frameworks; infrastructure; data-engineering tools) 2 or more for an engineering noun, 3 or more otherwise, and more than twice the design skills (CAD, SolidWorks, Mechanical / Electrical Engineering, MATLAB): computing. Weak skills (SQL, Excel, BI tools, "Security", "Testing", "APIs", "LLMs", "AI Agents", "Machine Learning") never decide alone. Only skills read as sure from the title or required lines count (R-4.1-03). Then the company lean: among the company's roles settled by title alone, 5 or more and 85% or more computing makes an engineering-noun role there computing (pre-sales: 80%). **Under ruling H, the skills and the company may only move a role to computing, never to not computing.** The company lean must be computed from title-settled roles only.
- **Sees:** "The posting asks for 4 programming or infrastructure skills." / "An engineering role at a company whose other roles are software roles."
- **Missing:** no sure skills, or a company with under 5 title-settled roles or a mixed share: no answer.
- **Used in:** computing scope (only toward computing).
- **Code today:** `computingSkills` (4 or more computing skills, or 3 with a language, makes an undecided title computing); no company lean.
- **Status:** **In the app** (2026-12-11: `skillEvidence`, `setCompanyLean`).
- **Measured:** skills settled 467, the company lean 268. The review found 213 skill and 9 company set-asides among 485 evidence set-asides, of which about 8% were clearly wrong; demoting all of them to unsure moves unsure from 3.5% to 5.2% of roles (996 to 1,481), and in the pool of an early-career profile (a student in India with no paid work; 573 early roles in India or remote) from 18 to 22.
- **Examples:** "Treasury Analyst" (Cantor Fitzgerald): computing today from Python, SQL, Power BI. "Regional Director, Enterprise Sales" (LangChain): computing today from LLMs, RAG, LangChain. "Fraud Investigation Specialist": computing today from C++, C#, PHP, Azure. Under the rules, Rule A sets all three aside from the title before skills are looked at.

#### R-4.2-11 Unsure (Rule I) and the reason line
- **For:** an honest answer when Rules A to H do not settle the role, and a "why" for every decision.
- **Decides:** unsure when no title rule fires, the text settles nothing, skills and company do not move it. Stored `cs: null`, which the scope already keeps (`cs !== false`). Kind is the best guess (Data Analytics for analysts, Tech Consulting for consultants, AI / ML for scientists and researchers, IT & Support for administrators, Software Engineering otherwise). Unsure is one cause of a Close call (4.7); an unsure role never pushes (4.8). Every decision carries a reason line from the rule that made it.
- **Sees:** "Role: Data Analytics (not sure)" and "Not sure this is computing work: the title does not say what kind of work, and the posting does not settle it." Reason lines: "The title names computing work." / "The job is recruiting work." / "The title names civil / construction work." / "The posting is about software work."
- **Used in:** role detail next to "Role"; close calls; alerts.
- **Code today:** none; every role ends true or false.
- **Status:** **In the app** (2026-12-11: `cs: null` with its reason line, "(not sure)" on the card).
- **Measured:** 996 unsure (3.5%) with title, skills, company and text; 1,481 (5.2%) once evidence may no longer set aside. Contents of the 996: pre-sales 132, plain "Business Analyst" 123 (D8), internships and graduate programmes with no domain 108, managers and directors with no domain 91, other analysts 59, "Systems Engineer" 49, about 400 single titles, many simple word-list gaps ("Mobile Patrol Officer", "Animation Intern"). Per person it nearly vanishes: in the pool of an early-career profile (a student in India with no paid work), 2 roles are both unsure and name 2 or more of the profile's skills.

#### R-4.2-12 Skipping a title at the door, and keeping the scope
- **For:** not storing roles that are plainly not computing, and never losing one that is.
- **Decides:** the fast skip at ingest fires only when Rule A or Rule C fires on the title with no Rule B exception, the same answer the full rules give on a title alone; pre-sales, consultants and anything that needs the posting are never skipped there. Scope setting `computing` (default) keeps `cs !== false`, so unsure roles stay. A role that becomes not computing is set aside into `offScope`, never pruned while tracked. **New:** `offScope` stores the title with the link, and when the rules version changes the titles are tested again and links that would now pass are released (today a wrong set-aside is permanent). The scope is re-run on every rules version and after every vocabulary update. Board discovery counts only `cs === true` titles when deciding whether a board is worth adding. **An employer's own category** (2026-12-24, Amazon's careers site only): a role left unsure is out of scope too when Amazon lists it under a category that is plainly other work (`AMAZON_OTHER_WORK` in `src/careers.mjs`, 16 of the 37 categories seen); a role the rules call computing is never touched by it, and a mixed or unknown category says nothing. The Sources row says how many.
- **Sees:** Settings "Roles to keep: Computer science / Every field", note "Software, AI, data, security, infrastructure, robotics, embedded, chips, quant and new niches as they appear. Roles in other fields are skipped; ones in your pipeline stay."; log "scope: keeping computer-science roles; N roles in other fields set aside".
- **Used in:** what is stored at all; niches ignore `cs: false`; the role cache key.
- **Code today:** `titleRulesOut` (`src/taxonomy.mjs`), `inScope` and `applyScope` (`src/store.mjs` lines 156 to 166), `offScope` capped at 150,000 and trimmed to 100,000; `applyScope` ran only once (`state.scoped !== 1`) until the interim change, which now re-runs it once when `CS_RULES` changes; `server.mjs` line 543 recomputes `cs` after a vocabulary update without re-running the scope; `starter/crawl-boards.mjs` lines 88, 99, 110.
- **Status:** **In the app** (2026-12-11: `offScope` keeps the title; `store.relabel` re-runs the scope and releases links when the rules or the vocabulary change).

#### R-4.2-13 The vocabulary update
- **For:** fixing word lists without a new app version.
- **Decides:** carry three lists, each word with its kind: `computing` (Rule B phrases), `notComputing` (Rule A professions), `physical` (Rule C domains), plus an optional `refine` list and new skill names (R-4.1-08). Words are plain phrases turned into whole-word patterns (a trailing "s" allowed). Guards: no word under 3 characters unless allow-listed (today's "xr", "vr", "zk", "ros" are such words); a word may not be in two lists; an update that moves more than 2% of stored roles across the computing line writes a log line saying so. Remove dual words as bare words ("simulation", "inference", "retrieval", "observability" only with an engineering noun).
- **Reads:** `starter/vocab.json` and the downloaded `data/vocab.json`.
- **Missing:** no update file: the shipped lists stand.
- **Sees:** log lines; nothing on cards except corrected labels.
- **Used in:** every title rule in 4.2 and the skills vocabulary.
- **Measured:** 3 shipped words never match because of the escape bug.
- **Code today:** `starter/vocab.json`, `data/vocab.json` (downloaded daily when "Keep the board list and vocabulary up to date" is on), `loadVocab` (`server.mjs` lines 75 to 80), `addComputingWords` (only ever adds computing words). **Bug:** `addComputingWords` escapes regex characters, but the shipped vocabulary is written as regex, so "evals?", "qubits?" and "context engineer\w*" never match.
- **Status:** **In the app** (2026-12-11: `setVocab` with three lists and refinements, the escape bug fixed, the 2% log; tuning reviews add an overlay, R-4.7).

#### R-4.2-14 The person's own correction
- **For:** letting the person report a wrong label.
- **Decides:** one "Not computing work" action in a role's menu sets that role aside; after the same correction on 3 roles of one title pattern it is logged as a vocabulary suggestion for the person. No per-person rules.
- **Reads:** the person's action on a role.
- **Missing:** not applicable.
- **Sees:** the role leaves the person's lists, with "You marked this as not computing work."
- **Used in:** that person's lists; a suggestion log.
- **Code today:** none.
- **Status:** **In the app** (2026-12-11, D10: "Not computing work" in a role, undone from Settings, a vocabulary suggestion after three alike titles).

### 4.3 One role, one company

Settled by ruling G. Three questions, three units, one set of keys:

| Question | Unit | Where |
|---|---|---|
| One stored role | company key, title key, cohort, compatible places, under 21 days apart, or the same link | the store, merging sources |
| One entry in a list | one company ("N more roles at X") | For you, Jobs |
| One alert | company key, title key, cohort (places listed, not in the key) | phone, desktop notice, Recent alerts |

#### R-4.3-01 Same posting, same role
- **For:** merging sightings of one opening from several sources.
- **Reads:** canonical link, company key, title key, cohort, places, posted time.
- **Decides:** the same canonical link is the same posting. Same company key, same title key, same cohort, places that do not conflict (two different known countries conflict; two city sets with none in common conflict; no cities means no conflict), and under 21 days apart (`REPOST_GAP_DAYS`) is the same role; the new sighting merges in (adds a source and links, keeps the earliest or most exact time, the longer text, the better apply link, salary, skills, emails, country when unknown). Never merge on a title alone, when cohorts differ, or when both postings state different requisition numbers at the same place (the number in a Google, Microsoft, Amazon or Apple careers link is one: Microsoft often has several openings named "Software Engineer II" in one city).
- **Missing:** an empty title never matches anything.
- **Sees:** the sources listed on the role.
- **Used in:** the store; every count of roles.
- **Code today:** `src/dedupe.mjs` `Deduper.match` (lines 89 to 96), `mergeInto` (lines 100 to 123), `locationsConflict` (lines 64 to 72); `src/store.mjs` `ingest` (lines 211 to 268).
- **Status:** **In the app** (2026-12-11: `sameRole` with the cohort and requisition guards).
- **Measured:** same company and same title: 1,605 groups holding 5,053 roles, kept apart today because places differ or they are 21 or more days apart.

#### R-4.3-02 The title key
- **For:** recognising one job title written several ways, and never folding two jobs.
- **Decides:** kept: lower-case; synonyms (sr, jr, swe, sde, ml, front end, back end, full stack, developer to engineer, internship to intern, engineering / engg / eng to engineer, co-op, phd); articles and gender tags removed; word order ignored; segments that are places or times dropped. Four fixes: (1) a dash segment is a place only when it is exactly "Name, ST" with a known US state, Canadian province or country code ("Python, AWS, AI" stays); (2) a year or season moves into the cohort, it is not deleted; (3) APAC, EMEA, LATAM, US, UK, EU, India, Europe stay in the key unless the place field states them; (4) a requisition number is removed from the key but kept as `req`. Bracket content stays in the key ("(Starship)" and "(Super Heavy Booster)" stay apart).
- **Missing:** none.
- **Sees:** nothing directly.
- **Used in:** role merging, alert units, "Also in N other places", blocking matches, tombstones. One function for all.
- **Code today:** `src/dedupe.mjs` `normTitle` (lines 43 to 55), `TITLE_NOISE`, `TITLE_SYNONYMS`, `PLACE_OR_TIME`, `PLACE_WORD` (the ", xx" pattern meant for "Austin, TX").
- **Status:** **In the app** (2026-12-11: `normTitle` fixes, `cohortOf`, `reqOf`).
- **Measured:** 39 titles end a dash segment with ", xx", 14 or more of them not places; 1,061 titles contain a year; 105 carry a requisition number. The review also measured a looser fold key that was proposed: it wrongly folds 946 groups and merges different years in 17; it is not used.
- **Examples:** JP Morgan Chase "Lead Software Engineer - Python, AWS, AI" merged with "Lead Software Engineer". Quadeye "2027 Intern - Quant Researcher" merged with the undated title. Cognition "Solutions Engineer - APAC" and "- EMEA" share one key. SpaceX "GNC Engineer (Dragon)", "(Falcon)", "(Starship)" must stay three.

#### R-4.3-03 Cohort
- **For:** a 2027 programme and a 2028 programme are two roles.
- **Reads:** a year or season in the title, or the posting's terms.
- **Decides:** two postings with different cohorts never merge. One with a cohort and one without merge only when the one without has no terms and the same place; the merged record takes the cohort.
- **Missing:** no cohort.
- **Sees:** nothing directly.
- **Used in:** role key, alert unit.
- **Code today:** years and seasons are deleted from the title key; `termsConflict` only when both list terms.
- **Status:** **In the app** (2026-12-11: `cohortOf` and `sameRole`).
- **Examples:** Quadeye "2027 Intern - Quant Researcher" and "2028 Intern - Quant Researcher": two roles. Walmart "Summer 2027 Corporate Intern: APD Automation Engineer" merged with the undated title today.

#### R-4.3-04 The company key
- **For:** one employer is one record everywhere, and two employers are never one.
- **Decides:** first that fits: (1) **same after folding:** Unicode folding (accents removed, not letters), HTML entities decoded (`&#038;`), lower-case, trademark marks removed, "&" read as "and", spaces and punctuation removed; a leading "the" and a trailing legal form only (inc, llc, ltd, limited, corp, co, company, gmbh, ag, sa, se, bv, plc, pvt, private limited, oy, ab, srl, spa) ignored. (2) **Descriptor words need proof:** technologies, technology, tech, labs, software, solutions, systems, ai, group, holdings, hq are not deleted by default; two names differing by one are one company only with the same website domain, the same board account or id, the board's own configured name, or a shorter name of 7 or more letters that is not a plain word or place. (3) **Divisions are a family, not the company** (R-4.3-05). Never merge on a prefix, on edit distance, on a 1 or 2 letter key, or when one name carries a distinguishing noun (Health, Motors, Space, Storage, Freight, Charging, Federal, Biotech, Robotics). A missed merge costs a repeated name; a wrong merge hides a company or swaps its notes, so with no proof they stay apart.
- **Missing:** no proof: two companies.
- **Sees:** the company name as written.
- **Used in:** list entries, blocking, excluded and followed companies, funding, history, reputation, alert units, the company lean (R-4.2-10). One function everywhere.
- **Code today:** `src/dedupe.mjs` `normCompany` (lines 30 to 36) deletes `COMPANY_NOISE` words anywhere (inc, llc, ... technologies, tech, labs, software, solutions, systems, ai, hq, group, holdings, the) and turns every non a-z character into a space (so "Schrödinger" becomes "schr dinger"); `cleanCompanyNames` re-keys on load. The block list uses a different function, `normCo` (`public/filters.mjs` line 111).
- **Status:** **In the app** (2026-12-11: one key, `public/filters.mjs` `companyKey`, used by lists, blocking and the agent tools).
- **Measured:** 5,911 company spellings for 28,252 roles; 108 keys merge more than one spelling; 32 merge by a deleted descriptor; 41 names lose letters; 18 spacing duplicates are not merged; 256 prefix pairs include many different companies.
- **Examples:** "Aerospace" (Honeywell's division, 53 roles) and "The Aerospace Corporation" (9) share one record today. `normCompany("Apex Systems")` is "apex", so the staffing firm would merge into Apex Technology. "JP Morgan Chase" (157) and "JPMorgan Chase" (2) stay apart today; they fold under step 1. "Relativity" and "Relativity Space" must stay apart.

#### R-4.3-05 Company families
- **For:** divisions and country boards of one group.
- **Decides:** Honeywell Aerospace, Samsung Research America, Accenture Federal Services, Uber Freight, Coupang Internal, Deloitte NZ, ALTEN USA, DoorDash USA, AlphaSense India are never merged with the parent automatically. With proof (same domain, or a board naming both) they are linked as a group, used only for suggestions.
- **Missing:** no proof, no link.
- **Sees:** when blocking: "Also block Honeywell Aerospace, Honeywell Technologies?" with each name as a checkbox.
- **Used in:** blocking suggestions.
- **Code today:** none.
- **Status:** **New** (2026-12-11: divisions are separate companies, D23, but no family link and no "Also block Honeywell Aerospace?" suggestion is built yet; see section 7).

#### R-4.3-06 One entry per company in lists
- **For:** a list that shows companies, not a wall of one company's roles.
- **Decides:** every role of a company folds under one entry with "N more roles at X, k new". No cap per company. Change: the entry is led by the company's best role in the current order (For you order, 4.6), and sits where that role ranks; today the first role in list order (usually the newest) leads.
- **Missing:** none.
- **Sees:** "N more roles at X, k new".
- **Used in:** For you, Jobs.
- **Code today:** `public/app.js` `byCompany` / `entryHtml` (lines 336 to 350), built the day before the design review.
- **Status:** **In the app** (2026-12-11: the fold, led by the company's best role in the list's own order).
- **Measured:** 943 postings fold into 896 roles and then 592 company entries for a made-up early-career profile (a student in India with no paid work).

#### R-4.3-07 Same title in other places, inside an entry
- **For:** one job posted per town shows once.
- **Decides:** inside a company's entry, roles with the same title key and cohort in other places fold into one row, the best-placed copy first.
- **Missing:** none.
- **Sees:** "Also in 2 other places" (opens the others).
- **Used in:** For you, Jobs.
- **Code today:** none.
- **Status:** **New** (2026-12-11: not built yet; see section 7).
- **Measured:** 463 same-company-same-title groups have 3 or more roles (2,769 roles); 53 have 10 or more.
- **Examples:** Bluelightconsulting: three titles with about 100 roles each, one per town. Anduril "Senior Software Engineer, Rust" in Waltham and Broomfield: two rows today.

#### R-4.3-08 Agency and aggregator copies
- **For:** the employer, not a recruiter's copy, is what a person wants.
- **Decides:** a role marked as a re-post (`middleman`) or whose company is on the staffing and talent list (`AGENCY`: Jobgether, Weekday AI, Clera, Raydar, Fuku, Mercor, Braintrust, Toptal and others) ranks after direct employers inside its section, is labelled, and never pushes. A copy whose employer is known folds into the employer's role (`fold`, `root.reposts`), and the employer's own posting is the one that can push.
- **Missing:** employer unknown: shown, labelled, counted in the roundup line "and N from recruiting sites".
- **Sees:** the agency label; "Hide agencies" switch in Jobs.
- **Used in:** lists, alerts, blocking (a block on the employer reaches the agency copy, R-4.3-10).
- **Code today:** `src/store.mjs` `fold` (lines 271 to 280); `public/filters.mjs` `AGENCY` (line 113), `hideAgencies` (line 147); `server.mjs` lines 1046 to 1049.
- **Status:** **Changes**, mostly built (2026-12-11: agency copies rank after direct employers and never push). Still to do: the roundup line "and N from recruiting sites".
- **Measured:** 1,967 roles (a first count) or 1,981 of 28,242 (a later count), 7%, are agency copies, 1,525 of them Jobgether. For a Germany security profile, 74 of 279 good roles (27%) are agency copies.

#### R-4.3-09 Taken down, then posted again
- **For:** a role that comes back is not news, and a closed role is never offered.
- **Decides:** kept: a tombstone for 60 days; a non-employer copy of a closed role is dropped (the employer's own word is its careers board, or Google's, Microsoft's, Amazon's or Apple's own careers site: `EMPLOYER_SOURCES`); the employer's own re-listing is added with `repostOf`; a tracked role is marked closed, never removed. Change: the tombstone match uses the role key plus place.
- **Missing:** none.
- **Sees:** "Posted again after being taken down on <date>".
- **Used in:** doubt caution (R-4.1-20), alerts (R-4.8-04).
- **Code today:** `src/store.mjs` `closeJob`, `indexClosed`, `closedMatch` (lines 284 to 315), `reopen` (line 317), `CLOSED_KEEP_DAYS` 60.
- **Status:** **In the app** (2026-12-11: `closedMatch` by fingerprint and `sameRole`).

#### R-4.3-10 Blocking a company
- **For:** a blocked employer never reaches the person, however spelled or relayed.
- **Decides:** a block stores the company key and the name shown. A role is blocked when its company key matches, or its `middleman.employer` key matches. When the block is made, same-group names are offered with checkboxes (unchecked for a division). Never block by prefix.
- **Missing:** none.
- **Sees:** the suggestion list.
- **Used in:** every list, For you, alerts, agent tools; also "exclude companies" and followed companies.
- **Code today:** `normCo` in `public/filters.mjs` (`_blocked`, line 172), different from `normCompany`; agency copies are not reached.
- **Status:** **Changes**, mostly built (2026-12-11: blocking uses the one company key and reaches an agency copy through its employer). Still to do: the same-group suggestion, which needs R-4.3-05.
- **Measured:** blocking the main spelling today leaves 68 roles in 39 companies visible.
- **Examples:** blocking "Anduril" leaves "Anduril Industries" (11) and "Andurilindustries" (2); blocking "Coupang" leaves "Coupang Internal" (34).

#### R-4.3-11 Counts say what they count
- **For:** numbers that add up.
- **Decides:** "N roles" counts stored roles; "N companies" counts company keys; a folded list says both.
- **Missing:** none.
- **Sees:** "628 entries, 681 roles" / "896 roles at 592 companies".
- **Used in:** every header and sidebar count.
- **Code today:** For you `total`, `onFile` and the `by` counts are counted differently.
- **Status:** **In the app** (2026-12-11: "N roles at M companies" in the list headers; For you's header counts were not checked one by one).

#### R-4.3-12 Careers-board names
- **For:** "Acme Careers" is Acme.
- **Decides:** a trailing careers phrase is removed from a board's display name only when a real name is left.
- **Missing:** none.
- **Sees:** the clean name.
- **Used in:** company key.
- **Code today:** `src/dedupe.mjs` `cleanCompany` (lines 20 to 29).
- **Status:** **In the app.** The review found it changed 0 names in the data: it works as a guard.

### 4.4 Reading the person

The résumé is read only by rules, on the computer; the person edits the result. Nothing about the person's wishes is guessed.

#### R-4.4-01 Reading the file and its layout
- **For:** turning a PDF, Word file or pasted text into lines Lookout can read.
- **Reads:** text-based PDF (not scans), .docx, plain text or Markdown.
- **Decides:** kept as today: `.doc .rtf .odt .pages` refused; unpacked size capped (`INFLATE_MAX` 40 MB); each line carries size, bold, bullet, position, columns, page and hyperlinks. Page furniture dropped ("2 of 3", "Page 2", LinkedIn's "2 years 10 months"; a first or last line repeating on two pages, 8 words or fewer). LinkedIn PDF mode re-joins wrapped lines and keeps its link labels. Section headings: seven families (education, experience, skills, summary, projects, other, spaced capitals), 46 characters or fewer, no 4-digit year, 6 words or fewer; a line that looks like this file's headings becomes a heading of kind other. Dates: "14 May 2025", "May 2025", "Summer 2024", "05/2025", bare "2025"; ranges joined by dash, "to", "till", "until", "through"; "present", "current", "till date" mean now; a missing month is January for a start and December for an end; seasons map to months. Contact: the first email; the first phone of 10 to 13 digits not a year range. Name: the biggest line on the first page if 1.2 times body size or more, 2 to 5 words of letters; degrees after a comma cut. Headline: the first nearby line of 90 characters or fewer with a role word.
- **Missing:** a scanned PDF gives no text: "That format is not supported. Save the résumé as PDF or .docx, or paste its text."
- **Sees:** the read-back panel (R-4.4-11).
- **Used in:** every rule below.
- **Code today:** `src/doctext.mjs` `readDoc`, `textDoc`; `src/resume.mjs` (lines 14 to 254).
- **Status:** **In the app.**

#### R-4.4-02 Skills from the résumé, and project lines
- **For:** the person's skills, with where each came from, and no names or years posing as skills.
- **Reads:** everything the vocabulary recognises, items under a Skills heading ("Label: a, b, c"; "Flutter (Dart)" gives two; each item 2 to 36 characters, up to 4 words), and technology lines under a project or job.
- **Decides:** fixes: (1) a non-bullet line in Projects that splits at the first " | ", " - " or a spaced en dash into a 1 to 9 word name that is not itself a technology and a technology list is a project with that stack, not a stack line; a trailing year is the project's year. (2) A token from a project head, a job head or a year is never a skill. (3) The same word-skill rules as postings (R-4.1-04), so "Go-getter" never gives Go. (4) One cap, said out loud: 150 skills everywhere, "Showing 120 of 143 skills found: show all". Each skill is tagged "from your projects", "from your skills list" or "added by you".
- **Missing:** no skills: the person is asked; roles still show (4.6).
- **Sees:** skill chips with their source.
- **Used in:** the skills sentence (4.6), the person's kinds (R-4.4-07).
- **Code today:** `src/resume.mjs` skills (lines 256 to 291, cut to 80 silently), `isStack` (lines 78 to 83), projects (lines 396 to 445, cap 60); `server.mjs` `cleanProfile` caps skills at 120; résumé-skill list 150.
- **Status:** **In the app** (2026-12-11: pipe-format project stacks, cuts reported instead of silent).
- **Measured (made-up résumés):** the pipe format ("Pocket Budget | Flutter, Dart, Firebase") loses the project and adds "Pocket Budget" and "2025" to skills; it fails in 2 of the 5 project layouts tested.

#### R-4.4-03 Experience entries and years of work
- **For:** years of paid work after study, shown with what was counted.
- **Reads:** experience entries with a real date range.
- **Decides:** an entry is an internship when its title has intern, internship, trainee, co-op, ojt; an activity when it has club, society, chapter, student, committee, council, fest, volunteer, ambassador, ACM, IEEE, GDSC, NSS, NCC, e-cell, hackathon. Years = only entries with a range, not internships, not activities; overlapping spans counted once; rounded to half years. New: the profile shows what was counted; each entry has a tick to count or not, and an "internship / club / job" choice. Internship months are kept as `internMonths` (for "including internships" postings). The parsed entries (months, internship flag, project stacks, education level and end year) are saved beside the text lines; today they are flattened to strings and lost.
- **Missing:** no years: the profile says "You gave no years of work, so Lookout treats you as starting out. Change it if that is wrong."
- **Sees:** "Counted from: Backend Developer, Fabrikam (6 years); Junior Developer, Tailspin (1 year 7 months). Not counted: 2 internships, 1 club post."
- **Used in:** years and title rules (R-4.5-10, R-4.5-11), internship rule (R-4.5-08).
- **Code today:** `src/resume.mjs` lines 350 to 394 (cap 40 entries).
- **Status:** **Changes**, mostly built (2026-12-11: each job has its tick and "Counted from" in Profile, `public/person.mjs` `yearsOf`; the typed years and the counted years now read as one fact, with "Use N" under the field). Still to do: `internMonths` (internships counting where a posting says they count).
- **Examples:** a 3-year cashier job counts as 3 years toward tech roles today; the person can untick it (decided: count all, let the person untick).

#### R-4.4-04 Education, degree and graduation year
- **For:** the highest degree and when it ends.
- **Decides:** `DEGREES` in order PhD, Master, Bachelor, Diploma, School; `SCHOOL` word list; grade (CGPA, GPA, percentage, x/10) read and shown, used only by the grades rule (R-4.5-15). Top entry = highest level, ties by latest end year; `degree` is its level; `gradYear` its end year. Change: when the top entry is School (no higher one), `gradYear` is empty and the person is asked "Which year do you finish your degree?". `degreeInProgress` = the level of an entry ending this year or later. Shown with its source line.
- **Missing:** asked once.
- **Sees:** "from: B.Tech in Information Technology, Northwind Institute of Technology, 2023 - 2027".
- **Used in:** graduation-year rule, degree rule, student.
- **Code today:** `src/resume.mjs` lines 447 to 501 (cap 20); "Class XII 2023" gives gradYear 2023 today.
- **Status:** **In the app** (2026-12-11: `topEducation`, the graduation year from the degree). Later the same day: an education table gives one entry per row even with an empty cell or columns made of spaces, a school row never takes another row's school, and "Hillside High School" is a school's name, not a class; Profile shows education as entries the person (and their agent, by id with Undo) can add, change and remove.

#### R-4.4-05 Student
- **For:** one definition every rule uses.
- **Decides:** a student is someone whose graduation year is after this year, or is this year and today is on or before 31 July.
- **Missing:** no graduation year: not a student.
- **Sees:** "You graduate in 2027, so Lookout treats you as a student."
- **Used in:** internship rule, years table, level label.
- **Code today:** `rulesFit` and `parseResume` use "graduation year at or after this year" (a 2026 graduate is a student until 31 December 2026); the reader's value is thrown away.
- **Status:** **In the app** (2026-12-11: `isStudent`, until 31 July of the graduation year).

#### R-4.4-06 Country, and the other "who may work where" fields
- **For:** where the person lives, and any other right to work they hold.
- **Decides:** country, first hit wins, each labelled with its source: (1) what the person chose (kept always); (2) the phone's international code (+1 gives nothing, US and Canada share it); (3) a line in the contact block that ends in a known country ("Pune, India"). Never from an email ending, the name, the language, the school alone or past job places. The box accepts only a name from the country list or "Other (not in the list)"; the list grows to cover places now read as Unknown. Country joins the facts hash, so changing it rebuilds the fit profile. New optional fields, each shown and editable: `mayWorkIn` ("Countries I may also work in", empty by default), `citizenship` (empty by default; see D11), `needsSponsorIn` ("Countries where I need visa sponsorship", empty by default, may hold "Every other country"; used only to answer application forms, never to filter roles), `languages` (default English; D15), `schoolCountry` (only if typed), `gradMonth` if the résumé gives one.
- **Missing:** no country: the place, right-to-work and citizenship rules do not run; one banner asks for it (R-4.5-21); no alert cites a place.
- **Sees:** "Country: India (from your phone number +91). Not right? Change it." / "Lookout does not know which country you live in. Roles that need the right to work somewhere cannot be checked until you say."
- **Used in:** R-4.5-04 to R-4.5-06, alerts.
- **Code today:** `src/resume.mjs` line 496 (`countryFromPhone`, `src/countries.mjs` line 39); free text up to 60 characters in `cleanProfile`; country is not in `profileFacts` or `factsHash`.
- **Status:** **Changes**, mostly built (2026-12-11: country, may also work in, citizenship and languages are in Profile and read by the rules). Still to do: `schoolCountry`, `gradMonth`; a country typed as free text is still kept as typed.
- **Measured:** without a country, 20,073 roles (71%) cannot be judged by place.

#### R-4.4-07 The kinds of work a person does
- **For:** ordering roles so the person's own kinds come first.
- **Decides (ruling E):** a kind is the person's when a project's stack, the headline, a job title or the degree subject names it, or when two different listed skills point to it. Python, SQL, Java, Git, Docker, Linux and Excel point to no kind alone. Business, design, product and core-engineering kinds come only from headline, title or degree, never from a listed skill. Chip Design from Verilog, VHDL or FPGA in a project (with Embedded); Robotics & Autonomy from ROS or Robotics in a project; Tech Consulting from SAP, Salesforce or ServiceNow, or a title; Solutions & Pre-sales and Technical Program / Product only from titles or headline, never in a student's default kinds. Skill-to-kind table from the review (Mobile: Flutter, React Native, SwiftUI, Android, iOS, Kotlin, Swift; Backend: FastAPI, Django, Flask, Express, Spring Boot, Node.js, GraphQL, Kafka, Redis; Frontend: React, Next.js, Vue, Angular, HTML, CSS; AI / ML: PyTorch, TensorFlow, scikit-learn, LLMs, RAG, LangChain; DevOps / Cloud: AWS, GCP, Azure, Kubernetes, Terraform, CI/CD; QA: Selenium, Cypress, Playwright, Jest; Embedded: Arduino, Raspberry Pi; Full-stack when Frontend and Backend are both present or the headline says full stack; Software Engineering whenever any computing kind is present or the degree subject is computer, IT or software). A listed skill points to at most two kinds. No cap on the number of kinds. Inferred kinds **only order** roles; they never hide a computing role. A kind hides roles only when the person removed it or switched on "Only my kinds" (R-4.6-07).
- **Missing:** no evidence: "Lookout could not tell what kind of work you want: choose from the list" with every kind as a tick-list.
- **Sees:** removable chips with evidence: "Mobile: Flutter in Pocket Budget, Kotlin in your skills". A new résumé adds "Your new résumé also suggests: Data Engineering. Add it?" and never overwrites an edited list.
- **Used in:** For you order, saved-view defaults, the read-back sentence.
- **Code today:** `src/fit.mjs` `rulesFit` (lines 136 to 143) writes **empty** `roleKinds`, `avoidKinds`, `fields`, `places`, `workModes`, `mustHaves`, `dealBreakers`; only the AI path filled them. `roleKinds` feeds only `kindNote` (`public/app.js` 806).
- **Status:** **In the app** (2026-12-11, by rules: `public/person.mjs` `kindsOf`).
- **Measured:** "two listed skills" gave a made-up early-career profile (a student in India with no paid work) 7 kinds; a points method gave 4. The choice between them moves about 1,800 of 6,586 entry and intern computing roles, which is why kinds may only order. A first proposed kind cut would have dropped 99 of 530 (19%) early computing roles in India or remote (for example "Cloud Developer I", "QA Engineer", "Technical Support Engineer").

#### R-4.4-08 Fields, places and work modes in the fit profile
- **For:** what the role rules read about the person, filled from facts.
- **Decides:** `fields` = the field of each kind, plus from the degree subject (computer, IT, software, data, AI, cyber: Computing; electrical, electronics: Core Engineering, and Computing when software evidence exists; mechanical, civil, chemical, aerospace: Core Engineering; business, commerce, economics, finance: Business; design: Product & Design). Never "Other". `places` = the country plus `mayWorkIn` (ruling C). `workModes` = empty, never inferred (a résumé never says how someone wants to work). `avoidKinds`, `mustHaves`, `dealBreakers`: never inferred. `internships`: shown for students and freshers. `level`: a label only (fresher under 1 year or student under 2; junior under 2, or a student with 2 or more; mid under 5; senior otherwise; never senior while studying); no rule reads it. Every field carries `source: 'rules'` and its evidence.
- **Missing:** empty fields are said, not hidden.
- **Sees:** "Chosen from your profile: fresher (0 years of work, graduating 2027); Mobile, Backend, Software Engineering (Flutter and Kotlin in Pocket Budget, FastAPI in Order API); Computing; living in India. Lookout did not guess your work mode, must-haves or deal-breakers. Change anything here." It replaces today's "No AI was used, so kinds of work, places and deal-breakers are left open."
- **Used in:** For you, alerts, agent `get_profile`.
- **Code today:** `src/fit.mjs` `rulesFit`, `merge` (person's edits kept), `editFit`, `tidyField` (roleKinds up to 20, fields up to 6, workModes up to 3, places up to 12), `migrateFit`.
- **Status:** **In the app** (2026-12-11: the rules build fills fields and places; work modes stay empty).

#### R-4.4-09 What is never inferred
- **For:** never guessing about a person.
- **Decides:** never inferred: gender, age, nationality, citizenship or visa status (except the labelled stand-in in D11), caste, religion, disability, marital status, salary wishes, work-mode preference, wish to relocate, dream companies, avoided kinds, deal-breakers, must-haves, seniority wanted; nothing from a name, photo, school rank, email domain or grade.
- **Missing:** asked, or left empty.
- **Sees:** nothing guessed.
- **Used in:** the profile builder.
- **Code today:** the AI fit builder could fill wishes.
- **Status:** **In the app** (2026-12-11, as a stated rule with its unit test).

#### R-4.4-10 Programme and group facts never asked
- **For:** a women-only or veterans programme is the person's call.
- **Decides:** Lookout never asks for or guesses gender or veteran status; such programmes show a caution ("This programme is for women.") and the person decides (R-4.5-18).
- **Missing:** not applicable.
- **Sees:** the caution line.
- **Used in:** R-4.5-18.
- **Code today:** none.
- **Status:** **In the app** (2026-12-11: never asked; a programme for women is a caution only, `public/outcome.mjs`).

#### R-4.4-11 The read-back panel
- **For:** the person fills and corrects on their own, in one place.
- **Decides:** after an import, one "What Lookout read from your résumé" panel in this order: name and headline; country with source; education (top entry marked "used for your level and graduation year"); years of work with "Counted from"; experience with internship / club / job choice; projects with stacks; skills with sources; kinds and field with evidence; level with its sentence. At the top, what could not be read: "Read: name, 14 skills, 2 education entries, 1 job, 2 projects. Not found: graduation year, country. Check: years of work (0, no jobs counted)." Every value shown as read must have its words in the file (the self-check kept from the AI reader). A link that is also a project's link is that project's, not the person's site, unless labelled Portfolio or Website in the contact block. Nothing is applied silently; changes the person makes are kept on the next import.
- **Missing:** each missing item is a box to fill.
- **Sees:** as above.
- **Used in:** Profile.
- **Code today:** `public/app.js` `fillResume` (about lines 1838 to 1856) fills form boxes; `sortLinks` (`public/app.js` 1746 and `src/scan.mjs` 22).
- **Status:** **In the app** (2026-12-11: "What Lookout read from your résumé", with what was not found and the checks).

#### R-4.4-12 AI reading of résumés and the AI fit-profile builder
- **For:** nothing; removed by decision (no AI reads résumés).
- **Decides:** delete `src/resumeai.mjs` (grounding check, `rulesReading`, `diffReading`, `pairUp`, `mergeReading`, `resumeCheckService` with its 30-minute hold, agent tools, `maskContacts`), `aiResumeOk`, `rcheck`, `cvAi*` and the AI box in Profile; delete the AI path of `buildFit`, `FIT_SYSTEM`, `FIT_SCHEMA`, `fitPrompt`, `validateFit`, the AI rebuild in `ensureFit`, `upgradeFits` (server.mjs 436 to 438) and the "Rebuild from my résumé" AI wording. `scrub` and `profileFacts` stay (used by reputation and application preparation).
- **Missing:** not applicable.
- **Sees:** no AI résumé option.
- **Used in:** nowhere after removal.
- **Code today:** as listed.
- **Status:** **Gone** (2026-12-11: `src/resumeai.mjs` and the AI fit-profile builder are removed).

### 4.5 Who can take a role

Settled by rulings C, D and H. These rules compare stated posting facts with stated profile facts. Today they live in `src/fit.mjs` `ruleCheck` (line 354) and `eligibility` (lines 239 to 338), applied in this order: closed, strong doubt, graduation year, right to work, then (except in "AI only" mode) experience, hidden titles, senior titles, internships, clearance, visa, degree. The first that fires wins and becomes `{ verdict: 'skip', by: 'rules' }`.

#### R-4.5-01 How the outcomes combine
- **For:** one outcome per role and person.
- **Reads:** every rule's answer in 4.5, 4.6 and 4.2.
- **Decides:** any set-aside makes the role Set aside; the first in the order of section 3.4 is the headline reason, the others "Also: ...". Otherwise exactly one open fact makes it a Close call (4.7); two or more make it "Not settled". Otherwise Fit. Today's verdicts map: `apply` to Fit, `consider` to Close call, `skip` to Set aside; `stretch` and `wait` go.
- **Missing:** a rule with a missing profile fact says nothing (R-4.5-21).
- **Sees:** grey "Set aside" with the first reason; amber "Close call" with its one line; "Fits".
- **Used in:** For you, Jobs labels, alerts, agent tools.
- **Code today:** `src/fit.mjs` `VERDICTS` (line 40), `judgeBare` (line 545).
- **Status:** **In the app** (2026-12-11: `public/outcome.mjs` `outcomeOf`: set aside, then close call or not settled, then fit, with "Also").

#### R-4.5-02 Not open: taken down, or may not be a real opening
- **For:** keeping these apart from "set aside for you".
- **Reads:** `closedAt` and a passed deadline (R-4.1-21); strong doubt (R-4.1-20).
- **Decides:** never in For you or alerts; counted on their own two lines, never mixed into the person's set-aside lines. Taken-down roles in a pipeline stay, marked. Followed companies never bring these back.
- **Missing:** open.
- **Sees:** "The employer took this role down." / "Applications closed on {date}." / "May not be a real opening: {reason}."
- **Used in:** For you header counts, set-aside lists, Jobs (strong doubt hidden unless the person asks).
- **Code today:** `ruleCheck` rules 1 and 2 (lines 355 to 356), counted with the person's set-asides.
- **Status:** **Changes**, mostly built (2026-12-11: counted apart as not open). Still to do: a passed deadline.

#### R-4.5-03 How sure a rule must be
- **For:** the guard against hiding a role on a guess.
- **Decides:** set aside only when (1) the posting states a requirement in required or role lines (not "preferred", "ideally", "a plus", "bonus", "nice to have"), from at least 300 characters of its own text, or in the title or a structured field; (2) the profile states the fact it is compared with; (3) the posting offers no way round it the person might meet ("or equivalent experience", "we sponsor visas", "or be willing to relocate", "unless"). If (1) holds but (2) is missing: say nothing on the role, one banner line. If (1) is only a preference or a way round exists: Close call at most.
- **Missing:** see above.
- **Sees:** every set-aside quotes the posting's words.
- **Used in:** every rule below.
- **Code today:** not stated as a rule; several rules act on preferences today.
- **Status:** **In the app** (2026-12-11, inside each reader: required against preferred, options, the banner for a missing profile fact; there is no single function for it).

#### R-4.5-04 Place
- **For:** roles the person cannot do from where they may work leave For you.
- **Reads:** `countries[]` and remote scope per place (R-4.1-15), the text, the profile's country and `mayWorkIn`.
- **Decides (ruling C):** runs only when the profile has a country. A role leaves For you and alerts, and stays in Jobs labelled, when **all** hold: every place it names maps to a known country (sure, not guessed); none is a country the person may work in (the country lived in, `mayWorkIn`, and free-movement groups counted as one: EU and EEA plus Switzerland; UK and Ireland; Australia and New Zealand); it is not remote-open to the person's country; and its text does not say "work from anywhere", "we hire globally" or the like without naming a limit. "Remote - US", "Canada Remote", "Remote (US/Canada)" are that country's roles. **Sponsorship or relocation stated** for an on-site role abroad: a Close call for the person, with a check line, never an AI question; for an **internship** abroad it leaves For you even when sponsored (an intern abroad needs student status there), unless the person's school is in that country. **Remote with no countries stated:** a Close call that may go to an AI ("which countries may apply?"). **A place that cannot be read, or not stated:** never set aside; one caution line; ranked after known places. Never reads the guessed "On-site" work mode. Never sets aside a city inside the person's own country. Replaces `alwaysRemote`. One switch, "Also show roles in other countries", off by default (D3).
- **Missing:** no country on the profile: the rule does not run, nothing is ranked lower, one banner (R-4.5-21); no alert cites a place.
- **Sees:** Jobs label "Outside India". Reason: "On-site in Seattle, United States. You may work in India." / "Remote, but only from the United States. You may work in India." Check line: "On-site in London; it says it sponsors visas. You live in India." Caution: "Place not stated" / "Remote: does not say from which countries."
- **Used in:** For you selection and order, alerts, agent tools (a role set aside here is left out of `for_you`), set-aside counts.
- **Code today:** none. **Today no rule compares a role's country with where the person lives.** `rulesFit` writes `places: []`; `alwaysRemote: true` only told the old AI to keep remote roles.
- **Status:** **In the app** (2026-12-11, D3: `outcomeOf` step 1). It runs only with a country on the profile. The school-country exception for interns waits for `schoolCountry` (R-4.4-06).
- **Measured:** for a made-up early-career profile (a student in India with no paid work): a first count, 23,002 of 28,252 set aside (81%), 2,455 pass, 614 Close calls, 2,181 unknown; a later count, 23,572 (83%). A per-place reading agrees (23,393 only known places abroad). 17,419 roles (62%) are abroad and not typed remote; 439 of them (2.5%) say they sponsor (27 internships); 1,191 (6.8%) say "anywhere" or "worldwide" in the text. Of the roles set aside, 193 have "work from anywhere" wording, 63 of those name a limit, so about 130 (0.55%) are wrongly set aside unless the text is read. On-site abroad saying they sponsor: 447. With the cut, the first 33 company entries in For you are all in India.
- **Examples:** "Summer 2027 Intern | Mountain View, CA" for a person in India: set aside (today it reached an agent with match 88). Twilio "Software Engineer (L3) | Remote - US": set aside. "Pune, India; Remote - United Kingdom": passes. "Remote" alone at a US company: Close call (AI-askable). India person who adds United States to `mayWorkIn`: "Seattle, WA" passes. Germany person: "Amsterdam" passes (EU group).

#### R-4.5-05 Right to work
- **For:** roles whose posting says you must already be allowed to work in a country you are not.
- **Reads:** visa reading (R-4.1-12), `countries[]`, the profile's work right.
- **Decides:** set aside when the posting states "must be authorised / eligible / have the right to work in S", "without sponsorship (now or in the future)", or "we do not / cannot sponsor" with every place in S; S may be a country, a list ("US or Canada") or a region ("EU", "EEA", "Europe": the EU and EEA plus Switzerland); no country of the person's work right is in S; no way round is offered; the role is not remote-anywhere by its own words. "May sponsor for exceptional candidates" or "case by case": Close call for the person ("It may sponsor visas in some cases."). Never reads "No clearance required" as a sponsorship statement; never sets aside a role in the person's own country for "no sponsorship". Fixes: accept regions and lists; use each place's real country, not one label; a bare "Remote" or "Remote (global)" label no longer switches the check off when the text names a country. The old deal-breaker "no-sponsorship" merges in; no deal-breaker is needed.
- **Missing:** no profile country: no verdict; banner line instead of today's per-role caution.
- **Sees:** "Needs the right to work in {S} without sponsorship. You may work in {home}."
- **Used in:** as R-4.5-04.
- **Code today:** `src/fit.mjs` `workRightOf`, `remoteAnywhere`, `eligibility` (lines 291 to 336), added the day before the design review; today's words "Needs the right to work in {X} without sponsorship. Your profile says {home}." and, with no country, "...Your profile does not say which country you live in, so this was not checked: add it in Profile."; `ruleCheck` `visa` deal-breaker (line 370).
- **Status:** **Changes**, mostly built (2026-12-11: `workRightOf`, "may sponsor" as a check). Still to do: regions (EU, EEA, Europe) and lists ("US or Canada") are still skipped.
- **Measured:** finds a country on 1,739 roles; sets aside 1,675 for an early-career profile (a student in India with no paid work). Misses: 11 EU or Europe statements, 4 lists, 143 no-sponsorship roles with region labels, 14 remote roles labelled global whose text needs US work right.
- **Examples:** "Authorized to work in the EU, UK, or Switzerland without visa sponsorship" (Karlsruhe): passes today for a person in India; set aside under the rule. "PreSales Solutions Engineer | Anywhere in the World" with a US work-right sentence: passes today; set aside. A Dublin role saying "we do not offer visa sponsorship": passes today because "Europe (other)" has no country.

#### R-4.5-06 Citizenship and security clearance
- **For:** roles only citizens of a country (or people who can hold its clearance) may take.
- **Reads:** visa reading including the title and location field.
- **Decides:** set aside when the posting requires citizenship of X, "U.S. person" status with a requirement word, or a clearance held or obtainable (US Confidential, Secret, Top Secret, TS/SCI, Q, L, polygraph, "clearance eligible"; UK SC or DV; Australia Baseline, NV1, NV2; Canada Reliability or Secret), and the person's citizenship does not include X. If citizenship is empty, the country lived in stands in, and the words say so (D11). Close call for the person: US Public Trust, ITAR or export-control mention without a requirement word, a clearance stated as preferred, or an official security check in a posting in another language (R-4.1-25). Never fires on "No clearance required", "Secret Management", "secrets", "Citizen Developer", BPSS or a background check. Merges the old `clearance` deal-breaker; no deal-breaker needed.
- **Missing:** no country and no citizenship: no verdict; banner.
- **Sees:** "Needs US citizenship or a US security clearance: 'Top Secret Clearance'. Your profile says you live in India and names no citizenship: add it in Profile if you are a US citizen." Check line: "It mentions ITAR export control, which usually means US persons only."
- **Used in:** as R-4.5-04.
- **Code today:** `ruleCheck` `clearance` (line 369) fires only if the person wrote a clearance deal-breaker; `rulesFit` writes none.
- **Status:** **In the app** (2026-12-11: `citizenshipOf` and the D11 stand-in).
- **Measured:** 1,708 roles marked "Citizens / clearance only" (1,491 in the US); **all pass today** for anyone without a deal-breaker. After the place rule, 106 still reach an early-career profile (a student in India with no paid work). 65 requirements are missed and 2 "no clearance required" postings are misread.
- **Examples:** SpaceX "Software Engineer, C++ - Top Secret Clearance" (Hawthorne, entry): shown to a student in India today. "Data Migration Analyst | Washington, DC - Public Trust clearance required" (M9): requirement only in the location; Close call. Esri "Technical Consultant - ArcGIS ... | TS/SCI": three copies at match 100 for a Germany profile today.

#### R-4.5-07 Graduation year
- **For:** roles that state the graduation years they take.
- **Reads:** title and text; the profile's `gradYear`.
- **Decides:** a statement is: "graduating in / between", "expected graduation (date)", "graduation date / year", "class of 20xx", "20xx graduates", "20xx batch", "batch of 20xx", "20xx passouts / pass-outs", "year of passing (YOP)", "degree completed between 20xx and 20xx", "New Grad 20xx", "New Graduate '27", "(20xx Bachelor's / Master's graduates)". Never a statement: "Graduate" as a role or programme word ("Graduate Intern", "Graduate Software Engineer", "Graduate Programme") followed by a year; a term ("Summer 2027"); an intake or start ("July 2027 Intake", "programme starting in 2028"); posting dates; requisition numbers; any widening word ("by", "before", "or later", "within N years of") means no years are read. A list is read whole ("fall 2027, spring 2028, summer 2028, fall 2028, spring 2029" is 2027 to 2029). Set aside when the person's year is not among them and the line is a requirement. Close call for the person: "New Grad Y" when the person graduated in Y-1 ("A 2027 new-grad role; you graduated in 2026.").
- **Missing:** no profile year: no verdict; banner.
- **Sees:** "Asks for people graduating in {years}. Your profile says {g}."
- **Used in:** as R-4.5-04.
- **Code today:** `src/posting.mjs` `gradYearsOf` (now also "20xx batch", "batch of 20xx", "20xx passouts", "year of passing (YOP)") and `newGradYearOf` ("New Grad 2027", "2027 New Grad", "New Graduate '27"; never "New Grad (2027 Start)"), `pf.gn`; `public/outcome.mjs`: a New Grad Y title for someone who graduated in Y-1 is a check ("A 2027 new-grad role; you graduated in 2026.").
- **Status:** **Changes.** The New Grad title and the Indian wording are **In the app** (2026-12-11; 66 New Grad titles read, 0 batch or passout lines in this data); the "Graduate {role} ... {year}" misreads, programme starts and cut lists are still to do.
- **Measured:** read from 190 postings; 36 of 38 set-asides for an early-career profile (a student in India with no paid work) are right. Wrong: 12 "Graduate {role} ... {year}" titles, 1 programme start, 1 cut list. "New Grad 20xx" titles: 68, read 2. Indian "batch / passout / year of passing" wording: **0 in this data** (designed, not measured).
- **Examples:** Smartsheet "Software Engineering Internship, Resource Management Team" (2028 or 2029 graduates): rightly set aside for 2027. "2027 - Software Engineering Intern, AMER": read as 2027 only today, so a 2028 graduate is wrongly set aside. "Graduate Intern - Summer 2027": a year is read today; no year under the rule.

#### R-4.5-08 Internships
- **For:** internships the person cannot take because of where they are in their studies.
- **Reads:** type, terms, enrolment wording ("currently enrolled", "returning to school after the internship", "must be pursuing a degree", "convention de stage", "Immatrikulation"); profile years, student, `gradYear`, `schoolCountry`.
- **Decides:** set aside when the person is not a student and has 3 or more years of paid work (ruling D; D4 asks whether 2); when the person is not a student and the posting requires enrolment; when the person is a student, the term year is after `gradYear`, and enrolment is required. Close call for the person (a check line): a student and a Summer or Fall term in the graduation year (D13); a term year after `gradYear` with no enrolment wording. Fit: a student otherwise (including Winter or Spring terms in the graduation year, how Indian final-semester internships run); anyone under 3 years with no enrolment wording. A student is never set aside by years of work. Never reads the term from the posting date. Never applies to apprenticeships or "graduate trainee" roles. Replaces the Internships setting "Show / Hide / Let AI decide".
- **Missing:** no years and not a student: Fit.
- **Sees:** "An internship; you have {n} years of paid work." / "It asks that you are still enrolled; you graduated in {g}." / "A Summer 2027 internship; you graduate in 2027. Many of these want people still studying afterwards."
- **Used in:** For you, alerts.
- **Code today:** `ruleCheck` `intern` (line 367) fires only when the setting is Hide; default `'ai'` means unchecked without AI.
- **Status:** **In the app** (2026-12-11: enrolment, term and D13 checks in `outcomeOf`; a title's "2027 Summer" is read as "Summer 2027" too).
- **Measured:** 4,009 internships; 663 state enrolment; 12 say recent graduates are welcome; terms named on 830.
- **Examples:** "Intern (Jan - Jun 2027), Bengaluru" for a 2027 student: Fit. Dell "Inventory Management (Undergraduate Intern)" for a UK analyst with 3 years: set aside (shown today).

#### R-4.5-09 Degree
- **For:** roles that require a degree level above what the person has or is studying for.
- **Reads:** `degreeMin`, `degreeOrExperience`, `enrolled` (R-4.1-13), titles ("(PhD)", "PhD Intern", "MS/PhD", "Postdoc"); the profile's `degree` and `degreeInProgress`.
- **Decides:** set aside when the stated required level is above both the degree held and the one in progress, and no alternative the person meets is offered. Close call for the person: an alternative exists ("PhD or equivalent research experience"); a bachelor's required and the person has a diploma. Pass: the person has or is studying for it, or the lowest option named is within reach; a student whose bachelor's is in progress passes a "Bachelor's required" role. Field of study never sets aside; a required non-computing field with no "or related" is a Close call. Indian degree names ("B.E./B.Tech only", "MCA not eligible") set aside when the person's degree is excluded (not seen in this data). Preferred, a plus, ideally never count; degrees from options lists or biographies never set aside.
- **Missing:** no profile degree: no verdict.
- **Sees:** "Requires a PhD ('Research Scientist Intern ... (PhD)'); your highest degree is Bachelor's, studying for Bachelor's."
- **Used in:** as R-4.5-04.
- **Code today:** `ruleCheck` `degree` (lines 372 to 377) with `DEGREE_RANK` (school 0, diploma 1, bachelor 2, master 3, phd 4): sets aside when every degree found is PhD (or Master's or PhD) and the person is below; titles not read.
- **Status:** **Changes**, mostly built (2026-12-11: stated requirements only, the lowest option, "or equivalent experience" as a check, titles read). Still to do: the field-of-study close call and the Indian degree names.
- **Measured:** sets aside a bachelor's holder on 1,619 roles today (1,155 for an early-career profile, a student in India with no paid work); only 304 state a requirement; 328 show only a preference or an alternative; 987 are unclear and say nothing under the rule. It catches 101 of the 142 internships with PhD or MS/PhD in the title. 424 wrongly set aside because the options also name a lower degree.
- **Examples:** "Research Scientist Intern, Agentic Robot Policy (PhD)": not set aside today (title not read); set aside under the rule. "Principal Data Scientist, Creator" ("BS, MSc, or PhD"): set aside today; passes.

#### R-4.5-10 Years of experience
- **For:** roles that ask for clearly more paid work than the person has.
- **Reads:** `yearsMin`, `yearsSure`, `yearsByDegree`, `yearsImplied` (R-4.1-09); the profile's years, `internMonths`, degree.
- **Decides (ruling D, changed 2026-12-13 by the owner):** gap = years asked minus years had. Under 1: Fit. 1 or more: Set aside, only when stated as a requirement; a gap up to the person's own "years above yours" (default 0) is a Close call instead. Preferred years count one step softer (set aside becomes Close call; Close call becomes Fit). Years outside requirement lines, or only implied by level, never set aside (at most a Close call). "Up to N" is a maximum. Degree-dependent options use the person's degree, else the lowest. When the posting says internships, co-ops or research count, use years had plus internship months divided by 12. A PhD meets "N years or a PhD". A role typed Internship or titled Entry never gets more than a Close call from this rule (most such figures are misreads). Stated years beat every title word.
- **Missing:** no years stated: R-4.5-11 decides. No profile years: 0 only when the résumé has a work section with no jobs; otherwise silent and a banner.
- **Sees:** "Asks for at least 3 years ('3+ years of experience in ...'); you have 0." Check line, when the gap is within the person's years above: "Asks for more experience than you have: 2+ years ('2+ years of experience in ...'). You have 0 years."
- **Used in:** For you, Jobs, alerts, agent search (one rule everywhere, R-4.5-19).
- **Code today:** `ruleCheck` `experience` (lines 360 to 363): set aside when `yearsMin > have + yearsAbove`, `yearsAbove` default 3; words "It asks for at least {n} years; you have {have}, and you hide roles asking for more than {above} years above yours."
- **Status:** **Changes**, mostly built (2026-12-11: `public/outcome.mjs`; the gap, preferred one step softer, years outside requirements never set aside, degree options, internship and entry titles at most a close call). Years only preferred are not stated years, so the title's level is read as well (R-4.5-11) and the stronger answer stands: on a made-up early-career profile (a student in India with no paid work) Anduril's "Senior Machine Learning Tracking Engineer", whose "2–3+ years" sit under Preferred Qualifications, was a Fit for 0 years and is now set aside by its Senior title. Still to do: internships counting as years (`internMonths`) and "N years or a PhD".
- **Measured:** for an early-career profile (a student in India with no paid work): 0 to 1 years on 8,093 roles (Fit); 2 on 1,195 (Close call); 3 on 2,003 and 4 or more on 8,825 (set aside); 245 of those asking 3 or more drop to Close call as preferred. After the place rule: 1,927 set aside by years, 206 + 35 Close calls. Senior titles stating 2 years or fewer: 105 (why stated years must beat the title).
- **Examples:** "Software Engineer Intern" with 10 years read from "110+ year legacy": never set aside (internship). "Visa SW Engineer (1 to 2 years' exp only)", Bengaluru: Fit for 0 years. A person with 4 years: "5-8 years" Fit; "7+ years" set aside.

#### R-4.5-11 Seniority by title, when no years are stated
- **For:** roles whose title alone says they need far more experience.
- **Reads:** the title, through one tier table shared with the level reader (R-4.1-10).
- **Decides (ruling D):** runs only when R-4.5-10 has no stated years. **Top tier** (chief, CTO / CEO / CIO / CFO / COO / CPO, VP, SVP, EVP, vice president, director, head of, distinguished, principal, partner as a title): set aside under 5 years; Close call from 5 to under 8; Fit from 8. **Senior tier** (senior, sr, lead, staff, architect, engineering manager, IV, "Engineer 3/4/5", AVP, associate director): set aside under 2 years; Close call from 2 years to under 3 or 4 (D24); Fit above. Both a senior and a junior word ("Senior & Junior Developer"): Close call. Not level words (ruling D): "Member of Technical Staff", "Re-Entry", "Associate" alone, "III". Also not senior: "staff accountant / nurse / writer / assistant", "lead generation". Junior cues: new grad, graduate (as a role word), entry level, junior, jr, early career, fresher, intern, apprentice, trainee, campus, working student, co-op, "max N years". "Founding engineer" is never set aside by title. **No years and no tier word or junior cue: "Level not stated", shown as a caution and never an open fact** (decided 2026-12-11: a Fit when nothing else is open). The stored level label is never used alone, and the default "Mid" is removed.
- **Missing:** not applicable.
- **Sees:** "The title says Senior and states no years; you have 0 years of paid work." / on a Fit with no level stated, the caution "Level not stated."
- **Used in:** as R-4.5-10.
- **Code today:** `isSeniorRole` (`SENIOR_TITLE` line 341: senior, sr, staff, lead; cancelled by `JUNIOR_TITLE` line 342, which includes "associate" and matches "entry" in "Re-Entry") fires only when the setting is Hide; the default `'ai'` means **no senior title is set aside without AI**. `hideTitles` (R-4.5-13).
- **Status:** **In the app** (2026-12-11: `titleLevel` with the tiers, the D24 band and "Level not stated"; it runs when no years are stated as a requirement, and beside years that are only preferred or unsure).
- **Measured:** tiers across all roles: top 1,463, senior 9,266, junior cue 4,399, mixed 27. `isSeniorRole` matches 8,521 titles, none set aside today for a person with no AI. 62 senior titles escape because "associate" cancels "senior". 2,126 of For you's kept roles for an early-career profile (a student in India with no paid work) were Senior or Senior+. Senior roles in the top 60 for the four made-up test people (section 6): 7, 24, 23 and 36.
- **Examples:** Okta "Senior Software Engineer, Core Service Interfaces": kept for a 0-year student today; set aside. onsemi "Staff Product Engineer": "apply" at 60 today; set aside. "Senior Associate Software Engineer": escapes today; set aside. "Senior Spacecraft GNC Engineer, Re-Entry Vehicles": escapes today ("entry"); set aside. "Member of Technical Staff" (241 titles): seen as senior by one rule and not by another today; never a level word. "Deep Learning Computer Architect New Grad": Close call (mixed).

#### R-4.5-12 Too much experience
- **For:** roles clearly below an experienced person.
- **Decides (ruling D):** internships, apprenticeships and trainee roles: set aside for a non-student with 3 or more years (D4). Junior, entry and new-grad titles: set aside from 5 years.
- **Missing:** no years: not applied.
- **Sees:** "An entry-level role; you have 6 years of paid work."
- **Used in:** For you, alerts.
- **Code today:** nothing checks the lower side.
- **Status:** **In the app** (2026-12-11: the rule `overqualified`, with `internFrom` and `entryFrom`).
- **Examples:** WorldQuant "Junior Security Engineer" at match 100 for a 6-year Germany profile today; set aside. Heartflow "Information Security Analyst Intern (Summer 2027)": set aside.

#### R-4.5-13 Title words the person always hides
- **For:** the person's own list of words to hide.
- **Decides:** a whole-word, case-blind match in the title sets aside. The default list becomes empty; the four defaults (Director, VP, Head of, Principal) move into the top tier of R-4.5-11.
- **Missing:** empty list: nothing.
- **Sees:** "The title "{title}" has "{word}", a title you always hide."
- **Used in:** For you, alerts, set-aside counts.
- **Code today:** `DEFAULT_LIMITS.hideTitles` (`src/fit.mjs` line 37), `ruleCheck` lines 364 to 365.
- **Status:** **In the app** (2026-12-11: the default list is empty).
- **Measured:** the defaults hit 1,304 roles (Principal 677, Director 434, Head of 169, VP 34); 911 plainly executive titles are not hidden ("SVP, Cybersecurity", "Chief Engineer", "CISO"). "New grads who've SHIPPED AI features (max 2 years out of school) + Principal/Distinguished engineers" is hidden by "Principal" though it invites new grads.

#### R-4.5-14 Language
- **For:** roles that require working in a language the person does not.
- **Decides:** set aside when the title or a requirement names a human language as needed ("{L} speaking", "Native {L}", "Bilingual ({L}/English)", "fluent {L} required", "{L} (C1/C2)", "business-level {L}") and the person does not list it. Close call: "{L} is a plus / preferred"; a posting written in another language. Never fires on programming or product names (Java, Go, Rust, Swift, "Fluent OMS"), on English for an English speaker, or on a market name with no requirement word ("for the DACH market").
- **Missing:** no languages on the profile: English assumed, and the words say "assumed English".
- **Sees:** "Asks for Dutch speakers; your profile lists English, Hindi." / "The posting is written in German."
- **Writing:** a cover letter and free answers are written in the posting's language only when the person lists it (or their own profile is written in it); otherwise in English, or in their first language when they do not list English. A letter, an answer or a form field the agent writes in another language is refused (`src/writein.mjs`, 2027-01-02). The CV keeps the language of the profile's entries, since each line is checked against them.
- **Used in:** For you, alerts.
- **Code today:** none.
- **Status:** **In the app** (2026-12-11, D15: `languagesOf`, `postingLanguage`; 2026-12-27: read in 11 languages, R-4.1-25; Czech, Slovak, Hungarian, Romanian, Lithuanian, Latvian and Turkish postings are recognised as written in them).
- **Measured:** 104 titles name a language; in text 469 require one (75 in the title), 169 only "a plus"; 265 postings are written in German or French.
- **Examples:** "Dutch speaking Support Specialist", "Native Finnish Speakers for AI Training": shown to everyone today.

#### R-4.5-15 Grades and backlogs
- **For:** stated minimum grades.
- **Decides:** "Minimum {x} CGPA", "{x}% throughout", "no active backlogs", "Minimum 3.0 GPA (required)": set aside when the profile's grade is on the same scale and below; Close call when the scales differ (never converted by a formula). Test scores ("1400 SAT") say nothing.
- **Missing:** no grade: silent; banner.
- **Sees:** "Asks for 60% throughout; your profile shows a CGPA of 7.2."
- **Used in:** For you.
- **Code today:** `src/posting.mjs` `gradeOf` (`pf.gr`: the figure, its scale 4, 10 or 100, the quote, preferred or not; a percentage counts only next to marks, aggregate or throughout, so "travel up to 50%" is not a grade); `public/outcome.mjs` `gradeOfProfile` (the grade of the highest degree among the profile's structured education entries, `profile.entries.education`, where it has them; else the first education line about a degree with "7.2/10", "CGPA 8.1", "GPA 3.4" or "78%"; school lines never) and rule `grades`; banner "Add your grade (CGPA, GPA or percentage) to your degree in Education".
- **Status:** **In the app** (2026-12-11), except "no active backlogs": the profile states no backlogs, so that line says nothing. Measured on the 28,242 postings: 78 state a grade (66 as a requirement, 12 preferred).
- **Measured:** 15 CGPA, percentage or backlog lines (3 in India); 65 US GPA lines.

#### R-4.5-16 Start date
- **For:** a full-time role that wants someone now, for a person still studying.
- **Decides:** Close call only: "immediate joiners", "start ASAP", "join within {n} days", "notice period of {n} days or less" on a non-internship role while the person is a student. Never set aside on dates.
- **Missing:** nothing.
- **Sees:** "Asks to start now; you graduate in 2027." (with the posting's words quoted)
- **Used in:** For you.
- **Code today:** `src/posting.mjs` `startNowOf` (`pf.sn`; a notice period or "join within" of more than 30 days does not count); `public/outcome.mjs` open fact `start`, a switch in Lookout's rules ("Asks to start now while you are studying: a close call").
- **Status:** **In the app** (2026-12-11). Measured: 38 postings (34 not internships).
- **Measured:** 36 postings (India 17, US 11).

#### R-4.5-17 Unpaid
- **For:** saying plainly when a role pays nothing.
- **Decides:** label "Unpaid" when the title or text says "unpaid internship / position / role", "Type: Unpaid", "(Unpaid)", "no stipend". Never on "unpaid leave" or an unpaid interview task. Never set aside by default (D12).
- **Missing:** no label.
- **Sees:** "Unpaid" on the card.
- **Used in:** cards; an optional switch "Hide unpaid roles" (D12).
- **Code today:** none.
- **Status:** **In the app** (2026-12-11: `unpaidOf`, the switch "Hide unpaid roles"; the role says "It says it is unpaid.").
- **Measured:** "unpaid" in 92 postings, most of them leave or interview wording; real ones include "Full Stack Web Developer (Unpaid)", "React Native Intern (Unpaid)".

#### R-4.5-18 Programmes for one group
- **For:** programmes the person cannot join.
- **Decides:** set aside: returnships ("returning after a career break of 2+ years") when the person has 0 years; campus roles naming one school ("(University of Dayton Spring 2027)", "only") when the person's school differs; "must be enrolled at a {country} university" when `schoolCountry` differs. Close call: veterans and military programmes ("A programme for veterans."). Caution only, never set aside: programmes for women or another group ("This programme is for women."). Silent: age limits, physical requirements, driving licences.
- **Missing:** no school: silent.
- **Sees:** as above.
- **Used in:** For you.
- **Code today:** `src/posting.mjs` `programmeOf` (`pf.pg`: a returnship named in the title or a sentence saying the role is one, never a line welcoming returners; a school-leaver programme, and whether it says graduates may not apply; a veterans' programme, never the equal-opportunity paragraph; a programme for women); `public/outcome.mjs` rule `programme`: a returnship is set aside for 0 years of paid work; a school-leaver programme that rules out graduates is set aside for someone who holds a degree and is not studying, a check when it does not say so (decided 2026-12-11); veterans a check; women a caution.
- **Status:** **In the app** (2026-12-11) for returnships, school leavers, veterans and women. **New** still: campus roles naming one school and "must be enrolled at a {country} university", because the profile holds no school country as a fact yet; the school itself is now a fact, the `school` of each structured education entry (`profile.entries.education`, `public/person.mjs`), and both rules, when built, read it from there. Measured on the 28,242 postings with these stricter readings: 0 of each.
- **Measured:** returnships 2, women-only 0, veterans programmes 16.

#### R-4.5-19 One experience rule everywhere
- **For:** the same person must not see different sets in For you and Jobs.
- **Decides:** R-4.5-10 to R-4.5-12 are the only experience rules, used by For you, the Jobs list, saved-view alerts and the agent's search. The Jobs list's own rule goes.
- **Missing:** as the rules above.
- **Sees:** the same reasons everywhere.
- **Used in:** For you, Jobs, alerts, agent `search_roles`.
- **Code today:** `public/filters.mjs` `overReach` (lines 221 to 227) hides roles asking more than your years plus 1, or Senior+ under 5 years, or Senior under 3, unless the Profile switch "hide roles above my experience" (`strictFit`) is off; For you and smart alerts turn it off (`server.mjs` 292, 1107). The agent search has its own `maxYears`.
- **Status:** **Gone** (2026-12-11: `overReach` and `strictFit` no longer decide anything; one experience rule in `public/outcome.mjs`).

#### R-4.5-20 Deal-breakers and the old three-way settings
- **For:** nothing now; their jobs moved into plain rules.
- **Decides:** remove `DEAL_RULES` (clearance, no-sponsorship, and the dead phd, masters, on-site), `dealRule`; `THREE_WAY` (Senior titles Hide / Let AI decide / Show; Internships Show / Hide / Let AI decide); `CHOOSERS` (both, rules, ai) and the "AI only" branch that skipped every limit except closed, doubt and eligibility (line 359); `yearsAbove`; `alwaysRemote`; `LEVELS` as a stored field. Person-typed deal-breakers stay only as words shown to the person (one suggestion is two checkboxes: "I cannot get a security clearance or citizenship", "I need visa sponsorship").
- **Missing:** not applicable.
- **Sees:** Settings loses Who decides, What to show me, Senior titles, Internships, Must-haves, Work modes (AI weighs), Places (AI weighs), Always include remote.
- **Used in:** nowhere after removal.
- **Code today:** `src/fit.mjs` lines 26 to 51; `public/index.html` 186 to 217.
- **Status:** **Gone** (2026-12-11; kept on purpose: the editable "years above" number, D24, and the "I want remote roles" switch).

#### R-4.5-21 One banner for a missing profile fact
- **For:** saying once what the person can add, instead of a line on every role.
- **Decides:** when a rule could not run because the profile lacks a fact (country, graduation year, years, degree, grade, citizenship), one line at the top of For you names the fact and how many roles it could not check.
- **Missing:** this is the missing case.
- **Sees:** "Add the country you live in: 20,073 roles abroad could not be checked." / "Add the country you live in and Lookout leaves out roles you cannot work in."
- **Used in:** For you header; Settings for alerts ("Tell Lookout where you live to get phone alerts.").
- **Code today:** a caution line per role for right to work.
- **Status:** **In the app** (2026-12-11: one banner per missing fact, `NEED_SAID`; the agent's tools now also say per role which rules could not run, `notChecked`).

#### R-4.5-22 Set-aside lists and counts
- **For:** the person can see what was left out and why.
- **Decides:** card: grey "Set aside", first reason in full, others as "Also: ...". For you header: "{n} fit, {m} close calls. {k} set aside: see why." "Set aside this week": one line per rule with the count of roles first seen in the last 7 days that the rule sets aside **with the settings as they are now**, each a link to its list; a role with two reasons counts on both, and the heading gives the distinct total ("1,912 roles set aside (a role can have more than one reason)"). Not-open roles on their own two lines. Followed companies may list set-aside roles, always labelled with the reason. Words: "Set aside by a rule", never "by one of your limits" (the person did not set most of them). The daily counts frozen at arrival time are computed the same way as the lists, or dropped.
- **Missing:** nothing set aside: "Nothing among the roles first seen in the last 7 days is set aside by your settings as they are now."
- **Sees:** as above; today's line labels ("Asked for more than {n} years above yours", "Hidden titles", "Needed the right to work in a country your profile does not name", "AI said skip") are rewritten per rule.
- **Used in:** Settings, For you, agent tools (which show the same words, "Lookout's rules set this role aside: {why}", as information: a role the person asks for themselves is always prepared, and the agent only skips it when choosing roles on its own).
- **Code today:** `/api/fit/foryou?rule=`, `/api/fit/counts`, `RULE_SAID` (`src/fit.mjs` lines 52 to 61), `CH_RULES` (`public/app.js` 1561 to 1573). **Interim:** the uncommitted `server.mjs` `asideNow` and `public/app.js` already count each rule with the current settings among roles first seen in the last 7 days, so the Settings numbers and the lists agree, and rules that set nothing aside are named on one line. The per-day counts (`fitCounts`) are still recorded at arrival.
- **Status:** **Changes**, mostly built (2026-12-11: `asideNow` counts with the current settings). Still to do: the per-day counts are still recorded as roles arrive.

### 4.6 How well it fits, and what For you shows

Settled by rulings A, B and E, and by a later decision to keep the 0 to 100 match number and "Strong match", itself reversed by D1 (R-4.6-06). Each role gets plain facts, one outcome, and (where the safeguards allow) the match number. The outcome, not the number, decides whether a role is in For you.

#### R-4.6-01 The skills sentence
- **For:** saying how many of the skills a posting names the person lists, and naming the rest.
- **Reads:** the posting's sure skills from the title, role lines and requirement lines (R-4.1-03), technical and general alike; the profile's skills, after aliases and canonical names.
- **Decides (ruling A, and a later decision):** n = every sure skill named there; h = those on the profile. Missing ones are all named, no cap. Nice-to-have skills are listed on their own line and are not in n (D2). Skills from company text, benefits, the employer's own name or a non-skill sense of a word are not skills. Internally three thresholds may be used, and wherever one acts the reason line says so: "many" (h at least 3 and at least a quarter of n, or h at least 2 and at least half of n), "none" (h = 0 with n at least 3), "few" (n under 3). One review suggested adding "(3 of 4 tools, 1 of 2 business skills)" in brackets; not ruled on.
- **Missing:** see R-4.6-02 and R-4.6-03.
- **Sees:** "You have 4 of the 6 skills it names. Not on your profile: Operations, Partnerships." and "Also nice to have: Kubernetes (you have it), Terraform."
- **Used in:** role card and detail, For you order, push text ("Skills: 4 of 6 the posting names are on your profile. Not on your profile: Operations, Partnerships."), agent tools (`skills: { have, notOnProfile, alsoAsks }`).
- **Code today:** `public/filters.mjs` `fit` / `fitNow` (lines 256 to 288): since commit 999b554 every named skill counts, read from the whole text; "x of n skills".
- **Status:** **In the app** (2026-12-11: `skillsOf`, "You have h of the n skills it names", nice-to-have skills counted and marked, D2; there is no number beside it, D1).
- **Measured:** counting general skills changes n on 12,842 roles (45%). 18,763 of 161,156 skill mentions are nice-to-have only.
- **Examples:** a reported case: a role naming Python, JavaScript, TypeScript, Java plus Operations and Partnerships showed "98, Strong match, 4 of 4"; today it reads 65; under the rule "You have 3 of the 6 skills it names. Not on your profile: TypeScript, Operations, Partnerships." (TypeScript not on the made-up early-career profile used in the test).

#### R-4.6-02 Names few skills
- **For:** a count of 2 is not evidence of fit or misfit.
- **Decides:** fewer than three sure skills named: the count is shown with "Names few skills", and no match number (D1c). Never a reason to set aside or for a Close call, and never the reason a role misses an alert.
- **Missing:** not applicable.
- **Sees:** "Names few skills: 1 of 2".
- **Used in:** as R-4.6-01.
- **Code today:** `public/app.js` `fitOf` (lines 309 to 314) shows "Names few skills" in the list, but the number behind it still decides For you and alerts: 2 of 2 reads 67 and passes the alert floor of 60; 1 of 1 reads 33 and falls below the 35 "near" line (`asked = max(3, named)`, filters.mjs line 283).
- **Status:** **In the app** (2026-12-11: `skillsOf` state "few"; it never stops a Fit or an alert).
- **Measured:** 10,660 roles (37.7%) name fewer than three skills.
- **Examples:** Forward Networks "Software Engineer Intern - Java - Apps Team" names only Java: 33 today, dropped from For you for a US new grad with Java.

#### R-4.6-03 Skills not known
- **For:** a posting Lookout never read has unknown skills, not zero.
- **Decides:** text never fetched or under 300 characters of its own text: no fraction and no match number. Never sets aside, never a Close call, never sent to an AI; inside its section it ranks after roles whose skills are known.
- **Missing:** this is the missing case.
- **Sees:** "Skills not known: the posting's text was not available."
- **Used in:** For you, push text ("Skills: not known from the posting."), agent tools.
- **Code today:** such roles score 0 and are "skip".
- **Status:** **In the app** (2026-12-11: `skillsOf` state "unknown"; the text is read later where it can be, R-4.1-02).
- **Measured:** 7,771 to 7,938 roles under 300 characters; 5,116 (18%) with no text and no skills. 9,021 roles (32%) can never score above 33 today; 737 of 1,350 software internships name no skills.
- **Examples:** Philips "Software Intern" (India), Rubrik "Software Engineer - Winter Intern", Quadeye "2027 Intern - Software Developer (Product)": hidden at match 0 today; Fits under the rule for an early-career profile (a student in India with no paid work).

#### R-4.6-04 None of the skills it names
- **For:** the one case where skills may set a role aside.
- **Decides (ruling H):** set aside only when the text was read, at least three sure **required** skills are named, the person has none of them, and the role is not an internship, entry or junior title. Entry roles with 0 in common stay, ranked last.
- **Missing:** text not read: never fires.
- **Sees:** "Names 5 skills it requires and you list none of them."
- **Used in:** For you, alerts.
- **Code today:** the 0 to 100 number drops everything under 35.
- **Status:** **In the app** (2026-12-11: the rule `skills`, with its switch and number).
- **Measured:** 13 entry roles with 0 skills in common stay, ranked last. For a made-up early-career profile (a student in India with no paid work), 33 of its 968 kept entry or intern roles name 3 or more technical skills the profile lacks (for example an AI/ML internship and a VAPT internship); they stay.

#### R-4.6-05 Shown in your own work
- **For:** saying which of the person's skills their own code or site shows.
- **Reads:** the scan of the person's links ("Scan my links").
- **Decides:** it only adds: a tie-break inside a section. It never lowers anything.
- **Missing:** not scanned: no line.
- **Sees:** "4 of them shown in your own work."
- **Used in:** For you order.
- **Code today:** `public/filters.mjs` lines 272 to 274: strength weights a listed skill 1 (strength 0.75 or more), 0.9 (0.45 or more, or not scanned) or 0.75 (below), so scanning can lower every number; "n of them backed by your own work".
- **Status:** **In the app** (2026-12-11: shown, and used only as a tie-break).

#### R-4.6-06 The 0 to 100 match number and "Strong match"

> **Why the design review recommended removing the number.** The review agreed on this unanimously; an earlier decision kept the number for a time, and D1 then removed it. The evidence:
> - **Few skills make big numbers.** Today a posting naming 2 skills is read as if it named 3, so 2 of 2 reads 67, above the alert floor of 60, while the list calls the same role "Names few skills". 10,660 roles (37.7%) name fewer than three skills.
> - **Unread postings make zero.** 27.5% of roles (7,771; 7,938 in a later count) have under 300 characters of text, so their skills were never read and they score 0. 9,021 roles (32%) can never score above 33; 43% of internships name no skills. Philips "Software Intern" in India sat at 0 and was hidden.
> - **Long lists make small numbers.** A graduate scores 19 on a posting naming 19 skills; 1,868 roles were "skip" while naming 3 or more of the person's skills; 3 of 4 (75) beats 9 of 20 (about 41).
> - **It reads like a chance.** A number out of 100 with a "%" beside it, and a sort called "Best chance", read as odds of being hired, which has been ruled out.
> - **It could not see the rest.** It counted skill words only, so it could not see place, level, kind of work or clearance: "Junior Solutions Architect" in Australia read 100 for an Indian student; Jane Street "Options Execution Trader" read 75.
> - **"Strong" can hide a gap.** At 75, "Strong match" can include a missing skill (3 of 4).
>
> The rules below keep the number but answer each point: no number where the text was not read or fewer than three skills are named, the number is built from all the criteria (not skills alone) if D1a is approved, it is shown beside the "h of n" sentence, and it never decides For you on its own.

- **For:** one figure for how many of a role's criteria the person meets (the framing of D1a), and the words "Strong match" when they meet a clear majority.
- **Reads:** the criteria in D1a: each sure skill named in the title, role and requirement lines, and (if approved) the other facts the rules check (place, level and years, degree, graduation year, right to work, kind of work).
- **Decides:** the number is the share of known criteria met, 0 to 100. A criterion not stated in the posting is left out. "Strong match" when a clear majority is met (D1b) and no rule sets the role aside. Never shown (D1c): for "Skills not known" roles; for roles naming fewer than three skills (they say "Names few skills"); with a "%" sign; with the word "chance". A set-aside role may show its number in Jobs but is never called a strong match. Changes from today: the "treat as three" rule (`asked`) and the long-list discount stop distorting the figure; the skills that go into it are only those read as sure from title, role and requirement lines (R-4.1-03); the scan of the person's links only adds (R-4.6-05); `NEAR_BAND` and the 35 "near" line no longer decide For you (the outcome does, 4.7). Kept uses (earlier decision): the alert threshold (60 today) and the Apply for me limit (80 today), applied only to roles that are a Fit or a Close call (D1d). "Good match" and "Partial match": D1e.
- **Missing:** see the "never shown" list.
- **Sees:** "Strong match · 82" beside "You have 5 of the 6 skills it names. Not on your profile: Terraform."; or "Names few skills: 1 of 2"; or "Skills not known".
- **Used in:** rows, ring, matchcard, briefing, alerts, Apply for me, Jobs "Best match" order (as a key after the outcome), agent `summary.match`.
- **Code today:** `public/filters.mjs` `fit` (256 to 288: `asked = max(3, ...)`, missing-skill cap `100 - min(15, 3 x missing)`, strength weights); `public/app.js` `fitOf` (309 to 314: 75 Strong, 50 Good, 25 Partial, else "Few skills in common"), ring tooltip with "%" (325); `src/fit.mjs` `MATCH_FLOOR` (apply 60, consider 35), `NEAR_BAND` 25, `matchFloor` 60, `matchVerdict` (460 to 470).
- **Status:** **Gone** (2026-12-11, D1: no 0 to 100 number, no "Strong match", no "Best chance" anywhere; `MATCH_FLOOR`, `matchVerdict`, `chance` and `score` are removed).
- **Measured:** as in the box. Distribution today for a 28-skill profile: 0 to 9: 12,847 roles; 10 to 19: 2,800; 20 to 29: 3,400; 30 to 39: 3,718; 40 to 49: 1,811; 50 to 59: 1,199; 60 to 69: 828; 70 to 79: 179; 80 to 89: 89; 90 to 99: 4; 100: 72.
- **Examples:** the reported case, "98, Strong match, 4 of 4" for a role naming Python, JavaScript, TypeScript, Java plus Operations and Partnerships: 65 today; under D1a it would also count the role's place and level against the profile. Wellspring "Junior Solutions Architect" (Australia), 100 today for an India student: Set aside by place, so never a strong match.

#### R-4.6-07 Kinds order roles; only the person hides a kind
- **For:** the person's kinds first, without hiding the neighbours a beginner should see.
- **Reads:** the role's kind and computing answer (4.2), the person's kinds (R-4.4-07).
- **Decides (ruling E):** a role of one of the person's kinds ranks before other computing kinds. A computing role is never hidden by kind. A kind hides roles only when the person removed that kind ("Not for me: QA / Testing") or switched on "Only my kinds". Unsure-computing roles are not judged by kind. When the computing scope is off, roles in a field the person shows no sign of (Business, Core Engineering) may be set aside from For you (kept only when the scope is off).
- **Missing:** no kinds on the profile: no ordering by kind.
- **Sees:** "A QA / Testing role; you removed this kind." The old note "This is an Operations role. Your profile shows software and IT work." (`kindNote`) is replaced by the kind and its reason line.
- **Used in:** For you, Jobs "Best match", alerts (kind is not a push condition except "Only my kinds").
- **Code today:** `roleKinds` feeds only `kindNote` (`public/app.js` 802 to 815), shown only when the fit profile names kinds, which a rules-built profile never does.
- **Status:** **In the app** (2026-12-11: kinds order, "Not for me" and "Only my kinds" set aside only when the person says so).
- **Measured:** a first proposed rule (other computing with some skills is No) would have dropped 99 of 530 early computing roles in India or remote. 29 of 236 good roles for an India intern (12%) are outside that proposal's inferred kinds (23 Frontend). Its revised version would still have removed 410; ruling E overrides it.
- **Examples:** SambaNova "Cloud Platform Engineer Intern (India)": dropped by the first proposed rule; kept.

#### R-4.6-08 Fit
- **For:** the positive outcome.
- **Decides:** no rule sets the role aside (4.2, 4.5, R-4.6-04) and no fact is open (4.7). Place known and allowed, level fits (R-4.5-10 / 11), computing yes. Skills not known or few do not stop a Fit. With no skills on the profile, roles whose level fits are Fits with "Add your skills to see how they line up", and nothing goes to an AI.
- **Missing:** no profile skills: as above.
- **Sees:** "Fits".
- **Used in:** For you section 1 and 3, alerts, Apply for me (with "many of your skills"), agent `for_you`.
- **Code today:** `matchVerdict` "apply" at 60 or more, from skills alone.
- **Status:** **In the app** (2026-12-11: `outcomeOf`).
- **Measured (a made-up early-career profile, a student in India with no paid work, 28,242 postings):** 771 fits, 581 Close calls (2.06%). Good roles kept as Fit or shown once few and unknown skills pass, for the four made-up test people (section 6): India intern 233 of 236, US new grad 1,225 of 1,376, UK analyst 122 of 125, Germany security 279 of 279 (with the first proposed kind rule: 98, 43, 21, 135).

#### R-4.6-09 What For you holds
- **For:** a short list of roles worth opening, every one with a reason.
- **Decides:** Fits and Close calls; then roles "Not settled" (two or more open facts, ruling B). Not open and Set aside roles are not in it (they stay in Jobs). Close calls older than 14 days are not shown in For you (they stay in Jobs). "What to show me" goes (fewer choices; Jobs shows everything). For you is computed once per profile and role and cached, not re-judged across all 28,000 roles on each request.
- **Missing:** a profile with level and country but no skills still gets a list.
- **Sees:** "Not settled: level, place" on those rows.
- **Used in:** For you; agent `for_you`.
- **Code today:** `server.mjs` `forYouList` (lines 1105 to 1123) judges every role on each request and keeps by `forYouKeeps` (`src/fit.mjs` 472) with `show` fit / near / all / follow; newest first.
- **Status:** **In the app** (2026-12-11: `forYouList`, `sectionOf`).
- **Measured:** for an early-career profile (a student in India with no paid work), For you held 8,724 roles in a running copy of the app (a reproduction on roles.json gave 4,883: 2,126 Senior or Senior+, 3,832 outside India and not remote). Proposed: 943 postings in the last 14 days (771 fits, 172 Close calls), folding to 896 roles at 592 companies.

#### R-4.6-10 The order of For you
- **For:** the first row is never worse than the thirtieth.
- **Decides:** sections in order: (1) Fits posted in the last 14 days; (2) Close calls posted in the last 14 days; (3) Fits older than 14 days or undated; (4) Not settled. Inside a section, in order: the person's kinds before other computing kinds; place known before place not stated; skills known before "Skills not known"; higher match number (roles without a number after those with one); freshness bucket (3 days before 4 to 14); more of the person's skills (up to 8); more shown in their own work; direct employer before agency; newest. Rows already applied to go to the bottom. The learned nudge may break ties only (R-4.6-12). Each company is one entry led by its best role (R-4.3-06).
- **Missing:** undated roles go to section 3.
- **Sees:** the order itself.
- **Used in:** For you, Jobs "Best match", agent `for_you` and `search_roles` default order.
- **Code today:** newest first by `effectiveTime` (`server.mjs` 1121).
- **Status:** **In the app** (2026-12-11: `orderKey`).
- **Measured:** today none of the first 50 for an early-career profile (a student in India with no paid work) is in India and at least 26 are senior, staff, manager or VP; Anduril alone has 8. Proposed: the first 33 entries are India intern and entry roles.

#### R-4.6-11 For you words
- **For:** honest labels.
- **Decides:** tags "Fits", "Close call", "Not settled", and in Jobs each rule's own set-aside sentence; the match number and "Strong match" under the safeguards of R-4.6-06. Removed: "Not judged yet", "Set aside by a rule" badge wording as a tag on For you, "AI says apply / consider / skip", "Your agent says ...", "A stretch", "Low match", "Suggested", "Suggested, near", "Roles picked for you from N on file", "Open a role to see why it was picked for you", "No AI is connected, so these are Suggestions only", "Connect AI and it also suggests roles near what you asked for", "Picked by Suggestions and AI: ... says apply (S of 100...)".
- **Missing:** not applicable.
- **Sees:** header "N roles fit your profile, M close calls, from T on file. Every role is in Jobs." with a link "Why roles were left out". A line on outcome views: "This says how the posting lines up with your profile. It says nothing about whether you will be hired." One line for close calls: "Close calls are roles Lookout's rules cannot settle." plus, only when AI is connected, "AI reads up to 30 a day for the open fact."
- **Used in:** For you, role detail.
- **Code today:** `public/app.js` `fyTag`, `fyLine`, `fyEmpty`, `whyForYou` (lines 1643 to 1727).
- **Status:** **In the app** (2026-12-11; the old words are gone).

#### R-4.6-12 Jobs sorts and the learned nudge
- **For:** sorting without a company score or a hiring-odds number.
- **Decides:** "Best match" orders by the outcome first, then the match number, then the For you key (R-4.6-10). "Best chance" (match, freshness, middleman, contact, funding, sources, years gap and the learned nudge mixed into one 0 to 100 number) is removed: its name implies hiring odds and it mixes in a company score. `score()` (freshness, funded +15, Intern / Entry +8, contact +6, sources, percent, years gap) is removed: it is unused by the app's sort and encodes "funded companies are better". The learned nudge ("Best match learns from you": logistic model on about 40 features, needs 5 positives and 15 actions) is kept only as a tie-break inside one section, never across sections (D18); its `fit` feature becomes h divided by the larger of n and 3, and funding is no longer a feature for order. Funding, contact and sources stay as pills, never used for order in For you.
- **Missing:** not applicable.
- **Sees:** sort menu "Newest first", "Best match"; "Best chance" leaves the menu and the palette.
- **Used in:** Jobs, command palette.
- **Code today:** `public/app.js` `filtered()` sorts (lines 189 to 203), sort menu (417 to 418); `public/filters.mjs` `score` (230 to 245), `chance` (300 to 308); `public/rank.mjs`.
- **Status:** **In the app** (2026-12-11: Newest and Best match; the learned nudge a tie-break only). `chance` and `score`: **Gone**.

#### R-4.6-13 Other places the old number was used
- **For:** nothing left behind that reads the old number.
- **Decides:** briefing "Strong matches this week" (last 7 days, top 1,500 by freshness, n at least 4, number at least 50, strong at 75) counts only Fits and uses the Strong line of D1b, so the sidebar, list and alert agree; "Best matches for you this week" are its first 4. The "More at company" ring (shown at 40 or more) follows R-4.6-06's safeguards. Grow's "within reach" (`REACH_FROM` 35, `MAX_REACH` 400, `MIN_PIPELINE` 8, `NOT_SHOWN` 0.15) uses Fit or Close call roles instead of percent 35 or more, and its prompt text describing the percent formula is rewritten. The warning line `overReachNote` (years gap, clearance, no sponsorship) is replaced by the rules' own reason and check lines.
- **Missing:** not applicable.
- **Sees:** "Fits this week".
- **Used in:** briefing, company pages, Grow.
- **Code today:** `public/app.js` 469 to 515, 653, 816 to 821; `public/grow.mjs`.
- **Status:** **In the app** (2026-12-11: "Fits this week" in the briefing; Grow counts fits and close calls).

#### R-4.6-14 Apply for me
- **For:** the agent prepares applications only for clear cases.
- **Decides:** needs outcome Fit and the match number at or above the limit (`applyMinScore`, 80 today; kept by an earlier decision, D1d). The need for an AI "apply" verdict goes.
- **Missing:** skills not known or fewer than three named: no number, so not eligible.
- **Sees:** "Only roles that fit your profile with a match of 80 or more."
- **Used in:** Apply for me, agent `get_apply_rules` (`outcomeNeeded: 'fit'`, `minMatch`).
- **Code today:** `src/agent.mjs` `applyRules` (lines 101 to 124: verdict 'apply' and match 80 or more); `public/app.js` 2272.
- **Status:** **In the app** (2026-12-11: `applyRules` sends only for a Fit, with the daily cap and the first 10 to the person; no number).

#### R-4.6-15 Saved views and filters
- **For:** the person's own rules for Jobs and bells.
- **Decides:** saved views keep their filters. Facts that may be "not stated" (level, work mode, years, place) get "include not stated" switches, on by default, like experience has today (`expUnknown`). The "hide roles above my experience" switch goes (R-4.5-19). Field values migrate if "Software & IT" is renamed (D5).
- **Missing:** "not stated" roles are included unless the person turns it off.
- **Sees:** the switches.
- **Used in:** Jobs, saved-view bells, agent `search_roles`.
- **Code today:** `public/filters.mjs` `matches`, `evaluate` (lines 116 to 215); default views in `src/store.mjs` lines 18 to 22. Place (2026-12-11): `placeUnknown`, "Include roles that don't say where they are" under Location, on by default; a view saved before the switch existed that names countries keeps showing only roles that name them, so its bell rings for the same roles.
- **The view for your country (2026-12-26):** a new profile starts with "Software internships", which names no country. Once the profile says where the person lives it becomes "<country> · software internships", with that country and remote roles open to anyone, and it changes with the country (`homeView`, `followCountry` in `src/store.mjs`) until the person changes its name or filters; its bell is theirs throughout. A view already saved in someone's copy is never changed. The command list offers the same country, and none while none is set.
- **Status:** **In the app** (2026-12-11: level, work mode, years, place and stage have their "not stated" switches; old filter values are renamed; 2026-12-26: the view for your country).

#### R-4.6-16 What the agent tools return
- **For:** a connected agent sees the same facts and outcomes, and nothing that looks like a verdict.
- **Decides:** `for_you` returns `{ total, fits, closeCalls, roles: [{ id, title, company, place, workMode, type, level, experience, postedAt, outcome: 'fit' | 'close call', facts: { skills: { have, notOnProfile, alsoAsks }, kind, levelFit, placeFit, levelReadBy: 'rules' | 'AI quote' }, match, why, applyUrl }] }` (`match` left out under the safeguards of R-4.6-06) with the note "Close calls: one fact is open. Read the role (get_role) before recommending one. The match says how many criteria are met, not the odds of being hired." No `verdict`, `score` or `judged`. `search_roles` returns the same rows plus `outcome: 'no'` with its reason, ordered by the For you key. `get_role` keeps `setAsideByRules`. `roles_to_judge` and `submit_verdicts` become the close-call tools (R-4.7-06). `save_evaluation` loses its verdict word (D17). `get_profile.howRolesAreChosen` shows the facts read (kinds, level, places) and the budget, and the alert match threshold, not `whoDecides`, `whatToShow`, `alertFor`.
- **Missing:** as above.
- **Sees:** the agent's own messages.
- **Used in:** `src/agent.mjs`, `mcp/tools.mjs` 34 to 39, `mcp/playbooks/find.md` 21 to 28, `weekly-review.md` 19, `mcp/README.md` 79 to 80, `FEATURES.md` 59.
- **Code today:** `summary` (lines 69 to 75), `verdictOut`, `judgedBy`, `for_you` (128 to 140, notes "N have not been judged... are not recommendations"), `search_roles` (141 to 160, newest first).
- **Status:** **In the app** (2026-12-11: outcome, why and the skills sentence, no verdict or number, in For you's order; since a test on a made-up early-career profile (a student in India with no paid work) showed a Fit with no reasons, every role also carries a reason for a fit, how its years were read (`experienceRead`) and which rules could not run for a missing profile fact (`notChecked`)).

#### R-4.6-17 Followed companies
- **For:** the person sees companies they follow.
- **Decides:** a pill on rows; a small last section "From companies you follow" holding their computing roles at the person's level that are not Fits (D16). Set-aside roles there always carry their reason; not-open roles never appear.
- **Missing:** none followed: no section.
- **Sees:** "From companies you follow".
- **Used in:** For you.
- **Code today:** `show: 'follow'` keeps a followed company's set-aside roles (`forYouKeeps`).
- **Status:** **In the app** (2026-12-11: "From companies you follow", fits only or all roles).

### 4.7 Close calls, and keeping the rules sharp

Settled by ruling B for close calls (an earlier word was "nearby"; the app's word is **Close call**). The per-role AI step this chapter used to describe was replaced on 2026-12-11. Decided: AI does not filter roles directly; it is used to refine the rules where they are unclear, and Lookout adjusts them automatically. No AI reads a close call or decides any role. Instead the person's own agent reviews a batch of roles now and then, and Lookout adjusts the word lists its rules read, within guard rails it enforces itself. The code is in `src/tuning.mjs` (the batch, the tally, the checks, the scheduler), `src/runagent.mjs` (the run), `src/agentsettings.mjs` (the change record and its Undo), `public/skills.mjs` and `src/kind.mjs` (the lists read with this computer's own additions), and the playbook `mcp/playbooks/tune.md`.

#### R-4.7-01 What a close call is
- **For:** the small set of roles the rules cannot settle alone.
- **Decides:** a role no rule sets aside that would be a Fit but for **exactly one** open fact. Two or more open facts: "Not settled: <facts>", below close calls. A fact that is not stated or not read never makes a Close call by itself; "level not stated" is therefore not an open fact (decided 2026-12-11). Two kinds of open fact (R-4.7-02 and R-4.7-03). The rules' answer stands: no AI reads it.
- **Missing:** not applicable.
- **Sees:** amber "Close call" and one line naming the open fact.
- **Used in:** For you section 2, agent tools, the tuning batch (R-4.7-05).
- **Code today:** `public/outcome.mjs` `outcomeOf` (`open`, `notSettled`).
- **Status:** **In the app** (2026-12-11; the tuning rewrite changed only what an AI does with it).
- **Measured (a made-up early-career profile, a student in India with no paid work):** 581 close calls (2.06%), 255 with more than one open fact.

#### R-4.7-02 Unsure facts
- **For:** facts the posting itself could answer but the rules could not read.
- **Decides:** two causes: **computing unsure** (R-4.2-11); **remote with countries not stated** (R-4.5-04). **Level not stated is not one of them** (decided 2026-12-11): a role whose level nothing states is a Fit when nothing else is open, with the caution "Level not stated." (R-4.5-11). These roles go first into a tuning batch, so the word lists that left them unsure are the ones reviewed most.
- **Missing:** text under 300 characters: stays a Close call, and is never put in a batch.
- **Sees:** "Not sure this is computing work: the title does not say, and the posting does not settle it." / "Remote; the posting does not say from which countries."
- **Used in:** For you, the tuning batch.
- **Status:** **In the app** (2026-12-11: computing unsure and remote with no countries are the open unsure facts; the tuning batch reads them first).

#### R-4.7-03 One step over a line
- **For:** stated facts where the person is just outside.
- **Decides:** causes: an experience gap within the person's own years above yours; years stated as preferred above the limit; sponsorship or relocation offered abroad; internship timing; a degree with an alternative; a title mixing senior and junior words; a senior or top-tier title in its close-call band; US Public Trust or ITAR without a requirement word; "may sponsor"; a required language stated as a plus; a posting in another language; grades on another scale; start date; New Grad one year off. The person decides; no AI is asked.
- **Missing:** not applicable.
- **Sees:** a check line that quotes the posting and names the profile fact: "Asks for more experience than you have: 2+ years. You have 0 years."
- **Used in:** For you, agent tools.
- **Status:** **In the app** (2026-12-11: every check line here is in `outcomeOf`).

#### R-4.7-04 When a review runs
- **For:** reviewing often enough that the lists keep up with new postings, and no more.
- **Decides:** one four-step control, **Off**, **Saver**, **Daily**, **Automatic** (the default). Automatic: a review when about 100 roles worth reviewing have built up (roles first seen since the last review, not reviewed in the last 30 days, plus the roles the person acted on), at least once a day when any have built up, at most four a day and at least two hours apart. Saver: only when a full batch of 100 has built up, never more than once a day. Daily: once a day with whatever has built up. Off: nothing runs. The scheduler looks every 10 minutes. Lookout starts the person's agent only with "Let Lookout start your agent" on (person-only, R-4.9-07); with it off, no agent connected, the program not found, the day's run limit reached or another run going, nothing starts and the card says why. Each run obeys the existing limits (runs a day, minutes, budget), one at a time, on Sonnet, with only the two tuning tools and no web or built-in tools (`--tools ""`). The person's agent can also be asked by hand: "tune my Lookout rules" (playbook `tune`).
- **Missing:** no agent: the card says "Waiting for your agent" and the reason.
- **Sees:** Settings, Keeping the rules sharp: the four steps, one line under them saying what the chosen step does, and a state line ("Next review when 37 more roles build up, or a day after the last one at the latest.", "A review is running now.", "Waiting for your agent: Let Lookout start your agent is off (Settings, AI). Nothing runs until you switch it on.").
- **Used in:** Settings; the Runs list, where a review shows as "Tuning review of 100 roles" with its tokens and any cost the program reports.
- **Code:** `src/tuning.mjs` `STEPS`, `plan`, `tick`, `startRun`, `runPrompt`; `src/runagent.mjs` `PURPOSES`, `claudeArgs`; `server.mjs` the scheduler and `/api/tuning`.
- **Status:** **In the app.**

#### R-4.7-05 The batch
- **For:** a review that looks where the rules are most likely wrong, and at what the person showed by their own actions.
- **Decides:** about 100 roles, a deliberate mix, newest first within each part: every role the person acted on since the last review (saved, applied, hid, marked "Not computing work"; for a company they blocked or a kind they removed, its two newest roles); then about 40% roles with an open or unsure fact (close calls, not settled, unsure whether computing, unsure skill words); about 35% roles each of Lookout's set-aside rules set aside, one from each rule in turn; the rest fits. A part that runs short gives its room to the others. One role per company and title (the same posting in another place reads the same way). Only open roles with at least 300 characters of their own posting text. Each role carries its facts as the rules read them, its outcome and reasons, the skills read, why it was picked, and its own text: the company's part and the pay lines left out, requirement lines first, at most 1,500 characters, saying how much was cut. The profile carries the facts the rules read (country, may work in, citizenship, languages, years, graduation year, degree, skills, kinds, limits, keywords and own rules, Lookout's rules switched off); never the person's name, email, phone or links. The brief comes in parts of at most 20 roles and 36,000 characters: Claude Code moves a longer answer (over 50,000) into a file a review cannot open. A role the review gives no verdict on was not reviewed: it comes back in the next batch, once.
- **Missing:** nothing built up: the brief says there is nothing to review now, and no run starts.
- **Measured (2026-12-11, the 28,242 stored postings, a made-up early-career profile, a student in India with no paid work and 12 software skills):** 100 roles in 5 parts, 229,333 characters in all (8,261 of them the instructions, answer format and profile), about 57,000 tokens at 4 characters a token (65,500 at 3.5); posting text 313 to 1,551 characters a role (1,472 on average), 85 of 100 cut to the cap. The mix: 40 with an open or unsure fact (15 unsure whether computing, 22 an unsure skill word, 3 close calls), 35 set aside spread over 8 rules (4 or 5 each), 25 fits. Since 2026-12-23, cut by size as well: 100 roles in 7 parts of 11 to 16 roles, the longest 35,734 characters, and one review by Claude Code on Sonnet gave all 100 a verdict in 111 seconds for $0.60.
- **Code:** `src/tuning.mjs` `pickBatch`, `shownText`, `brief`, `roleOut`, `profileOut`; the tool `get_tuning_brief`.
- **Status:** **In the app.**

#### R-4.7-06 What the agent is asked, and the quote check
- **For:** answers Lookout can check, about word lists only.
- **Decides:** per role: is the rules' outcome right for this person; if not, which fact was misread (computing, kind, place, remote, years, level, degree, language, right to work, citizenship, graduation year, internship, skills, unpaid, other), the word that caused it, and the exact words of the posting that show it. Across the batch: changes to the word lists, each with every role that shows it and a quote from each (a title word that means computing work, another profession or a physical trade, to add or take away; another spelling of a skill Lookout knows; a new skill and its group; words next to an ambiguous skill word that show it is or is not the skill), keywords and rules of the person's own only where the person's own actions show them, and misreadings no word list can fix ("For the developer"). The answer is checked strictly against its format and refused whole, naming the field, if it does not fit. Every quote must be in that role's title or posting text, case, spacing, curly quotes and dashes aside; a claim whose quote is not found is left out and counted. For a word-list change the quote, or the role's title, must also hold the word itself, so a quote that has nothing to do with the word supports nothing. A keyword or rule of the person's own counts only roles the person acted on as support. A change Lookout cannot make from data (a word built into Lookout, a rule action that touches Apply for me, a setting) is refused and said so. The agent does the whole review in one run and asks nothing.
- **Missing:** no quote, or a quote not found: left out and counted.
- **Sees:** the trust numbers (R-4.7-09): "Claims left out for their quote".
- **Code:** `src/tuning.mjs` `TUNING_SYSTEM`, `TUNING_ANSWER`, `strictCheck`, `quoteFound`, `checkChange`, `save`; the tool `save_tuning_review`.
- **Status:** **In the app.**

#### R-4.7-07 What may change, and when
- **For:** no single review, and no text a stranger wrote, can change how roles are read.
- **Decides:** only data: this computer's own word lists on top of the shipped and downloaded vocabulary (`data/vocab-overlay.json`; its words win over the shipped lists), and the open profile's keywords and own rules. Never a rule's logic, a switch or a number of Lookout's own, and never one of the five person-only settings (R-4.9-07). Each proposed change is counted across reviews, by distinct role. It is applied only when at least **5 distinct roles from at least 2 reviews** support it, the roles that support it outnumber by 5 the roles reviewed as right that it would change, and none of the person's own actions goes against it. A change with no new support for **14 days** expires. Before it is applied it is tried on every stored role with the Try it machinery: if it would change the outcome of **more than 2%** of stored roles beyond the ones that support it, set aside a role the person saved or applied to, show a role the person hid or marked not computing work, or read as computing work a role the person marked not computing work (or the other way for a saved role), it is held as a suggestion. When it is applied the stored roles are labelled again with it (their skills read again for a skill change).
- **Missing:** not applicable.
- **Sees:** Settings, Keeping the rules sharp, "Counting N proposed changes"; "Suggestions", each with what it would change, why it was held, its supporting roles and quotes one click away, and Apply and Dismiss.
- **Code:** `src/tuning.mjs` `N`, `addSupport`, `ready`, `expired`, `effect`, `dryRun`, `evaluate`, `apply`, `mergeVocab`, `withChange`; `public/skills.mjs` `setSkillOverlay`; `src/kind.mjs` `setVocab`; `server.mjs` `loadVocab`, `applyOverlay`.
- **Status:** **In the app.**

#### R-4.7-08 The record and Undo
- **For:** the person sees and can take back everything a review changed.
- **Decides:** every applied change goes in What your agent changed (R-4.9-08), marked "From a tuning review" (or "applied by you" for a suggestion the person applied), with its supporting roles and quotes one click away, each opening the role. Undo takes it back and blocks the same change from being applied again until the person presses "Allow again" on it in Suggestions. A link on the card shows only the changes tuning reviews made.
- **Sees:** "Title word “salesforce developer” marks computing work (Software Engineering). From a tuning review, 11 Dec 15:35. Supported by 5 roles: show them." with Undo.
- **Code:** `src/agentsettings.mjs` `record`, `undo`, `list` (`from: 'tuning'`); `src/tuning.mjs` `slotFor`, `onUndo`, `act`.
- **Status:** **In the app.**

#### R-4.7-09 The trust numbers
- **For:** the person can judge whether the reviews earn their keep.
- **Decides:** counted since the start, never reset: reviews run, changes proposed, claims left out for their quote (not found in the posting, or not holding the word), kept as suggestions, applied, undone by the person. "For the developer" lists the misreadings no word list can fix, each with its roles and quotes, with Copy and Dismiss.
- **Sees:** Settings, Keeping the rules sharp, "So far".
- **Code:** `src/tuning.mjs` `overview`; `public/app.js` `renderTuning`.
- **Status:** **In the app.**

#### R-4.7-10 What went from the AI judging of roles
- **For:** decided 2026-12-11: no AI judges or filters roles.
- **Decides:** removed (c195088): the AI verdicts and their order, "Who decides", "Let AI decide", the AI fit-profile builder, the AI queue and its budget, the agent's judging tools. AI stays for a company's reputation, preparing an application, and the tuning review of this chapter. Agent runs started by Lookout always use Sonnet (decided).
- **Status:** **Gone.**

### 4.8 Alerts

Settled by ruling F and later decisions (loudness per kind and per view, on ntfy's five steps; the match number stays the alert threshold; a slider for loudness). Pacing, not fewer controls, stops the constant pinging.

#### R-4.8-01 Which roles may push
- **For:** only roles worth opening now.
- **Reads:** the outcome (4.5 to 4.7), the match number, the person's saved views.
- **Decides:** two sources per profile. (1) Lookout's own: a role that is a **Fit by the rules** with its match number at or above the alert threshold (60 today, `matchFloor`; for a Fit with no number see D1d). (2) A saved view whose bell is on: a role matching the view's own filters, still subject to every set-aside rule. Never: a Close call (except R-4.8-06), "Not settled", a role unsure about computing (`cs` must be true), a role set aside or not open, a role the person hid, saved or applied to, a role with an unstated place for Lookout's own source. Both sources merge per role: one push per role per channel, with all reasons.
- **Missing:** a fact the rules need is missing: no push; the role shows in For you.
- **Sees:** the push (R-4.8-09).
- **Used in:** phone, desktop notice, Recent alerts.
- **Code today:** `src/fit.mjs` `decideAlerts` (684 to 704), `alertsOn` (482): with smart alerts on (the default) the role needs `verdict === 'apply'` (an AI, or the match at 60 or more) and **saved-view bells are ignored**; with it off, every matching bell pushes.
- **Status:** **In the app** (2026-12-11: `decideAlerts` and `alertable`; bells always work; the set-aside and computing checks always apply. The switch is still stored under its old setting name, but `alertFor` and the AI verdict are gone).
- **Examples (review tests):** "Software Engineer Intern, Bengaluru, Hybrid" for a 2027 student in India: pushes. Same role for "Summer 2028" graduates: no push. "Build Engineer (Starship)": no push. A US on-site internship needing US work authorisation, match 88, for a person in India: no push (set aside by place and right to work).

#### R-4.8-02 Fresh
- **For:** a push is about being early.
- **Decides:** minute-exact posting: at most 24 hours old (60 minutes while a board is read for the first time); day-exact: first seen under 5 minutes ago, not during a first read, posted within 2 days or undated; LinkedIn-only: minute-exact and at most 125 minutes old (`LINKEDIN_ALERT_MAX_MIN`); for 30 minutes after a data repair, nothing older than 2 hours. Midnight placeholders count as day-exact (R-4.1-18). New: the 24 hours count from posting, so a unit held overnight is checked again at release.
- **Missing:** unknown time: not fresh, no push.
- **Sees:** "Posted 12 min ago" only for real minute times; "Posted today" otherwise.
- **Used in:** all pushes.
- **Code today:** `server.mjs` `alertEligible` (424 to 431).
- **Status:** **In the app** (2026-12-11, both changes made: honest date precision, and freshness checked again when a held alert is released).

#### R-4.8-03 One alert per role unit, with its places
- **For:** one role posted in 31 towns is one push.
- **Decides:** unit = company key, title key, cohort (R-4.3-02 to 04). Roles of one unit arriving together become one push listing the places that pass the person's place rule (at most 3 names, then "and N more places").
- **Missing:** not applicable.
- **Sees:** "Where: Bengaluru, Pune, and 1 more place".
- **Used in:** pushes, Recent alerts.
- **Code today:** one push per role; every place its own alert.
- **Status:** **In the app** (2026-12-11: `unitKey`, `placesLine`).
- **Measured:** on a rough proxy for an early-career profile (a student in India with no paid work), 251 fresh postings fold to 245 units (2%): pacing matters more; folding matters for broad profiles (Elastic's 12 countries, Bluelightconsulting's 100 towns).

#### R-4.8-04 Reposts, agency copies and taken-down roles
- **For:** never the same news twice, and never a dead link.
- **Decides:** a unit whose key and place were pushed to this channel in the last 30 days is not pushed again ("Posted again" in the app); a repost of a never-alerted role may push; a reopened role is never new. Agency copies never push; employer unknown counts in the roundup as "and N from recruiting sites". A role taken down while held is dropped.
- **Missing:** not applicable.
- **Sees:** "Posted again" in the app.
- **Used in:** pushes, roundup.
- **Code today:** reposts pass `alertEligible` like new roles; the alert log stores only title and company text.
- **Status:** **Changes**, mostly built (2026-12-11: a role alerted in the last 30 days does not alert again; agency copies never push). Still to do: "and N from recruiting sites" in a roundup.

#### R-4.8-05 No country, no place-based alert
- **For:** never alerting on a place the profile cannot check.
- **Decides:** while the profile has no country, Lookout's own source sends nothing; a saved view with its own places still works.
- **Missing:** this is the case.
- **Sees:** Settings: "Tell Lookout where you live to get phone alerts."
- **Used in:** pushes.
- **Code today:** none.
- **Status:** **In the app** (2026-12-11: `alertable` needs a country; Phone alerts says so).

#### R-4.8-06 A Close call after an AI answer
- **For:** the one way a Close call may push.
- **Decides:** only if an AI answered that it fits within one hour of the role arriving, with a checked quote. It counts as kind `fit` and obeys the same pacing. No switch. With no AI it never happens.
- **Missing:** no answer within the hour: no push.
- **Sees:** "Why: Lookout's rules could not read its level. An AI read the posting: '0-2 years of experience'."
- **Used in:** pushes.
- **Code today:** an AI "apply" pushes with "AI: apply, 88/100".
- **Status:** **Gone** (2026-12-11, superseded by 4.7: no AI reads a close call, so a Close call never pushes; "AI: apply 88/100" is gone).

#### R-4.8-07 Pacing: gather, gap, daily limit, quiet hours, roundup
- **For:** keeping the phone worth leaving unmuted, without losing anything.
- **Decides:** new roles are gathered for 2 minutes. At most one buzz an hour per channel (the first push of the day is immediate). At most 3 buzzes a day per channel by default (local midnight to midnight): the one editable number, and 0 means no limit. Only buzzes count: pushes at Min or Low are never counted or held (ntfy is believed to play them silently; to be confirmed). Units held by the gap go out together when the hour is over (1 unit as a single push, 2 or more as one digest). Quiet hours **hold**, never drop; held units go out at the end of quiet hours in one roundup, and units held by the daily limit go in a roundup at 19:00. The roundup is not counted against the limit, is never empty, and drops a unit only when it passes 24 hours from posting or is taken down, saying so in Recent alerts. Quiet hours apply to the person's own channel; a view's own channel (a friend's) has the same gap and limit but no quiet hours. Invalid quiet-hours text: treated as none, and Settings says "I could not read that; use 22:00-07:00". Default quiet hours: D22.
- **Missing:** not applicable.
- **Sees:** "Roundup: 5 new roles that fit you"; a single held role: "Held while you were away".
- **Used in:** every push. Needs a held queue that survives a restart.
- **Code today:** `src/notify.mjs` `sendTo`: **more than 4 items in one call becomes a digest**, otherwise one buzz per role; `sendAlerts` line 135: **quiet hours skip the push entirely** (`continue`); no daily limit.
- **Status:** **In the app** (2026-12-11: `src/pacing.mjs`; Settings → When to alert; quiet hours off unless set, D22).
- **Measured (a rough proxy for an early-career profile, a student in India with no paid work, 6 scan days, order of size only):** today's rule 156 pushes (142 singles, 14 digests), about 26 a day; with pacing 13 pushes plus 2 roundups, never more than 3 a day, 28 postings held rather than lost. 29.7% of fresh roles (2,356 of 7,937) are first seen between 22:00 and 07:00 India time and are dropped today.

#### R-4.8-08 Loudness per kind and per view
- **For:** the person chooses how loud each push sounds; it never changes whether a push is sent.
- **Decides:** five kinds, stored values unchanged except `apply` renamed `fit`: `fit` ("Roles that clearly fit you"), `funded` ("Roles at recently funded companies"), `intern` ("Internships"), `other` ("Roles from your saved views that are not clear fits"), `digest` ("A push for several roles at once"). A single push uses the view's own loudness when the push comes from that view; otherwise the loudest kind of the role. A digest uses the view's level, else `digest`. All default to Default (3). Steps: Min 1, Low 2, Default 3, High 4, Max 5 (old names silent, short, long map to Low, Default, High). The help text loses "Only while Only tell me about roles that fit my profile is on, in Settings, AI".
- **Missing:** a missing value is Default.
- **Sees:** the loudness control (R-4.8-12).
- **Used in:** every push.
- **Code today:** `src/notify.mjs` `LOUD_LEVELS`, `OLD_LEVELS`, `LOUD_KINDS` (apply, funded, intern, other, digest), `DEFAULT_LOUDNESS`, `kindsOf`, `priorityFor`, `digestPriority` (lines 12 to 35); `server.mjs` `blankOwn`.
- **Status:** **In the app** (2026-12-11: the kind is "fit", "Roles that clearly fit you"; old `apply` values moved over).

#### R-4.8-09 What a push says
- **For:** deciding from the lock screen without guessing.
- **Decides:** title "Company: Title" (cut at 100), no emoji. Body, one fact per line, lines with nothing to say skipped: "Why: " the rules' first reason as facts ("an internship in software work, in Bengaluru, for graduates of 2027"; "Just funded: " prefix when true); "Where: " places, work mode, age, pay if stated; the skills sentence with the match number under its safeguards ("Strong match · 82. You have 5 of 6 skills it names. Not on your profile: Terraform." / "Skills: not known from the posting."); at most one "Check: " line; "From: your view 'Fresh software roles'" for a view push. Buttons, at most 3: Open listing; Open in Lookout (own channel, Other devices on); Email only when the posting lists a contact. Digest: "3 new roles that fit you", one line per company ("Acme: Software Intern, Data Intern (Bengaluru)"), at most 6 lines then "and 4 more in Lookout" (never a silent cut); a friend's channel gets the link under each line. Never: "%", "chance", "recommended", "perfect", "apply now", "guaranteed", "AI" unless an AI really answered.
- **Missing:** a line with nothing to say is left out.
- **Sees:** as above.
- **Used in:** phone.
- **Code today:** `src/notify.mjs` `sendTo` (86 to 115): money-bag emoji for funded, "Skills: first 6 skill names", "Matched: Fits your profile", reason "AI: apply, 88/100" or "No AI verdict, so by rules and match: ...", digest of 8 lines (6 on a friend's channel).
- **Status:** **In the app** (2026-12-11: `unitMessage`, `digestMessage`).

#### R-4.8-10 Recent alerts
- **For:** seeing what was sent, held and why.
- **Decides:** keep 30 days (not 300 items); show every row grouped by day with the count in the heading; each row: company (link), title (link), "Why: ...", and a state: "Sent to phone", "In a digest with N others", "Held for the roundup", "Expired before the roundup", "Shown in the app only (phone not connected)", and later "The employer took this role down". A shortened view says "Showing 8 of 143".
- **Missing:** no phone: "Phone not connected yet".
- **Sees:** as above.
- **Used in:** Settings. Clicking a row opens the role (the interim work already adds a way back to where you were).
- **Code today:** `S.alerts` trimmed to 300 (`store.mjs` 342); Settings shows 8, "Show all" at most 50 (`/api/meta` sends 50); no state.
- **Status:** **In the app** (2026-12-11: 30 days kept, each with its state).

#### R-4.8-11 Desktop notice
- **For:** the open window, same grouping as the phone.
- **Decides:** one notice per unit; one summary ("N new roles that fit you") for 2 or more units in one gather; body is the Why line. Not subject to the hour gap or daily limit; skipped when the window is focused.
- **Missing:** not applicable.
- **Sees:** as above.
- **Used in:** the browser window.
- **Code today:** `public/app.js` 2698 to 2699: first 3 of a burst, body "Matched <views>".
- **Status:** **In the app** (2026-12-11: one notice per unit, none while the window is in front).

#### R-4.8-12 The loudness slider
- **For:** setting each kind's and each view's loudness with one control (decided: a slider for loudness).
- **Decides:** each loudness row becomes a slider across ntfy's five steps (Min, Low, Default, High, Max), built like the "Your progress" control on a role's page: the stepper `#stepper` (`.stepper`, one button per step with `data-st`, steps before the current one shown as done; `public/app.js` lines 646 to 647, painted at lines 797 to 800). A saved view's slider has a first position "As in Settings". The one line of plain help for each step stays under the slider.
- **Missing:** the slider sits at Default.
- **Sees:** a five-step slider per kind in Settings and per view.
- **Used in:** Settings "How loud", saved-view settings.
- **Code today:** a segmented control of five buttons, `.seg` (`public/app.js` lines 1491 to 1502, rows `LOUD_ROWS` line 1484).
- **Status:** **In the app** (2026-12-11: the five-step scale in How loud, and "As in Settings" on a view's bell).

#### R-4.8-13 Channels and test push
- **For:** sending to the right place.
- **Decides:** default server, topic and token, or a view's own channel; topic must match letters, digits, "_" and "-", 1 to 64; the token goes only to the default server; JSON post with a 10-second timeout, at most 3 buttons. Test push: "Lookout is connected" or "Lookout: a test at <Level>".
- **Missing:** no topic: nothing sent; "Phone not connected yet".
- **Sees:** as above.
- **Used in:** every push.
- **Code today:** `src/notify.mjs` `resolveChannel` (51 to 68), `push` (70 to 80), `testPush` (154 to 171).
- **Status:** **In the app.**

### 4.9 Your keywords and your rules, and what an agent may change

Decided 2026-12-11: keywords a person writes, rules they design step by step on top of Lookout's own, Lookout's own rules adjustable, and an agent able to do all of it on the person's behalf, except five settings. Every change takes effect at once. The code is in `public/yours.mjs` (shared by the server and the window), `src/yourrules.mjs` (storing and "Try it"), `src/agentsettings.mjs` (the agent's tools, the five refusals and the record) and `public/outcome.mjs` (switches and numbers). The format is in `RULES-FORMAT.md`.

#### R-4.9-01 Your keywords
- **For:** finding roles the computing filter would leave out (for example roles that mix some mechanical work with computing), and hiding roles with a word the person never wants.
- **Reads:** two lists per profile, "Also look for" and "Never show" (words or phrases, one per chip); the title and the posting's own text (its company part left out).
- **Decides:** whole words, case and accents ignored. A role matching "Also look for" is shown in For you and may alert even when the computing filter would leave it out or is unsure: the "not sure it is computing work" close call and "none of the skills it names" give way; every other rule (place, years, level, clearance, enrolment, and taken down) still holds. A role matching "Never show" is set aside; Never show wins over Also look for and over every rule's "treat as a Fit". When a word is added, roles set aside earlier as not computing work whose kept title holds it are read again at the next read of their board (only titles were kept, so a word only in their text cannot bring them back); when a word goes, roles kept only for it leave the lists as before (roles in a pipeline stay).
- **Missing:** empty lists: nothing.
- **Sees:** "Shown because it matches one of your 12 keywords: mechatronics." / "Set aside by your keyword: unpaid." on the row, in the role window, in the alert and in the agent's tools.
- **Used in:** For you, Jobs, alerts, the agent's tools, what the store keeps.
- **Code:** `public/yours.mjs` `wordsIn`, `matchLayer`, `applyLayer`; `src/yourrules.mjs` `setWords`, `keepFound`; `src/store.mjs` `wanted`, `wantedTitle`.
- **Status:** **In the app.**

#### R-4.9-02 Your rules
- **For:** the person's own step-by-step rules (if a role has one thing and also another, do this; if it lacks a third, do that), on top of Lookout's.
- **Reads:** an ordered list per profile. A rule has a name, an on/off switch, conditions joined by all or any, optional "and none of" conditions, and one or more actions. Conditions can use every fact Lookout holds: words in the title, the posting or anywhere (has all, any, none); a skill it names, requires or names as nice to have; company (is, is not, contains); kind of work and field; computing (yes, no, unsure); a country it names; its location text; remote (any, anywhere, limited to countries, countries not stated, not remote); work mode; level; years asked (at least, at most, stated, not stated); degree asked; pay (at least, at most, stated, not stated); type; visa, citizenship or clearance; what it offers (visa sponsorship, sponsorship in some cases, relocation); the right to work it asks for; language (requires, prefers, written in); unpaid; posted within or more than N days ago; the source; recently funded and funding stage; a company followed or blocked; Lookout's own outcome and which of Lookout's rules set it aside; the skills count (you have at least h, you have all, it names at least n); matches a saved view.
- **Decides:** rules run after Lookout's own and after the keywords, in order. Actions: treat as a Fit; set aside; keep the outcome and put it first or last (inside its own section, never above a better outcome); alert at a loudness step; never alert; add a label; Apply for me may send it; Apply for me may not send it. For each kind of action (outcome, order, alert, Apply for me) the first matching rule wins; labels add up; "may not send" beats "may send" whatever the order. A role a rule made a Fit alerts as a Fit wherever it is (the rule decided); "alert me" pushes any open role; "never alert" holds for every kind of alert. Lookout's own outcome and every rule that changed it are kept.
- **Missing:** no rules: nothing.
- **Sees:** "Set aside by your rule 'No on-call roles'." / "A fit by your rule 'Robotics I want'." / "Put first by your rule ..." / "Alerts at High, by your rule ..." / "Apply for me may not send it, by your rule ..." and the label as a chip; the role window also says "Lookout's own rules said: ...".
- **Used in:** For you and its order, Jobs and Best match, alerts and their loudness, Apply for me (`get_apply_rules`), the agent's tools.
- **Code:** `public/yours.mjs` `FACTS`, `ACTIONS`, `checkRule`, `ruleMatches`, `applyLayer`; `public/outcome.mjs` `orderKey`, `alertable`; `src/fit.mjs` `decideAlerts`; `src/agent.mjs` `applyRules`.
- **Status:** **In the app.**

#### R-4.9-03 The limits no keyword or rule can cross
- **For:** keeping what a person (or text an agent read) writes from doing harm.
- **Decides:** a role taken down, or that may not be a real opening, stays "not open" whatever a rule says; "may not send" beats "may send"; the agent's stop list is not a rule and is untouched; a rule holds no setting, so it cannot change the five person-only settings (R-4.9-07). Said in one line in Settings, Your rules.
- **Code:** `public/yours.mjs` `applyLayer`, `LIMITS_LINE`; `src/agent.mjs` `applyRules`.
- **Status:** **In the app.**

#### R-4.9-04 Try it
- **For:** seeing what a rule or a keyword would do before (or after) saving it.
- **Decides:** every stored role is checked with the rules as they are and as they would be: how many it matches, how many change, and up to 20 examples each way (now shown, now set aside, other changes), each with its total; for an Also look for word, also the kept titles of roles set aside earlier as not computing work that hold it. Each example opens the role.
- **Sees:** "Over 28,242 stored roles: matches 341; changes 120 (80 now shown, 30 now set aside, 10 other). Worked out in ... ms." and "showing 20 of 80".
- **Code:** `src/yourrules.mjs` `tryIt`; `/api/yours/try`; the agent's `your_rules` what "try".
- **Status:** **In the app.**

#### R-4.9-05 The format
- **For:** a person can also write or edit a rule by hand.
- **Decides:** plain JSON, documented in `RULES-FORMAT.md`; the editor in Settings has "Edit as JSON". A rule that does not fit the format is refused with a message naming the field ("if[0].value: a number from 0.").
- **Code:** `public/yours.mjs` `checkRule`.
- **Status:** **In the app.**

#### R-4.9-06 Lookout's rules, adjustable
- **For:** the person decides which of Lookout's own rules apply to them, and their numbers.
- **Decides:** every rule of 4.5 that sets a role aside (place, graduation year, right to work, citizenship or clearance, degree, language, years, senior titles, below your experience, hidden titles, enrolment, kinds removed, not computing work, skills, unpaid) and the "not sure it is computing work" close call has a switch; switching one off removes both its set-asides and its close calls. Numbers: years above yours (in How roles are chosen), the senior-title band (2 to under 4), the director band (5 to under 8), internships from 3 years of paid work, entry-level titles from 5, skills from 3, close calls in For you for 14 days. "Taken down" and "may not be a real opening" have no switch (3.8). Each change takes effect at once; a rule switched off shows since when.
- **Sees:** Settings, Lookout's rules: one row per rule with a one-line description, its numbers and its switch; "Always" on the two that never switch off.
- **Code:** `public/outcome.mjs` `BASE_RULES`, `SWITCHABLE`, `personOf` (`off`, `num`); `public/yours.mjs` `BASE_NUMBERS`, `checkBaseNumber`; `src/yourrules.mjs` `switchBase`, `setNumber`.
- **Status:** **In the app.**

#### R-4.9-07 What an agent may change, and the five it may not
- **For:** an agent can do what the person can, on their behalf.
- **Decides:** connector tools mirror the Settings screens: `get_settings`; `change_profile` (profile fields, kinds of work, country, languages, the limits of How roles are chosen); `change_keywords`; `your_rules` (list, get, save, delete, reorder, switch, try); `lookout_rules` (list, switch, set a number); `saved_views` (list, create, change, delete, the bell and its loudness); `change_setting` (alerts but not their channel, quiet hours, loudness, scope, pace, finding boards, LinkedIn searches, AI model and limit, appearance); `change_sources` (follow or drop a board, switch a source); `change_companies` (block, unblock, follow, unfollow); `set_stage` (stage, save, hide). Refused whatever the agent is told, with a plain message that the person changes it at the computer: the five of 3.9, the contact-details switch, and the person's name, email, phone and links. Agent-made rules and keywords take effect at once (decided 2026-12-11).
- **Code:** `src/agentsettings.mjs` `PERSON_ONLY`, `refusal`, the tools; `mcp/tools.mjs`; the playbook `mcp/playbooks/rules.md`.
- **Status:** **In the app.**

#### R-4.9-08 What your agent changed
- **For:** the person sees, and can take back, everything an agent changed.
- **Decides:** every change an agent makes is recorded: which agent, when, what in plain words, the value before and after. Settings shows them newest first, 50 to a page, with no cap on how many are kept; each line has an Undo that puts back the value before, and refuses, saying why, if the thing has changed again since or was undone already. The tool `agent_changes` returns the same record to the agent. The person's own changes are not in it.
- **Sees:** "What your agent changed": "Days a close call stays in For you: 14 to 10. By Claude Code, 11 Dec 15:35. Before: 14. After: 10." with Undo.
- **Code:** `src/agentsettings.mjs` `record`, `undo`, `list`; `/api/agent-changes`, `/api/agent-changes/undo`.
- **Status:** **In the app.**

---

## 5. Known wrong readings today

The concrete faults the design review found, sorted by how many roles they touch (largest first). "Roles" counts are on the 28,242 or 28,252 roles held on 2026-12-11 unless said. Where two measurements differ both are given.

| Misread today | Real example | Roles affected | Fixed by |
|---|---|---|---|
| Nearly every role is called computing work | "Front End Wafer Fabrication Manager" labelled Frontend; "Medical Coder" computing via "coder" | 28,158 of 28,252 (99.7%) under the rules at 999b554; hand samples found 14% and 10% not computing. Interim work since then not measured | R-4.2-03 to R-4.2-11 |
| No rule checks place | US on-site internship offered to a student in India at match 88 | 23,572 (83%) for an early-career profile (a student in India with no paid work); 17,419 abroad and not typed remote | R-4.5-04 |
| "On-site" filled in whenever a location exists | Clera "On-site in New York City" stored Remote; most On-site values have no on-site words | 15,647, 15,709 (a later count) | R-4.1-14 |
| Seniority by title never checked without AI | Okta "Senior Software Engineer" kept for a 0-year student | 8,521 titles match today's senior pattern; 2,126 senior roles in For you | R-4.5-11 |
| Posting text never read, so 0 skills and a 0 match | Philips "Software Intern" (India) hidden at 0 | 7,771 (27.5%) to 7,938 (28%) under 300 characters; 5,116 no text and no skills | R-4.1-02, R-4.6-03 |
| Level "Mid" when nothing says | Lawrence Livermore "Full Stack Software Engineer" | 6,568 stored Mid, all title fallbacks; 3,153 of 20,139 pure defaults in November data | R-4.1-10 |
| Region labels no rule can use | Dublin "no sponsorship" role passes as "Europe (other)" | 5,740 roles | R-4.1-15 |
| "Security" read as a skill in any sense | "social security number" (ParetoHealth) | on 4,812 roles; 82 of 887 postings wrong sense | R-4.1-04, R-4.1-07 |
| Nice-to-have skills counted as required | Python 1,410 times only in "a plus" lines | 18,763 mentions; 12,862 roles have such lines | R-4.6-01, D2 |
| Kind label "Other" on computing-looking roles; Quant catches "quantum" | IonQ "Staff Quantum Solution Engineer" labelled Quant | Other 3,112 (11%) | R-4.2-01, R-4.2-04 |
| Agency copies push and fill lists | Jobgether "Senior Security Engineer" in 31 countries | 1,967 to 1,981 (7%) | R-4.3-08, R-4.8-04 |
| Quiet hours drop alerts | a role arriving at 02:00 is never sent | 29.7% of fresh roles (2,356 of 7,937) | R-4.8-07 |
| Citizenship and clearance roles shown to everyone | SpaceX "Software Engineer, C++ - Top Secret Clearance" | 1,708 | R-4.5-06 |
| Degree rule reads any mention, even "preferred" or options | NVIDIA "MS or PhD ... (or equivalent experience)" stored PhD only | 1,619 set aside for a bachelor's holder, 304 stated; 424 from options lists | R-4.1-13, R-4.5-09 |
| Years taken from preferred lines | MongoDB "Ideally 8+ years" stored as 8 | 770; 314 (a narrower count) | R-4.1-09, R-4.5-10 |
| Default hidden titles miss executive titles | "SVP, Cybersecurity", "CISO" not hidden | 911 | R-4.5-11 |
| Date-only values called exact | GitHub intern lists stamped midnight UTC, "Posted N min ago" | 1,198 (two counts agree) | R-4.1-18 |
| Degree subjects read as skills | GHD "BS in Electrical Engineering" | 600 of 822 postings | R-4.1-05 |
| One country for a multi-country location | ClickHouse "United States; Canada" stored Canada | 471 | R-4.1-15 |
| Language requirements never checked | "Dutch speaking Support Specialist" | 469 require a language | R-4.5-14 |
| Member of Technical Staff read as senior by one rule | 52 stored Entry | 241 titles | R-4.5-11 |
| Pay read from perks | Mercor "$1.5K monthly meal stipend" as 18k a year | 206 readings; 201 em-dash ranges lose a figure | R-4.1-16 |
| Express read from "American Express" | Amex "Senior Analyst, Risk Management" | 132 of 182 postings | R-4.1-04 |
| No-sponsorship roles with region labels pass | as above | 143 | R-4.5-05 |
| Blocking misses other spellings | blocking "Coupang" leaves "Coupang Internal" | 68 roles in 39 companies | R-4.3-04, R-4.3-10 |
| Citizenship requirements missed | "Oracle Developer": "Must be a United States citizen." | 65 | R-4.1-12 |
| "Associate" cancels "Senior" | "Senior Associate Software Engineer" | 62 | R-4.5-11 |
| Wrong merges of two employers | "Aerospace" (Honeywell) with "The Aerospace Corporation" | 53 + 9 roles | R-4.3-04 |
| Internships asking 2+ years (misreads) | Samsung intern "3+ years studying" stored as 3 | 41 | R-4.1-09 |
| "Graduate {role} {year}" read as a graduation year | "Graduate Intern - Summer 2027" | 12 | R-4.5-07 |
| "Up to N years" read as a minimum | "Software Engineer, Early Career": "Up to 2 years" | 16 | R-4.1-09 |
| "Remote in the U.S." read as global | 6 + 5 + 5 variants | 16 | R-4.1-15 |
| Visa heading read as "Sponsors" | Boeing "Employer will not sponsor" stored Sponsors visa | at least 1; pattern wide | R-4.1-12 |
| "No clearance required" read as clearance | IRS CAS developer | 2 | R-4.1-12 |
| "110+ year legacy" read as 10 years | a "Software Engineer Intern" | 1 found | R-4.1-09 |
| Vocabulary words written as patterns never match | "evals?", "qubits?", "context engineer\w*" | 3 words | R-4.2-13 |
| Résumé "Name \| stack" project line lost, name and year become skills | "Pocket Budget \| Flutter, Dart, Firebase" | 2 of 5 layouts tested (made-up résumés) | R-4.4-02 |
| Rules-built fit profile empty | kinds, places, fields all empty | every profile built without AI | R-4.4-07, R-4.4-08 |
| Saved-view bells ignored with smart alerts on (the default) | a bell set, nothing received | every bell | R-4.8-01 |
| Two experience rules with different limits | Jobs hides above +1 year, For you above +3 | every role with years | R-4.5-19 |

---

## 6. What success looks like

The design review's acceptance tests, from four made-up people run against the real roles. "Top 30" means the first 30 rows of For you in the agreed order. Where rulings changed a test, it says so.

**Person (a): India, graduating 2027, Bachelor's, 0 years, a student's software skills.**
- Must appear in the top 30: Python Developer Intern (Remote) [MediNex Workforce]; Software Engineer Intern (6 months, PPO opportunity) [Elip AI]; MERN Stack Web Developer Internship in Jaipur [Requin Solutions]; Software Intern [Philips]; Software Engineer (UI) - Winter Intern [Rubrik]; Machine Learning Intern [Dexter's Tech]; Machine Learning Intern [Aftershoot]; Front End Development Internship in Pune [Osumare]; Website Development Intern [PlayNora]; Mobile Engineer - React Native (Internship) [SuperKalam]; Cloud Platform Engineer Intern (India) [SambaNova]; Software Engineer - AI [Synthio Labs]; Junior AI Engineer [AccioJob]; 2027 Intern - Software Developer (Product) [Quadeye]; 2027 (6 Month) Internship - Software Engineering [Zebra Technologies].
- Must never appear (set aside, reason shown): Applied Scientist, Life Sciences (any of 8 copies) [OpenAI]; Options Execution Trader [Jane Street]; GIS Integrations Engineer Expert [SMX]; Data Migration Analyst [M9 Solutions]; Junior Solutions Architect [Wellspring] unless remote; COBOL Developer [Dillards]; Senior Backend Kotlin / Java Software Engineer [Scalable GmbH]; Lead Data Analyst [Chubb]; Software Engineer Internship 2027 Gurgaon [Agoda] (closed); Software Engineering Internship, Resource Management Team [Smartsheet] (2028 or 2029 graduates); any US role whose posting needs US work authorisation; "Front End Wafer Fabrication Manager"; "Build Engineer (Starship)".
- Statements: every row in the first 60 is an internship, apprenticeship, trainee or entry role, or says why not; every row is in India, remote from India, or marked "Place not stated"; no row has a computing kind unless its title or skills show computing.
- One review reports all 15 must-appear roles are Fits under its rule, and every must-never role is out.

**Person (b): United States, graduated 2026, Bachelor's, 0 years, backend (Java, Go, SQL, AWS, Kubernetes).**
- Top 30: Backend Engineering Intern [The New York Times]; Software Engineer Intern - Java - Apps Team [Forward Networks]; Associate Software Engineer - AWS Platform [nCino]; Software Engineer Graduate - GPU Resource Efficiency [ByteDance]; Forward Deployed Engineer - AWS SDE Early Career [Amazon]; Full Stack Software Engineer (Java / Spring Boot) [Syncreon]; Software Engineer Full Stack Backend I (Intern) [Cisco]; Jr. Software Engineer [DreamWorks Animation]; Associate Engineer - Software Development [Sinclair]; Software Developer [Global Lending Services]; Product Engineer (ES) [YouShift]; Software Engineer [Emerson Electric]; Founding Engineer [ROE].
- Never: any Senior or Staff Software Engineer [Mirantis]; Build Engineer (Starship) [SpaceX]; Dental Assistant [Specialty Dental Brands]; Middle School Computer Science Teacher [KIPP]; Software Systems Engineer [Zoox] (PhD required); Pending Opportunities ... GMOS [SAIC]; Technical Product Manager IAM [Decathlon]; Staff Security Engineer [Coupang]; any role outside the US that is not remote from the US. Smartsheet's internship stays set aside for a 2026 graduate (the rule is right).
- Statement: at least 70% of the about 1,376 US entry or intern software roles are kept, not 1.5% as today. Measured: 1,225 of 1,376 once few and unknown skills pass.

**Person (c): United Kingdom, 3 years, Bachelor's, data analyst (SQL, Python, Tableau, Excel).**
- Top 30: Data Analyst - Credit Risk [liberis]; Data Analyst [Motorway]; Analyst, Digital Analytics & Insight [Carnival]; Sr. Analyst, Customer Analytics (UK & Europe) [Teton]; Senior Data Analyst [Everway]; Business Analyst [Avnet]; Data Analyst [FE fundinfo]; Power BI / Fabric BI Developer [Zensar] (with a caution); Senior Data Analyst, New Games [Supercell] (with a caution).
- Never: Workforce Management Analyst [Blink Health] (Pittsburgh); Logistics Design [Coupang]; Senior Sustainability Program Manager [Linda Werner & Associates]; Logistics Analyst II [Honeywell Aerospace] (clearance); Senior Credit Manager, US Card [Tilthq]; Associate Asset Manager - Memphis [xAI]; First Team Sports Science Intern [FC Cincinnati]; Inventory Management (Undergraduate Intern) [Dell]; Application Support Intern [Engelhart]; Senior Clinical Data Science Programmer [Jobgether].
- Statement: no row is an internship; no row asks more than 5 years unless marked above the person's experience.

**Person (d2): Germany, 6 years, security.** (Person (d) is the same with no skills.)
- Top 30: Senior Cyber Security Engineer [1GLOBAL]; Information Security Engineer [Blp Digital]; Senior Penetration Tester [carmasec]; Senior Security Engineer [Axel Springer]; CyberSecurity Engineer [SWARCO AG]; (Senior) Security Analyst [The Quality Group]; Product Security Lead [Proton]; Senior Vulnerability Manager [REWE]; Senior Cybersecurity Architect [Version 1]; Security Operations Engineer [Jobgether] (once, not 12 times); Staff Security Engineer [Snowflake] (with a caution).
- Never: Network Engineer Chief [SAIC]; Technical Consultant - ArcGIS ... TS/SCI [Esri]; Linux Systems Engineer - Network Security Tools [D2 Technical Services]; Junior Security Engineer [WorldQuant] (the review once softened this to "shown, ranked last"; ruling D sets junior titles aside from 5 years, so it is back to never); Information Security Analyst Intern [Heartflow]; Co-Op IT/OT Security Analyst [Lila Sciences]; any internship; Technical Trainer, VCE [Verkada]; Technical Support Engineer L1 [Ddn]; Security Engineer, Detection & Response [Chaidiscovery] (US) unless remote from anywhere.
- Statement: with no skills (person d) the list is still non-empty, security-kind, Germany or remote, level-appropriate, with "Add skills to sharpen this list".

**Statements a person must be able to trust** (updated for the earlier decision to keep the number, since reversed by D1):
1. "Strong match" means a clear majority of the known criteria are met (D1b), and the sentence beside it names every skill the person lacks.
2. A role naming fewer than 3 skills shows no number; it says "Names few skills".
3. A role needing a clearance or citizenship the person does not hold is never in For you.
4. A role in a country where the person may not work, and not remote for them, is never in For you; one with no place says "Place not stated".
5. A role asking for other graduation years is never in For you.
6. No role asks for more years than the person has plus one without a visible check line.
7. An internship is not in For you for a non-student with 3 or more years.
8. The same job in several cities is one row.
9. The number never has a "%" and is never called a chance; no sort uses the word "chance".
10. The first row of For you is not worse than the thirtieth.
11. The count at the top equals the rows when scrolled to the end, and the sidebar count.
12. A role is a Fit only if the rules positively matched it; a role the rules could not settle says what is open.
13. A role with no skills named is never dropped for that reason.
14. Empty skills never produce an empty list when the profile has level and country.

**Size limits on close calls.**
- Per person, close calls must stay under 1% of all roles by test, and a design over 3% fails. Estimates: (a) under 250 over the whole data and under 10 a day; (b) under 400 and under 15 a day; (c) under 130 and under 5; (d2) under 300 and under 12.
- Measured for a made-up early-career profile (a student in India with no paid work): 581 close calls (2.06%), of which 206 could go to an AI (0.73%), about 38 in a fresh three-day window. The 2.06% includes close calls for the person that never reach an AI; the AI share is inside the 1% limit above.
- A clear role is never in an AI request (test on the request log). An AI "too senior" answer never moves a clear Fit. With no AI, every close call is shown below the fits with its open fact.

---

## 7. Build order

This is a plan, not a promise. It is the order that helps a person most, taken from the design review's "top three" lists and the rulings. Building follows the decisions in section 2. Sizes: **small** (one rule, one or two files), **medium** (several files or a data migration), **large** (many files, or reading changes that touch every role).

| # | Change | Measured gain | Depends on | Size |
|---|---|---|---|---|
| 1 | Place rule with the country question and banner (R-4.5-04, R-4.4-06, R-4.5-21) | Takes about 83% of roles a person in India cannot do out of For you and alerts; the first 33 entries become India intern and entry roles | Per-place countries (R-4.1-15) at least for the location field; a country box | medium |
| 2 | Level and years as one table, both sides (R-4.5-10 to R-4.5-12, R-4.5-19) | Senior roles in the top 60 drop from 7, 24, 23, 36 to near 0 for the four made-up test people; one rule instead of two | Years reading fixes (R-4.1-09); "Mid" default removed (R-4.1-10) | medium |
| 3 | Computing from the title, with "unsure", evidence never setting aside (R-4.2-02 to R-4.2-12) | Non-computing roles kept on a fresh hand sample fall from 16 of 16 to 1 of 16, no computing role set aside; 2,945 set aside, 1,481 unsure. Interim work already moves this way | One kinds list (R-4.2-01); `offScope` keeping titles | large |
| 4 | Stop skills hiding roles; "Skills not known" and "Names few skills" carry no number; the number rebuilt per D1 (R-4.6-01 to R-4.6-06) | Good roles kept: India intern 98 to 233 of 236; US new grad 43 to 1,225 of 1,376; UK analyst 21 to 122 of 125; Germany security 135 to 279 of 279 | The D1 decisions; text read or not (R-4.1-02) | medium |
| 5 | Clearance and citizenship as plain rules (R-4.5-06, R-4.1-12) | 1,708 such roles no longer pass for everyone; 65 missed requirements added, 2 misreads removed | D11 | small |
| 6 | Degree only on stated requirements (R-4.5-09, R-4.1-13) | Of 1,619 set-asides for a bachelor's holder, only 304 state a requirement; about 1,315 come back; 424 options-list misreads stop | none | small |
| 7 | Honest "not stated" and "not read" (R-4.1-02, R-4.1-10, R-4.1-14, R-4.1-18) | Stops "On-site" on 15,709 roles, "Mid" on about 11%, "minutes ago" on 1,198 | D20 | medium |
| 8 | Reading skills by section, with word-skill evidence (R-4.1-01, R-4.1-03 to R-4.1-07) | Removes 18,763 nice-to-have mentions from "missing", about 10% boilerplate mentions, false Go, C, R, Express, CAD reads | none; the résumé reader shares it | large |
| 9 | Close calls with one budget, and removal of AI judging (4.7) | AI asked about 206 roles in all (0.73%), about 38 in three days, instead of every role | Rules 1 to 4 first, so the set is small | large |
| 10 | Alert pacing, quiet hours that hold, roundup (R-4.8-07), and the loudness slider (R-4.8-12) | 156 pushes in 6 days down to 13 plus 2 roundups on a proxy; nothing dropped | A held queue that survives restarts | medium |
| 11 | One company key and one title key everywhere (4.3) | Blocking stops leaking 68 roles in 39 companies; wrong merges end | Company domains and board ids stored | medium |
| 12 | Honest push text and Recent alerts (R-4.8-09, R-4.8-10) | 43 false "minutes ago" in the first-sight pool removed; old "AI: apply 88/100" wording gone | Rules 7 and 9 | small |
| 13 | Kinds only order; the person removes a kind (R-4.6-07) | Keeps 99 of 530 early computing roles the first proposed kind rule would drop | Kinds read by rules (R-4.4-07) | small |
| 14 | Résumé reader fixes, filled fit profile, removal of the AI résumé reader (4.4) | The fit profile stops being empty; project names stop becoming skills | Structured entries saved beside text lines | medium |
| 15 | New kinds and labels (R-4.2-01) | "Other" from 3,112 to 500; 1,036 pre-sales, 471 technical program, 158 chip design, 614 tech consulting roles get a label | D5 to D9 | medium |
| 16 | Fetch full posting text for list and stub sources (needed by 4.1). **In the app** (2026-12-11) for the careers platforms Lookout reads; see R-4.1-02 for what is left | 27.5% of roles, and 42% of internships, are judged on a title alone today | sources work outside the rules | large |

The smaller person rules (language, grades, start date, unpaid, programmes; R-4.5-14 to R-4.5-18) can follow at any point once their D answers are in.

**Where the build stands (2026-12-11, end of the day).** The book was approved the same day, and most of it is built:

| # | State | Left to do |
|---|---|---|
| 1 | Done | The place rule needs a country on the profile; for a profile with none yet it does not run |
| 2 | Done | `internMonths` (internships counting as years where a posting says so) and "N years or a PhD". Years that are only preferred now let the title's level be read as well (R-4.5-10) |
| 3 | Done | none known |
| 4 | Done | The number is removed altogether (D1) |
| 5 | Done | `sponsorsIn`, `visaQuote` (R-4.1-12) |
| 6 | Done | The field-of-study close call; Indian degree names (R-4.5-09) |
| 7 | Done | none known |
| 8 | Done | none known |
| 9 | Done, as redefined by 4.7 | No AI reads any role; the agent's tuning review adjusts word lists |
| 10 | Done | none known |
| 11 | Part done | Company families and the "Also block Honeywell Aerospace?" suggestion (R-4.3-05, R-4.3-10); the "Also in N other places" fold (R-4.3-07). Both need a stored link between records (families) or a second fold inside a company's entry, and were left for a later step |
| 12 | Done | "and N from recruiting sites" in a roundup (R-4.3-08, R-4.8-04) |
| 13 | Done | none known |
| 14 | Done | `internMonths`, `schoolCountry`, `gradMonth` (R-4.4-03, R-4.4-06) |
| 15 | Done | none known |
| 16 | Done for the careers platforms Lookout reads | see R-4.1-02 |

Smaller rules still open: R-4.1-11 (type of employment), R-4.1-15 (one country list), R-4.1-16 ("Up to X" and "From X" pay), R-4.1-17 (terms from the title in `termsOf`), R-4.1-20 (repost guard, Jobs hiding "some" doubts), R-4.1-21 (four additions), R-4.5-02 (a passed deadline), R-4.5-05 (regions and lists), R-4.5-07 ("Graduate {role} ... {year}" misreads), R-4.5-18 (campus and school-country programmes), R-4.5-22 (per-day counts).

---

## 8. Where the numbers come from, and what was not tested

**The data.**
- `roles.json`: 28,252 roles held on 2026-12-11 (title, company, kind, field, computing flag, level, type, location, skills; no text).
- `jobs-with-text.json` and a copy of the live database: 28,242 roles with full text, dates and stored facts (20,339 with more than 200 characters). The 10-role difference between the two files is unexplained.
- The review also used the 17 November snapshot (27,000 roles, 13,611 with text) to re-run today's readers.
- The data comes from three bulk imports (14 to 20 November, 8 December, 10 December). There are 7 scan days, very uneven: 8 and 10 December hold 5,454 of the 7,937 fresh roles, mostly first reads of boards. No real daily arrival rate can be measured; the acceptance tests assume 600 to 1,000 new roles a day.
- The review read commit 999b554. The interim computing filter (`CS_RULES = 2`) was not measured by anyone.

**Measured on real text:** skill wrong-sense rates, nice-to-have and boilerplate shares, stub share, visa and clearance counts, years misreads, degree options, pay perks, work-mode guesses, country misreads, date precision; place, right to work, graduation year, years, degree, language, grades, unpaid, start dates, programmes, deadlines; computing labels on two hand-judged samples of 420 and 160; company and title duplicates, block leaks; outcomes and close-call counts for a made-up early-career profile (a student in India with no paid work), using the proposed computing labels; four test people.

**Designed, not measured:**
- Indian "batch", "passout", "year of passing" wording and degree-name eligibility ("B.E./B.Tech only"): 0 in this data.
- Alert pacing: measured only on a crude proxy, not the real rules.
- The interaction of all rules together: ruling B says the close-call count must be measured again after building.
- Résumé reader faults: made-up résumés only; a PDF with a bold project title was not tested.
- Whether ntfy's Min and Low steps are silent: from memory of the documentation, not confirmed.

**What the review was least sure of, by area.**
- What a role is (4.2): the posting word balance (now only allowed to promote); the company lean's 85% and 15% thresholds; the word lists' size, since accuracy on the fresh sample was partly earned by adding words after reading the first sample. A third fresh sample is needed. Known miss: "Freelance Communicatieadviseur RTL & Videoland" is still read as chip design.
- Who can take a role (4.5): the place rule's size rests on country labels (1,273 unknown places, every multi-place role); the 987 degree mentions that are neither clearly required nor preferred, which may let some PhD-only roles through; the internship-timing, title-tier and years-gap thresholds are judgement calls.
- Fit and For you (4.6): the first count used roles.json with no years or dates, so "level not stated" was overcounted and freshness was not measured; several places Lookout cannot read (Wroclaw, Lausanne, Muscat) fill the lower part of its proposed top 50.
- Reading a posting (4.1): wrong-sense counts are rough patterns, orders of size; the boilerplate share is a floor; one measure was discarded because its heading pattern over-counted.
- Duplicates and alerts (4.3, 4.8): the 3-a-day limit is a guess from a proxy; real arrival rates are unknown.
- Reading the person (4.4): the evidence weights for kinds were judgement (a later version dropped the weights for a simpler rule); which saved profile copy the running app reads was not confirmed.
- Acceptance tests (section 6): the "could and would apply" verdicts are hand judgement; the close-call size estimates (0.4% to 1.4%) are from hand-read samples; the tests assumed the app runs with no AI connected.

**Built, and still untested in the real world (2026-12-11).** Each of these passes the test suite on made-up data and stand-ins only:
- The rules together on the stored postings, for a made-up early-career profile (a student in India with no paid work) with a country set: measured once on a copy (the first 40 For you entries with India set are Indian or remote roles), never checked by a person in the running app.
- Alerts going out from the real scan loop, pacing and the 7 pm roundup over a real day, quiet hours holding overnight, and how ntfy's five steps actually sound on a phone.
- The tunnel address with a real Cloudflare or ngrok tunnel and a real phone (only a stand-in tunnel is tested).
- Lookout starting a real Claude Code for a reputation, a tuning review, a CV or a prepared application: only a stand-in program is tested. The per-kind limits come from one real prepared application (about a minute and $0.38 on Sonnet) and an estimate for a tuning review; whether a real tuning review of 100 roles fits in 15 minutes and $1.50 is not known.
- A tuning review's word-list changes applied over several real reviews (the 5 roles from 2 reviews threshold has only met made-up reviews).
- The agent reproducing a real CV template, and the CV PDF on a real résumé.
- Reading posting text later for real list rows, across real sites and their limits.
- The résumé reader on more than one real résumé.

**Not repeated here.** One review made three claims about a saved profile it read. They were checked; two were wrong and are not used, and the third (no country set) only reflects a profile saved before the country field was added.

