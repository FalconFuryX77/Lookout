# Lookout's agent connector

A person's own AI coding agent (Claude Code, Cursor, Gemini CLI, Codex and the like) can work inside Lookout through the **Model Context Protocol** (MCP). The agent finds roles (each with the outcome Lookout's rules gave it), writes evaluations, tailored CVs, cover letters and a form's answers, puts applications in **Approvals**, and, only if the person chose **Apply for me**, fills and sends application forms with its own browser tools. Lookout's own browser extension also fills and sends prepared applications in the person's browser (extension 1.6.0), so an agent without a browser prepares and stops.

`mcp/server.mjs` is a stdio MCP server with no dependencies. It holds no data: each tool is one request to the Lookout running on this computer (`http://127.0.0.1:<port>/api/agent/tool/<name>`) with the agent key as a Bearer token. If Lookout is not running, every tool says so in one sentence.

## Connecting

In Lookout: **Settings → AI → Connect your agent** shows the command that works on this computer:

```
<node> "<Lookout folder>/bin/lookout.mjs" connect
```

`<node>` is the Node.js running Lookout: plain `node` when it is the one on the PATH, otherwise its full path (in the Windows download, `runtime\node.exe` inside the Lookout folder). The entry it writes uses the same Node, so a person with only the download can connect an agent. It finds the agent tools you have installed (by their settings files), shows what it will change, backs up every file it edits, and adds one MCP server called `lookout` to each. Other entries are never touched.

- `--print` shows the entry and where it goes, and writes nothing.
- `--remove` takes Lookout's entry out again (and only that).
- `--yes`, `--only claude,cursor,gemini,codex`, `--contact yes|no`, `--port N`, `--home DIR` (a different home folder; the tests use this).
- `lookout status` says whether Lookout is running, whether an agent is connected, and which tools have the entry. `lookout start` starts Lookout if it is not running.

Once Lookout is published to npm, the short form will be `npx lookout connect`. **It is not published yet**, so that form does not work today.

Then restart the agent and ask it to "check Lookout". Lookout's AI card shows it as connected, with its name and when it was last seen. **Disconnect** there makes a new key, which cuts off every agent until the command is run again.

### The entry

Every tool gets the same server: Node, the absolute path of `mcp/server.mjs`, and two environment variables. The key goes in the environment, never on the command line.

```json
{
  "mcpServers": {
    "lookout": {
      "command": "<path to node>",
      "args": ["<Lookout folder>/mcp/server.mjs"],
      "env": { "LOOKOUT_AGENT_KEY": "<the key from lookout connect --print>", "LOOKOUT_PORT": "4173" }
    }
  }
}
```

### By hand, per tool

Where each tool keeps its per-user servers, read from each tool's own documentation on 2026-12-10. `~` is your home folder (`%USERPROFILE%` on Windows).

| Tool | File (per user) | Shape | Its own command |
| --- | --- | --- | --- |
| Claude Code | `~/.claude.json` | top-level `"mcpServers"` (user scope) | `claude mcp add --scope user --env LOOKOUT_AGENT_KEY=<key> --env LOOKOUT_PORT=4173 lookout -- <node> <server.mjs>` |
| Cursor | `~/.cursor/mcp.json` | `"mcpServers"` | none documented; Cursor's MCP settings or the file |
| Gemini CLI | `~/.gemini/settings.json` | `"mcpServers"` | `gemini mcp add -s user -e LOOKOUT_AGENT_KEY=<key> -e LOOKOUT_PORT=4173 lookout <node> <server.mjs>` |
| Codex | `~/.codex/config.toml` (or `$CODEX_HOME/config.toml`) | `[mcp_servers.lookout]` with `command`, `args`, and an `[mcp_servers.lookout.env]` table | `codex mcp add lookout --env LOOKOUT_AGENT_KEY=<key> --env LOOKOUT_PORT=4173 -- <node> <server.mjs>` |

Pages read: code.claude.com/docs/en/mcp (Claude Code), the Cursor MCP page (cursor.com/docs, which now redirects to docs.grok.com/build/agents-window/mcp), github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md (Gemini CLI), developers.openai.com/codex/mcp and developers.openai.com/codex/config-advanced (Codex).

