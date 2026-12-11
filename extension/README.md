# Lookout extension

The panel compares a job page with your Lookout profile, saves roles to Lookout, learns skills from profile pages, and (from 1.4.0) fills application forms from **My details**. What it stores and sends is in [PRIVACY.md](PRIVACY.md).

## Files

| File | What it is |
| --- | --- |
| `popup.html`, `popup.js`, `popup.css` | The panel. `popup.js` reads the job and asks Lookout; it hands the top of the panel to `fill-panel.js`. |
| `fill-panel.js` | The **Fill this form** part of the panel: states, the "needs you" list, the remember offer, "What this form asked", and `pickFiller()`. |
| `autofill.js` | `formAgent(cmd, arg)`, the form reader and filler injected into the page. Self-contained: no imports. |
| `vocab.js` | What forms ask, as data: every kind of question, its patterns, what Lookout does with it. |
| `records.js` | Plain functions: which details may be saved, the record of each application, the remember offer. |
| `options.html`, `options.js` | Pairing, My details, the applications you filled, Remove everything. |
| `reader.js` | Reads job and profile pages. |
| `background.js`, `profiles.js` | The dot on profile pages' icon. |
| `lib/` | Copied from `public/` by `sync-shared.mjs`. |

## Fill this form

1. When the panel opens, `formAgent('scan')` runs in the tab and every same-origin frame (`allFrames`). It lists each input, select, textarea, radio group, tick-box group, ARIA combobox, listbox button, contenteditable and yes/no button pair, with its label, type, options and required flag. It also looks for anything in the way: a visible password box (sign-in), a one-time-code box, or a bot check.
2. The panel shows one of: nothing (not a form); **a sign-in or check is in the way** (a polite note and nothing else); **an application form** with the one primary button **Fill this form**; **Filled N of M on this page** with what needs you; or **a part of this page could not be reached** (a form in another site's frame, with a button that opens it on its own).
3. **Fill this form** calls `pickFiller()`, today always the rule-based filler, which runs `formAgent('fill', { values })` in the frames that had fields. On the next page of a multi-page form you click it again; the pages are joined in one record.

### How a field is understood

In order, the first that decides wins:

1. The page's `autocomplete` token (`given-name`, `email`, `tel`, `address-line1`, `cc-number`, ...).
2. A careers system's stable attribute names (below).
3. Scored label matching. The texts around a field are its label (`aria-labelledby`, `label[for]`, a wrapping label, `aria-label`, `legend`, a careers system's label element), nearby text (the closest short text before it), placeholder and title, and its name/id. Each is matched, lower-cased and without accents and punctuation, against every kind's patterns in `vocab.js`. A match in a label counts 10, nearby text 7, a placeholder 6, a name or id 5; a weak pattern half; a `not` pattern rules a kind out for that text. Kinds that must never be filled (passwords, IDs) score ×2 and personal or agreement kinds ×1.5, so a close call goes the safe way. A label put as a question ("Are you…", "Do you…") can only be a question kind (work authorisation, sponsorship, notice, …), never a plain detail. A label with two questions in it is left for you. Below a score of 5 a field is "other".

The answer is then put in the way frameworks notice: the native value setter, then `input` and `change` events, with focus and blur. Selects and radios are matched by value or visible text with tolerance for country names and codes (all ISO countries via `Intl.DisplayNames`), dial codes, yes/no wordings, degree names and number ranges; two equally good options mean no choice. Comboboxes are opened, searched if they are searchable, and an option is chosen only if exactly one fits; otherwise they are closed and left empty. A filled field gets a green outline on itself, which comes off when you change it.

### What it will never do

These rules are in `autofill.js` and hold for any filler, including a future agent:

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

To teach the matcher a new kind or language, edit `vocab.js`: add patterns under `words.<language>`. Patterns are matched on lower-cased text without accents or punctuation.

## Answers prepared by the person's agent

`pickFiller({ agent })` in `fill-panel.js` is the one place that decides who fills. When the person connected their own AI agent to Lookout (`mcp/README.md`) and **approved** an application in Lookout's Approvals, **Fill this form** asks Lookout, at that moment, for the approved package for the page (`GET /api/ext/prepared?url=`, paired only; same site as the package's application link, and the role's address when it can tell). With one, `pickFiller` returns the prepared filler, of the same shape (`{ id, label, fill({ tabId, frameIds, values, pages }) }`):

- It fills the rule-based way as always, and adds the prepared answers through `formAgent('fill', { values, assign: { fieldKey: answer } })`, so every rule above holds: never send, never pass a check, never overwrite you.
- An answer goes only into a free-text question (`cls` "needs"): the same question, or one sharing most of its words, and only when exactly one prepared answer fits best (`matchAnswer`). The prepared cover letter goes into a cover-letter **text box**, never a file box. Never a signature, and never a personal, agreement, "left" or "never" field: those have other classes and are not looked at (`preparedAssign`).
- Only answers that are ready are handed over (an answer marked as needing the person is not), and the panel says how many answers came from the approved application, written by which agent, to check before sending.

Without an approved package, nothing changes: the rule-based filler for everyone.

## Tests

`node tests/autofill.test.mjs` injects `formAgent` into made-up forms in a headless Edge or Chrome and renders the real panel and options page with a stand-in `chrome` API. It cannot load the extension itself, so these are not covered: real `chrome.scripting` with `allFrames` (how the browser treats cross-origin and `about:blank` frames), the real popup's size and scrolling, the isolated world the reader runs in, clipboard and download in the popup, and real careers sites.
