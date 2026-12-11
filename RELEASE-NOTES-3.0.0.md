# Lookout 3.0.0

## Short version (for the release page)

Lookout 3.0.0 changes how roles are chosen. The 0 to 100 match number is gone. Fixed rules now give every role one outcome for you: **Fits**, **Close call** (one open fact, named) or **Set aside** (the stated fact that rules it out, quoted), with "You have 3 of 5 skills it names". Tell Lookout the country you live in and roles you cannot work in leave For you and your alerts. No AI judges roles or reads your résumé.

New: a For you screen, your own keywords and rules, a rebuilt Settings, paced phone alerts with a five-step loudness, and a connector for your own AI agent (Claude Code, Cursor, Gemini CLI, Codex) that can write tailored CVs and prepare applications for you to approve.

Upgrading from 2.4.2: close Lookout, back up the `data` folder, replace the app folder, keep `data`, start. Your profiles, saved views, pipeline, blocked companies and alert settings carry over. Then set your country (Profile) and check Alerts. LinkedIn is now off in a new copy (an opt-in source, because its terms forbid automated reading); a copy that already had LinkedIn searches keeps them.

Lookout stays open source under the AGPL (version 3 or later), and contributions are now welcome (see CONTRIBUTING.md). Lookout.exe is not code-signed, so Windows shows "Windows protected your PC" the first time.

---

## What changed in how roles are chosen

**Outcomes instead of a number.** In 2.4.2 every role had a match score from 0 to 100 and words like "Strong match". That number did not say anything specific and could mislead, so it is gone. Now every role has one outcome for the profile that is open:

- **Fits**: no rule sets it aside, and every fact that matters is known and fits.
- **Close call**: it would fit but for one open fact, which is named in plain words (for example years that are only "preferred").
- **Set aside**: a rule is sure, from something the posting states, that the role is not for you. The reason is quoted. A set-aside role stays in Jobs with its reason; it does not appear in For you and never alerts.

Roles the employer took down, and postings that may not be real openings (talent pools), are counted apart as "not open".

Next to the outcome, each role says "You have h of the n skills it names. Not on your profile: ...". Nice-to-have skills are counted and marked "(nice to have)". A role naming fewer than three skills says "Names few skills"; one whose text Lookout could not read says "Skills not known". Nothing is called a chance of getting the job.

**Best match** now means: roles that fit first, then close calls, then roles set aside, your kinds of work first inside each, then more of the named skills, then newer. "Best match learns from you" still breaks ties among roles that are otherwise level.

**Rules that set roles aside.** Only three kinds of evidence can set a role aside: the title (another profession, a physical trade, a senior title with no years), a structured field from the source (the location, a taken-down flag), or a required sentence quoted from a posting Lookout holds at least 300 characters of, compared with something your profile states. Word counts, nice-to-have skills, "preferred" years, a guessed work mode, a place that cannot be read and anything missing from your profile never set a role aside. The rules cover place, graduation year, right to work, citizenship and clearance, degree (only when required), years and level (read both ways), languages, grades, unpaid roles, internships for experienced people, programmes such as returnships, and the kinds of work you mark "Not for me".

**The country you live in.** Profile has a field for it, with your citizenship, other countries you may work in, and languages. With a country set, roles only in other countries leave For you and phone alerts and stay in Jobs, labelled "Outside <country>". A remote role stays when you want remote roles and it is open to you. Without a country this rule does not run, and For you shows one line asking for it.

**What counts as computing work.** The title decides first. The posting and its skills can only move a role toward computing or leave it "unsure"; they cannot take it out. The field "Software & IT" is now called **Computing**. You can mark a role "Not computing work", and undo that from Settings.

**Honest "not stated".** Work mode and level say "Not stated" instead of guessing "On-site" or "Mid". A role with no stated level is a Fit when nothing else is open. Pay is read only from the pay part of a posting and shown as written.

**Your own keywords and rules** (Settings, You). "Also look for" and "Never show" keyword lists per profile, and your own when-then rules that run after Lookout's (treat as a Fit, set aside, put first or last, alert at a loudness, never alert, add a label, allow or forbid Apply for me), each with Try it. Lookout's own rules are listed with a switch and their numbers. The format is in `RULES-FORMAT.md` in Lookout's folder; every rule is described in `RULES.md`.

**Posting text read later.** A role that came from a list with only a title is read again from its own posting on the careers platforms Lookout knows, a few at a time and gently per site, so its facts can be checked. A switch in Settings pauses this.

## What is new