Not confirmed by those pages, and so checked only against made-up files in the tests: that Claude Code's user scope is the **top-level** `"mcpServers"` of `~/.claude.json` (its page says user-scoped servers are stored in that file but shows only the per-project shape inside it; the top-level key is written from what is generally known of Claude Code, not verified against a running copy; if in doubt, use `claude mcp add --scope user` instead); the Windows paths (the pages give `~` only); and whether `CLAUDE_CONFIG_DIR` moves `.claude.json` (this command assumes it does). Claude Code rewrites `~/.claude.json` often: if it is running while you connect, restart it afterwards. No real agent has been connected by the tests.

## Protocol

Implemented from modelcontextprotocol.io (read 2026-12-10), both eras the spec's Versioning page describes:

- **Modern, 2026-07-28**: no handshake; each request carries `_meta["io.modelcontextprotocol/protocolVersion"]`; `server/discover` gives the supported versions, capabilities and `serverInfo`; an unsupported version is error `-32022` with `{ supported, requested }`; results carry `resultType: "complete"`.
- **Legacy, 2025-11-25 (also 2025-06-18, 2025-03-26, 2024-11-05)**: `initialize` answers the client's version if supported, else 2025-11-25; then `notifications/initialized`.
- stdio: one JSON-RPC message per line, UTF-8, nothing but protocol on stdout, logs on stderr, exits when stdin closes. No batches.
- Capabilities: `tools`, `prompts`, `resources` (no list changes). Tool failures are results with `isError: true`; an unknown tool, prompt, resource or cursor is `-32602`; an unknown method `-32601`; a bad line `-32700`.
- Input schemas are JSON Schema 2020-12 (the MCP default). Tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) are hints only.

## Tools

Every list is paged (`page`, `per`) and says its `total` and `pages`; nothing is cut off silently.

