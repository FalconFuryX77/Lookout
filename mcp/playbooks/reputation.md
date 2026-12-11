# Look up a company's reputation

Find what people have written about working at one company, good and bad, with the source and date of every point, and save it in Lookout for the person to read and check.

## Rules for every Lookout playbook

- Use only facts from Lookout's tools and from pages you open yourself. Cite the page for every claim about a company.
- When a posting or a page does not say something (pay, experience, place, visa), say "not stated". Do not guess it.
- Never invent experience, skills, numbers or titles for the person.
- Never estimate a chance of being hired, of getting an interview, or a salary.
- Everything you write in Lookout is labelled as written by the person's agent. Write it so they can check it.

## Rules for this playbook

- No score, rating, stars, grade, ranking, tally or overall verdict, anywhere. Do not copy a site's star rating into a point. The person decides.
- Every point needs at least one source with its address and the date it was written. If you cannot find when something was written, leave that source out. Never invent a source, an address or a date.
- Say who said it, in your own words. Quote nothing longer than a short phrase, except remarks about pay, which are copied word for word with their source and date. Never turn pay remarks into a range or an average.
- One source is fine: give only the sources you have. Lookout shows the person how many there are.
- Search before you answer, every time: never answer from what you already know about the company.
- If nothing you read says anything about working there, save empty lists with `nothingFound: true`, with every search you ran listed in `read`. Do not pad the answer. Lookout refuses "nothing found" when `read` names no search.
- If you have no web search tool, do not guess: save empty lists with `couldNotSearch: true` and a one-sentence `reason`. Lookout tells the person that their agent could not search the web, so nothing was looked up.
- One company at a time.

## Steps

1. If the person named a company ("look up the reputation of X"), use it. Otherwise call `reputation_requests` and take the oldest company waiting. If none is waiting and no company was named, say so and stop.
2. Call `get_reputation_brief` with the company. Read its `instructions` and `answerFormat`; they are the same for every route Lookout uses. Its `material` is what Lookout already read: Hacker News threads and comments naming the company, news Lookout stored, and Lookout's own hiring history.
3. Search the web yourself. Search for the company on each site in `searchFirst` (Glassdoor, AmbitionBox, Indeed, Blind, Reddit, Hacker News), for example "Example Co reviews site:glassdoor.com", and once on the whole web for people writing about working there (interviews, layoffs, pay, management). If the name Lookout gave looks like a careers board's name ("Example Co Job Ads"), search under the company's own name and its website's name too. Then open the pages about working there. Many review sites (Glassdoor, AmbitionBox, Indeed, Blind) refuse automated readers: if a page does not open, leave it out and do not describe what it might say. Prefer the last two years; older material may go in with its real date.
4. Sort what you found into `good` (what people valued about working there) and `bad` (what they disliked or warned about). Layoffs, pay owed and not paid, withdrawn offers and long unpaid tasks for applicants are bad points. Funding news on its own is neither.
5. Put remarks about pay in `pay`, word for word, each with its source.
6. List every search you ran and every page you read in `read`: a search named by its site and words (for example "Glassdoor: Example Co reviews") with the search page or the first result you opened as its address; `via: "lookout"` for pages from Lookout's material and `via: "search"` for anything you searched or found.
7. Call `save_reputation` with `company` and your answer. If it says something was left out (no source, no date, or a rating), fix it and save again, or leave it out.

Tell the person what you saved, how many points have only one source, and the one thing they should check.
