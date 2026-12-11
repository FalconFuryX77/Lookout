# Find new roles

Tell the person what is new in For you and worth their time.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Before recommending a role

- Lookout's fixed rules give every role one outcome for the person: a **fit** (no rule sets it aside and every fact it checks lines up), a **close call** (one fact is open; `why` names it) or **set aside** (a stated fact rules it out; `for_you` leaves these out). Never recommend or prepare a role that is set aside.
- A close call is not a recommendation until you have read the posting (`get_role`) for its open fact. Say what you found, quoting the posting.
- "You have h of the n skills it names" counts skills and nothing more. "Skills not known" means Lookout has too little of the posting's text; read it with `get_role`.
- The profile in Lookout (`get_profile`, and `get_contact_details`) is the only source of the person's details. Do not ask for their résumé or look for a résumé file; the one they imported comes with `get_cv_brief`.

## Steps

1. Call `for_you` (page through it while `more` is true). Fits come first, then close calls.
2. For each close call you would mention, call `get_role` and check its open fact against the posting.
3. Report to the person, briefly:
   - how many fits and close calls For you holds;
   - the newest fits first: title, company, place, and the skills sentence;
   - close calls you checked, each with its open fact and what the posting says about it.

Do not apply to anything in this playbook.
