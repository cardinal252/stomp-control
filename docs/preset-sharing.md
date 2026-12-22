# Preset sharing (design, not built yet)

Back to [development.md](development.md). Users share presets with each other: upload a preset from Stomp Control,
browse and download others' presets in the app or on a website. Status: **design agreed 2026-12-19, nothing built.**

## Decisions (2026-12-19)
- **Hosting: Cloudflare.** One Worker (the API), D1 (SQLite) for accounts and the preset index, R2 for the preset files,
  Pages for the website. Code in this repo under `share/`; secrets only in Cloudflare (`wrangler secret`), never here.
- **Sign-in: a one-time link by email.** No passwords. Browsing and downloading need no account; uploading, editing,
  deleting and reporting do.
- **Both an in-app tab and a public website.**
- **A shared preset carries the preset only.** It lists the captures and IRs it uses by name, with a TONE3000 link
  where one is known; it never carries `.nam` or `.wav` files (other people's work, under their own licences).

## What a shared preset is
The existing `.stomppreset.json` snapshot (`app/src/lib/snapshot.ts`: name, firmware, router, values, models), plus
metadata the uploader fills in:

| Field | Notes |
|---|---|
| title | from the preset name, editable; 1-60 characters, plain text |
| description | optional, up to 2,000 characters, plain text (never rendered as HTML) |
| unit | `StompStation PRO`, `StompStation CORE` or the AMP Station's name, from `root\sys\_name`; a download warns when it differs from the connected unit |
| firmware | from the snapshot, information only |
| tags | up to 8 from a fixed list (clean, crunch, high gain, ambient, bass, acoustic, ...) plus genre |
| captures | one row per picker in `models`: picker path, name, optional TONE3000 tone URL (filled in automatically when the file was sent from the app's library, see docs/tone3000.md) |

Nothing else leaves the computer: no device id, licence, alias, Wi-Fi, other presets or setlists. The upload screen
shows exactly what will be sent before it is sent. The snapshot is validated on the server with the same rules as the
app's import (size cap, format, version, value types), from a shared module rather than a copy.

## Pieces
- **API Worker** (`share/api`, TypeScript):
  - `GET /presets?q=&unit=&tag=&sort=&cursor=` (public, paged)
  - `GET /presets/:id` (metadata) and `GET /presets/:id/file` (the snapshot, cached at the edge from R2)
  - `POST /presets`, `PATCH /presets/:id`, `DELETE /presets/:id` (owner)
  - `POST /presets/:id/report`
  - `POST /auth/start` (email in, link sent), `GET /auth/confirm?t=` (the link), `POST /auth/poll` (the app waits for the click), `POST /auth/signout`
  - admin routes to hide and unhide, behind a separate secret
- **D1 tables:**
  - `users` (id, email, display name, created)
  - `sessions` (hashed token, user, expiry)
  - `login_requests` (hashed link token, hashed poll code, expiry, used)
  - `presets` (id, owner, title, description, unit, firmware, tags, captures, R2 key, size, created, updated, downloads, hidden)
  - `reports`
- **Website** (`share/web`, Svelte on Pages): browse, search, a preset page (chain, settings summary, captures with links, download button), sign-in, "my presets". It calls the same API.
- **App** (Library sheet, a **Shared** tab):
  - browse and search, with a preview showing the chain, what differs from the preset on screen (`diffSnapshots`) and which captures or IRs are missing on this pedal (`missingModels`)
  - **Add to Library** makes an ordinary Library snapshot; applying it or making a preset from it goes through the existing, gated paths
  - **Share…** on a preset or snapshot uploads it; **My shared presets** lists, edits and deletes your uploads
  - **Sign-in in the app:** enter an email, click the link on any device, and the app (polling `/auth/poll` with a code only it holds) receives a session token. It is kept in the OS keychain on desktop, never in logs or diagnostics.

## Safety and abuse
- **Limits:** a per-account and per-IP upload rate limit (for example 20 a day), a 256 KB file cap, text length caps, and plain text only.
- **Reports:** any signed-in user can report a preset; reported presets go to an admin list, and hidden ones disappear from lists and downloads.
- **Privacy:** email addresses are never shown or returned by the API. Accounts can be deleted, which deletes their presets.
- **Web security:** the site sends a strict CSP and CORS allows only the site and the app.
- **Pages a public service needs:** terms, privacy and a takedown contact (UK GDPR applies to the email addresses).
- **Naming:** the repo's neutral naming rule applies. No vendor logo, artwork or manual text on the site; "for the StompStation" wording only.
- **No new pedal writes:** downloading never writes to a pedal. Everything goes through the Library and the existing write policy.

## Phases
1. **API:** the Worker, D1 schema and migrations, R2, email sign-in, upload, list, get and download, with tests (Vitest with the Workers pool). It runs locally with `wrangler dev`.
2. **App, browsing:** the Shared tab can browse, preview and add to the Library. The browser demo uses a mock API.
3. **App, sharing:** sign-in, Share…, My shared presets, and filling in capture links.
4. **Website.**
5. **Moderation:** reports, admin hide, account deletion, rate limits, terms and privacy pages.
6. **Going live:** a Cloudflare account, domain, email provider, and a deploy workflow (`wrangler deploy` from CI with a scoped token). Nothing is public before step 5 is done.

## Still to decide
- The domain name, and the email provider for sign-in links (Cloudflare does not send mail to arbitrary addresses: Resend or Postmark, both have free tiers).
- The licence shared presets are offered under (suggestion: CC0, stated on upload).
- Whether presets have likes or ratings in the first version (suggestion: downloads only).
