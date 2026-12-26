# Experimental sources

Eight parts of Lookout are **experimental modules**. They are **switched off** in every copy of Lookout and stay off until the person using it switches them on, at their own discretion, in **Settings → Sources → Experimental sources**. Switching one on shows the site's terms first and asks for a yes.

| Switch | What it reads when on |
| --- | --- |
| **LinkedIn** | LinkedIn's public job search, the pages anyone sees logged out, for the searches you set in **Settings → LinkedIn searches**; and a role found only on LinkedIn is looked at again on its public page to see whether it still takes applications. |
| **YC company pages** | A YC company's public profile page on `ycombinator.com`: the roles listed there and the founders' names. |
| **Wellfound company pages** | A company's public jobs page on `wellfound.com`: role title, place, pay if shown, and the link. |
| **Amazon's careers site** (also covers Amazon's own websites in the search for contacts) | The roles on Amazon's public job search in the countries of your profile, and its remote ones: title, places, posted day, full text and the link. |
| **Apple's careers site** (also covers Apple's own websites in the search for contacts) | The roles on Apple's public job search in the countries of your profile, and its remote ones: title, places, posted time and the link, and each role's own page for its full text. |
| **Bessemer portfolio page** | `bvp.com/portfolio`, once a day: company names only. |
| **CRV portfolio page** | `crv.com/companies`, once a day: company names and their websites. |
| **Peak XV portfolio page** | The list of company pages in `peakxv.com/sitemap.xml`, once a day: company names only. |