- **For you**: roles that fit the open profile, then close calls, then "From companies you follow". Every role is still in Jobs.
- **Settings rebuilt**: five groups across the top (You, AI and your agent, Alerts, Where roles come from, This app), **Find a setting**, and **Still to set up** listing what is left.
- **Phone alerts, paced and never dropped**: at most one alert with sound an hour, a daily number of alerts with sound (3 at first), the rest in a roundup at 7 pm; quiet hours that hold alerts and end in one roundup; ntfy's own five loudness steps (Min, Low, Default, High, Max) per kind of role and per saved view; Open listing and Open in Lookout buttons on pushes; **Recent alerts** with each alert's state. Each profile has its own phone channel.
- **What pushes**: a role that fits you by the rules (needs your country), a role one of your rules says to alert on, and new matches of any saved view whose bell is on. Never a close call, a set-aside role, a blocked company or a role you already saved, applied to or hid.
- **Your own AI agent**: connect Claude Code, Cursor, Gemini CLI or Codex from Settings, AI and your agent. The command shown there uses the Node.js that runs Lookout, so it works with only the download. Your agent can read For you and roles, write evaluations, tailored CVs, cover letters and form answers (each labelled as its own), and put applications in **Approvals**. **Ask me first** is the default; **Apply for me** has limits (only roles that fit, 5 a day, the first 10 always to you, Pause). The connector always stops at a sign-in, a bot check, a password, a code, a payment or an ID.
- **Tailored CVs**: who chooses what goes on (Agent decides, Agent assists, You decide), every CV line traced to your profile, a one-page PDF, and your own CV template that the agent reproduces.
- **Let Lookout start your agent** (off until you switch it on): Lookout starts Claude Code on Sonnet for one task at a time: a company's reputation, a tuning review, **Make my CV for this role**, **Prepare this application**. Limits on runs a day, minutes and dollars a run.
- **Company page and reputation**: hiring history, links to search review sites yourself, and good and bad points from dated, linked sources, written by your agent or by Gemini with your own key. No score or rating.
- **Keeping the rules sharp**: now and then your agent reviews a batch of roles and says, quoting each posting, where the rules read it wrongly; Lookout adjusts only its word lists, once several reviews agree, with Undo.
- **Every change an agent makes** is listed in Settings with Undo. Five things only you change at the computer: Ask me first or Apply for me and its limits; Let Lookout start your agent and its limits; Other devices and the tunnel address; API keys, the agent key and the browser program; clearing a profile, deleting data or restoring a backup.
- **Other devices**: a switch (no HOST setting needed) to open Lookout on a phone on the same Wi-Fi, and an optional address from your own tunnel (Cloudflare, ngrok) with a QR code. Lookout warns you if someone tries wrong keys at that address.
- **Profile**: a better résumé reader; education as entries (level, subject, school, years, grade); citizenship, countries you may work in and languages; years of work counted from the jobs you tick; "What Lookout read from your résumé" with where each value came from.
- **New look**: light and dark in warm paper and ink, high-contrast themes, your own accent, Size and Font, and sidebar items you can hide. No font is downloaded.
- **Browser extension 1.5.0**: the same outcome and skills sentence as the app, **Fill this form** from details kept in the extension on your computer (it never presses Submit, never stores passwords, codes, card, bank or ID numbers), and a record of each application. Its version goes from 1.2.0 (the one 2.4.2 shipped) to 1.5.0: 1.3.0 and 1.4.0 were never released.

## What was removed

- **The 0 to 100 match number** and "Strong match", "Good match", "Partial match". The outcome and the skills sentence take their place.
- **AI judging of roles.** No AI decides whether a role fits you. (Development builds after 2.4.2 had this; it never shipped in a release.)
- **AI reading of résumés.** Your résumé is read on your computer by fixed rules and is not sent anywhere. (Also only in development builds after 2.4.2.)
- **YC company pages are no longer read by default.** In 2.4.2 Lookout read YC company pages on ycombinator.com. Their terms do not allow automated reading, so this is now an experimental source, off until you switch it on (Settings, Where roles come from, Experimental sources; `EXPERIMENTAL.md` quotes the terms). YC batch lists and Hacker News job posts are still read.
- **LinkedIn is now opt-in.** In 2.4.2 a new copy of Lookout read LinkedIn's public job search with four searches set for you. Automated access is against LinkedIn's terms, so LinkedIn is now an experimental source: a new copy starts with it off and no searches; switch it on in Settings, Where roles come from, Experimental sources, then add searches. If your data already has LinkedIn searches, Lookout keeps reading them, as if you had switched it on, and says so once in its log. How it reads is unchanged: public pages only, no sign-in, and it stops when LinkedIn says to slow down.

Gemini is now used for one thing only: looking up a company's reputation, and only with your own key.

## What you will notice the first time 3.0.0 opens your 2.4.2 data

