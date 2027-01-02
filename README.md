<p align="center"><img src="public/logo.svg" width="88" alt="Lookout logo"></p>

<h1 align="center">Lookout</h1>

<p align="center"><b>Find startup jobs and internships minutes after they're posted, before the job boards do.</b><br>
A local, near-real-time job scanner that watches freshly funded startups, deduplicates every source,<br>matches roles to the skills your résumé, LinkedIn and GitHub show, finds who to contact, and pushes matches to your phone.</p>

<p align="center"><a href="https://falconfuryx77.github.io/Lookout/">Website</a> · <a href="https://github.com/FalconFuryX77/Lookout/releases/latest">Download for Windows</a> · <a href="#browser-extension">Browser extension</a></p>

<p align="center"><a href="https://falconfuryx77.github.io/Lookout/#demo"><img src="docs/img/demo-poster.jpg" width="760" alt="Watch the demo of Lookout"></a><br>
<sub>A two-minute demo, recorded in the real app with a made-up profile. <a href="docs/video/lookout-demo.mp4">Download the MP4</a></sub></p>

---

## Contents

- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [Phone alerts](#phone-alerts)
- [How it finds jobs early](#how-it-finds-jobs-early)
- [It finds new sources on its own](#it-finds-new-sources-on-its-own)
- [Profiles and your résumé](#profiles-and-your-résumé)
- [Browsing](#browsing)
- [Your own AI agent](#your-own-ai-agent)
- [Filtering and saved views](#filtering-and-saved-views)
- [Who to contact](#who-to-contact)
- [Memory and storage](#memory-and-storage)
- [Deduplication and freshness](#deduplication-and-freshness)
- [Listings that may not be real](#listings-that-may-not-be-real)
- [Computer science first](#computer-science-first)
- [Updates](#updates)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Project structure](#project-structure)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Browser extension](#browser-extension)
- [Security](#security)
- [Privacy and limits](#privacy-and-limits)
- [License](#license)

---

## What it does

- **Watches companies directly.** Lookout polls company careers boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Oracle, Workday on `myworkdaysite.com`) every 1–60 minutes, faster for startups that just raised money. It also reads Google's and Microsoft's own careers sites, and Amazon's and Apple's if you switch those [experimental sources](EXPERIMENTAL.md) on.
- **Links funding to hiring.** Startups that just raised a seed or Series A round (from TechCrunch, Crunchbase, Inc42, Entrackr, YourStory, Google News and the latest YC batches) get their careers board found and watched automatically. It also reads ten investors' public portfolio pages once a day for newly backed companies ([which ones, and what their terms say](EXPERIMENTAL.md#investor-pages-that-are-on-by-default)).
- **Says who is likely to hire soon.** The Signals page lists companies that raised money and have not posted yet, with the plain reasons. Odds are shown only once Lookout has watched enough funded companies to count them, and every prediction is written down and later marked right or wrong, so the app shows its own hit rate. It never guesses what a posting will ask for.
- **Covers aggregators too.** It also reads HN "Who is hiring", HN YC job posts, Simplify/vanshb03 GitHub lists, InternScan, Startup.jobs, Remote OK, We Work Remotely, Himalayas, Jobicy, Arbeitnow and Remotive.
- **Grows its own coverage, or uses yours.** It harvests new careers boards from every link it sees and finds new GitHub job lists on its own. You can turn that off, start from the starter list, and share your best boards with friends as a file.
- **Shows each role once, with the most direct link.** Roles are deduplicated across all sources, short links are followed, and Apply opens the employer's own listing whenever one is known.
- **Computer science first.** It keeps roles in computing and its applications (software, AI, data, security, infrastructure, robotics, embedded, chips, quant) and skips other fields, unless you choose every field. New niches are recognised by the skills a posting asks for, and the Signals page shows which niches are rising.
- **Weeds out listings that aren't real openings.** When an employer takes a role down, it leaves Lookout within about 20 minutes, and copies of it on other sites stay out. Talent pools, general applications and roles taken down then posted again are hidden, with the reason, unless you ask to see them.
- **Filters deeply.** Filter by field, 30+ role types, years of experience, visa sponsorship, work mode, location, pay, degree, internship term, funding stage, skills and more. Save any combination as a view.
- **Alerts you.** Phone alerts (ntfy) fire the moment a role matching a saved view appears, and each view can alert a different phone.
- **Matches you.** Import your résumé (read locally) and Lookout's fixed rules give every role one outcome for you: it fits, it is a close call (one fact is open, named), or it is set aside (a stated fact rules it out, quoted). Each role also says "You have 3 of the 6 skills it names" and which ones are not on your profile.
- **Briefs you.** Open it and one panel says how many roles are new in the last hour and today, which ones suit you best this week, and which applications have gone quiet.
- **Checks other sites too.** A browser extension compares any job page with your profile and saves it to your pipeline.
- **Helps you reach out.** It finds published contacts (job post, company site, GitHub org, and YC founders when that [experimental source](EXPERIMENTAL.md) is on), drafts a personalised outreach email, and points you to the company on Wellfound with a short note ready to paste.
- **Works with your own AI agent.** Connect Claude Code, Cursor, Gemini CLI or Codex through MCP (see [Your own AI agent](#your-own-ai-agent)): it reads For you with each role's outcome, writes evaluations, tailored CVs checked line by line against your profile, cover letters and a form's answers, and prepares applications that wait in **Approvals** for your yes, or, only if you choose Apply for me, sends them within your limits.
- **Tracks your search.** Drag roles across a pipeline board (saved, applied, contacted, interviewing, closed), keep notes on each, and get a nudge when an application has had no reply for a week.
- **Stays current.** New company boards (rebuilt every month from Common Crawl) and words for new kinds of work arrive from GitHub once a day, and the app tells you when a new version is out.
- **Stays on your machine.** Everything is stored locally in one database file you can back up with one click.

## Download

Get the latest Windows build from the [Releases page](https://github.com/FalconFuryX77/Lookout/releases/latest): download `Lookout-windows.zip`, unzip it anywhere, and double-click `Lookout.exe`. The browser extension is inside, in the `extension` folder (also attached on its own as `Lookout-extension.zip`). The landing page for the project is in [`docs/`](docs/index.html).

## Quick start

**Requirements:** Windows 10/11 and the Microsoft Edge WebView2 runtime (preinstalled on Windows 11). From version 2.4 the Windows download carries its own Node.js in `runtime\`, so there is nothing else to install. Running from source (Option B, or on Mac and Linux) needs [Node.js 22.13 or newer](https://nodejs.org); Node.js 20 still works, but keeps your data in a JSON file instead of the database. There are no npm packages to install.

### Option A: Windows app (recommended)

Double-click **`Lookout.exe`**, or the **Lookout** shortcut on your Desktop.

- It shows "Starting Lookout…" while the scanner loads your saved data (a few seconds), then opens the app, filling the screen.
- Listings, company pages and other links open in your default browser, and email drafts in your mail app, never in a second Lookout window.
- Closing the window keeps scanning in the background. Use the tray icon to reopen it, or **Exit Lookout** to stop: the scanner saves what changed and closes. Shutting Windows down does the same.
- To put shortcuts on the Desktop and start Lookout automatically at sign-in, run once:

```powershell
.\setup-desktop.ps1
```

`.\setup-desktop.ps1 -Uninstall` removes the shortcuts.

### Option B: in your browser

```powershell
npm start
```

Then open <http://127.0.0.1:4173>.

Lookout only scans while it's running, so keep the computer awake if you want around-the-clock alerts.

## Phone alerts

1. Install **ntfy** (free on [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy) and [iOS](https://apps.apple.com/app/ntfy/id1625396347)). Subscribe to a long, hard-to-guess topic name.
2. In Lookout, open **Settings → Phone alerts**, enter the same topic, and press **Send test push**.
3. In **Settings → Profile**, set the country you live in. Without it Lookout cannot tell where you may work, and sends no alerts for roles that fit.

**What alerts you.** A new role that clearly fits your profile, in a country where you may work; one that a rule of yours says to alert on; and a new match of any saved view whose **bell** is on. Close calls never alert. **Settings → How roles are chosen** decides what fits (see [For you and How roles are chosen](#for-you-and-how-roles-are-chosen)), and each alert records why it was sent.

**Bells.** Click the bell next to a saved view and choose **My phone**. A role that your profile's rules set aside is not sent by a bell either, except that a view naming a country in its filters also sends that country's roles.

**When.** At most one alert with sound an hour and three a day; the rest come in one roundup at 7 pm. Change the number (0 means no limit) and set quiet hours in **Settings → When to alert**.

**Sending a view to someone else.** Each view has its own alert destination. Click its bell and pick **A separate channel**, then enter either a topic name (`lookout-aisha-7fk2`, on your ntfy server) or a full address (`https://ntfy.sh/lookout-aisha-7fk2`). That person subscribes to the same name in their ntfy app. The view still follows your own profile's rules. To send somebody the roles that fit them, give them a profile of their own in Lookout, with its own topic. A role that matches several views is sent once per channel. Quiet hours only mute your own phone.

### LinkedIn

LinkedIn is an [experimental source](EXPERIMENTAL.md): **off** in a new copy of Lookout, with no searches set, because automated access is against LinkedIn's terms of use. Switch it on yourself in **Settings → Sources → Experimental sources** (Lookout shows LinkedIn's terms first and asks), then add searches. A copy that already had LinkedIn searches before 3.0.0 keeps reading them, as if you had switched it on.

When it is on, Lookout reads LinkedIn's **public** job search, the pages anyone sees logged out. It needs no account, cookie or password, and none is ever stored. Set your searches in **Settings → LinkedIn searches**, one per line as `keywords | location` (add `| remote` for remote-only). It checks every 4 minutes, asks only for roles posted in the last 3 hours, and reads the newest first, so a new role usually shows up within minutes of LinkedIn listing it. A slower sweep of the last day (about every half hour) fills in anything posted while your computer was off. Each new role's full description is fetched once; a role that is already closed when it is found is skipped. Roles found only on LinkedIn are looked at again from time to time, so one that stops taking applications leaves the list (see [Listings that may not be real](#listings-that-may-not-be-real)).

Phone alerts for LinkedIn are only sent for roles posted in the last two hours; older ones still appear in the app. Each alert says how old the posting was when it was sent ("Posted 12 min ago").

This is deliberately gentle: a few searches, small pages, a pause between requests. LinkedIn rate-limits anonymous traffic, so if it starts refusing, Lookout backs off and tries again later. Automated access is against LinkedIn's terms of use; that is your call to make. Switch it off again in Settings → Sources → Experimental sources, or clear the box.

Each alert has **Open listing** and **Email** buttons. If a scan finds more than 4 matches at once, they arrive as a single digest. **Settings → When to alert** paces them: at most one alert with sound an hour, a daily number of alerts with sound (the rest come in a roundup at 7 pm), and optional quiet hours (off unless you set them, for example `23:30-07:00`; what waits comes in one roundup when they end). Nothing is dropped. **How loud** sets each kind of alert on ntfy's five steps, Min to Max.

**Away from home.** **Settings → Other devices** lets a phone on the same Wi-Fi open Lookout. To reach it from anywhere, run a tunnel program of your own on this computer (for example `cloudflared tunnel --url http://127.0.0.1:4173` or `ngrok http 4173`) and paste its https address there; Lookout checks it leads back to Lookout and shows the phone link and a QR code. Lookout does not include a tunnel. This has been tested with a stand-in, not with every tunnel program or phone.

With an ngrok address (ending in `ngrok-free.app`, `ngrok-free.dev`, `ngrok.app`, `ngrok.dev` or `ngrok.io`), Lookout now starts the tunnel itself: once the address is saved, **Start my tunnel when Lookout opens** in Settings → Other devices is on, and every time Lookout opens it runs `ngrok http <port> --url <your address>`, starts it again if it stops, and stops it when Lookout closes. ngrok must be installed and signed in once (`ngrok config add-authtoken`); Lookout never sees the token. If ngrok is already running for that address, Lookout leaves it alone. Other tunnel programs you still start yourself.

Alerts only fire for genuinely new roles. Startup imports and old listings never buzz your phone.

> Anyone who guesses a topic name on public ntfy.sh can read it. Use a long random name, or run your own ntfy server and add an access token in Settings.

## How it finds jobs early

```mermaid
flowchart LR
  F[Funding news<br/>TechCrunch, Crunchbase,<br/>Inc42, Entrackr, YourStory,<br/>Google News, YC batches] --> C[Company<br/>found]
  L[Every link seen in<br/>listings & HN posts] --> B
  C -->|careers page links to its ATS| B[(Careers board<br/>watched)]
  B -->|polled every 1–60 min| N[New role]
  A[Aggregators &<br/>GitHub lists] --> N
  N --> D{Dedupe +<br/>enrich}
  D --> V[Your saved views]
  V -->|match| P[Phone push<br/>+ desktop toast]
```

The fastest signal is the company's own careers board: a role appears there before any aggregator copies it. So Lookout's main pipeline is **funding → careers board → alert**. A startup that raises a round is detected from the news, its board is found through its website, and that board is then checked every 2 minutes.

| Source | What | Checked every |
|---|---|---|
| Company careers boards | Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee; YC company pages only when that [experimental source](EXPERIMENTAL.md) is on | 1 min (you added it), 2 min (just raised), 3 min (posting actively), 10–30 min (quiet), 60 min (YC pages) |
| Big employers' own careers sites | Google and Microsoft; Amazon and Apple only when those [experimental sources](EXPERIMENTAL.md) are on. Read for the countries in your profile | Google, Amazon and Apple 30 min, Microsoft 10 min |
| Funding signals | TechCrunch (Venture, Startups), Crunchbase News, Entrackr, Inc42, YourStory, Google News (seed/Series A, India), yc-oss batch and hiring data | 5 min (YC data every 6 h) |
| Founder-posted roles | HN "Who is hiring" (new comments only), HN YC job posts | 1 min |
| Curated GitHub lists | SimplifyJobs internships and new grad, vanshb03, India Tech Internships, plus lists Lookout discovers | 2–5 min |
| India internships | InternScan India and US | 30 min (the source itself refreshes daily) |
| Job boards | Startup.jobs, Remote OK, We Work Remotely, Himalayas, Jobicy, Arbeitnow, Remotive | 2 min – 6 h, within each API's terms |

## It finds new sources on its own

- **Board harvesting.** Every link Lookout sees (list rows, HN posts, company sites) is checked for a careers board, and each new one is polled directly from then on. It typically watches about 1,800 boards within the first hour.
- **Slowing down when asked.** All requests to one careers platform (Greenhouse, Lever, Ashby, Workable, SmartRecruiters) share one pace. When a platform answers "too many requests", nothing more is asked of it for a while (as long as it says, or 2 minutes, doubling up to an hour), its boards keep their place, Sources says when they are read again, and Lookout asks that platform more slowly from then on. A list that keeps failing is asked less and less, and one found on GitHub whose file has been gone for a day is dropped.
- **GitHub list discovery.** Every 6 hours it searches GitHub for new internship and new-grad lists. A list is added only if most of its rows are dated and it isn't more than 70% duplicates. Lists that stop contributing unique roles are retired automatically.
- **Adaptive polling.** Boards that just raised money or are actively posting get checked more often. Boards that keep failing back off, and dead ones are dropped.
- **Verified ownership only.** A board is attached to a company only when the company's own website links to it. Board names are never guessed from company names, because generic names like "elite" belong to unrelated companies.
- **Yield tracking.** The **Sources** page shows each source's unique contribution, boards grouped by polling speed, where new sources came from, and a running discovery log. Each source has an on/off switch there.
- **Platforms read directly:** Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Oracle Cloud recruiting, and Workday sites on `myworkdaysite.com`. Workday's main domain (`myworkdayjobs.com`) puts a browser security check in front of automated requests, so those companies are only seen when a list or job board carries their roles.
- **Big employers' own careers sites.** Google, Microsoft, Amazon and Apple use none of those platforms, so each has its own reader and its own row on the **Sources** page, which says in words how much of the site Lookout sees. Lookout reads them for **the country you live in and the countries you may also work in** (Settings → Profile), for every profile on the computer. A changed country is read at the site's next turn, with no restart; until then the row says "Not read yet". More countries do not mean more requests: they take turns, so each is read less often. The country you live in stays ahead of the others, and the row says roughly how often each is read: with 21 countries, the most a profile can name, the newest roles where you live are read about every two hours, those of each other country about every 10 to 13 hours, and the remote roles about every three hours (on Google about every six to eight). An employer that is not in your country is a normal case: the row says that it lists nothing there now, or that its job search does not know the country, and the rest is read all the same. If one country's list cannot be read, the others go on and the row names it. With no country in any profile, only the remote roles are read, and the row says why. **Remote roles are read wherever they are**, on all four sites, and keep the places the site limits them to: a role open to people working from home in Poland is not shown to someone in India as open to them.
  - **Google:** its rules for automated readers do not allow turning the pages of its job search, so Lookout reads the newest 20 roles of each search: your country, internships there, early career there, and remote anywhere. If more than 20 roles go up in a country between two reads, some are missed, and the row says so. For a small country that is every role (17 of 17 in Germany when tested); for the United States it is the newest 20 of about 1,500, and the internships and early career roles beside them.
  - **Microsoft:** its site answers about half the reads of its list with "try again later" (14 of 26 when this was tested), so Lookout asks for one page of 10 every 10 minutes, and once more a minute and a half later if it is refused. The first read of a country's list, newest first, can take a day for about 200 roles (India), and several days for the United States (about 1,100); after that a new role usually shows within an hour or so, and the whole list is read again as often as that pace allows. A role's full text can arrive a while after the role itself.
  - **Amazon** is an [experimental source](EXPERIMENTAL.md#amazon), **off** until you switch it on, because Amazon's terms do not allow automated reading. When on, Lookout reads your country's roles with their full text: the first 100 every 30 minutes and the whole list once a day. The first full read takes about two and a half hours for 2,000 roles (India) and about 13 hours for the United States, where Amazon gives out only the first 10,000 of its roles; the row says so, and Amazon's own list of internships is then read beside it. A role Lookout is not sure is computing work is left out when Amazon's own category for it is plainly other work, such as warehouses, sales or human resources; one Lookout reads as computing never is. The row says how many were left out, and choosing **Every field** in Settings keeps them.
  - **Apple** is an [experimental source](EXPERIMENTAL.md#apple) too, **off** until you switch it on, for the same reason. When on, Lookout reads the first page of your country's roles every 30 minutes, and once a day the whole list back to 60 days ago and Apple's own list of internships to its end; the first full read took half an hour for India when tested, and takes about a day for the United States. A role's full text comes from its own page, one a minute, so it can arrive later than the role. A few shop roles that Apple keeps open all year show no posted date, because the list gives the moment it was opened instead.
  - The Amazon and Apple switches also cover the search for contacts: while one is off, Lookout does not read that company's own websites, and the role says so.
  - When a site refuses a read, its row says **Waiting**, why, and until when. Lookout leaves it alone until then. What Google and Microsoft allow is in [EXPERIMENTAL.md](EXPERIMENTAL.md#careers-sites-that-are-on-by-default).

### Your own boards and lists (Settings → Sources)

- **Find new boards and lists on my own** turns all of the discovery above on or off. Off means Lookout keeps exactly the boards and lists you have, plus any you add.
- **How often to check:** *Auto* (busy boards every 1–3 minutes, quiet ones hourly), *Saver* (every 30 minutes to 2 hours) or *Slow* (every 6 to 24 hours). Slower means fewer requests and less battery, but later alerts.
- **Starter list:** about 6,000 careers boards with computer-science roles open and 8 community lists, rebuilt every month from Common Crawl and community lists, offered as a one-click suggestion on a new install. It is rebuilt from public discoveries only with `node starter/make-starter.mjs`.
- **Share your list:** *Export* saves your boards and lists as a file, either everything or only the boards that produced roles matching your saved views or pipeline. The file holds no profile, pipeline or alert settings. *Import* adds a file someone sent you; *Remove all* clears everything first if you want to start from someone else's list alone.

The file is plain JSON, easy to read and edit by hand:

```json
{
  "lookout": "sources", "version": 1, "name": "ML internships, India",
  "boards": [ { "platform": "greenhouse", "board": "stripe", "company": "Stripe" } ],
  "lists":  [ { "repo": "SimplifyJobs/Summer2027-Internships", "name": "Simplify internships" } ]
}
```

`platform` is one of `greenhouse`, `lever`, `ashby`, `workable`, `smartrecruiters`, `recruitee`, `yc`, `oracle`, `workday`. A list that isn't built into Lookout also needs a `url` on `raw.githubusercontent.com`; lists are only ever read from GitHub.

## Profiles and your résumé

**Settings → Profile** is where Lookout learns who it is searching for.

- **Import your résumé** (PDF, Word .docx, or pasted text). It is read on your computer by the scanner itself and not sent anywhere. Lookout pulls out your name, links, skills, education, experience and years of experience, saves them to the profile, and you can edit any of it afterwards. Scanned or image-only PDFs have no text to read; paste the text instead.
- **Skills** are split into technical ones (languages, frameworks, tools, engineering disciplines) and general ones ("Sales", "Operations", "Communication"). Technical skills are shown first. Both kinds count: a role that names Python, Java, Operations and Partnerships asks for four skills, and "Operations" is had only when it is on your profile.
- **Matching.** Each role says how it lines up with your profile: **Fits**, **Close call** (one fact is open, and it says which) or **Set aside** (a stated fact rules it out, quoted; it stays in Jobs with the reason, and a role in a country where you may not work says "Outside" and your country). Each also says "You have 7 of the 12 skills it names. Not on your profile: ...", with a skill named only as nice to have marked so; a posting naming fewer than three says "Names few skills", and one whose text Lookout does not have says "Skills not known" (for a role a list gave only a title for, Lookout reads the posting's own text later, a few at a time, and the count follows). There is no 0 to 100 number. The list sorts two ways (the sort button next to the filters):
  - **Newest:** most recently posted first, grouped by hour, day and week.
  - **Best match:** roles that fit first, then close calls, then roles set aside; inside each, your kinds of work first, then roles whose place and skills are known, then fresher ones and ones naming more of your skills.

  Roles you have already applied to or closed drop to the bottom of Best match. **Filters → Skills → My skills** ticks every technical skill on your profile in one click.

  In every sort, a company with several roles in the list (Jobs, For you, saved views, search) shows once, where its first role sorts, with a line under it such as "7 more roles at Stripe, 2 new" that opens the rest in place. Up and Down stop at that line and Enter opens it; a link to a folded role opens its company. The header still counts roles: "63 roles at 41 companies".
- **Education** is a list of entries: each degree or school is one row that opens to its level, subject, school or board, years, grade and "Still studying", with **Add education** and Remove. An education table in a résumé gives one entry per row. Your citizenship is a dropdown. The countries you may also work in, the countries where you need visa sponsorship and your languages are chips you add from a dropdown. Application forms are answered from the first two for the country each question asks about, and a line under them says what forms will be told; a country on neither list is left to you. Your agent can fix an entry too ("fix my education in Lookout"), each change listed with an Undo.
- **Your links.** Separate boxes for GitHub, LinkedIn, your portfolio or personal site, and any other links (Kaggle, Hugging Face, LeetCode, Devpost, a blog). Importing a résumé fills them from the links in it.
- **Scan my links** reads those links on your computer and shows what your own work says about your skills:
  - **GitHub:** each repository's languages, the libraries in its dependency files (`package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, Gradle/Maven, `pubspec.yaml`, ...) and tell-tale files (Dockerfiles, CI workflows, Terraform, Kubernetes). No login needed; GitHub allows 60 requests an hour without one, about 25 repositories. A token in **Settings → Reading your links** lifts that.
  - **Your site:** up to 10 pages, one link deep, respecting `robots.txt`; skills listed under a "Skills" or "Tech stack" heading count more than passing mentions, and project repositories it links to are read too.
  - **Other links:** that page only. Pages that ask for a human check are left alone; open them in your browser and use the extension there.
  - **LinkedIn** is never read (it needs your login). On your LinkedIn profile choose **More → Save to PDF** and use **Import LinkedIn PDF**; it adds its skills and roles to the profile rather than replacing the résumé's.
- **Skill strength.** After a scan each skill is **strong** (your recent code uses it), **working** (listed, or shown once) or **familiar** (shows up rarely or long ago); hover a skill to see why. Skills your work shows but your profile doesn't list are offered as suggestions to add or dismiss. Nothing is added without you. Best match counts strong skills fully and listed-only ones a little less. Tick **Scan again once a week** to keep it current.
- **Projects found** lists your most substantial recent repositories with the stack each uses, ready to add to your projects.
- **Best match learns from you.** Once you have saved or applied to 5 roles and acted on 15, a small model in the app learns what you go for (field, stage, remote or not, visa, pay listed, skill fit) from what you save, apply to and hide, and uses it only to order roles that are otherwise level in Best match; it never moves a close call above a fit. It never looks at posting dates, runs in the app window, and can be turned off in Settings.
- **Several profiles.** Use one per person sharing the computer, or one per kind of role you are going for. Each profile has its own résumé, skills, saved views, pipeline, blocked companies and phone alerts (ntfy server, topic, token, quiet hours). Switch from the name at the bottom of the sidebar. Alerts keep going out for every profile's views, whichever one is open, each to its own profile's phone. A new profile starts with no topic, so it sends nothing until you give it one. Phone settings, sources and the job list itself are shared.

## Browsing

Rows on the left, the selected role on the right. Each row shows the title, company, location and up to three facts (pay, visa, experience, remote, funding), and on the right how many of the skills it names you have ("3 of 6") or where the role is in your pipeline. A role that is not a plain fit says so under its facts (Close call, Set aside, or Outside and your country).

- **Grouped by freshness.** Sorted by newest, the list is split into Last hour, Today, This week and Earlier. "Last hour" means a posting time known to the minute; a role that only carries today's date goes under Today.
- **Save or hide from the list.** The two buttons sit at the end of every row, with Undo for a hide. Messages and their Undo appear in a strip under the screen, so nothing is ever covered.
- **The briefing.** With no role open, the right side shows how many roles are new in the last hour and today (click a number to filter to them), the roles that fit you this week, applications with no reply for a week, and any setup steps you have left.
- **A role.** How it lines up with your profile (fits, close call or set aside, with why, and the skills sentence), then the facts (including how soon after posting Lookout found it), requirements, skills, contacts, your progress as five steps from Saved to Closed, the sources it was seen on, other roles at the same company, and the full posting set as headings, paragraphs and lists.
- **Did you apply?** Open a listing with Apply and, when you come back to the window, Lookout asks whether to mark it applied.
- **Pipeline.** Five columns you can drag cards between. A card shows your note and how long it has been in that step; anything applied to or contacted more than a week ago is marked "Follow up?".
- **On a phone** (through **Settings → Other devices**), the screens sit behind a tab bar at the bottom, tables become cards, and the pipeline swipes sideways.

**Settings → Appearance** has the theme (System, Light, Dark, and a high-contrast light and dark), your own accent colour (moved lighter or darker if needed so it stays readable on the theme), density (comfortable or compact), and switches that take For you, Signals, Pipeline, Sources or Saved views out of the sidebar. The look is warm paper and ink: a serif for titles and the computer's own sans for text. No font is downloaded, so text stays sharp at every zoom and the window asks nothing of Google; company logos still come from DuckDuckGo. Text is at least 4.5:1 against what it sits on in every theme (7:1 in the high-contrast ones), and every control's outline at least 3:1. A Paper or Slate theme chosen in an earlier version opens as Light or Dark. **Size** makes everything smaller or larger (Ctrl + and Ctrl − work too, and the Lookout window remembers it) and **Font** offers Classic, All sans, All serif or Mono accents, all from fonts already on the computer. The window's title bar and loading screen follow the theme, and a paired browser extension follows the app's theme, accent and font. **Settings → Guide** explains every screen with a numbered picture.

### For you and How roles are chosen

**For you**, at the top of the sidebar, holds the roles that fit the open profile and the close calls: fits of the last 14 days, close calls of the last 14 days, older fits, then roles with two or more facts open. Inside each, your kinds of work come first. A line at the top says how many fit and how many are close calls out of how many on file, with **Show more** and **Show all**; Jobs still lists every role. When your profile lacks a fact a rule needs (the country you live in, most of all), one line at the top says so and how many roles it could not check.

**Settings → How roles are chosen** holds your limits, per profile. No AI judges roles: Lookout's fixed rules set a role aside only on a stated fact (a place where you may not work, other graduation years, the right to work, a citizenship or security clearance, a required degree or language, more years than you allow, a senior title with no years stated above your experience, an internship or entry role below it, a title you always hide, a kind of work you removed, or none of three or more required skills). Years above yours (2 at first: exactly that many is a close call), titles you always hide, I want remote roles, Also show roles in other countries, Show internships anyway and Hide unpaid roles can all be changed. Your country, the other countries you may work in, your citizenship and your languages are in Profile.

**Your keywords and your rules** (Settings) come after Lookout's own rules. **Also look for** shows a role with one of your words, and lets it alert, even when it is not computing work; **Never show** sets such a role aside. Your own rules say "if a role has this, and not that, then treat it as a fit, set it aside, put it first or last, alert at a loudness, never alert, label it, or allow or forbid Apply for me", each with **Try it** over the stored roles first. Every role a keyword or rule changed says so in words. Lookout's own rules are listed there too, each with a switch and its numbers. The format is in [`RULES-FORMAT.md`](RULES-FORMAT.md).

Lookout itself needs no account and no key. AI is optional: your own Google Gemini key in **Settings → AI**, or your own coding agent ([Your own AI agent](#your-own-ai-agent)). With a key, a company's name and what Lookout already read about it go to Google when you look up its reputation; your résumé and profile are never sent, and no AI judges roles; with no key nothing goes to any AI service. On Google's free tier, Google may use what is sent to improve its products. An AI agent you connect is your own, under its own terms, and may be a paid product.

## Your own AI agent

If you use an AI coding agent, connect it in **Settings → AI → Connect your agent**. The card shows the command that works on your computer:

```
<node> "<Lookout folder>/bin/lookout.mjs" connect
```

`<node>` is the Node.js that runs Lookout: plain `node` when that is the one your terminal finds, otherwise its full path (in the Windows download, `<Lookout folder>\runtime\node.exe`, so nothing else needs installing; a path with a space starts with `&` for PowerShell). (`npx lookout connect` will be the short form once Lookout is published to npm; it is not published yet.) The command finds Claude Code, Cursor, Gemini CLI and Codex by their settings files, shows what it will change, backs each file up, and adds one MCP server, `mcp/server.mjs`. Restart the agent and ask it to "check Lookout". Your agent may use your contact details to fill forms unless you switch that off in Settings, AI (or connect with `--contact no`). `--print` shows the entry without writing; `--remove` undoes it; `lookout status` and `lookout start` do what they say.

The agent then works inside Lookout with your own account and limits: it reads For you and every role, with each company fact's source; each role comes with the outcome Lookout's rules gave it; it writes evaluations, tailored CVs (every line must name the entry of your profile, or the part of the résumé you imported, that it came from; a line Lookout cannot find there is flagged and left out of the PDF until you confirm it), cover letters and a form's answers, all labelled as its own; and it puts applications in **Approvals**. Settings → **Applying** decides the rest: **Ask me first** (default) or **Apply for me** (beta), with limits (only roles that fit by Lookout's rules, 5 a day, the first few always to you if you set a number, Pause). The sending itself is done by Lookout's browser extension, in your own browser, once you let it act by itself: with Ask me first, **Approve and fill** opens the form, the extension fills it and attaches the tailored CV, and you press Submit; with Apply for me, a role you press **Apply for me** on (and a role your agent prepared that fits) is filled and sent with no approval step. Lookout opens one form at a time; at a sign-in or a check the extension stops, tells you on the page and in Approvals, and carries on by itself afterwards. The connector always stops at a sign-in, a bot check, a question your profile cannot answer, or anything asking for a password, code, payment or ID, and never works around a bot check. Approvals also keeps **Everything sent**. Tools (35), playbooks (12) and the by-hand setup for each agent: [`mcp/README.md`](mcp/README.md).

**Tailored CVs.** In a role, **What goes on the CV** says who chooses: **Agent decides**, **Agent assists** (your picks are a suggestion, and the agent's note names anything it left out) or **You decide** (exactly the projects, jobs and skills you tick). The default is in Settings → Profile, where you can also set your own **CV template** (a CV file of yours, kept on this computer); the agent then reproduces its look as closely as it can, and every fact still comes from your profile.

**Cover letters.** A letter your agent wrote is in the role too: edit it, copy it, or **Download PDF** (your name and the contact details you show on your CV at the top). When Lookout's extension fills a form, it puts the letter in the form's cover letter box, as text or as the PDF, whichever the form asks for. A letter with something still to fill in, like "[hiring manager]", is not attached: that box is left to you. Your agent writes letters and free answers in the posting's language only when your profile lists it, and otherwise in English; Lookout refuses a text in a language you do not list. CVs keep the language of your profile, because every line is checked against it.

**What your agent may change.** Anything you can change in Settings, when you ask it to (profile, kinds of work, keywords, your rules, Lookout's rules, views, alerts, sources, companies, the look), each listed in Settings → **What your agent changed** with an Undo. Five things only you change, at the computer: Ask me first or Apply for me and its limits; Let Lookout start your agent and its limits; Other devices, the tunnel address and the device key; API keys, the agent key and the browser program; clearing a profile, deleting data or restoring a backup.

**Let Lookout start your agent** (Settings → AI, off at first) lets Lookout start Claude Code in the background, on Sonnet, for one task at a time with nothing to ask you: a company's reputation when you press **Look up reputation**; a tuning review as often as **Keeping the rules sharp** says (your agent reads about 100 roles and says, quoting each posting, where the rules read it wrongly; Lookout adjusts the word lists only once several reviews agree, with Undo); and, from two buttons in a role, **Make my CV for this role** and **Prepare this application**. Each run sees only the Lookout tools its task needs. A prepared application always waits in Approvals: in that run your agent has no browser and cannot open or send a form. Each kind has its own switch; the limits are yours (runs a day, minutes and dollars a run), with larger ones for a tuning review (15 minutes, $1.50), a prepared application (10 minutes, $1.00) and a CV (8 minutes, $0.75), never above numbers you set yourself. These runs were checked with a stand-in program in the tests; how long and how much a real run takes depends on Claude Code and your plan.

## Filtering and saved views

Press **F** to open the filter sheet. Every count updates live, and active filters appear as removable chips above the list.

**Every option has three states:** click once to include it, again to exclude it (it turns red and struck through), and once more to clear it. Excluding drops roles that have the value; for degree, internship term and source a role is dropped only when every value it has is excluded, because it is still open to you otherwise.

| Filter | Options |
|---|---|
| Posted | last 15 min, 1 h, 6 h, 24 h, 3 d, 7 d, 30 d, any. Short windows only count roles with an exact posting time. |
| Field | Computing, Hardware & physical engineering, Product & design, Business, Science & research. Click once to include, twice to exclude. |
| Role | AI/ML, data science, data engineering, analytics, frontend, backend, full-stack, mobile, DevOps/cloud, security, QA, embedded, IT & support, quant, and more |
| Experience | pick any stages (internship, apprenticeship, entry / new grad, mid, senior, lead, part-time, contract); a role shows if it matches **any** of them. Plus a years slider, with an option to include roles that don't say. |
| Visa sponsorship | sponsors, no sponsorship, citizens/clearance only, not stated. One click for "I need sponsorship". |
| Work mode, location | remote, hybrid, on-site; by country/region |
| Minimum pay | normalised to USD per year from $, ₹ (LPA, lakh), €, £, CAD and others, including hourly and monthly rates |
| Degree, term | roles that accept a bachelor's, master's or PhD; internship season |
| Company | recently funded only; stage (YC, seed, Series A, B+); hide staffing agencies; permanently blocked companies |
| Skills, source, keywords | has any / has all skills; specific sources; confirmed by 2+ sources; **only roles mentioning** and **hide roles mentioning** (comma-separated words, searched in the whole posting); has a contact email |

**Search syntax:** `intern python | go -senior` (a space means AND, `|` means OR, `-` means NOT, and `"quotes"` match an exact phrase).

**Saved views** in the sidebar store any filter combination. A view shows its total, plus a green `+N` for roles posted in the last hour. Turn on its bell to get phone alerts. A new profile starts with three; the first, **Software internships**, is for the country you live in once your profile names it ("Germany · software internships", with remote roles open to anyone) and changes with it, until you edit the view yourself.

**Best match** sorting puts roles that fit your profile first, then close calls, then roles set aside (set in **Settings → Profile** and **How roles are chosen**).

## Who to contact

For each role, Lookout looks only at **published** sources, and each address links to where it was found:

1. emails written in the job post (common on HN)
2. the company website: home, contact, about, team, careers and jobs pages, plus `/.well-known/security.txt` for discovery only
3. the public email on the company's GitHub organization
4. founders listed on the company's YC profile, with LinkedIn and X links (only when the YC [experimental source](EXPERIMENTAL.md) is on)

Inboxes like `security@`, `press@`, `privacy@` and `noreply@` are filtered out. When no personal address exists, it offers `first@domain` pattern guesses, clearly marked **Unverified**.

**Draft email** (key `E`) opens your mail app with a personalised message. It uses your pitch, the skills you share with the role, the founder's first name and their latest round. The draft is also copied to your clipboard.

Lookout never sends email for you, and never uses data brokers or breach data.

## Memory and storage

Everything lives in **`data/lookout.db`**, a SQLite database (SQLite is built into Node.js, so nothing is installed for it). Every 15 seconds Lookout writes only what changed: a role, a board, a setting. Close Lookout or reboot, and it picks up exactly where it left off. Beside it, `data/readings.db` holds what Lookout read from each posting, so a start does not read them all again (about 30 MB for 34,000 roles). It holds nothing that is not worked out from `lookout.db`: it is left out of backups, and if you delete it, or install a new version, Lookout makes it again, and that one start takes longer. A `db.json` from an earlier version is moved into the database on first start and kept beside it as `db.json.migrated`.

| Remembered | Details |
|---|---|
| Your pipeline | saved, applied, contacted, interviewing and closed roles, with notes. Tracked roles are never pruned. |
| Hidden roles and blocked companies | hidden roles live in Pipeline → Hidden; blocked companies are in Settings |
| Saved views | filters plus alert on/off |
| Settings and profile | ntfy topic/server/token, quiet hours, name, skills, pitch, link |
| Jobs | computer-science roles from the last 60 days, and older internships their employer still lists, with all their sources: up to 20,000 internships, apprenticeships and entry-level roles, and the newest 20,000 others |
| Closed roles | roles their employer took down, for 60 days, so copies on other sites stay out |
| Niche diary | how many companies hired for each kind of work, per day, for 200 days (for rising niches) |
| Scanner state | discovered boards and when each was last polled, auto-discovered lists, feed cursors (e.g. the last HN comment seen), funding rounds, contact lookups |
| Feed versions | each feed's ETag / Last-Modified, so a restart asks "anything new?" instead of re-downloading everything |
| Pruned roles | a list of roles already dropped, so the same old postings aren't re-added on every poll |

On a restart, typically only 3 of 18 feeds send any data (the live APIs that don't support version checks). Everything else answers "unchanged".

The Windows app also remembers UI preferences, such as your current filters and the open page, in `Lookout.exe.WebView2/`.

- **Back up** everything with **Settings → Your data → Back up everything**: one `.db` file with roles, pipeline, notes, profiles, boards and settings. To move to another computer, put it in that copy's `data` folder as `lookout.db` before opening Lookout.
- **Share** only your boards and lists with **Settings → Sources → Share your list**: a small JSON file with no roles, notes or settings in it, however many boards it holds (lists of hundreds of thousands of boards import fine).
- **Start fresh** by stopping Lookout and deleting the `data` folder.

## Listings that may not be real

Job sites are full of listings that are not open roles: postings left up after the job was filled, "talent community" pages, general applications, roles taken down and put up again to look fresh. Lookout keeps them out in two ways.

- **Taken down by the employer.** Lookout reads each company's own careers board every 1 to 60 minutes, and Greenhouse, Lever, Ashby, Workable, Recruitee and YC hand over every open role at once. A role missing from its board on two reads at least 20 minutes apart has been taken down: it leaves Lookout, and copies of it on community lists and job boards are kept out for 60 days. (Most of a board vanishing at once looks more like an outage, so that waits three hours.) Roles in your pipeline stay, marked **Closed**. Google, Microsoft, Amazon and Apple do not hand over every open role at each read, so there a role that no list has shown for a day or two is asked after by its number, and it is closed when the site no longer has it. A community list marking a role closed counts too, when Lookout has no board of its own to check.
- **Older internships.** Lookout keeps a role for 60 days after it was posted. Employers often leave an internship open for months, so an internship stays past that for as long as its employer still lists it, on its careers board or on the careers sites of Google, Microsoft, Amazon and Apple. The real posting date shows, and one found late is no news: it sends no alert.
- **No longer accepting applications on LinkedIn.** A role found only on LinkedIn has no careers board to watch, so Lookout looks at its public LinkedIn posting again: a few roles every pass (about 60 an hour, your pipeline first, every role about twice a day), and straight away when you open one it has not looked at in the last half hour. A posting that has lost its Apply and Save buttons has stopped taking applications, and the role leaves the list the same way. If LinkedIn ever changes its pages so that no posting shows Apply, Lookout decides nothing until it sees one again.
- **Labelled and hidden.** A posting that reads like a talent pool or a general application, or one the employer took down and then posted again, is marked **May not be a real opening** with the reason, kept out of alerts, and hidden from the list. The end of the list says how many were hidden; **Show them** (or Filters → More → *Show listings that may not be a real opening*) brings them back. Being open for weeks, or the same title in several offices, is normal and never earns the label on its own.

Nobody outside a company can know for sure that a listing is not real, so nothing is deleted on a guess: every label says why.

## Computer science first

Lookout is for people in computing. It keeps a role when its specialty is a computing one, its title names computing work, or the posting asks for several technical skills (languages, frameworks, data and infrastructure tools) and its title is not plainly another profession. The last rule is what keeps it current: a niche that does not exist yet will still ask for Python, C++, CUDA or Kubernetes. Roles in other fields are skipped as they are read, which also keeps the database small.

To keep every field (nursing, sales, civil engineering and the rest), choose **Settings → Sources → Roles to keep → Every field**; boards are then read again in full.

**Niches** on the Signals page shows what computing teams are hiring for, learned from role titles rather than a fixed list: the most hired-for niches in the last 14 days, and, once Lookout has watched for four weeks, the ones rising fastest. Click one to see its roles.

## Postings in other languages

Lookout reads postings in English, German, French, Spanish, Portuguese, Italian, Dutch, Polish, Swedish, Danish, Norwegian and Finnish. From all of them it takes the kind of work, the years, degree and languages asked for, the pay, where the work is done, whether you must still be a student, and whether you need the right to work there. It does this with fixed word lists on your computer: no AI, and nothing is sent to a translation service. The posting stays in its own language, and so do the lines Lookout quotes from it. Lookout's own screens are in English.

A role that asks for a language you do not list is set aside, and a posting written in one says so ("The posting is written in German."). List your languages in **Settings → Profile**; with none listed, English is assumed.

Italian, Polish, Danish, Norwegian and Finnish were checked on few real postings (5 to 27 each), so look twice at what Lookout says there. Postings in Czech, Slovak, Hungarian, Romanian, Lithuanian, Latvian and Turkish are only recognised as such; what is inside them is not read.

**Application forms** in the same languages are recognised by the browser extension: it fills name, contact details, address, links, notice period, expected pay and the like from **My details**, answers work permission and sponsorship from the two lists of countries in your profile (also when the form calls the country "Deutschland" or "los Estados Unidos"), and leaves everything it is not sure of to you. A question about years with one tool, pay per month, two things asked at once, or somebody else's name or e-mail is left. Personal questions, ID and bank numbers, passwords and consents are never filled, in any of these languages. What it fills is what you saved, in your own words: it translates nothing. When Lookout sends applications by itself, on a form in another language it finds the Next and Submit buttons only on the careers systems it knows (Greenhouse, Lever, Ashby); elsewhere it fills the form and stops for you. Tested on 405 real public forms in these languages, Polish on 3 of them only.

## Updates

Once a day Lookout reads three public files of the project on GitHub. Nothing about you is sent.

- **The board list** (`starter/sources.json`). A GitHub Action rebuilds it every month from [Common Crawl](https://commoncrawl.org): every company board on Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Recruitee that the crawl has seen is checked against its public job API and kept when it has computer-science roles open. New boards are added to your Lookout when *Find new boards and lists on my own* is on. Run `node starter/crawl-boards.mjs` to rebuild it yourself.
- **The vocabulary** (`starter/vocab.json`): words that mark new kinds of computing work, so they are recognised without a new version of the app.
- **The latest release.** When a newer version is out, the sidebar and **Settings → Updates** say so, with the link. Download it, close Lookout, and unzip it over the old folder; your `data` folder stays.

Each release comes with `SHA256SUMS.txt`, the checksum of every download, so you can check what you got is exactly what was built.

## Deduplication and freshness

Two listings count as the same role when:

- their canonical URLs match (tracking parameters stripped), **or**
- the normalised company name and title match, their cities and internship terms don't conflict, and they were posted within three weeks of each other. The same title at the same company a month later is treated as a new opening.

Title normalisation collapses "SWE"/"Developer"/"Engineering" synonyms and ignores word order and location/season suffixes. Descriptive suffixes are kept, so "Intern – Software" and "Intern – Mechanical" stay separate. A merged role keeps the earliest, most precise posting time and the longest description.

### The root listing, not a middleman's copy

A role often reaches you through a chain: a job board links to a recruiter's page, which links to the employer's own listing, and every hop asks for your details. Lookout tries to cut the chain:

- **Apply opens the most direct link on file.** When several sources report the same role, the employer's own applicant system (Greenhouse, Lever, Ashby, Workday and so on) or a careers site named after the company wins over any board's copy.
- **Short links are followed.** Community lists often hand out short links (`go.vansh.nyc/…`, `bit.ly/…`). Lookout follows each one once, keeps the employer's address it lands on, and merges the role with any copy of it already on file.
- **You see it before you click.** Each role's "Seen on" section says whether Apply opens the employer's own listing or a board's copy, and lists every link on file.
- **Re-posts are folded into the original.** If a posting never names its poster but talks about another company's product or team, and that company has the same role on file, the copy is folded into the employer's listing. For known re-posters Lookout also looks for the employer's own board.
- **When the original can't be found, the copy is labelled**, for example "Re-posted by Joblet-AI for micro1", with a one-click search for the original. **Filters → More → Hide recruiters and re-posted roles** removes these from a view and from its alerts.

LinkedIn hides its off-site apply link from logged-out visitors, so a re-post that only exists on LinkedIn can be labelled but not followed to its source.

Every time label follows one rule:

| Label | Meaning |
|---|---|
| `12m` (with a lime dot under 1 hour) | the source gave an exact posting time |
| `today` / `Nov 14` | the source gave only a date |
| `seen 12m` | the source gave no date; this is when Lookout first saw the role |
| `undated` | the role was imported in bulk with no date |

## Keyboard shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| `Ctrl K` | command menu | `S` | save / unsave |
| `/` | search | `E` | draft outreach email |
| `J` / `K` | next / previous role | `X` | hide role |
| `Enter` | open the listing to apply | `F` | filters |
| `Esc` | close / clear | `?` | every shortcut |
| `G` then `J` `S` `P` `O` `T` | go to Jobs, Signals, Pipeline, Sources, Settings | | |

## Project structure

```
Lookout.exe            Windows app (native window + tray, starts the scanner)
server.mjs             scheduler, alerting, discovery loops, HTTP API, live updates (SSE)
src/
  sources.mjs          job source adapters (HN, GitHub lists, job boards)
  ats.mjs              careers-board detection and polling
  careers.mjs          big employers' own careers sites: Google, Microsoft, Amazon, Apple
  funding.mjs          funding feeds, headline parser, YC batches
  discovery.mjs        board harvesting, GitHub list discovery, adaptive polling
  taxonomy.mjs         field/role, years, visa, work mode, degree, pay, term
  enrich.mjs           skills, requirements, level, type, country, salary, emails
  foreign.mjs          the same facts in postings in the other languages; titles.mjs reads their titles
  dedupe.mjs           cross-source deduplication
  contacts.mjs         published-contact discovery
  store.mjs            persistence, migrations, ingestion
  notify.mjs           ntfy push
  linkedin.mjs         LinkedIn public job search
  root.mjs             link directness, re-post detection, same-role matching
  resume.mjs           résumé reading (PDF, .docx, text) and parsing, all local
  util.mjs             HTTP with conditional requests, HTML/RSS parsing
public/                the web UI (index.html, app.js, app.css, filters.mjs, skills.mjs, languages.mjs, links.mjs, logo.svg)
extension/             the Edge/Chrome extension (reader.js reads a job page; popup compares it with your profile)
mcp/                   the agent connector: server.mjs (stdio MCP server), tools.mjs, playbooks/, README.md
bin/lookout.mjs        lookout connect / status / start (src/connect.mjs edits the agents' settings files)
src/agent.mjs          what a connected agent may read and write; src/cv.mjs checks a CV against the profile and prints it
starter/               the starter list of boards and lists, and make-starter.mjs that builds it
docs/                  the landing page
desktop/
  Lookout.cs           source for Lookout.exe
  lookout.ico          app icon (generated by make-icon.ps1)
build-desktop.ps1      builds Lookout.exe
setup-desktop.ps1      installs Desktop + sign-in shortcuts
data/db.json           your data (not committed)
```

`public/filters.mjs` is shared by the UI and the server, so a saved view filters the list and triggers phone alerts in exactly the same way. `public/skills.mjs` is the one skill vocabulary, used both to read postings and résumés and to decide what counts as technical.

## Development

```powershell
npm start                     # run the scanner + UI on http://127.0.0.1:4173
.\build-desktop.ps1           # rebuild Lookout.exe (compiles desktop\Lookout.cs with the .NET Framework compiler)
.\desktop\make-icon.ps1       # regenerate desktop\lookout.ico from the logo design
.\release.ps1                 # build dist\Lookout-windows.zip and dist\Lookout-extension.zip; add -Thumbprint or -PfxPath to code-sign Lookout.exe
```

- **Environment variables:** `PORT` (default 4173), `HOST` (default `127.0.0.1`). To reach Lookout from your phone on the same Wi-Fi, switch on **Settings → Other devices** and open the link shown there on the phone once; setting `HOST=0.0.0.0` does the same and locks the switch.
- **Dependencies:** none at runtime. The server uses only Node's built-in modules, and the UI is plain HTML, CSS and JS.
- **Migrations:** run automatically on startup (see `src/store.mjs`), so older `db.json` files upgrade in place.

## Troubleshooting

| Problem | Fix |
|---|---|
| The window stays on "Starting Lookout…" or shows an error | Check `lookout-desktop.log` next to `Lookout.exe` (at 2 MB it is set aside as `lookout-desktop.log.1`). The usual causes are a missing `runtime` folder or port 4173 in use. |
| "Node.js was not found" | The `runtime` folder that comes with Lookout is missing. Unzip the download again, keeping every folder, or install Node.js 22.13 or newer. |
| Port 4173 is already in use | Another Lookout is probably running (check the tray). The app reuses it. Otherwise set `PORT`. |
| No phone alerts | Send a test from **Settings → Phone alerts**, check that quiet hours aren't active, and that your profile names the country you live in. For a saved view, check that its bell is on. **Settings → Recent alerts** shows what was sent, held or left out. |
| A role is classified wrongly | The rules are in `src/taxonomy.mjs`. Exclude it with a keyword, or hide the company. |

## Browser extension

The `extension/` folder is a small Edge/Chrome extension. Open any job page, click the Lookout button, and it shows which of the role's skills you have and which you're missing, warns when the role wants more experience than you have or is citizens-only, and tells you whether Lookout already found the role (and whether its Apply link goes to the employer). **Save to pipeline** adds the role to Lookout, which is also how roles from sites Lookout can't scan (most Workday careers sites, LinkedIn while you're signed in) end up in your pipeline.

1. In Edge or Chrome open `edge://extensions` or `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked** and choose the `extension` folder inside Lookout.
3. Open the extension's options and paste the pairing key from **Settings → Browser extension**.

**Profile pages.** On your GitHub, GitLab, Hugging Face, Stack Overflow, Kaggle, LeetCode, Devpost, DEV, Medium, Codeforces, HackerRank, CodeChef, Behance or Dribbble profile, the button shows a small dot. Click it to see the skills that page shows, pick the ones to add, and optionally save the link to your profile so **Scan my links** reads it too. The dot comes from the browser's own page rules, so the extension is never told which pages you visit. On LinkedIn it explains the Save to PDF route instead of reading the page.

It reads a page only when you click, and sends it only to Lookout on your computer (see `extension/PRIVACY.md`). It reads the job data most careers sites publish for search engines, with fallbacks for LinkedIn, Indeed and plain pages. If Lookout is closed it still compares skills, using your profile from the last time it connected. After changing `public/skills.mjs` or `public/filters.mjs`, run `node extension/sync-shared.mjs` to refresh the extension's copy.

## Security

Lookout runs a small web server on your computer, so it guards against other websites reaching it through your browser:

- It only answers requests addressed to `127.0.0.1` or `localhost` (or an IP address when `HOST` is opened up), which blocks DNS-rebinding tricks.
- Changes are only accepted from Lookout's own pages; a request sent by another website's page is refused.
- The browser extension and other devices need keys, made on first start and shown only on this computer (**Settings → Browser extension** and **Other devices**). **New key** or **New link** revokes the old one.

## Privacy and limits

- Runs entirely on your computer and binds to `127.0.0.1` by default. Your data never leaves it, except phone pushes to the ntfy server you choose.
- Reads only public pages, feeds and APIs, never anything behind a login, and links back to every source. It never works around a bot or security check: a site that answers with one is simply not read.
- **Eight experimental sources are switched off by default: LinkedIn, YC company pages, Wellfound company pages, Amazon's and Apple's careers sites, and the portfolio pages of Bessemer, CRV and Peak XV.** Those sites' terms of use do not allow automated reading, so each is off until you switch it on yourself, at your own discretion, in **Settings → Sources → Experimental sources**. [EXPERIMENTAL.md](EXPERIMENTAL.md) quotes the terms, explains why the modules exist, and lists the limits built in. With all of them off, Lookout still reads Hacker News job posts (through its official API) and the community `yc-oss` data about YC companies; YC company boards and YC founder names need the YC switch.
- **Scan my links** reads only the links you give it, from your computer. For pages that need JavaScript it starts a browser you already have (your default if it can, else Chrome, Edge, Brave, Vivaldi, Chromium or Opera; pick one in **Settings → Reading your links**) headless, with an empty throwaway profile, controlled over a private pipe rather than a network port, and closes it afterwards. It never sees your normal browser's windows, cookies or logins. Firefox can't be driven yet; with no usable browser, those pages are read as plain downloads.
- "Real time" means polling. Most sources are checked every 1–5 minutes, but a source can publish late, and nothing runs while the computer sleeps.
- Skills, visa, years and pay are extracted from posting text with rules. They're accurate for most roles but not perfect, so read the posting before applying.
- India coverage comes from InternScan, the India Tech Internships list, India funding news, and the boards of Indian startups as they're discovered.

## License

Copyright (C) 2026 FalconFuryX77

Lookout is free and open source, under the [GNU Affero General Public License, version 3 or later](LICENSE) (AGPL-3.0-or-later). Lookout itself needs no account and no key; an AI agent you connect is your own and may be a paid product. How to contribute is in [CONTRIBUTING.md](CONTRIBUTING.md); how to report a security problem is in [SECURITY.md](SECURITY.md).

In short: you may use Lookout for any purpose, read and change its code, and share it, changed or not. If you share a changed version, or let others use a changed version over a network, you must make its source available under the same licence.

Every version of Lookout has been published under this licence.
