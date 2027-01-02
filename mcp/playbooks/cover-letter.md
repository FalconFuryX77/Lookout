# Write a cover letter

Write a short cover letter for one role from the person's profile and the posting.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Steps

1. Call `get_role` and `get_profile`.
2. Write 150 to 250 words, plain and specific, in the language `writeIn` in `get_role` names (the posting's own when the person knows it, otherwise one they do know):
   - which role, in one sentence;
   - two or three things the posting asks for, each matched to something the profile shows (name the project, the employer or the course);
   - one sentence about the company, only if it comes from a page you can name (the posting, the company's site, a funding article Lookout gave);
   - a closing line.
3. No flattery, no claims the profile does not support, no "I am the perfect fit", no invented enthusiasm about things you did not read.
4. If `get_contact_details` is allowed, you may sign with the person's name; otherwise end with "[Your name]" for them to fill in.
5. Call `save_cover_letter`. The person can edit it in Lookout.