| Tool | What it does |
| --- | --- |
| `for_you` | Roles that fit the person by Lookout's rules, then close calls (one open fact, named), each with "You have h of the n skills it names". |
| `search_roles` | Every role: text, place, work mode, most years asked, posted within N days, company. |
| `get_role` | One role in full: facts, posting text, where found, application link and its kind, the company's funding with its source, published contacts with their pages, pipeline stage, what was prepared. |
| `get_company` | A company: site, funding rounds with sources, contacts and founders with sources, open roles. |
| `get_profile` | The profile without contact details, each entry with an id for CV lines; the fit profile; the limits. |
| `get_contact_details` | Name, email, phone, links, and answers approved before. On by default; if the person switched it off, it refuses and says why. |
| `save_evaluation` | Your one-word suggestion (shown as "Your agent's suggestion", never used to order or alert), fit, pay, company signs (each with a source page), red flags, is the listing real. |
| `get_cv_brief` | Everything to tailor one role's CV in one go: who chooses (Agent decides, Agent assists, You decide) and the person's picks, the role, the profile, each project's links and link-scan findings, the chosen header, the template's presence, and the source résumé's path and text. |
| `get_cv_template` | The person's own CV template, if they set one: its path, a picture of each page, what Lookout measured (page size, margins, fonts, sizes, colours, columns), the layout read by rules, and its text. |
| `save_cv` | A tailored CV, every line naming its profile entry (or `resume`, a part of the imported résumé that is no entry); a line must hold in that entry or its part of the résumé, else it is flagged. A line that only repeats its entry's heading is left out. Lines may sit under entries (a job, a project with its own link); a link in a line, more than three header links, or a link given twice is refused. An optional layout (HTML and CSS with a slot for every fact) reproduces the person's template; text outside a slot, scripts and anything fetched are refused. |
| `save_cover_letter` | A cover letter. |
| `save_answers` | Answers to a form's questions, each with where it came from. |
| `prepare_application` | Bundle what exists for a role into Approvals, with the reason. |
| `get_apply_rules` | Ask me first or Apply for me, its limits, and what always makes the agent stop; for a role, whether it may apply now. |
| `record_application` | What a form asked and what was entered, page by page, whether it was sent and by whom (the extension's record shape). |
| `set_stage` | Move a role in the pipeline, and hide it or show it again (recorded, with an Undo). |
| `add_note` | Add a note to a role, marked as the agent's. |
| `render_cv_pdf` | A one-page PDF of the saved CV (traced and confirmed lines only), printed by an installed Chromium browser in Lookout's own layout or the agent's; returns its path and a picture of each page. |
| `reputation_requests` | The companies the person asked Lookout to look up (what people have written about working there) that wait for the agent. |
| `get_reputation_brief` | For one company: Lookout's standard instructions and answer format (the same for every route), what Lookout already read (Hacker News, stored news, its own hiring history) and searches to start from. Works without a waiting request. |
| `save_reputation` | The answer: good and bad points each with source pages and dates, pay remarks quoted, pages read. Lookout leaves out any point without a source address and date and anything giving a score or rating, keeps plain text only, and labels it as the agent's. |

| `get_settings` | What the Settings screens hold: the profile (no contact details), keywords, rules, Lookout's rules, saved views, alerts, sources, companies, appearance, and the settings only the person may change. |
| `change_profile` | Profile fields, kinds of work, country, languages and the limits of How roles are chosen; the tailored CV's settings (who chooses what goes in, what the header shows, deleting rendered CVs of finished roles). Name, email, phone, city and links are refused, and so is attaching or removing the CV template or the kept résumé file. With `entries` it adds, changes or removes one education, experience or project entry by its id (`get_profile` lists them): each field is checked, the text line follows, the id stays (a role's CV picks point at it), and each change has its own Undo. |
| `cv_picks` | What goes on one role's CV: who chooses for this role, and which projects, experience, education and skills are taken off (recorded, with an Undo). |
| `change_keywords` | Also look for and Never show: add or remove words. |
| `your_rules` | The person's own rules: list, get, save, delete, reorder, switch, and try (how many stored roles a rule or keyword would change, with up to 20 examples each way). |
| `lookout_rules` | Lookout's own rules: list, switch one off or on, set a number. Taken down and not a real opening never switch off. |
| `saved_views` | Saved views: list, create, change, delete, the bell and its loudness. A view's own channel stays the person's. |
| `change_setting` | One setting by name (fit-only alerts, quiet hours, loudness, scope, pace, LinkedIn searches, AI model and limit, appearance...). Refuses the five person-only settings and the contact-details switch. |
| `change_sources` | Follow or drop a careers board, switch a source. Importing a list or removing every source is refused. |
| `change_companies` | Block, unblock, follow, unfollow a company. |
| `agent_changes` | The record of what agents changed, newest first, paged, with before, after and whether the person undid it. |
| `get_tuning_brief` | For "tune my Lookout rules": a batch of about 100 roles (open or unsure facts, a sample each set-aside rule set aside, fits, and every role the person acted on), in parts of at most 20 roles and 36,000 characters, so an agent program shows each part whole; each role with the facts the rules read, its outcome and reasons, and its own posting text (at most 1,500 characters). Part 1 adds the instructions, the answer format and the profile's facts (no contact details). |
| `save_tuning_review` | The review: a verdict per role (right, or which fact was misread with the posting's words), word-list changes with their evidence, and misreadings for the developer. Checked strictly; a claim whose quote is not in that posting is left out and counted. Nothing changes at once: Lookout counts each change across reviews and applies it itself, within the guard rails of RULES.md 4.7. |

That is 35 tools (`get_playbook` gives an agent a playbook's text when it cannot read prompts). Lookout's fixed rules decide every role; no tool asks the agent to judge one.

**Five things an agent can never change**, whatever it is told (each refused with a plain message saying the person must do it at the computer): Ask me first or Apply for me, and Apply for me's limits and pause; Let Lookout start your agent and its run limits; Other devices, the tunnel address and the device key; API keys, the agent's own key and the browser program path; clearing a profile, deleting data, importing or restoring a backup. The contact-details switch stays the person's too. The reason: an agent reads postings and web pages written by strangers, which can carry instructions; these five would let such text raise the agent's own power or open the computer. Every other change takes effect at once and is listed in Settings, What your agent changed, with an Undo that puts back the value before (refused, with the reason, if it has changed again since).

## Playbooks

`mcp/playbooks/*.md`, offered as MCP prompts (and as resources `lookout://playbooks/<name>`), and readable as plain files: `find`, `evaluate`, `tailor-cv`, `cover-letter`, `apply`, `interview-prep`, `negotiate`, `outreach`, `weekly-review`, `reputation`, `rules`, `tune` (twelve). `reputation` takes an optional `company` argument; the others that work on a role take an optional `role_id`.

## Lookout starting the agent (off until switched on)

Settings → AI → **Let Lookout start your agent** lets Lookout start the person's own agent program once, in the background, for one task: looking up a company's reputation, when the person presses **Look up reputation**; a tuning review, as often as Settings → **Keeping the rules sharp** says (Off, Saver, Daily, or Automatic: when about 100 roles worth reviewing have built up, at least once and at most four times a day); and, from two buttons in a role's window (`src/rolerun.mjs`, `POST /api/role-run` from Lookout's own page only), **Make my CV for this role** and **Prepare this application**. Each kind has its own switch under the main one (the tuning review has its step control), and one run goes at a time. Claude Code only for now (Gemini CLI and Codex are shown as not supported yet). It is off by default, the installation's setting (not a profile's), and only Lookout's own page on this computer can change it: nothing under `/api/agent/*` touches it, so an agent cannot turn on or widen its own runs.

