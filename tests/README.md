# Tests

```
npm test
```

Runs `unit.test.mjs` (logic, no window), `ui.test.mjs` (the app's window in a headless Edge or Chrome), `autofill.test.mjs` (the extension's form filler on made-up forms) and `mcp.test.mjs` (the agent connector: `mcp/server.mjs` spoken to over stdio, and `lookout connect` on a made-up home folder). Needs Node.js 22.13 or later and Edge or Chrome installed. Takes about four minutes.

To run a second copy beside one already running, move its ports with `LOOKOUT_TEST_PORT_SHIFT` (a number added to every test port, 0 by default), for example 200.

## What the tests never touch

- **Your data.** Every run builds made-up data in a new temporary folder (`fixture.mjs`): invented companies on the reserved `.example` domain, invented people, no real listings. The folder is deleted afterwards. Nothing reads or copies `data/`.
- **The internet.** The scanner runs in test mode (`LOOKOUT_OFFLINE=1`): nothing is polled, and any request to another computer fails at once. The AI layer refuses on its own as well: in test mode no Gemini request can be built, even with a key set. The test browser refuses every request not addressed to the test scanner and lists them at the end of the run.
- **Your phone.** The made-up data has no ntfy topic, desktop notifications off and every saved view's alert off. The window test checks this before anything else.

## Protected features

These work today and must keep working. Before a release, `npm test` must pass, and anything in the second list that a change could touch is checked by hand.

### Checked by `npm test`

