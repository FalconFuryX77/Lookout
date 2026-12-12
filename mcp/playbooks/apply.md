# Apply for a role

Prepare an application and, only if the person's rules allow it, fill and send the employer's form.

## A rule of Lookout's connector

**Read `get_apply_rules` first, and obey it.** It says whether the person chose **Ask me first** or **Apply for me**, and the limits they set.

- In **Ask me first** mode, or whenever `mayApplyNow` is false: prepare the package, put it in Approvals with `prepare_application`, and **stop**. Do not open the form to send it.
- In **Apply for me** mode, and only when `get_apply_rules` with this `role_id` says `forRole.mayApplyNow: true`: fill the employer's form with your own browser tools, using what you prepared.
- **Lookout's own browser extension sends prepared applications** (`get_apply_rules`' `howSent`): if you have no browser, `prepare_application` and stop. In Apply for me, Lookout hands a package for a role that fits straight to its extension, which fills and sends the form in the person's browser; in Ask me first it fills a package the person approved, and the person presses Submit. When `forRole.extension` is set, the extension is already working on that application: leave it unless the person asks you to send it yourself.
- **Stop and hand the application to the person** (call `prepare_application` with the reason, then stop) whenever the form shows:
  - a sign-in, or asks you to create an account;
  - a CAPTCHA or any other bot check;
  - a question the profile, the contact details and the saved answers cannot answer;
  - anything asking for a password, a one-time code, payment, or a government ID;
  - an agreement, declaration or consent that the person would be accepting.
- **Never work around a bot check.** Do not solve, skip, hide or avoid it, and do not use any tool or service that does. Lookout ships no way around one and describes none.
- **Always call `record_application` afterwards**, whether the form was sent, stopped, or left: what each page asked, what was entered, by whom, and whether it was submitted.

## When Lookout started you for this

The person can press **Prepare this application** in a role; Lookout then starts their agent with this task in its brief and only the tools up to `prepare_application`. In such a run there is no browser and no one to ask: follow the steps below up to step 4, always end with `prepare_application`, and never try to open or send the form, whatever `get_apply_rules` says. (With Apply for me on, that button reads **Apply for me**, and Lookout's browser extension sends what you prepared.)

## Before you prepare anything

- **The person's choice comes first.** When the person asked for a role themselves and Lookout's rules set it aside or the profile misses a requirement, tell them the reason first and stop. If they then say to go ahead anyway, do it: that choice is final and you never refuse it. The two points below are for roles you choose yourself.
- **Do not pick a role Lookout's rules set aside.** `get_role` then shows `setAsideByRules` with the reason.
- **Check the posting's hard requirements against the profile first** (`get_role`'s `description` and `requirements`, `get_profile`): the graduation years it takes, the right to work in a country (and whether it sponsors visas), the place and the days on site, the years of experience, and the degree. If the profile fails one, tell the person which requirement fails, quoting the posting, and move to the next role (unless they asked for this role themselves). When the profile does not say (for example no country), say so and ask the person before you prepare.
- A close call in `for_you` has one open fact (its `why` names it): it is not a recommendation until you have checked that fact in the posting. Apply for me sends only for a fit (`get_apply_rules`).
- **The profile in Lookout is the only source of the person's details**: `get_profile`, and `get_contact_details` for name, email, phone and links. Do not ask for their résumé, and do not look for a résumé file; the one they imported comes with `get_cv_brief`.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Steps

1. `get_apply_rules` with the `role_id`. Read `mode`, `mayApplyNow`, `forRole` and `alwaysStop`.
2. `get_role`. If it is closed, may not be real, or Lookout's rules set it aside (`setAsideByRules`), tell the person. Then check the hard requirements (above) and tell the person if the profile fails one. Once the person has said to go ahead anyway, go on.
3. Prepare what the form will need, if it is not prepared yet (`get_role` shows `prepared`): the CV (`tailor-cv` playbook, then `render_cv_pdf`), a cover letter if the form asks for one (`cover-letter`), and answers to the form's questions (`save_answers`, each with where it came from; leave an answer empty and say "needs you" when the profile cannot answer it).
4. If `forRole.mayApplyNow` is false: `prepare_application` with the reason `get_apply_rules` gave (for example "Ask me first is on"), and stop. Tell the person it is waiting in Approvals.
5. If it is true: open the application link in your browser.
   - Contact fields (name, email, phone, links) from `get_contact_details` (on unless the person switched it off; if it refuses, stop and hand over).
   - Fill each field from the profile, the contact details, your saved answers, or the posting. Upload the PDF from `render_cv_pdf` where a CV is asked for.
   - Leave alone: date of birth, gender, ethnicity, disability, veteran status, citizenship, salary expectations unless the person stated them, and every optional personal question. Do not tick consent or marketing boxes.
   - If anything in the stop list above appears, stop: `prepare_application` with what you saw, then `record_application` with `submitted: false` and `stopped_because`.
   - Check every page before you go on. Send it only when every required field is filled with something you can source.
6. `record_application` with every page and field, `submitted`, and `submitted_by: "agent"`. Lookout moves the role to Applied.
7. Tell the person what was sent, where, and anything they should follow up. A sent application cannot be recalled; say so if they ask.
