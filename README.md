# Kept

A calm to-do app for one person or a small group, that you host yourself. It has the lists you'd expect (Inbox, Today, Upcoming, Anytime, Someday), plus projects, areas and notes, in a fast web app for desktop and phone.

There is no shared Kept service to sign up for. Each person runs their own copy on their own Cloudflare account, so your to-dos stay in your own database. It is designed to fit in Cloudflare's free tier for personal use.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/today-dark.png">
  <img alt="The Today list in Kept, with a This Evening section and a sidebar of projects and areas" src="docs/today-light.png">
</picture>

<details>
<summary>More screenshots: project board and phone</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/board-dark.png">
  <img alt="A project shown as a board with columns" src="docs/board-light.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/phone-dark.png">
  <img alt="The Today list on a phone" src="docs/phone-light.png" width="320">
</picture>

</details>

## Features

- **Lists:** Inbox, Today with This Evening, Upcoming, Anytime, Someday, Repeating and Logbook.
- **Projects and areas**, with each project shown as a list or as a board with an In Progress column.
- **Projects with dates:** give a project a start date, or park it in Someday. It waits in Upcoming or Someday, and shows up in Today when it starts or is due.
- **Headings** to group the to-dos in a project. Drag one to move it with everything under it, or archive it when that part is done.
- **Notes** for things to keep rather than do.
- **To-dos** with notes, checklists, tags, deadlines and [repeats](#repeats).
- **Markdown in notes:** headings, bold, lists, tasks, code and more are styled as you leave the field, and links can be clicked.
- **Plain-language dates:** type `next fri`, `in 3 days` or `24 dec`.
- **Reminders:** add a time, like `fri 8pm`, and get a [notification](#reminders), also when Kept is not open in a tab.
- **Trash:** deleted items can be restored for 30 days.
- **Undo:** `⌘Z` takes back the last changes: deleting, completing, moving, rescheduling, tagging and more.
- **Fast to use:** drag and drop, swipes, multi-select, Quick Find and [keyboard shortcuts](#keyboard-shortcuts).
- **Keeps working when the connection drops:** changes in an open tab are saved in the browser and sent when you're back online. Opening the app still needs a connection.
- **Sync** between your devices, every 30 seconds and whenever you return to the tab.
- **AI assistants:** [connect Claude or another MCP client](#connect-an-assistant) to ask what's on today, add to-dos or move them.
- **Sign-in** with Google or a passkey. Each person sees only their own lists.
- **Light and dark**, following your system.

## Built with

| Piece                                                     | What it does                                                            |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| **SvelteKit 3 + Svelte 5** on **Workers** (static assets) | The app shell, client-side UI and a small JSON API                      |
| **D1** (SQLite) via **Drizzle ORM**                       | Stores to-dos, projects, areas and headings, one row per item, per user |
| **Better Auth**                                           | Accounts: sign up with Google, then sign in with Google or a passkey    |

## What you need

- **Node.js** 22.17 or later in the 22 line, or 24 or later (not 23), with npm.
- **A Google OAuth client**, free, for sign-in. You need it locally too, because accounts are created with Google. See [Google sign-in](#2-google-sign-in).
- **A Cloudflare account**, free, to deploy. Not needed to run Kept locally.

## Run it locally

```sh
git clone <this repository's URL> kept
cd kept
npm ci
cp .dev.vars.example .dev.vars      # then fill in the Google client ID and secret
npm run db:migrate:local            # creates the tables in a local D1 file
npm run dev                         # http://localhost:5173
```

`npm run preview` builds and runs the real Worker locally with `wrangler dev` (port 4173). To sign in there, add `http://localhost:4173` to your Google client as well.

> npm 11.21+ only runs install scripts for packages listed in `allowScripts` in `package.json`. esbuild and workerd are approved there; if you upgrade them and see a warning, run `npm install-scripts approve esbuild workerd`.

## Deploy

### 1. Cloudflare

```sh
npx wrangler login
npx wrangler d1 create kept      # prints a database_id, needed in step 3
```

If Wrangler offers to add the database to your config, say no: `wrangler.jsonc` already has an entry for it.

### 2. Google sign-in

In the [Google Cloud console](https://console.cloud.google.com/):

1. Create a project (or pick one), then open **APIs & Services → OAuth consent screen**. Choose **External**, name the app _Kept_, and add your email as a support and developer contact. Only the basic `email`, `profile` and `openid` scopes are used.
2. While the app is in **Testing**, only the Google accounts you list under **Test users** can sign in, so add your own. That's a good fit for a few people.
3. Open **Credentials → Create credentials → OAuth client ID → Web application** and add:
   - **Authorised JavaScript origins:** `https://kept.<your-subdomain>.workers.dev` (and `http://localhost:5173` for local development)
   - **Authorised redirect URIs:** `https://kept.<your-subdomain>.workers.dev/api/auth/callback/google` (and `http://localhost:5173/api/auth/callback/google`)
4. Copy the **Client ID** and **Client secret**.

Your subdomain is shown on the Workers & Pages overview page in the Cloudflare dashboard.

### 3. Settings and secrets

Copy `.env.example` to `.env`, which Git ignores, and fill in:

| Setting                  |                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `CLOUDFLARE_DATABASE_ID` | The `database_id` from step 1                                                       |
| `GOOGLE_CLIENT_ID`       | The client ID from step 2                                                           |
| `OWNER_EMAIL`            | Your Google email. Always allowed to sign up                                        |
| `ALLOWED_EMAILS`         | Comma-separated Google emails. Only these accounts, plus `OWNER_EMAIL`, can sign up |

`npm run deploy` combines these with `wrangler.jsonc` into `wrangler.deploy.jsonc`, also ignored by Git. If you prefer, replace the `YOUR_…` placeholders in `wrangler.jsonc` instead.

> [!IMPORTANT]
> **Set `ALLOWED_EMAILS`.** While it is empty, Kept accepts anyone with a Google account who can reach your address, even if `OWNER_EMAIL` is set. To keep Kept to yourself, put your own email in both. The list is checked when an account is created, so removing someone later doesn't close an account they already have.

Then store the two secrets in Cloudflare. If Wrangler says the Worker doesn't exist yet, let it create one.

```sh
openssl rand -base64 32 | npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

Keep `BETTER_AUTH_SECRET` stable: changing it signs everyone out.

### 4. Deploy

```sh
npm run deploy      # fill in the settings, build, apply migrations to D1, upload the Worker
```

Open the `workers.dev` URL, choose **Continue with Google**, then open the account menu (top right) and **Add a passkey on this device**. From then on that device can sign in with Face ID, Touch ID, Windows Hello or a security key.

### 5. Deploy automatically on push (optional)

`.github/workflows/deploy.yml` can run the tests and `npm run deploy` on every push to `main`. It is **off by default**, so a fork deploys nothing until you turn it on. In your repository, open **Settings → Secrets and variables → Actions** and add:

- The **variable** `DEPLOY_ENABLED` with the value `true`. Remove it to turn deploys off again.
- The **secret** `CLOUDFLARE_API_TOKEN`: create one in the Cloudflare dashboard → **My Profile → API Tokens** from the **Edit Cloudflare Workers** template, then add the **Account → D1 → Edit** permission.
- The **secret** `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page, or by `npx wrangler whoami`.
- The **secrets** `CLOUDFLARE_DATABASE_ID`, `GOOGLE_CLIENT_ID`, `OWNER_EMAIL` and `ALLOWED_EMAILS`, with the values from step 3.

The Worker secrets (`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET`) stay in Cloudflare and are not needed in GitHub.

## Repeats

Open a to-do and choose **Repeat**. When you complete it, the next one is made.

- **On schedule:** every so many days, weeks, months or years, on the days you choose: Mon, Wed and Fri, the 1st and the last day of the month, the first Monday, or 24 December. The 31st is the last day in a shorter month.
- **After completion:** counted from the day you complete it.
- **Deadline on the day it repeats:** the to-do can show up a number of days before it is due.
- **Moving one** to another day leaves the schedule alone. To move the schedule along, choose **Change schedule** in the message that appears.
- **Pause** keeps a to-do and its rule, but out of Today and Upcoming, until you **Resume** it or give it a date.

**Repeating** in the sidebar lists everything that repeats, by its next date.

## Reminders

Give a to-do a time as well as a date: type `fri 8pm` or `tomorrow 17:30` under **When**, or use the **Reminder** field there. Then open the account menu (top right) and choose **Turn on notifications**, in every browser that should notify you.

- **With no tab open**, reminders still arrive as long as the browser is running. If it isn't, they arrive when it starts, up to a day later.
- **iPhone and iPad** only allow notifications from websites that were added to the Home Screen, so they don't work in a normal Safari tab.
- **The time** follows the time zone of the browser you last opened Kept in.
- **Privacy:** the title of the to-do goes through the push service of your browser's maker (Google, Apple, Mozilla or Microsoft), encrypted so that only your browser can read it.

There is nothing to set up. Kept makes the keys it needs when the first browser turns on notifications, and stores them in your database.

## Connect an assistant

Kept has a built-in [MCP](https://modelcontextprotocol.io/) server, so Claude and other assistants can work with your to-dos: "what's on today?", "add milk to my inbox", "move the report to Friday". It is part of the Worker you deployed; there is nothing to install.

1. In Kept, open the account menu (top right) and copy the address under **Assistants**: `https://kept.<your-subdomain>.workers.dev/mcp`.
2. Add it to your assistant:
   - **Claude** (web, desktop and phone): **Settings → Connectors → Add custom connector**, and paste the address.
   - **Claude Code:** `claude mcp add --transport http kept <address>`, then `/mcp` to sign in.
   - **Others:** add a remote (HTTP) MCP server that signs in with OAuth.
3. Your browser opens Kept. Sign in if needed, choose whether the assistant can change things or only read them, and select **Connect**.

To disconnect an assistant, open the account menu again. That takes effect immediately.

- **What it can do:** list, search, add, change, complete, cancel, reopen and delete to-dos and notes, set reminders, and add projects. Deleted items go to the Trash. It can't empty the Trash, delete projects or see your account.
- **What it can see:** everything in your Kept, but nobody else's. What it reads is handled by the assistant's provider under their terms.
- **When changes appear:** in an open Kept within about 30 seconds, or when you return to the tab. If you edit an item in an open tab before that, your version replaces the assistant's.
- **"Today"** follows the time zone of the browser you last opened Kept in.

## How sign-in works

- [Better Auth](https://www.better-auth.com/) runs inside the Worker at `/api/auth/*` and stores users, sessions, linked Google accounts and passkeys in D1 (`src/lib/server/db/auth-schema.ts`, migration `drizzle/0001_auth.sql`).
- Accounts are created with Google. Passkeys are added to an existing account from the account menu; they can't create an account on their own.
- `src/hooks.server.ts` reads the session on every request. Pages redirect to `/login`, and `/api/*` answers `401`. Every to-do row is stored under the signed-in user's id.
- Sessions last 90 days and are refreshed at most once a day. A short-lived signed cookie cache saves a D1 lookup on most requests.
- Assistants sign in with OAuth, also through Better Auth, and get an access token that lasts an hour and is only valid for `/mcp`. Any app may ask to connect, but gets nothing until you approve it on `/connect`; `/mcp` checks that approval on every request.
- The browser's offline copy is tied to the account. If a different account signs in on the same browser, the previous copy is discarded before anything is sent.
- After changing the auth options in `auth-options.ts` (for example adding a plugin), run `npm run auth:schema` to regenerate the tables and a migration.

## How it works

```
Browser (Svelte 5)                          Worker (SvelteKit)               D1
──────────────────                          ─────────────────               ──
local state + localStorage cache  ──PUT /api/todos/:id────────────▶  upsert row (user_id, id)
pending-write queue (offline OK)  ──DELETE /api/todos/:id─────────▶  soft delete (tombstone)
refresh on focus / every 30 s     ◀─GET /api/sync?since=<cursor>──  rows changed since cursor
```

- **Local first.** Every change updates the UI immediately, then is queued and sent to the Worker one document at a time. Typing is debounced. Unsent writes survive a reload and are retried when the connection returns.
- **Incremental sync.** `GET /api/sync?since=` returns only rows changed since the last cursor, including deletions (soft-deleted rows). They keep their content for the Trash until it is emptied. Tombstones older than 30 days are purged; a device that has been away longer simply does a full sync.
- **Conflicts.** Last write wins per document. That's fine for one person on a few devices.
- **Per user.** Every row carries the Better Auth `user_id`, and every query filters on it.

- **Reminders.** A Cron Trigger runs `src/worker.ts` every minute. It finds the to-dos whose time has come where their owner is, and sends them with Web Push. A small service worker shows them; it does nothing else, so Kept itself is not stored for offline use.

### Want instant cross-device updates?

The app re-syncs when a tab gains focus and every 30 seconds. For push updates, add a Durable Object per user that holds WebSocket connections and broadcasts a "changed" ping after each write; clients then call `syncNow()`. No other code needs to change.

## Project layout

```
src/
  worker.ts                What Cloudflare runs: the built app, plus the job that sends reminders
  hooks.server.ts          Better Auth handler + session check (redirect to /login, 401 for the API)
  routes/
    +page.svelte           App shell
    login/+page.svelte     Sign-in page (Google, passkey)
    connect/+page.svelte   Where you approve an assistant
    api/sync/+server.ts    GET incremental sync
    api/trash/+server.ts   GET what was deleted, DELETE to empty the Trash
    api/settings/…         PUT the time zone
    api/notifications/…    GET the push key, PUT and DELETE this browser's subscription
    api/connections/…      GET the connected assistants, DELETE to disconnect one
    api/[kind]/[id]/…      PUT upsert, DELETE soft delete (kind = todos | projects | areas | headings; notes are todos with type 'note')
  lib/
    types.ts               Shared document types
    dates.ts               Date helpers + natural-language parser ("next fri", "24.12", "in 3 days")
    trash.ts               Pure rules for the Trash: what is listed and what comes back together
    history.ts             Pure rules for undo: what an action changed and what to put back
    model.ts               Pure rules: which list a to-do belongs to, grouping
    repeat.ts              Pure rules for repeats: which days a rule falls on, the next copy, pausing
    store.svelte.ts        Reactive data, write queue, sync engine, actions
    ui.svelte.ts           View state, selection, keyboard shortcuts
    drag.ts                Drag to-dos, headings, projects, areas, checklist items and the + button
    swipe.ts               Trackpad and touch swipes: When, Move, hide or show the sidebar
    motion.ts              Animates layout changes from the old positions to the new ones
    notifications.svelte.ts  Turns reminders on and off in this browser
    auth-client.ts         Better Auth browser client
    components/            Svelte components (rows, card, sidebar, popovers, modals, account)
    server/
      auth.ts              Better Auth instance: D1, sign-up allowlist, owner data hand-over
      auth-options.ts      Options shared with the schema generator (Google, passkey, sessions, assistants)
      mcp.ts               The MCP server at /mcp: its tools and who may use them
      connections.ts       The assistants a person has connected
      reminders.ts         Finds and sends the reminders that are due
      web-push.ts          Encrypts and signs a message for a browser's push service
      validate.ts          Request body validation
      db/schema.ts         Drizzle schema (to-dos, projects, areas, headings)
      db/auth-schema.ts    Drizzle schema for Better Auth (generated)
      db/index.ts          Queries
static/notifications.js    Service worker that shows reminders
e2e/                       Browser tests (Playwright)
scripts/deploy-config.js   Fills your own settings into the deploy config
drizzle/                   SQL migrations (generated by drizzle-kit, applied by wrangler)
```

## Scripts

| Command                                          |                                                    |
| ------------------------------------------------ | -------------------------------------------------- |
| `npm run dev`                                    | Vite dev server with local D1 bindings             |
| `npm run check`                                  | Regenerate Worker types and type-check             |
| `npm test`                                       | All tests except the browser ones (see below)      |
| `npm run test:e2e`                               | Build, then the browser tests (see below)          |
| `npm run db:generate`                            | Create a new migration after editing `schema.ts`   |
| `npm run db:migrate:local` / `db:migrate:remote` | Apply migrations                                   |
| `npm run auth:schema`                            | Regenerate Better Auth tables and a migration      |
| `npm run deploy`                                 | Fill in settings, build, migrate remote D1, deploy |

## Tests

`npm test` runs everything except the browser tests and needs no secrets, accounts or running server. `npx vitest` re-runs tests as you edit. Every pull request runs them too.

- **Rules** (`dates.spec.ts`, `model.spec.ts`, `repeat.spec.ts`): the date parser, which list a to-do belongs to, ordering and repeats.
- **API, sync and sign-up** (`src/lib/server/*.spec.ts`): the real request handler and routes against an empty in-memory D1 database with every migration applied. Google is faked, so sign-in runs the real callback.
- **Assistants** (`mcp.spec.ts`): the official MCP client signs in and uses every tool.
- **Reminders** (`reminders.spec.ts`, `web-push.spec.ts`): when they are due, retries, and the encryption against the example in the standard. The push service is faked.
- **Browser data** (`store.svelte.spec.ts`, `undo.svelte.spec.ts`): the write queue, retries, reloads, switching accounts and undo, in jsdom with a stand-in server. Files that use Svelte runes or browser APIs end in `.svelte.spec.ts`.

### Browser tests

The tests in `e2e/` use the built app the way a person does, in Chromium and WebKit (Safari's engine): dragging, keyboard shortcuts, swiping on a phone-sized screen, working offline, undo, signing out and connecting an assistant.

```sh
npx playwright install chromium webkit   # once
npm run test:e2e
```

They start their own server on port 4174 with an empty database in a temporary folder, and never touch your local or live data. Each test signs in to an account of its own by adding a session straight to that database; the app has no test-only way in.

## Keyboard shortcuts

`N` new to-do · `⇧N` new note · `H` new heading in a project · `/` or `⌘K` Quick Find · `Enter` open · `Esc` close · `↑↓`/`J K` select · `⇧↑↓`, `⌘`-click or `⇧`-click select several · `⌘A` select all · `⌥↑↓` reorder (also a focused heading, or a project or area in the sidebar) · `X` complete · `T` Today · `E` This Evening · `O` Someday · `S` When… · `D` Deadline… · `M` Move… · `#` tags · `⌫` delete · `⌘Z` undo the last change · `⌘B`/`⌘I` bold or italic in notes · `1–7` switch list · `?` all shortcuts.

## Contributing

Bug reports and pull requests are welcome. For a larger change, open an issue first so we can agree on the approach.

Before you open a pull request, run:

```sh
npm run check       # types
npm test            # tests
npm run test:e2e    # browser tests, if you changed how something looks or behaves
npx prettier --write <the files you changed>
```

Every pull request is checked for formatting and types, built, and tested automatically, also in real browsers.

- **Bugs:** open an issue with what you did, what you expected and what happened, plus your browser and device. Leave out private to-dos and email addresses.
- **Security problems:** please don't open a public issue. Report them privately through **Security → Report a vulnerability** on the GitHub repository.

## Acknowledgements

Kept is inspired by [Things](https://culturedcode.com/things/). It is an independent project, not affiliated with or endorsed by Cultured Code.

## License

[MIT](LICENSE)
