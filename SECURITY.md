# Security

## Reporting a vulnerability

Please report a vulnerability privately, through GitHub's **private vulnerability reporting** on this repository: open the **Security** tab and choose **Report a vulnerability**. Do not open a public issue for it, and do not post details anywhere else until a fix is out.

Say what you found, how to reproduce it (the steps, the request or the page), which version of Lookout you ran (Settings, This app, Updates), and what someone could do with it. Use made-up data in your report: never send your own profile, résumé, keys or database.

## What Lookout is

Lookout runs on the person's own computer. There is no Lookout server in the middle and no account: it reads public job pages and feeds, keeps everything in a file on that computer, and sends phone alerts only to the ntfy server the person chooses. A problem is therefore about what can reach or change that one computer's copy of Lookout, or what it can be tricked into doing.

## In scope

- **The local server** (`server.mjs` and `src/`): anything that lets a web page, another program or another device read or change Lookout's data without the key; requests from another site's page being accepted; a listing or page Lookout reads making the app run code or open something it should not; a path a request can use to read or write files outside the data folder.
- **The connector for AI agents** (`mcp/` and `bin/`): an agent getting past the five things only the person at the computer may change, reading what it should not, or a posting's text steering the connector into an action the person did not approve.
- **The browser extension** (`extension/`): a page reading what the extension keeps (details for filling forms, records of applications, the pairing key), the extension sending anything anywhere but to Lookout on the same computer, or a form being submitted without the person.
- **The tunnel access path** (Settings, Other devices): reaching Lookout from outside without the device key, the key or the tunnel address leaking, or the lockout after wrong keys being bypassed.

## Out of scope

- The sites Lookout reads, ntfy, a tunnel provider, or an AI agent's own program: report those to their owners.
- A computer that is already in someone else's control (they can read any file on it).
- Reading sites whose terms forbid it: that is what the experimental sources are, off by default and described in `EXPERIMENTAL.md`.
