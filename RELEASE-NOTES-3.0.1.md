# Lookout 3.0.1

A small release with four fixes found in the first day of 3.0.0.

## What changed

- **The window no longer quits while the scanner is still loading.** With a large database, or after rules changed, the scanner can need more than 90 seconds before it answers. The window used to show "Lookout could not start the scanner" and close. It now waits on its loading screen for as long as the scanner is running, and shows an error only if the scanner stopped.
- **Experience counts.** A role that states a required number of years a year or more above yours is now set aside, with the reason shown. A role that states no years still shows. "Experience asked for" in Settings now starts at 0 years above yours (it was 2); raise it to allow some, and a role within it is a close call, never a plain fit. A number you set yourself is kept. Years a posting only prefers, years read outside its requirement lines, and internship or entry-level titles still make a close call, not a set-aside.
- **Your choice comes first.** For a role Lookout's rules set aside, or a closed one, "Make my CV for this role" and "Prepare this application" show the reason first. The button then reads "Make my CV anyway" or "Prepare it anyway", and your agent does it without refusing or stopping early. The same button shows after an agent stopped on a requirement. An agent you talk to follows the same rule: the reason first, then it does what you ask.
- **AI leadership titles.** "Director of Artificial Intelligence", "Head of Generative AI" and "VP of ML" are now AI / ML work, not "Software Engineering (not sure)".

## Upgrading from 3.0.0

Close Lookout from the tray, back up the `data` folder, replace the app folder, keep `data`, start. The first start re-judges your stored roles against the changed rules, which can take a minute or two on a large database. Expect fewer Fits and more Close calls than before.

Lookout.exe is not code-signed, so Windows shows "Windows protected your PC" the first time: choose More info, then Run anyway. SHA-256 sums are in `SHA256SUMS.txt`.
