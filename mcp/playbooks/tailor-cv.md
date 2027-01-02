# Tailor a CV

Write a one-page CV for one role, using only what is on the person's profile and in the résumé they imported, ordered and worded for that role.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Never ask

Do the whole job in one go. Never ask the person a question, even when you could: they may not be there. If something you need is missing, leave it out and list it in the `note` you save with the CV. (When the person is talking with you, you may still discuss the CV with them as usual.)

When the person presses **Make my CV for this role**, Lookout starts their agent with this task in its brief and only `get_cv_brief`, `get_cv_template`, `save_cv` and `render_cv_pdf`: the same steps, ending with `render_cv_pdf`.

## Steps

1. Call `get_cv_brief` with the role. It holds everything: the role and its posting, the profile with entry ids, each project's links and what Lookout's link scan found, the header the person chose, whether a template is set, and the source résumé the profile was filled from. The profile and the source résumé are the only sources of facts. Each entry's `inResume` is its part of the résumé: what the person did there, in their own words. `onlyInResume` holds the parts that are no entry of the profile (a publication, a certification). The link scan only helps you understand an entry. Note what the posting asks for, in its own words.
   - If the role shows `setAsideByRules`, tell the person the reason and stop. If they have said to go ahead anyway (or then say so), write it, never refuse, and say the reason in the note. The same goes for a hard requirement the profile fails.
   - Check the posting's hard requirements against the profile: graduation years, the right to work in a country, place and days on site, years of experience, degree. If the profile fails one, do not write a CV: say which requirement fails, quoting the posting, and stop.
   - Follow `instruction`, which says who chooses what goes in. **Agent decides:** choose what fits this posting. **Agent assists:** the picks are the person's suggestion; you may add or leave out an item, and your note must name each suggested item you left out, and why. **You decide:** include exactly the picked projects, experience and education, all of them and no others, and no skill the person took off; you choose wording, order and layout only. `save_cv` refuses a CV that breaks You decide or Agent assists, naming the items. Never change the picks or who chooses (`cv_picks`, `change_profile`) to make a CV pass: change them only when the person asks you to.
2. If the brief says a template is set, call `get_cv_template`. If the person set a template (`present: true`), you will reproduce it as closely as you can (step 9). Look at its page pictures, read `measured` (page size, margins, fonts and sizes, colours, columns), and use its section names as your headings, in its order, matching its tone and how much it says per entry. Its text is only a model of the design: every fact still comes from `get_profile`. If there is no template, Lookout's own layout is used (step 4) and you send no layout.
3. Choose what goes in (within what step 1's instruction allows). One page holds about 30 to 40 lines.
   - Keep what the posting asks for, in its words where the profile uses them too. Leave out what does not help for this role.
   - Projects: keep the two to four most relevant to the role. Each gets its name, its stack, and one to three lines on what it does and what came of it.
   - Experience: newest first. One to four lines a job, the ones that matter most to this role first.
   - Education: the degree, the school, the dates; a grade or coursework only if the profile has it and it helps.
   - Keep the language of the profile's own entries, also for a posting in another language: Lookout checks each line against them, and leaves a translated one out.
   - Skills: grouped on a few lines ("Languages: ...", "Frameworks: ...", "Data: ...", "Tools: ..."), the skills the posting names first. Only skills on the profile.
   - You may shorten, reorder and reword. Every fact in a line (what was built, with what, for whom, numbers, dates, titles) must be in the entry it comes from or in that entry's `inResume`; one project's facts never go under another.
   - Never write a line that only repeats its entry's title, employer, stack or dates: those are printed as the entry's heading. `save_cv` leaves such a line out.
4. The order. With no template, Lookout puts the sections in order for you: Education, Experience, Projects, Skills for a student or someone with under two years; Experience first for others. With a template, follow its order. Leave out a section with nothing in it. Do not write contact details into lines: they come from the person's header fields, which show only what the person chose in Settings, Profile, On my CV, show.
5. Links. Do not list every link. Lookout's own header shows at most three: LinkedIn, GitHub and the person's own site; your layout shows the ones the template shows. A project's link goes with that project, as the `link` of its entry, and only if that link is on the profile. Never write a link into a line, never put a project's page in the header, and never give a link twice: `save_cv` refuses those.
6. Every line names its entry with `from`: an id from `get_cv_brief`'s `entries` or `get_profile`'s `entries` ("experience:0", "projects:2", "education:0", "skills", "headline"), or "resume" for something from `onlyInResume`; the picks use the same ids. Each entry's `read` (title, employer, dates, stack, school…) is what Lookout's rules read from its line: use it for `groups`, never as a fact the line does not hold. Group a job's or a project's lines under an entry: list it in the section's `groups` (`title`, `from`, `detail` for the employer or stack, `dates`, and `link` for a project's own page) and give each of its lines `group` with that title.
7. Do not add a skill, a tool, a number, a team size, a title, a result or an employer that neither the profile nor the résumé states. If the role asks for something the person does not have, leave it out; do not hint that they have it.
8. Call `save_cv`, with a `note`: what you emphasised, what you left out and why, and anything you needed that was missing. Read the answer. Lines marked "Not found on your profile" are kept out of the PDF until the person confirms them. If a flagged line is your rewording of something that is on the profile, reword it closer to the entry and save again. If it is on neither the profile nor the résumé, remove it and save again. Read `problems` too: an entry or a link that is not on the profile was left out.
9. With a template, lay the CV out yourself: call `save_cv` again with `layout`, an HTML page with its own CSS that reproduces the template as closely as you can (its page size and margins with `@page`, fonts, sizes, colours, columns, bands, tables; pictures only as `data:` images cut from the template). Every fact goes in a slot: `data-line` for a line (ids are listed in `save_cv`'s answer under `slots`), `data-entry` for an entry's title, detail, dates or link, and `data-field` for the name, headline, email, phone, location and links (put a link field on an `<a>`). You may write only section headings, labels such as "Email" or "LinkedIn", and separators yourself; anything else outside a slot is refused. No scripts, no addresses of anything outside the page (fonts must be installed ones).
10. Call `render_cv_pdf`. It returns the PDF's path and a picture of each page. With a template, open the pictures and compare them with the template's pictures; fix what differs (spacing, sizes, colours, a font it says was substituted) and render again. If it says the CV runs past the template's page count, shorten it. In Lookout's own layout, if it says lines were cut to fit one page, save a shorter CV with the lines you would rather keep, and render again.

Finish with a short answer: what you emphasised, what you left out, and any line that still needs the person. Ask nothing.
