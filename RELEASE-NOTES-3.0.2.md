# Lookout 3.0.2

Applying now works end to end: your agent fills the employer's form itself, in your own browser, and Lookout no longer asks you to approve a form it has not read. The browser extension is 1.7.0.

## What changed

- **Your agent fills the form.** With Let Lookout start your agent on, and the extension's "Let Lookout fill and send forms by itself" switch on, your agent reads the real form through the extension (every question, its options, whether it is required, any error shown) and answers from your profile, your CV and the prepared application. It handles custom dropdowns and forms with several steps, attaches the CV, and checks the result. In **Apply for me** it presses Submit. In **Ask me first** it fills the form and you press Submit. If your agent cannot be started, the extension's fixed rules fill what they can and Approvals says why.
- **Sign-ins.** At a sign-in, a one-time code or a bot check, Lookout stops, says so at the top of the page and in Approvals, and carries on by itself once you are through. It never types a password or a code, never creates an account, never ticks an agreement and never touches a bot check.
- **No approving a form nobody has read.** A prepared application whose form Lookout has not seen (for example one behind a sign-in) has no Approve button. It says so and offers **Open the form**: you sign in, your agent fills the real form, and you check it there. Applications prepared before this version show Open the form too.
- **"Have my agent fill this"** is a new button in the extension on any form page, also for a form that did not come from Lookout. It stops before Submit.
- **Your own chat agent** has the same form tools, so it can open a role's form and fill it from a conversation.
- **No limits on filling a form.** A run that fills a form has no time, spending or turn limit and does not count toward your runs a day. It ends when your agent finishes or you cancel it, and it uses your own Claude plan while it runs. Waiting for you at a sign-in does not time out.
- **Prepare and CV requests queue.** Ask for several in a row and go on reading; each waits its turn.
- **Apply for me starts with the first application.** The "first applications always come to you" number now starts at 0 (it was 10). Change it in Settings → Applying.
- **The tunnel starts with Lookout.** If you use an ngrok address for your phone, Lookout starts ngrok itself, including one installed from the Microsoft Store, and Settings → Other devices has a button for it.
- **Extension fixes.** Its settings page scrolls again, and My details fills itself from your Lookout profile once paired.

## What to know

- The agent filling forms was checked on stand-in forms and on one live Greenhouse form (reading and filling, not sending). Lever, Ashby, Workday and forms behind a sign-in are not yet proven. Treat the first few applications as a trial and watch them.
- A sent application cannot be recalled. Some employers' terms do not allow automated applications.
- Lookout does not make a cover-letter file yet. A form that requires one stops for you.

## Upgrading from 3.0.1

Close Lookout from the tray, back up the `data` folder, replace the app folder, keep `data`, start. Then replace the extension's folder with the one in `Lookout-extension.zip` and press reload on it on your browser's Extensions page. It should show 1.7.0.

Lookout.exe is not code-signed, so Windows shows "Windows protected your PC" the first time: choose More info, then Run anyway. SHA-256 sums are in `SHA256SUMS.txt`.
