# Lookout 3.1.0

Lookout now reads the careers sites of Google and Microsoft, works for people in any country, starts several times faster, and closes cleanly. The browser extension is 1.7.1.

## What is new

- **Google and Microsoft.** Lookout reads their own careers sites, as far as each site allows. The Sources page says in words how much of each was read, and when a site has asked it to wait.
- **Amazon and Apple, if you choose.** Both are experimental sources and **off by default**, because their terms forbid automated reading. Lookout shows you the terms and asks before it switches one on. While one is off, nothing is asked of that company's site. An AI agent cannot switch them on.
- **Your countries, not one country.** Those four sites are read for the country in your profile and the ones you may also work in, plus remote roles, with the places each remote role is limited to. The Location filter lists real countries, and a role in several shows under each. Your first saved view follows your country.
- **Internships stay while they are open.** An internship older than 60 days stays for as long as its employer still lists it.
- **Your phone is told when an application needs you.** If a form stops for a sign-in, a code, a check or a question, you get one alert for each thing it needs. Quiet hours hold it, and the alert never contains the code or an answer.
- **Better CVs.** The résumé you imported now counts beside your profile, so a CV can say more than titles and tools. Every line is still checked against what you wrote.

## Faster

Measured with 34,194 roles on file:

| | Before | Now |
| --- | --- | --- |
| Lookout answers after starting | 42 to 55 s | 10 to 12 s |
| The list is complete after starting | 87 to 99 s | 14 s |
| For you opens | about 1.8 s | about 0.5 s |
| Longest pause while saving | about 0.5 s | under 0.2 s |

## Fixed

- **Closing.** Lookout no longer holds up a Windows shutdown. Closing it saves everything first and stops the scanner, the tunnel and any agent run.
- **"Too many requests."** When a careers platform asks Lookout to slow down, Lookout rests the whole platform and then asks more slowly. Before, it went on asking and marked the boards as broken. Boards marked that way are read as usual again after you update.
- **Dead lists.** A GitHub list that keeps failing is asked less and less. One that Lookout found by itself is dropped once its file has been gone for a day.
- **Emailed codes.** A form that asks for an emailed code after Submit now goes on once you have typed it.
- **Wrong answers on forms.** The extension's fixed rules misread some questions. "Are you authorized to work here without sponsorship?" got No from somebody who is allowed and needs none, "How did you hear about this position?" got the job title, and a list of work permits could get the wrong one. Lookout now leaves a question to you or your agent when it asks two things at once, depends on another answer, or offers choices that say more than you saved. Checked on about 3,700 different questions from public forms.
- **Work permission and visa sponsorship.** A form used to get the same Yes or No for every country. In Settings, You, you now list the countries you may work in and the countries where you need sponsorship ("Every other country" is one pick), and the extension and your agent answer for the country each question asks about. If a country is on neither list, or Lookout cannot tell which country is meant, the question is left to you, with the reason. The plain Yes and No saved in My details before are no longer used, so fill in the two lists after you update.
- **Your details in forms.** Email, phone, links, degree and graduation year in the extension follow your Lookout profile. A Website box gets your GitHub address when you have no site of your own.
- **Outside access on a Mac or Linux.** When Lookout runs ngrok for you there, Stop and closing Lookout now end ngrok too. Before, it could stay running with the address still open.
- **Jobs after For you.** Going from For you to another screen and then to Jobs showed For you's list and title on the Jobs screen. Jobs now shows its own list again, with the roles that came in meanwhile.
- **The first scan of a new copy.** Roles show in the list as they are found. Before, it could say "Nothing matches" for half a minute beside a count of a thousand roles, and the counts of Signals and Sources stayed at 0.
- **Smaller things.** The log no longer grows without end. A backup's temporary copy is always deleted. The searches for new job lists follow the year. Long folder paths fit the screen on a phone.

## Applying

- **Ask me first** is the default: your agent fills the form, and you press Submit.
- **Apply for me** is marked **Beta**. It has been proven on one live Greenhouse application. Lever, Ashby, Workday and forms behind a sign-in are not yet proven, so watch the first few.
- **A safety stop.** A run that fills a form now ends after 80 steps or $5.00. It still has no time limit and does not count toward your runs a day.
- A sent application cannot be recalled, and some employers' terms do not allow automated applications.
- Lookout does not make a cover-letter file yet. A form that requires one stops for you.

## Mac and Linux

The scanner and every screen also run from source in your browser, with Node.js 22.13 or newer: see [the website](https://falconfuryx77.github.io/Lookout/#mac-linux). The packaged app, with its own window and tray icon, is for Windows only.

## Upgrading from 3.0.2

Close Lookout from the tray, back up the `data` folder, replace the app folder, keep `data`, start. The first start reads every stored role again, so it takes longer than the ones after it. Then replace the extension's folder with the one in `Lookout-extension.zip` and press reload on it on your browser's Extensions page. It should show 1.7.1.

Lookout.exe is not code-signed, so Windows shows "Windows protected your PC" the first time: choose More info, then Run anyway. SHA-256 sums are in `SHA256SUMS.txt`.