Hacker News job posts and "Who is hiring" are not part of this: they are read through the [official Hacker News API](https://github.com/HackerNews/API), which Y Combinator publishes for that purpose.

## Why they are off by default

Because the sites' terms of use, as written, do not allow them. This file quotes those terms so nobody has to take our word for it. Read them in full before switching anything on; they may have changed since.

### LinkedIn

LinkedIn was read by default up to Lookout 2.4.2. From 3.0.0 it is off in a new copy of Lookout, with no searches set. A copy that already had LinkedIn searches keeps reading them, as if the person had switched it on, and says so once in its log; switch it off in Settings → Sources → Experimental sources.

From the [User Agreement](https://www.linkedin.com/legal/user-agreement) ("Effective on November 3, 2025"; read on 12 December 2026), section 8.2, "Don'ts". "You agree that you will not:"

> Develop, support or use software, devices, scripts, robots or any other means or processes

to scrape or copy the Services (the item names crawlers, browser plugins and add-ons as examples), and

> Use bots or other unauthorized automated methods to access the Services

LinkedIn's [robots.txt](https://www.linkedin.com/robots.txt) on the same day said in its header that automated access without LinkedIn's express permission is prohibited, and its rules for the named search engines disallow `/jobs-guest/`, the path the public job search loads its results from.

### Wellfound

From the [Talent General Terms](https://wellfound.com/terms) (marked "last updated on June 5, 2020"; read on 6 December 2026). Users agree not to:

> copy, disclose or distribute Content except as expressly permitted by the Terms (including through the use of automated or non-automated harvesting, collection or "scraping") or otherwise use the Site or Services for competitive purposes;

> use any automated system (including a spider, robot, or offline reader) to access the Site or Services in a manner that takes more bandwidth or produces greater load on Wellfound's network or servers than a human can reasonably produce in the same period of time by using a conventional on-line web browser

and

> You agree not to copy, distribute or disclose any Content contained on the Site or accessible through the Services unless we have given you express written permission to do so.

Wellfound's [robots.txt](https://wellfound.com/robots.txt) on the same day did not disallow company pages (`/company/…`); it disallows `/search`, sign-in and profile paths, which Lookout never requests.

### Y Combinator

From the [Terms of Use](https://www.ycombinator.com/legal/) (read on 6 December 2026), which cover "the Y Combinator website (including all subdomains)":

> Except as expressly authorized by Y Combinator, you agree not to modify, copy, frame, scrape, rent, lease, loan, sell, distribute or create derivative works based on the Site or the Site Content, in whole or in part

> In connection with your use of the Site you will not engage in or use any data mining, robots, scraping or similar data gathering or extraction methods.

Y Combinator's [robots.txt](https://www.ycombinator.com/robots.txt) on the same day allowed company profile pages and disallowed only `/companies?…` search queries, which Lookout never requests.

### Amazon

Amazon's job site, `www.amazon.jobs`, now sends visitors to `atoz.amazon`. The [Conditions of Use](https://atoz.amazon/en-us/conditions-of-use) there ("Last updated: June 22, 2026"; read on 23 December 2026) cover that site, so they cover its job search. They say the licence to use it does not include:

> any collection or use of any job postings, descriptions, or benefits-related information

or

> any use of data mining, robots, or similar data gathering and extraction tools

Lookout asks one address, `https://www.amazon.jobs/en/search.json`, which still answers with the list and needs no sign-in. The [robots.txt](https://www.amazon.jobs/robots.txt) there on the same day disallowed only `/internal` paths. The [robots.txt](https://atoz.amazon/robots.txt) of the new site disallows `/apis/` and `/assets/`, which Lookout never requests. If the old address stops answering, the row on the Sources page says so and nothing is read.

### Apple

Apple's [Website Terms of Use](https://www.apple.com/in/legal/terms/site.html) (updated 20 November 2009; read on 23 December 2026) cover apple.com and "all associated sites". They say:

> You may not use any "deep-link", "page-scrape", "robot", "spider" or other automatic device, program, algorithm or methodology, or any similar or equivalent manual process, to access, acquire, copy or monitor any portion of the Site or any Content

`jobs.apple.com` had no robots.txt on the same day: that address answered with Apple's "page not found".

### Bessemer Venture Partners

From the [Terms of Use](https://www.bvp.com/legal) ("Last revised on: May 8, 2023"; read on 7 December 2026). You agree not to:

> engage in spidering, "screen scraping," "database scraping," harvesting of e-mail addresses or other personal information, or any other automatic or unauthorized means of accessing, logging-in or registering on this Site, or obtaining lists of users or other information from or through this Site

Its [robots.txt](https://www.bvp.com/robots.txt) on the same day allowed the portfolio path.

### CRV

From the [Terms of Use](https://www.crv.com/terms-of-use) ("Effective date: April 22, 2026"; read on 7 December 2026). You will not use the services in a manner that:

> "Crawls," "scrapes," or "spiders" any page, data, or portion of or relating to the Services or Content (through use of manual or automated means);

> Copies or stores any significant portion of the Content;

Its [robots.txt](https://www.crv.com/robots.txt) on the same day allowed every path.

### Peak XV Partners

From the [legal page](https://www.peakxv.com/legal) ("Last updated: 2 April 2026"; read on 7 December 2026). You shall not:

> use any data scraping, robots, spiders, or similar data gathering and extraction tools to access the Website for any purpose, including indexing or commercially exploiting any portion of the Website

Its [robots.txt](https://www.peakxv.com/robots.txt) on the same day said "AI crawlers are permitted, including training crawlers. Content here is public marketing material; visibility is the point." and allowed every path. The two disagree; Lookout goes by the stricter one, the terms, and keeps this switch off.

### Not built: First Round Capital

First Round's [terms](https://firstround.com/terms) say "You may not 'crawl,' 'scrape,' or 'spider' any portion of the Site (through use of manual or automated means)", and its robots.txt asks AI agents by name not to read the site. Lookout has no module for it.

### Not built: Meta and TCS

Checked on 23 December 2026.

- **Meta:** its [robots.txt](https://www.metacareers.com/robots.txt) begins "Collection of data on Facebook through automated means is prohibited unless you have express written permission from Facebook", and its Automated Data Collection Terms (effective 7 October 2024) say "You will not engage in Automated Data Collection without first obtaining Meta’s express written permission".
- **TCS:** its careers portal (`ibegin.tcsapps.com`) answered every request that carried Lookout's own name with "Request Rejected". That is a refusal, so Lookout stopped there.

## Investor pages that are on by default

Lookout also reads ten investors' public portfolio pages once a day, to notice newly backed companies: South Park Commons, Andreessen Horowitz, Sequoia Capital, Accel, Index Ventures, Greylock, Union Square Ventures, SV Angel, Khosla Ventures and Founders Fund. These are **not** experimental: when their terms and robots.txt were read on 7 December 2026, none forbade automated reading (several have no terms of use at all). That is not the same as permission in writing, so here is what was found that comes closest:

- **Andreessen Horowitz**: content "should not be used, modified, or reproduced without our prior written consent."
- **Sequoia Capital**: "you may download and use Materials solely for your own personal information."
- **Accel**: no use "for public or commercial purposes without obtaining a license".
- **Index Ventures**: content "should not be reproduced without our prior written consent."
- **Founders Fund**: its robots.txt asks for 10 seconds between requests; Lookout makes one request a day.

Lookout keeps only a company's name and, where the page gives it, the company's own website. It keeps no descriptions, logos or people, and republishes nothing. This reading stops when **Find new boards and lists on my own** is switched off. Any of these firms can ask for its page to be dropped or moved behind a switch, the same way as below.

## Careers sites that are on by default

Lookout reads the public careers sites of Google and Microsoft, with no sign-in. These are **not** experimental: when their terms and robots.txt were read on 23 December 2026, neither forbade what Lookout does. That is not the same as permission in writing, so here is what was found:

- **Google:** its [terms](https://policies.google.com/terms) (effective 30 July 2026) forbid "using automated means to access content from any of our services in violation of the machine-readable instructions on our web pages (for example, robots.txt files …)". Its [robots.txt](https://www.google.com/robots.txt) allows the job search but not its further pages (addresses with `page=`). So Lookout reads only the first page of each search, 20 roles, and never asks for another.
- **Microsoft:** the [robots.txt](https://apply.careers.microsoft.com/robots.txt) of its careers site allows `/careers` and `/api/pcsx`, the address the site loads its own list from. Its [terms of use](https://www.microsoft.com/en-us/legal/terms-of-use) (last updated 7 February 2022) allow personal, non-commercial use, and mention scraping only for its AI services. They also say not to obtain anything "through any means not intentionally made available through the Services". The site limits how often it may be asked.

The limits built in: Google is asked once every 30 minutes for one search (up to four searches every third hour, and right after a country is added; one more in place of a search that did not work), plus at most two single roles. Microsoft is asked for one page every 10 minutes, however many countries your profile names, once more a minute and a half later if it refuses, and at most two single roles; the texts of its other roles are read three minutes apart. Every request carries Lookout's own name. A bot check, or a refusal (for Microsoft a second one in a row), is the answer: Lookout leaves the site alone (Google for 6 hours, longer each time it is refused again; Microsoft for 10 minutes, longer when that has happened more than three times in a row) and says so on the Sources page. Either site has its own switch there.

## Why they exist anyway

This is the author's reasoning, written down at the time (December 2026) so that it is on the record and not something worked out afterwards.

- **Lookout runs on one person's computer, for that one person's job search.** There is no server of ours in the middle. Nothing read from these sites is collected by us, sold, republished or shared with anyone. It stays in a file on the user's own disk.
- **It sends people to the site, not away from it.** Every role links back to the page it came from, and applying happens there: on Wellfound, with the YC company itself, or on the employer's own site. The only effect on those sites is more candidates reaching the roles their companies posted.
- **It asks no more of the site than a person would.** These terms are aimed, as we read them, at bulk scrapers that overload servers or copy a site wholesale to resell it or to build profiles of people. Lookout does none of that (see the limits below).
- **It is only public pages.** Nothing is logged in to. No account, cookie or key of the user's is used.

We think that is a fair, good-faith use by an individual. We also accept that it is **not what the terms say**, which is why these modules are off, labelled, and each person's own decision. This is not legal advice, and switching one on is at your own risk: the site could block your connection or object.

## Limits built into the code

- **Off unless switched on**, one switch per site, and the app asks before switching any of them on. An AI agent you connect cannot switch one on. (`boardAllowed` in `src/discovery.mjs`; checked by `npm test`.)
- **LinkedIn: only the searches you set**, at most 12, every 4 minutes, a pause between requests, and a 20-minute rest when LinkedIn says to slow down. Public pages only: no account, cookie or password is used or stored.
- **Wellfound: one page at a time**, never two within 30 seconds, and each company at most once every six hours, whatever polling speed is set.
- **Wellfound: only companies you add yourself, or whose own website links to their Wellfound page** and that Lookout has no other careers board for. Lookout does not crawl Wellfound's search, listings index or people's profiles.
- **Amazon: only the countries in your profile, and remote roles** (with no country set, the remote roles only) (found by searching for "Virtual", Amazon's word for them), taking turns, every 30 minutes: the first 100 roles, and once a day the rest of the list, at most five pages at a time and ten seconds apart, plus one request that asks whether up to 50 roles it no longer shows are still there. A refusal means six hours' rest, longer if it is refused again.
- **Apple: only the countries in your profile, and remote roles** (with no country set, the remote roles only) ("home office" there), taking turns, every 30 minutes: the first page of 20 roles, and once a day the rest of the list, two pages at a time, back to 60 days ago, with Apple's own list of internships beside it, to its end. New roles' own pages are read for their full text, at most one a minute, and one role a pass that the list no longer shows is looked at to see whether it is still there. Requests in one pass are 20 seconds apart. A refusal means six hours' rest, longer if it is refused again.
- **Nothing at all is asked of Amazon's or Apple's careers site while its switch is off.** The check sits where every request leaves Lookout, so it also covers a list's short link that leads there and the reading of posting texts. (`closedSite` in `src/careers.mjs`, used by `src/netguard.mjs`; checked by `npm test` with the whole app running.)
- **The same two switches cover those companies' other websites when Lookout looks for a company's contacts or careers board.** While Amazon's is off, Lookout does not read amazon.com, its country shops, aboutamazon.com or aws.amazon.com for that, and while Apple's is off it does not read apple.com, not even when another address leads there; the role's contacts then say so. What other companies keep on Amazon's and Apple's services is read as before: sites on `amazonaws.com` or `cloudfront.net`, and an app's or a podcast's page on `apps.apple.com` or `podcasts.apple.com`. So is a link of your own that you ask Lookout to read. Links you click open in your browser either way.
- **Honest name.** Requests to YC, Wellfound, Amazon, Apple and the investor pages say they come from Lookout (`Lookout/<version> (personal job-search tracker; links back to sources)`, with the version from Lookout's `package.json`, such as `Lookout/3.0.0`), not from a browser. LinkedIn's public pages are asked for with an ordinary browser's user agent, as in every earlier version.
- **A bot check is the answer.** If one of these sites responds with a security or browser check, Lookout reports it and stops reading that page. It never retries in disguise and never works around a check.
- **Only what is listed above is kept:** role title, place, pay, link and, for YC, the founders' names shown on the company's own profile.
- **Investor pages: one request per site per day**, sites at least 15 seconds apart. If a page stops holding a list Lookout understands (a bot check, a new layout), it is reported as an error and nothing is counted as new.

## If you are one of these sites

If you would rather Lookout did not offer this, open an issue or write to the repository owner and the module for your site will be removed. No argument, and no need to explain. If you would be willing to allow it, or to say what pace and pages are acceptable, that would be even better, and the code will follow whatever you set.
