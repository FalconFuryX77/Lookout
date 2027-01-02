# Lookout 3.2.0

Lookout now reads postings and application forms in eleven more languages, and turns a cover letter into a file. The browser extension is 1.8.0.

## What is new

- **Postings in eleven more languages.** German, French, Spanish, Portuguese, Italian, Dutch, Polish, Swedish, Danish, Norwegian and Finnish. Lookout takes from them what it takes from English ones: the kind of work, the years, degree and languages asked for, the pay, where the work is done and who may apply. It uses fixed word lists on your computer: no AI, and nothing goes to a translation service. A role that asks for a language you do not list is set aside, and a posting that is only written in one is a close call, as before.
- **Application forms in the same languages.** The extension fills what it knows and leaves the rest to you. It was tested on 405 public forms. Questions about work permission are answered from your two lists of countries, also when the form says "Deutschland" or "los Estados Unidos". If Lookout cannot tell which country is meant, the question is left to you.
- **Cover letters as a PDF.** A letter your agent wrote has a **Download PDF** button, and the extension attaches it where a form asks for a cover letter file. A letter with something still to fill in, like "[hiring manager]", is not attached.
- **Letters and answers in a language you know.** When a posting is in German and your profile lists German, your agent is told to write the cover letter and the free answers in German. In a language you do not list, it writes in English, and Lookout refuses a text in the wrong one. List your languages in **Settings → Profile**.

## Fixed

- **The headline on a CV.** A headline that names other work than the role's is left off that CV: "Android Developer" no longer stands on a CV for a machine learning role.
- **Pay in other dollars.** CA$, A$, S$, NT$ and MX$ were read as US dollars. They are now that country's money.
- **Plain IT titles.** "IT Architect", "IT Apprentice" and "IT Working Student" count as computing work. Titles marked "Non-Tech" do not.
- **Grades.** "CGPA 8.6" in a résumé was kept as a bare 8.6, so Lookout asked for your grade again.
- **Checksums.** `sha256sum -c SHA256SUMS.txt` works on a Mac and on Linux.
- **Examples in Profile** are no longer all Indian.

## Good to know

- **The first start takes longer, once.** Lookout reads its stored postings in other languages again.
- **Your list gets shorter.** Roles whose titles Lookout could not read before, such as warehouse, nursing and sales work, now leave it. Roles in your pipeline stay.
- **Less tested languages.** Italian, Polish, Danish, Norwegian and Finnish were checked on few real postings (5 to 27 each), and Polish on three forms only.
- **CVs are not translated.** A CV stays in the language of your profile, because Lookout checks every line against it. Lookout's own screens are in English.
- **Apply for me is still Beta.** It has been proven on one live Greenhouse application. On a form in another language, Lookout finds Next and Submit only on Greenhouse, Lever and Ashby. Elsewhere it fills the form and stops for you.

## Upgrading from 3.1.0

Close Lookout from the tray, back up the `data` folder, replace the app folder, keep `data`, start. Then replace the extension's folder with the one in `Lookout-extension.zip` and press reload on it on your browser's Extensions page. It should show 1.8.0.

On a Mac or Linux, Lookout runs from source: see [the website](https://falconfuryx77.github.io/Lookout/#mac-linux).

Lookout.exe is not code-signed, so Windows shows "Windows protected your PC" the first time: choose More info, then Run anyway. SHA-256 sums are in `SHA256SUMS.txt`.