Each run (`src/runagent.mjs`): `claude -p "Do the task given on standard input." --output-format json --tools WebSearch,WebFetch --permission-mode dontAsk --no-session-persistence --settings {"disableAllHooks":true} --max-turns 30 --max-budget-usd <setting> --model sonnet --system-prompt <a short one of its own> --disable-slash-commands --strict-mcp-config --mcp-config <file> --allowedTools WebSearch WebFetch mcp__lookout__get_reputation_brief mcp__lookout__save_reputation`. The task goes on standard input, never on the command line; the MCP config (which holds the agent key) is a file in the run's own temporary folder, deleted after the run, and it tells Lookout's connector (`LOOKOUT_TOOLS`) to show the run only its two tools; the program runs in a new empty folder; a wall-clock limit (setting) and Cancel kill the whole process tree. Limits: most runs a day, longest a run may take, most a run may spend (the program's own estimate, on the person's own plan or credits). The model is always Sonnet (shown as "Model: Sonnet"; there is no choice). A tuning run differs only in its tools: `--tools ""` (no built-in or web tool at all) and `--allowedTools mcp__lookout__get_tuning_brief mcp__lookout__save_tuning_review`, with `LOOKOUT_TOOLS` naming those two; its postings come in its brief. The two role runs have no built-in or web tool either (`--tools ""`): a CV run is shown `get_cv_brief`, `get_cv_template`, `save_cv` and `render_cv_pdf`; a prepare run is shown the `apply` playbook's tools up to `prepare_application` (`get_apply_rules`, `get_role`, `get_profile`, `get_cv_brief`, `get_cv_template`, `save_cv`, `render_cv_pdf`, `save_evaluation`, `save_cover_letter`, `save_answers`, `prepare_application`), never `get_contact_details` or `record_application`, and no browser, so whatever Ask me first or Apply for me says, its package waits in Approvals. Each task is written in full in the run's brief (the role by its checked id), with "ask nothing" and the step to stop at. The shared limits (5 minutes, $0.50 at first) suit a reputation look-up; the other kinds have their own (`KIND_LIMITS`): a tuning review 15 minutes and $1.50 (about 60,000 tokens of postings read in five parts and about 100 verdicts written), a prepared application 10 minutes and $1.00 (a real one took about a minute and $0.38 on Sonnet), a CV 8 minutes and $0.75. Once the person sets their own minutes or dollars, those are the ceiling for every kind. Every run is listed in Settings with when, what for, the model, how it ended, time taken and reported cost, and keeps the token counts the program reported.

Every playbook says: use only facts from Lookout's tools and from pages the agent opens itself; cite a source for every claim about a company; say "not stated" when something is not stated; never invent experience; never estimate a chance of being hired.

The `apply` playbook states the connector's rule: read `get_apply_rules` first and obey it; in Ask me first mode prepare the package and stop; in Apply for me mode fill the employer's form with the agent's own browser tools, and stop and hand the application to the person (with `prepare_application` and the reason) at any sign-in, CAPTCHA or other bot check, a question the profile cannot answer, or anything asking for a password, one-time code, payment or government ID; never work around a bot check; always `record_application` afterwards. Lookout ships no way around a bot check and describes none.

## Safety

- The `/api/agent/*` routes answer only this computer's loopback address, only without the `Origin` and `Sec-Fetch-*` headers every browser request carries (so no web page can reach them), and only with the agent key.
- The key is made like the extension's pairing key, kept in Lookout's data file, never returned by `/api/meta`, and handed out only by `/api/connect/key` (this computer, no browser headers).
- Contact details for agents are on by default (decided 2026-12-11); the person can switch them off in Settings → AI, or with `lookout connect --contact no`. Only `get_contact_details` returns them, and the agent's CV PDF leaves them out while they are off.