| Feature | Where |
| --- | --- |
| Your keywords and your rules (RULES.md 4.9, `public/yours.mjs`): whole words with case and accents ignored, the company's part of a posting not read; Also look for shows a role the computing filter is unsure of (and lets it alert), lifts "none of the skills it names", still obeys place; Never show wins; each of 37 conditions both ways, and the funded, followed, blocked and saved-view ones; "and none of" and "any"; each action (Fit with Lookout's own outcome kept, set aside, first and last inside a section, alert at a loudness, never alert, labels adding up, allow and forbid Apply for me with forbid always winning); the first matching rule wins per kind; the two fixed limits; a rule switched off; the format's refusals naming the field; Lookout's rules switched off and their numbers. Years: "at least 2 years ... and up to 4 years in total" is a minimum of 2 with a ceiling of 4, and a Close call for 0 years | unit |
| In the window: a keyword added as a chip, tried, shown on a row as "Shown because it matches your keyword", removed; a rule made with the form, tried, seen as JSON, saved, setting a row aside with its reason, and its reason and Lookout's own in the role window; the rule's switch; Lookout's rules' switch and a number, "Always" on the two fixed limits; What your agent changed listing an agent's change and undoing it | ui |
| A role missing from its board is closed only after the wait (longer when most of a board vanishes) | unit |
| Closed roles leave; other sites' copies stay out; a re-post is noted and labelled; pipeline roles stay, marked closed; reopening; closures survive a restart | unit |
| "May not be a real opening": talent pools labelled and hidden unless asked; plain roles not labelled | unit, ui (the Filters option) |
| LinkedIn open/closed reading and its pass, including "LinkedIn changed its pages: decide nothing" | unit (made-up pages, no LinkedIn traffic) |
| LinkedIn as an experimental source: off with no searches in a new copy; a copy that had searches keeps reading them (switched on, one log line), one with none stays off; its Sources row marked experimental and refused while off; the switch asks first with LinkedIn's terms; the LinkedIn card labelled experimental and saying where to switch it on; no searches built in | unit, ui (three extra scanners on fresh data folders) |
| Storage is one SQLite file; Back up downloads it | ui |
| Computer-science scope, and switching to every field and back | ui |
| Niches found; Signals shows niches and funded companies; clicking a niche filters the list | ui |
| List grouped by freshness; briefing; "Today" filter | ui |
| Save and Hide at the end of each row, always shown, covering nothing; Undo; messages in a strip under the screen | ui |
| Résumé reader on made-up résumés: jobs with employer and dates, projects with their stack, work named under a job filed as a project of that job, a heading with a note in brackets, brackets in a skills list, a project description set in with no bullet character not swallowing the next project | unit |
| Education tables in a résumé (tabs, a row with an empty cell, columns made of spaces, school lines): one entry per row with its own level, school or board, years and grade, none borrowed; the degree and graduation year from the degree row and the grade rule reading its grade. Profile's entries: add, change, remove by id, the line in step, newest first, ids kept, bad fields refused; the agent's `change_profile` entries with a record and Undo each, contact fields unreachable; in the window, the entry editor, the corrected line offered in place after a new import, the citizenship dropdown and the chips for countries and languages, saved as the same lists | unit, mcp, ui |
| Phone alerts per profile: each match goes to its own profile's server and topic with its token; quiet hours and a missing topic hold back only that profile; switching profiles brings its settings back | unit (the sender is replaced, nothing is sent), ui |
| Settings has one sidebar, its sections in view across the top; a screen can be switched out of the sidebar and back | ui |
| Phone alert loudness on ntfy's five-step scale (min 1 to max 5, Max sent when chosen, Default at first, old Silent, Short buzz and Long buzz moved to Low, Default and High in settings, saved views and on start-up), per kind and per view; the buttons on every push (Open listing, Open first listing on the several-roles alert, Open in Lookout on the profile's own channel while Other devices is on, tests included, never on a friend's channel, never 127.0.0.1, never the device key); in the window one scale per kind with help that follows the step, Send a test at this level, the bell's scale with As in Settings, and the Guide's "If it is not working" list | unit, ui |
| The guide has a picture for each screen with a numbered list; Other devices is always there, and the scanner refuses to open to the network when started for this computer only | ui |
| The extension's routes on the scanner: the match, the company facts, the prompt, and nothing without the pairing key | ui |
| A role: match summary, posting as paragraphs and lists, other roles at the company, contacts, Wellfound note, the five-step stepper, "Did you apply?" | ui |
| Keyboard: `?`, `G P`, `G T` | ui |
| A company's reputation: the answer check (sources with web addresses and dates, plain text, no score or rating anywhere, older than two years split off, pay quoted), the standard prompt, the answer format, the search links table, route choice, Hacker News and Gemini with Google Search refused in test mode (a stand-in fetch otherwise); the three connector tools end to end; the role's section and the company page in every state (no AI, free key, not looked up, waiting for the agent with Cancel, looking up, results, nothing found), its own address and Back | unit, mcp, ui (stand-ins: `tests/fake-gemini.mjs`) |
| The résumé is read on this computer only: `/api/resume` gives what the rules found and nothing about an AI reading, even with a Gemini key set; the old résumé check routes and tools are gone; nothing in the data folder (data, AI cache, log) holds the résumé's words; a LinkedIn PDF read by the rules | mcp |
| The résumé in the window: the box says it is read on this computer and not sent anywhere; no AI notice, control or switch anywhere; a pasted résumé fills the profile by the rules at once and is saved, with nothing else asked for | ui |
| Let Lookout start your agent: off by default, limits checked, the real program never started in tests (`tests/fake-agent.mjs` stands in, run through the connector), the task on standard input only, the time limit and Cancel stopping the whole process tree, the day's limit, errors said plainly, and no route an agent can reach changing these settings. Make my CV for this role and Prepare this application (`src/rolerun.mjs`): each with its own switch and its own limits (tuning 15 min $1.50, prepare 10 min $1.00, CV 8 min $0.75, the person's own numbers the ceiling), only its own connector tools (a tool outside them refused), no built-in or web tool, the role by its checked id in a task that asks nothing; the CV saved and labelled as made in a run Lookout started, the package waiting in Approvals and never sent, a failure said in plain words, a switched-off kind refused with why, and no agent able to start one; in the window, both buttons with their limits and the done state | unit, mcp, ui |
| Pipeline: five columns, drag between them, Undo | ui |
| Settings: section list and scrolling; Updates shows the version; Your data shows the file | ui |
| Phone width: Signals and the list fit the screen | ui |
| A change sent by another website is refused | ui |
| Text from a listing never runs: a hostile company link, `javascript:` links in Apply and "Seen on" | ui |
| The page carries a security policy that allows no inline script, and the policy blocks nothing the app needs | ui |
| Company logos that can't load fall back to the initial | ui |
| No script errors in the window | ui |
| The fit engine: the fit profile built by fixed rules at the approved defaults (2 years above, no hidden titles, the new switches off, no kinds of work guessed), no AI in the engine and nothing waiting, daily counts per rule, every editable number and switch changing the outcome, a changed country changing it at once, the profile facts an AI may be shown carrying no contact details, and fit profiles saved before the rule book moved over (the defaults to the new ones, the person's edits kept) | unit |
| The approved rules, each from its block's examples, both ways (RULES.md 4.5, 4.6, made-up postings shaped like the book's): place (D3, regions, "Remote - US", work from anywhere, sponsorship, the switches, no country), graduation year, right to work, citizenship and clearance (D11, the misreads), degree, years and titles both sides (D4, D24, D13), languages (D15), unpaid (D12), none of the skills, kinds, the order of For you, the words; and RULES.md section 6's acceptance tests this phase can meet, for people (a), (b), (c) and (d2) | unit |
| Alerts: a Fit by the rules in a country the person may work in, each with the skills sentence; nothing without a country; the bells unused while "Only tell me about roles that fit my profile" is on; with them off, a belled view sends unless a rule sets the role aside, and a view naming a place shows that place | unit |
| For you in the window: the Jobs layout, each row tagged with its outcome, the line with how many fit and are close calls and a link to Jobs, the banner for a missing country, the sections, Show more and Show all, an open role with its outcome, open fact and skills sentence, a profile with no skills still listing roles | ui |
| How roles are chosen: starts at the approved defaults with the removed controls gone; every control (years, hidden titles, kinds and Not for me, the four switches, the daily AI limit) saves, is what the rules use, comes back after a reload, and belongs to the open profile (the daily AI limit is the computer's) | ui |
| The look: every switch 44 × 26 with its knob centred in whole pixels; the quick filters' text centred within half a pixel; nothing requested from Google Fonts, and the security policy no longer allows it | ui |
| The Gemini request (with a stand-in fetch handed to it): key in a header and never in the address, no redirect followed, JSON with a schema, thinking tokens counted as output, a refused key reported without the key, 429 retried a limited number of times, nothing sent in test mode | unit |
| The AI card in Settings; "Only tell me about roles that fit my profile" on by default, and the removed settings dropped from an existing data folder; the key never returned by `/api/meta` or any AI route once set; test mode refuses a real call with a clear message; no AI asked about one role (no judging route, and the AI status says nothing about judging); a fit profile can be edited; For you pages through every fit and close call in its sections' order, each once; Clear and Undo for the key | ui |

| The agent connector's protocol, spoken over stdio as an agent would: `initialize` (the version asked, an older one, an unknown one), the modern `server/discover` and per-request version with `-32022` for an unsupported one, a request before either is refused, parse errors, batches, unknown methods, tools, prompts and cursors; every tool's input schema is valid JSON Schema; wrong arguments are a tool error; stdout carries only protocol and the server exits when its input closes | mcp |
| The connector with Lookout not running (one sentence saying to start it), with a wrong or missing agent key, and from a web page (refused) | mcp |
| Every tool on made-up data: paging with totals; `get_profile` and every other tool never return the name, email, phone or links; `get_contact_details` refused until switched on, then giving them; `for_you` and `search_roles` with each role's outcome and the skills sentence and no verdict or number, in For you's order; exactly 35 tools (the 30 before, the two tuning tools, and `get_cv_brief`, `get_cv_template`, `cv_picks`), with no tool to judge roles or read the résumé (`roles_to_judge` is an unknown tool); a company sign without a source refused; `save_cv` flagging a line not on the profile and `render_cv_pdf` making a one-page PDF with the traced line and not the flagged one (skipped, and said, with no browser); `prepare_application` reaching Approvals; `get_apply_rules` for Ask me first, Apply for me, the first-N rule, only a role that fits, Pause and the day's limit; `record_application` in the extension's record shape, never keeping a password or card number; `set_stage`, `add_note`; the twelve playbooks as prompts and resources; the settings tools (RULES.md 4.9): each of the five person-only settings refused with its plain message (and their other names, the contact details and the contact-details switch), nothing refused changed; keywords, a rule tried then saved and taking effect at once with its reason in `search_roles`, "taken down" not switchable, a number set, a view with its bell (its own channel refused), a setting, a company blocked, a role hidden; the record (every change, the agent's name, before and after) and Undo (a rule, keywords, the pipeline, a blocked company; refused when already undone or changed again since); Apply for me with a rule that forbids a fit and one that allows a close call; the tailored CV's settings (who chooses, the header, the delete switch) and one role's picks (`cv_picks`) changed by an agent, recorded and undone, with the CV template, the kept résumé file and the city refused as the person's | mcp |
| Keeping the rules sharp (RULES.md 4.7): the quote check (case, spacing, curly quotes and dashes aside); the batch's mix (acted-on roles first, about 40% open, 35% set aside spread across the rules, the rest fits, newest first, one per company and title, room passed on); the overlay making a title word computing work over a shipped list, a skill spelling and a new skill read, and taken away again; the brief in parts of 20 with no name, email, phone or links and only roles with 300 characters of text; the strict save; claims with a quote not in the posting, or not holding the word, left out and counted; a keyword supported only by roles the person acted on; no single review applying anything; 5 roles from 2 reviews applying a change and labelling the roles again; the dry run holding a change that flips more than 2% beyond its supporters or sets aside a saved role; the record with roles and quotes; Undo blocking the change until allowed again; Apply and Dismiss; expiry after 14 days; the numbers; Off, Saver, Daily, Automatic and the waiting lines; the scheduler starting one run and not a second; a tuning run with no web or built-in tools | unit |
| The tuning connector tools: the brief's shape and no contact details, the strict save, a tuning run's connector showing only its two tools, and a stand-in agent run started by the scheduler end to end (its arguments, its tools, its review counted, the run listed as saved with tokens and cost); the four steps saving | mcp |
| The Keeping the rules sharp card: two reviews by the agent through the connector, the card in the Settings list, the step control and its line, the state line, the numbers, a suggestion with its roles one click away, the change record filtered to tuning with its supporting roles, Undo from there blocking the change (Allow again), Dismiss, and a step chosen with one click | ui |
| The extension's side: the approved package for a form's page (not before approval, not for another site, not unpaired), which fields its answers may fill, and My details' starting values from `/api/ext/hello` only when paired | mcp |
| `lookout connect` on made-up Claude Code, Cursor, Gemini CLI and Codex files: exactly one entry each (key in env, not args), other entries kept, a backup each, connecting twice still one, the consent answer stored, `--print` writes nothing, `status`, `--remove` restores every file, a file it had to create is deleted again, no agent found writes nothing | mcp |
| In the window: Approvals below Pipeline with its count, a package's parts and buttons, Discard to the designed empty state and Put back, Review opening the role at its four sections, a CV line's source and Remove / Confirm, Confirm keeping the line, the quiet line for a role with nothing prepared; the connect command shown is the one that works here (it is run, with `--print`), the agent shown as connected, the contact switch; Applying's every control saving, coming back after a reload, and belonging to the open profile | ui |

### Not checked by `npm test` (by hand, or not at all)

These need the internet, a real account, a file of yours or the built desktop app, so no automatic test covers them yet. Say so in release notes when a change touches one and it was not checked.

- Reading real careers boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, YC, Oracle, Workday), aggregators, GitHub lists, funding news.
- Finding new boards and lists on its own; adaptive polling speeds.
- Phone alerts (ntfy) actually arriving. Tests never send one, on purpose.
- Résumé import on real files (PDF, .docx). Made-up résumés are checked; real ones are read by hand, in place, and never copied into the repository.
- Scan my links (GitHub, your site, the headless browser it borrows).
- Finding contacts on live company sites (only saved contacts are tested).
- LinkedIn against live LinkedIn, including the background re-check.
- Short-link following and folding re-posts into the employer's listing.
- The desktop app (`Lookout.exe`): full screen, links opening in your default browser.
- The browser extension's panel in a real browser (only its routes on the scanner are checked).
- Profiles; most of the 30+ filters; saved views and which ones alert; the two sorts; Best match learning.
- Sources: export, import, remove all, the starter list.
- Opening Lookout from another device (keys, cookies), and the Other devices switch really changing who can reach it.
- Whether the four themes look right on every screen. Their contrast was measured on the rendered app by a script outside the repository (every piece of text and every control outline on every screen, Settings' guide opened), not by `npm test`; the accent colour picker's fitting is not tested at all.
- Upgrading data saved by older versions.
- **Real Gemini requests.** No key was available when the AI engine was written, so no request has ever reached Google: the request shape, the error handling and the answers are checked only against a fake provider and a stand-in fetch built from Google's documentation. Before relying on it, test a real key by hand: Test key, then one rebuild of the fit profile, then watch the usage line in Settings → AI.
- Alerts for roles that fit going out from the real scan loop (`handleNew` and the alert log's `reason`): the decision is tested, the wiring in `server.mjs` is not. Nor is the 15-minute retry of roles that wait for the AI, nor the "as they arrived" figures under "What this set aside this week" (the made-up data has none; the counts per rule, counted now, are tested).
- How well the rules' outcomes match a person's own judgement on real postings (measured once on the real postings, not tested).
- **Lookout starting a real agent.** Every run kind (reputation, tuning review, Make my CV for this role, Prepare this application) is checked with `tests/fake-agent.mjs` only. Whether real Claude Code finishes each within its own time and spending limits, and what it costs, is not tested; the limits come from one real prepared application (about a minute, $0.38 on Sonnet) and an estimate for a tuning review.
- **A hang that is not a stalled command.** The window test now has a time limit per browser command, per request and per check (see "If a test file hangs" below), so a stall fails with a message. What made the UI file hang once for about 40 minutes was not found again; see that section.
- **A real agent connecting.** No copy of Claude Code, Cursor, Gemini CLI or Codex has been pointed at the connector: the protocol is checked against the MCP specification by the test's own client, and `lookout connect` against made-up settings files written from each tool's documentation. Before relying on it, connect one agent by hand and ask it to "check Lookout".
- **An agent applying on a real site**, the extension's Fill this form using prepared answers on a real form, and Apply for me end to end. Nothing in the tests contacts a careers site.
- `lookout start` (it would start the real app) and the desktop app with the connector.
- **A real tunnel.** `tunnel.test.mjs` acts as one (requests to 127.0.0.1 carrying a tunnel's Host and the headers Cloudflare and ngrok add), so what a real Cloudflare Tunnel or ngrok sends, the "Reachable" state, a phone signing in over mobile data and the cookie on a real https address are checked by hand.

Two copies of the suite on one computer: set `LOOKOUT_TEST_PORT_SHIFT` (a number added to every port the tests pick, 0 at first), for example `$env:LOOKOUT_TEST_PORT_SHIFT = '400'; npm test`.

## If a test file hangs

The window test once ran for about 40 minutes with the page on For you until another builder stopped it. Looking for the cause (2026-12-11) found nothing in the test that waits on its own forever, but several places that could wait without a limit if something stalled, now each with one:

- every command to the browser (`tests/lib.mjs`, `send`) had no time limit: `Runtime.evaluate` never answers while a dialog (`alert`, `confirm`) is open or when the expression's promise never settles, and nothing answered if the browser went away. Now each command gives up after 30 seconds (60 for `Runtime.evaluate`) and is recorded as an error, a dialog the test did not stub is dismissed and recorded with what it said, and a closed connection answers every waiting command at once;
- `api()` in `tests/lib.mjs` and `raw()` in `ui.test.mjs` had no time limit on a request to the scanner: now 90 seconds;
- the page's own reads (`api()` in `public/app.js`) had none either: a read that got no answer would leave For you's "loading" mark set, so no later load of For you could start. Now a read fails after 90 seconds with a message on the screen;
- and the window file has a hard limit per check: if no check finishes for 5 minutes it records a failure naming the last check that did, prints the results, stops the browser and the scanner and exits.

So a hang now ends as a failure with a message within minutes. The exact cause of that one run was not reproduced.

## The guide's pictures

```
npm run guide-shots
```

Takes the pictures the in-app guide shows (`public/guide/*.webp`) from the app itself, on the same made-up data, and draws a numbered marker on each part a caption explains. Run it after a change to how a screen looks. The numbers must agree with the list under each picture in `public/index.html`; a marker whose part is not on screen fails the run.
