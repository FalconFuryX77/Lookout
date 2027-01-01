# Lookout extension

The panel compares a job page with your Lookout profile, saves roles to Lookout, learns skills from profile pages, and (from 1.4.0) fills application forms from **My details**. From 1.6.0, once you allow it, it also fills and (in Apply for me) sends the applications you ask Lookout for, by itself. What it stores and sends is in [PRIVACY.md](PRIVACY.md).

## Files

| File | What it is |
| --- | --- |
| `popup.html`, `popup.js`, `popup.css` | The panel. `popup.js` reads the job and asks Lookout; it hands the top of the panel to `fill-panel.js`. |
| `fill-panel.js` | The **Fill this form** part of the panel: states, the "needs you" list, the remember offer, "What this form asked", and `pickFiller()`. |
| `autofill.js` | `formAgent(cmd, arg)`, the form reader and filler injected into the page. Self-contained: no imports. |
| `vocab.js` | What forms ask, as data: every kind of question, its English patterns, what Lookout does with it. |
| `vocab-langs.js` | The same questions in German, French, Spanish, Italian, Portuguese, Dutch, Polish, Swedish, Danish, Norwegian and Finnish, one block for each language; `vocab.js` adds them to its kinds. |
| `records.js` | Plain functions: which details may be saved, the record of each application, the remember offer. |
| `options.html`, `options.js` | Pairing, My details, the applications you filled, Remove everything. |
| `reader.js` | Reads job and profile pages. |
| `background.js`, `profiles.js` | The dot on profile pages' icon; and the thin wrapper that hands the browser's APIs to `autoapply.js` (tab loads, the popup's Carry on and Stop). |
| `autoapply.js` | Acting by itself: `makeAutoApply(env)`, the core that decides and acts on a page for an application Lookout holds. Written against a small `env`, so the tests drive it in a page. |
| `hands.js` | `formHands(cmd, arg)`, injected like `autofill.js`: attach the CV, press the one Submit (or Next, or a posting's Apply), read what the page said after, the line at the top of the page. Self-contained. |
| `allow.js` | The switch "Let Lookout fill and send forms by itself" (the optional `https://*/*` permission), in the panel and the settings page. |
| `lib/` | Copied from `public/` by `sync-shared.mjs`. |

## Fill this form

1. When the panel opens, `formAgent('scan')` runs in the tab and every same-origin frame (`allFrames`). It lists each input, select, textarea, radio group, tick-box group, ARIA combobox, listbox button, contenteditable and yes/no button pair, with its label, type, options and required flag. It also looks for anything in the way: a visible password box (sign-in), a one-time-code box, or a bot check.
2. The panel shows one of: nothing (not a form); **a sign-in or check is in the way** (a polite note and nothing else); **an application form** with the one primary button **Fill this form**; **Filled N of M on this page** with what needs you; or **a part of this page could not be reached** (a form in another site's frame, with a button that opens it on its own).
3. **Fill this form** calls `pickFiller()`, today always the rule-based filler, which runs `formAgent('fill', { values })` in the frames that had fields. On the next page of a multi-page form you click it again; the pages are joined in one record.

### How a field is understood

In order, the first that decides wins:

1. The page's `autocomplete` token (`given-name`, `email`, `tel`, `address-line1`, `cc-number`, ...).
2. A careers system's stable attribute names (below).
3. Scored label matching. The texts around a field are its label (`aria-labelledby`, `label[for]`, a wrapping label, `aria-label`, `legend`, a careers system's label element), nearby text (the closest short text before it), placeholder and title, and its name/id. Each is matched, lower-cased and without accents and punctuation, against every kind's patterns in `vocab.js`. A match in a label counts 10, nearby text 7, a placeholder 6, a name or id 5; a weak pattern half, and only in a label of six words or fewer; a `not` pattern rules a kind out for that text, and in a label for the whole field. Kinds that must never be filled (passwords, IDs) score ×2 and personal or agreement kinds ×1.5, so a close call goes the safe way. A label put as a question ("Are you…", "Do you…") can only be a question kind (work authorisation, sponsorship, notice, …), never a plain detail. A label with two questions in it is left for you, and so is one that hangs on another answer ("If yes, please give their name"). Work permission and sponsorship are answered from two lists, the countries you may work in and the countries where you need sponsorship (which may be "Every other country"), for the country the question asks about: the one it names, the one you live in when it asks about that, or else the job's own. A country on both lists means you may work there and need sponsorship. A country on neither list, a place that is no country ("in Texas"), and a job whose country Lookout does not know are left for you, and the panel says why. Below a score of 5 a field is "other".

**Forms in other languages.** Before any field is judged, the form's languages are worked out from all its labels (a word only one of them uses, or three of its small words in one question) and the page's `lang`. Then:

- Words for what is filled count only in the languages of this form; words for what must never be filled, for personal questions and for consents count in every language on every form.
- A label in another language is held to more than an English one. A yes or no question (by how it starts, by its two answers, or a question mark without a "what" or "how") takes only a yes or a no; any other question never gets one. A label of more than 9 words is not taken for a plain detail. A word for somebody else (a manager, a referee, the mother) rules out your own name, e-mail and phone.
- A box that says only "Name", "Nom" or "Nombre" is the last name beside a first name, the first name beside a last name, and both when it stands alone.
- Number ranges ("mehr als 5 Jahre"), countries (by their own names, `Intl.DisplayNames`), degree names, "please choose" and "required" are known in each language. Your answers are typed as you saved them; nothing is translated.
- Sign-in, consent, delete and pay buttons are never pressed in any language, and "Bewerbung absenden" counts as Submit, so Ask me first holds. Lookout's own rules look for Next, Submit and Apply by their English words only, or by a known careers system's markup.

The answer is then put in the way frameworks notice: the native value setter, then `input` and `change` events, with focus and blur. Selects and radios are matched by value or visible text with tolerance for country names and codes (all ISO countries via `Intl.DisplayNames`), dial codes, yes/no wordings, degree names and number ranges; two equally good options mean no choice. A yes or no is only an option that starts with that word, and never one that says more than you saved ("Yes, Green Card holder", "Yes, with sponsorship"). Pay asked in another currency or by the month or hour, and a grade on another scale, are left for you unless what you saved says the same. Comboboxes are opened, searched if they are searchable, and an option is chosen only if exactly one fits; otherwise they are closed and left empty. A filled field gets a green outline on itself, which comes off when you change it.

### What it will never do

These rules are in `autofill.js` and hold for any filler, including a future agent (pressing Submit, Next or a posting's Apply is `hands.js`'s alone, and only when the extension acts by itself in Apply for me: see below):

- Click Submit, Apply, Send, Next, Continue, Save, Sign in, Agree or Accept (`mayClick`), press Enter, or submit a form.
- Solve, hide or work around a CAPTCHA, bot check, sign-in or code prompt. Their frames and widgets are skipped. On a page where they are in the way, `fill` refuses and touches nothing.
- Tick an agreement, consent, declaration or marketing box.
- Fill a password, one-time code, card, bank or government ID field, or a date of birth, gender, ethnicity, disability, veteran, citizenship or similar question. The values of these fields never leave the page, not even into the record.
- Overwrite a value already in a field, unless Lookout put it there and you have not changed it since.
- Invent an answer to a free-text question ("Why us?", cover letter): these are listed as needing you.
- Attach a file: a résumé box is pointed at ("attach your résumé here").

### Careers-system adapters

`SYSTEMS` in `autofill.js`. Each adapter is detected by host, or by a marker in the page for embedded forms, and adds only:

- `attrs`: `[pattern, kind]` pairs matched against a field's `id`, `name`, `data-automation-id` (and its `formField-` wrapper), `data-qa` and `data-testid`;
- `container` / `labelIn`: where the system keeps a question's label;
- `special(el)`: optional, for a field whose meaning depends on where it is (Greenhouse's "Country" inside the phone fieldset is the dial code).

| System | Relies on |
| --- | --- |
| Greenhouse | `first_name`, `last_name`, `preferred_name`, `email`, `phone`, `resume`, `cover_letter`, `candidate-location` ids; `fieldset.phone-input`; `.field-wrapper` labels |
| Lever | `name`, `email`, `phone`, `org`, `location`, `urls[LinkedIn]`/`[GitHub]`/`[Portfolio]`, `eeo[...]`, `consent[...]` names; `.application-question` / `.application-label` |
| Ashby | `_systemfield_name`/`_email`/`_resume`/`_location`/`_eeoc_*` ids; `.ashby-application-form-field-entry` / `-question-title`; yes/no button pairs |
| Workday | `data-automation-id="formField-…"` wrappers and names like `legalName--firstName`, `addressLine1`, `countryRegion`, `phoneNumber`, `countryPhoneCode`, `source`; listbox buttons; multi-select search boxes are left for you (they need Enter) |
| SmartRecruiters, iCIMS, Taleo, SuccessFactors | Field names and ids as published (`firstName`, `PersonProfileFields.FirstName`, `…_FirstName`, `fbclc_fName`, ...). **Written from their public markup but not tested against a stand-in.** |

To add one: add an entry to `SYSTEMS` with `id`, `name`, `host` (a regex on the hostname), `marker` (a selector only that system's forms have), `attrs`, `container` and `labelIn`. Map only names that are stable across that system's customers, never one company's ids. Then add a stand-in page to `tests/autofill.test.mjs` written from a public application page's structure, with checks for what it fills and what it must leave.

To teach the matcher a new kind, edit `vocab.js`; to teach it a word in another language, or another language, edit `vocab-langs.js`, whose head says what each entry is for. Patterns are matched on lower-cased text without accents or punctuation (ß is ss, æ is ae, ø is o, ł is l). Then add the question to `tests/form-langs.mjs`, which holds each language's ordinary questions and the traps real forms set.

## Answers prepared by the person's agent

`pickFiller({ agent })` in `fill-panel.js` is the one place that decides who fills. When the person connected their own AI agent to Lookout (`mcp/README.md`) and **approved** an application in Lookout's Approvals, **Fill this form** asks Lookout, at that moment, for the approved package for the page (`GET /api/ext/prepared?url=`, paired only; same site as the package's application link, and the role's address when it can tell). With one, `pickFiller` returns the prepared filler, of the same shape (`{ id, label, fill({ tabId, frameIds, values, pages }) }`):

- It fills the rule-based way as always, and adds the prepared answers through `formAgent('fill', { values, assign: { fieldKey: answer } })`, so every rule above holds: never send, never pass a check, never overwrite you.
- An answer goes only into a free-text question (`cls` "needs"): the same question, or one sharing most of its words, and only when exactly one prepared answer fits best (`matchAnswer`). The prepared cover letter goes into a cover-letter **text box**, never a file box. Never a signature, and never a personal, agreement, "left" or "never" field: those have other classes and are not looked at (`preparedAssign`).
- Only answers that are ready are handed over (an answer marked as needing the person is not), and the panel says how many answers came from the approved application, written by which agent, to check before sending.

Without an approved package, nothing changes: the rule-based filler for everyone.

## Acting by itself (1.6.0)

With **Let Lookout fill and send forms by itself** switched on (the optional permission `https://*/*`, asked from the click; nothing else is added: no `tabs`, `alarms`, `webNavigation` or `notifications`), the extension is the hands for applications Lookout holds (`src/applysend.mjs` on the Lookout side). What it does and never does is in [PRIVACY.md](PRIVACY.md), "Acting by itself". How:

1. `background.js` listens for tabs that finish loading (`chrome.tabs.onUpdated`, status complete, `https` only) and calls `autoapply.js`'s `onPage(tabId)`.
2. `onPage` asks Lookout `GET /api/ext/sending?auto=1` (cached 15 seconds; a fresh answer right before Submit). It matches the tab with an application by site (`siteOf`), then by the job's address (`jobKey`), then by the ids in the application's address, then (only for the form Lookout opened in the last 10 minutes on the very same host, which no other tab holds) as the form that just opened. No match: nothing is read. A match: `GET /api/ext/prepared?url=&id=` for the package (answers, mode, the CV's address).
3. It runs `formAgent('scan')` in every frame, and acts as the top of `autoapply.js` says: gates (`signin`, `code`, `check`) make it report and wait (`formHands('watch')` makes the page ask it to look again every 4 seconds, with no limit on how long the person may take; a code box on the application form itself stops being a gate once the whole code is typed, `codeTyped`, and is one again if the form refuses that code); a form is filled with `formAgent('fill', { values, assign: preparedAssign(...) })`, a `resume` file box gets the CV (`formHands('attach')`: a `File` in a `DataTransfer`, set on the input, with `input` and `change`; checked with `files.length`), the page is read again, and a required question still empty (`empty` in the reader's output, which says whether a field holds anything without giving its value) stops it.
4. Submit (`formHands('submit')`): the system's own control (Greenhouse `#submit_app` / `#application-form button[type=submit]`, Lever `#btn-submit` / `[data-qa=btn-submit]`, Ashby `.ashby-application-form-submit-button`, Workday `pageFooterNextButton`, treated as Next unless it says Submit), else the one visible button in the one form with fields whose words are Submit, Apply, Send application and the like (or Next, Continue). Exactly one candidate, or nothing is pressed. Once a page per application.
5. The answer (`formHands('outcome')`, for up to 30 seconds): **sent** when words that were not on the page before say so (thank you for applying, application received or submitted, successfully applied...), or the address moved to a confirmation address (`/thanks`, `/confirmation`, `/submitted`...) and the form is gone; **needs you** with the form's error messages (new error texts, `aria-invalid` fields, boxes the browser's own validation refuses); the **next page** of the form (its fields changed): filled the same way, up to 8 pages; nothing recognisable: "Lookout pressed Submit but could not tell whether it went through. Check the page."

What this is tested against: stand-in pages in `tests/autofill.test.mjs` (a Greenhouse-like form, a sign-in page, a check page, an error after Submit, a posting with an Apply link). The per-system Submit selectors other than that stand-in's, and the confirmation pages of real careers sites, are written from their public markup and not tested against real sites. Lookout makes no cover-letter PDF, so a cover-letter file box is left for the person (a required one stops it).

## Tests

`node tests/autofill.test.mjs` injects `formAgent` into made-up forms in a headless Edge or Chrome and renders the real panel and options page with a stand-in `chrome` API. It cannot load the extension itself, so these are not covered: real `chrome.scripting` with `allFrames` (how the browser treats cross-origin and `about:blank` frames), the real popup's size and scrolling, the isolated world the reader runs in, clipboard and download in the popup, and real careers sites.
