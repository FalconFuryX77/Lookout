# Your rules: the format

A rule is plain JSON. You can write one in Settings, Your rules (with the form, or with "Edit as JSON"), and your agent can write one for you (the tool `your_rules`). Lookout checks every rule before saving it; a rule that does not fit this format is refused with a message naming the field, for example `if[0].value: a number from 0.`

Rules run after Lookout's own rules (RULES.md, chapter 4) and after your keywords, in the order of the list. Every change takes effect at once.

## A rule

```json
{
  "name": "No on-call roles",
  "on": true,
  "match": "all",
  "if": [
    { "fact": "text", "op": "any", "value": ["on-call", "pager duty"] }
  ],
  "unless": [
    { "fact": "type", "op": "is", "value": ["Internship"] }
  ],
  "then": [
    { "do": "aside" },
    { "do": "label", "text": "On-call" }
  ]
}
```

| Field | What it is |
| --- | --- |
| `name` | The rule's name, up to 80 characters. Shown in every reason the rule gives ("Set aside by your rule 'No on-call roles'."). |
| `on` | `true` (the default) or `false`. A rule switched off does nothing. |
| `match` | `"all"` (the default): every condition in `if` must hold. `"any"`: one is enough. |
| `if` | One or more conditions (at most 30). |
| `unless` | Optional. Conditions that stop the rule: if any of them holds, the rule does nothing ("and none of these"). |
| `then` | One or more actions. |
| `id` | Optional. Lookout gives each rule one; saving a rule with the id of an existing rule replaces it. |

## Conditions

A condition is `{ "fact": ..., "op": ..., "value": ... }`. Words are matched as whole words, with case and accents ignored, in the title and in the posting's own text (its "About us" part is left out). A list of values matches when any of them does.

| `fact` | `op` | `value` |
| --- | --- | --- |
| `title`, `text`, `anywhere` (title or text) | `all`, `any`, `none` | a list of words or phrases |
| `skill` (a skill it names) | `names`, `requires` (not only nice to have), `nice` | a list of skills |
| `company` | `is`, `not`, `contains` | a list of names |
| `kind` (kind of work) | `is`, `not` | a list from Lookout's kinds, such as `Backend`, `Robotics & Autonomy`, `Mechanical` |
| `field` | `is`, `not` | `Computing`, `Core Engineering`, `Product & Design`, `Business`, `Science & Research`, `Other` |
| `computing` | `is` | `yes`, `no` or `unsure` |
| `country` (any country it names) | `is`, `not` | a list of countries |
| `place` (its location text) | `contains` | a list of words |
| `remote` | `is` | `remote` (any kind), `anywhere`, `limited to countries`, `countries not stated`, `not remote` |
| `workMode` | `is`, `not` | `Remote`, `Hybrid`, `On-site`, `Not stated` |
| `level` | `is`, `not` | `Intern`, `Entry`, `Mid`, `Senior`, `Senior+`, `Not stated` |
| `years` (years of experience asked) | `atLeast`, `atMost` (a number), `stated`, `notStated` (no value) | a number |
| `degree` (degree asked) | `is` (a list), `stated`, `notStated` | `Bachelor's`, `Master's`, `PhD` |
| `pay` (thousands of US dollars a year) | `atLeast`, `atMost`, `stated`, `notStated` | a number |
| `type` | `is`, `not` | `Internship`, `Apprenticeship`, `Full-time`, `Part-time`, `Contract` |
| `visa` | `is`, `not` | `Sponsors visa`, `No sponsorship`, `Citizens only`, `US persons only`, `Security clearance`, `Not stated` |
| `offers` | `is`, `not` | `visa sponsorship`, `sponsorship in some cases`, `relocation` |
| `workRight` (the right to work it asks for) | `is`, `not` (a list of countries), `stated`, `notStated` | a list of countries |
| `language` | `requires`, `prefers`, `writtenIn` | a list of languages |
| `unpaid` | `is` | `true` or `false` |
| `posted` | `within`, `olderThan` | a number of days |
| `source` (where Lookout found it) | `is`, `not` | a list of source ids, such as `ats` (a company's careers site) or `linkedin` |
| `funded` (the company was recently funded) | `is` | `true` or `false` |
| `fundStage` | `is`, `not` | `YC`, `Pre-seed / Seed`, `Series A`, `Series B+`, `Raised (undisclosed)` |
| `followed`, `blocked` (a company you follow or blocked) | `is` | `true` or `false` |
| `base` (Lookout's own outcome) | `is`, `not` | `fit`, `close call`, `set aside` |
| `baseRule` (which of Lookout's rules set it aside) | `is` | a list of rule ids: `place`, `gradyear`, `workright`, `citizen`, `degree`, `language`, `years`, `senior`, `overqualified`, `title`, `enrolled`, `kind`, `notcs`, `skills`, `unpaid`, `computing` |
| `skillCount` | `haveAtLeast` (you have at least this many of the skills it names), `haveAll` (no value), `namedAtLeast` (it names at least this many) | a number |
| `view` | `matches` | a list of saved views, by name or id |

## Actions

An action is `{ "do": ... }`. For each kind of action (the outcome, the order, alerts, Apply for me) the first rule that matches wins; labels add up; one rule may hold one action of each kind.

| `do` | What it does |
| --- | --- |
| `fit` | Treat the role as a Fit (it is then shown and may alert, wherever it is). |
| `aside` | Set the role aside. |
| `first`, `last` | Keep the outcome; put the role first or last inside its own section. |
| `alert` | Alert at a loudness: add `"loud"`: `min`, `low`, `default`, `high` or `max`. |
| `noalert` | Never alert for this role. |
| `label` | Add a label shown on the role: add `"text"`, up to 40 characters. |
| `allowApply` | Apply for me may send this role (within its limits), even when it is not a Fit. |
| `forbidApply` | Apply for me may not send this role. Always beats `allowApply`. |

## What no rule can do

- Show a role that was taken down, or that may not be a real opening, as open.
- Let Apply for me send a role that a rule forbids.
- Change where your agent must stop and hand over to you (a sign-in, a bot check, a password, a consent, a payment, an ID).
- Change any of the five settings that stay with you: Ask me first or Apply for me and its limits; Let Lookout start your agent; Other devices, the tunnel and the device key; API keys, the agent's key and the browser program; clearing a profile, deleting data, importing or restoring a backup.

## Your keywords

Two lists, not rules: "Also look for" (a role with one of the words is shown, and may alert, even when it is not computing work; every other rule still holds) and "Never show" (a role with one of the words is set aside; it wins over everything). Same matching as above.
