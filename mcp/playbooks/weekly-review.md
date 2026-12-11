# Weekly review

Look back over the person's week in Lookout: what was applied to, what answered, and patterns worth knowing. Report facts and counts, not predictions.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Steps

1. `for_you` (page through it, using `total` and `pages`) and `search_roles` with `posted_within_days: 7` for what arrived this week, each role with its outcome (fit, close call, set aside).
2. For the roles in the pipeline (each role's `stage`), call `get_role` where you need detail. Count, for the week: saved, applied, contacted, interviewing, closed; and which applied roles have had a reply (a stage past Applied).
3. Patterns, as counts with the roles named: kinds of role applied to, places, work modes, companies' funding stage, the outcomes of the roles applied to (fit or close call), and which of those moved forward. With small numbers, say the numbers are too small to mean much.
4. Skills: which skills the applied roles named that the profile does not list (from each role's `skills`), with counts. No advice to learn anything unless the person asks.
5. What is waiting: close calls in `for_you` not yet read, packages in Approvals (`get_apply_rules` shows `approvedByPersonSoFar`; the person sees the list in Lookout), roles saved more than a week ago and not applied to.
6. Report in a short list. Do not estimate chances, and do not say why an employer did not answer.
