# Evaluate a role

Write an evaluation of one role for the person: does it fit them, what does it pay, what is known about the company, what should worry them, and is the listing real.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Steps

1. If no role was given, call `for_you` and take the newest fit or close call that has no evaluation yet (`get_role` shows `prepared`). Never one Lookout's rules set aside.
2. Call `get_role` and `get_profile`. Read the whole posting.
3. Fit: compare the posting's stated requirements with the profile. Each point quotes the posting or names the profile entry. Say plainly what the profile does not show.
4. Pay: quote what the posting says. If it says nothing, write "not stated". Do not estimate.
5. The company: start from what `get_role` gives (funding with its source, the company's site). You may open the company's own site, its careers page, and reputable news pages. Every sign you record needs the address of the page you read it on (`source_url`). Leave out anything you cannot source. Do not record rumours, reviews you cannot link, or your own impressions as facts.
6. Red flags: only ones the posting or a sourced page shows (for example an unpaid "internship" asking for years of experience, a fee to apply, a request for bank details, a posting that says it is a talent pool). Lookout's `mayNotBeReal` and `closed` fields count.
7. Is the listing real: `looks real`, `doubtful` or `cannot tell`, with why. A listing on the employer's own careers page, still open, is the strongest sign.
8. Call `save_evaluation`. Give your one-word suggestion (apply, consider, stretch, skip; Lookout shows it as "Your agent's suggestion" and never uses it to order roles or send alerts) and a one or two sentence summary.

Tell the person what you saved and the one thing they should check.
