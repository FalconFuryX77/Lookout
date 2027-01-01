# Contributing

Lookout is open source under the GNU Affero General Public License, version 3 or later (see `LICENSE`). Contributions are welcome: code, sources, vocabulary, wrong readings, docs and bug reports.

## Pull requests

1. Open an issue first for anything larger than a small fix, so we can agree on the approach before you spend time on it.
2. Keep a pull request to one change. Match the style around it: plain JavaScript (Node 22, ES modules), no new dependencies without discussing it first.
3. Run the tests from PowerShell before you send it: `npm test`. They run offline on made-up data and must all pass; GitHub runs them again on your pull request. Add tests for what you change.
4. Anything a person reads in the app uses plain words. No em dashes. No score for a role or a company, and nothing that reads as a chance of getting a job.
5. Lookout never works around a bot check and never signs in to a site. A change that does either will not be taken in.

### Sign your commits off

Every commit in a pull request must carry a sign-off line:

```
Signed-off-by: Your Name <your.email@example.com>
```

`git commit -s` adds it for you. The sign-off says you agree to the [Developer Certificate of Origin](https://developercertificate.org/): that you wrote the change, or otherwise have the right to submit it, under the project's licence. A check on every pull request looks for it. To add it to commits you already made: `git rebase --signoff main`, then push again.

## Issues

These are welcome:

- **A bug report**: what you did, what you expected, what happened instead, the Lookout version (Settings, This app, Updates) and Windows version, and the lines from the log around the time it happened if there are any.
- **A source or board suggestion**: a careers board, job list, feed or funding source Lookout does not read yet. Give its address, what it lists, and whether its terms of use allow automated reading (say if you checked and what they said).
- **A vocabulary suggestion**: a skill, kind of work or job title Lookout does not know or files under the wrong kind. Give the word or phrase, what it means, and one or two public postings that use it.
- **A wrong reading**: a role whose outcome, years, level, place, pay, kind or skills Lookout read wrongly. Give the link to the public posting, what Lookout showed, and what the posting says (quote the sentence).

How Lookout decides is written down in `RULES.md`; a proposed rule change is easiest to discuss against the rule it changes.

## Never include personal data

Do not put your name, email, phone number, résumé, profile, keys, tokens, the device or agent key, your tunnel address, your ntfy topic or your database in an issue, a pull request, a test, a screenshot or a log. Use made-up values if an example needs them, and crop or blur screenshots. A security problem goes through private reporting instead (see `SECURITY.md`).