We started 3.0.0 on a 2.4.2 data folder with two profiles, saved views with bells, a pipeline with notes, a hidden role, blocked companies and alert settings. Everything carried over, and a second start changed nothing. What happens:

- **One-time re-reads**, each with one line in the log: saved views say "Computing" instead of "Software & IT"; every role is labelled again under the new computing rules; roles with no stated level are read again ("not stated" instead of "Mid"); pay, structured profile entries and company names are read again. This takes a few seconds on a big database.
- **Some roles leave the lists.** Roles whose title is clearly not computing work (mechanical, civil, sales, finance and similar) leave the lists. Roles in your pipeline always stay. With a country set, roles abroad leave For you (not Jobs).
- **Your profiles, saved views and their bells, pipeline and notes, hidden roles, blocked companies, ntfy topic, server, token and quiet hours** all stay. Every existing profile keeps the phone channel 2.4.2 had (in 2.4.2 there was one channel for all profiles); change a profile's channel in Settings, Alerts if it should go to another phone.
- **Settings moved.** The 2.4.2 sections are now cards in five groups. Use **Find a setting** if you cannot see something.
- **Alerts with sound are limited to 3 a day at first** (the rest come in the 7 pm roundup). 2.4.2 had no limit. Change it in Settings, Alerts, When to alert (0 means no limit). Every loudness starts at Default.

**What to set after upgrading:**

1. **Profile: the country you live in** (and citizenship, other countries you may work in, languages). Without a country, the place rule and alerts for roles that fit do not run.
2. **Alerts**: check How loud and When to alert. Your saved views' bells keep working as before.
3. **How roles are chosen**: check years of experience and your kinds of work.
4. If you used YC company pages, switch that experimental source on again yourself. LinkedIn stays on if you had searches; switch it off in the same place if you would rather it were not read.

**What a 2.4.2 user loses:** the match number and score-based sorting; YC company pages being read without asking. Nothing you saved is lost. A data folder that 3.0.0 has opened was not tested with 2.4.2 again, so keep your backup if you might want to go back.

## Licence

Lookout 3.0.0 is under the GNU Affero General Public License, version 3 or later, like every earlier version. In plain words: you may use Lookout for any purpose, read and change its code, and share it, changed or not. If you share a changed version, or let others use a changed version over a network, you must make its source available under the same licence. The full terms are in `LICENSE`.

Contributions are welcome: pull requests, sources, vocabulary and reports of wrong readings. Each commit in a pull request needs a sign-off line (`git commit -s`); `CONTRIBUTING.md` says how.

## Experimental, or not yet tried in the real world

These parts pass the automated tests on made-up data and stand-in programs only. Please treat them as early, and tell us what happens:

- **A real tunnel**: the tunnel address was tested with a stand-in, not with a real Cloudflare or ngrok tunnel and a real phone.
- **Real phone alerts at each loudness**: how ntfy's five steps (especially Min and Low) actually sound on a phone, alert pacing and the 7 pm roundup over a real day, and quiet hours holding overnight.
- **A real tuning review**: the guard rails have only met made-up reviews; whether a real review of about 100 roles fits in 15 minutes and $1.50 is not known.
- **The CV and Prepare buttons with a real agent**: Lookout starting a real Claude Code for a CV or a prepared application was tested with a stand-in program only.
- **Reading posting text later at scale**, across real sites and their limits.
- **A real CV template**: the agent reproducing a real CV's look, and the CV PDF made from a real résumé.
- **The Gemini reputation route**: tested with a stand-in for Gemini only.
- The rules together on real data with a country set were measured once on a copy, not yet checked by a person in the app.
- The résumé reader has been tried on few real résumés.
- **Experimental sources** (LinkedIn, YC company pages, Wellfound, three investor portfolio pages) stay off unless you switch them on; their sites' terms do not allow automated reading.

## How to upgrade

1. **Close Lookout**: right-click the tray icon and choose **Exit Lookout** (closing the window keeps it running).
2. **Back up your data**: copy the `data` folder inside your Lookout folder somewhere safe (or Settings, Your data, Back up everything).
3. **Replace the app**: unzip `Lookout-windows.zip`. Copy everything from its `Lookout` folder over your old Lookout folder, or put the new folder where the old one was and copy your `data` folder into it.
4. **Start** `Lookout.exe`. Windows may say "Windows protected your PC" because the program is not code-signed: choose More info, then Run anyway. You can check the download against `SHA256SUMS.txt` first.
5. Set your country in Profile and look over Alerts.

The browser extension is in the `extension` folder (also attached as `Lookout-extension.zip`). If you loaded it unpacked before, reload it on your browser's extensions page so it shows 1.5.0.

If you run Lookout from source: Node.js 22.13 or newer, `npm start`, nothing to install.
