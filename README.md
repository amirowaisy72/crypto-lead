# StockEdge: Stock-Market Lead Generation Website

A complete lead-generation website for a stock-market investment service:

- **Public pages:** Home, About, Services, Contact, Privacy, Terms, plus an
  **Apply page** (`/apply`) whose form can be shown in **two styles**
  (single-page, or a 3-step wizard), switchable from the admin panel.
- **Automatic lead routing:** every submitted lead is saved, assigned to the
  next salesperson in a **round-robin**, and posted to a **Telegram group**
  with the assigned salesperson **@mentioned**.
- **Instant contact options:** after applying, the visitor sees a success
  message plus "contact a representative right now" buttons (WhatsApp /
  Telegram / Call / Email) built from the *assigned* salesperson's saved
  contact methods.
- **Admin panel** (`/admin`, password-protected): dashboard stats, leads
  list with **private per-lead notes**, **Sales Persons** management
  (CRUD + round-robin order), and **Configurations** (site name, Telegram
  bot token + group chat ID, form style) including a step-by-step
  Telegram setup guideline.

Built with Node.js + Express. No build step, just handcrafted HTML/CSS/JS.

## Run locally

```bash
npm install
npm start
```

Then open:

- Website: http://localhost:3000
- Apply:   http://localhost:3000/apply
- Admin:   http://localhost:3000/admin  (default password: `admin123`. Change it!)

## Configuration (.env)

Copy `.env.example` to `.env` and set real values:

| Variable | Purpose |
| --- | --- |
| `PORT` | Port to listen on (default `3000`) |
| `ADMIN_PASSWORD` | Password for `/admin`. **Change this before going live.** |
| `SESSION_SECRET` | Secret for signing admin session cookies (long random string). If unset, one is generated into `data/.session-secret`. **Required on Vercel.** |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis / Vercel KV connection. When present, **all data lives in Redis** (leads, salespersons, configuration) instead of local files (the live, multi-user mode). |

The **Telegram bot token and group chat ID are not env vars**. Set them in
**Admin → Configurations**. The same page contains a short guideline:
create a bot with @BotFather (`/newbot`) → add it to your group → read the
group chat ID from `https://api.telegram.org/bot<TOKEN>/getUpdates`
(look for `"chat":{"id":-100…}`) → get each salesperson's user ID from
@userinfobot for @mentions.

## How a lead flows

1. Visitor submits `/apply` → `POST /api/apply` validates and saves the lead.
2. The lead is assigned to the next **active** salesperson (round-robin,
   pointer persisted in the database; inactive salespersons are skipped).
3. If Telegram is enabled and configured, the lead is posted to the group
   with the assignee mentioned (`tg://user?id=…` link, or @username).
   The result (`sent` / `failed` / `skipped`) is recorded on the lead.
   A Telegram failure never blocks the visitor's submission.
4. The visitor sees: *"You have successfully applied! One of our
   representatives will contact you very soon.", plus instant-contact
   buttons for the assigned salesperson, **only if** that salesperson has
   contact methods saved.

## Data

Two storage modes, switched automatically (see `lib/store.js`):

- **Local (default):** JSON files under `data/`: `leads.json`,
  `salespersons.json`, `config.json`, `meta.json` (round-robin pointer).
  Good for development on one machine.
- **Cloud (live):** when `KV_REST_API_URL` + `KV_REST_API_TOKEN` are set,
  everything is stored in **Upstash Redis**, so the admin panel works
  from anywhere and every salesperson sees the same live data. This is
  the mode to use in production; a single-computer database is *not*
  required at any point.

## Deploying on Vercel

The app runs as a single serverless function: `vercel.json` rewrites all
requests to `api/index.js`, which serves the Express app from `server.js`.
`npm start` locally works exactly as before.

1. Import this repository into a Vercel project.
2. **Create the KV store:** Project → *Storage* → *Create Database* →
   **KV** (Upstash Redis) → connect it to the project. Vercel adds
   `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
3. **Set environment variables:** `ADMIN_PASSWORD` (strong) and
   `SESSION_SECRET` (long random string).
4. Redeploy. Then open `/admin` → *Sales Persons* to add your team, and
   *Configurations* to set the site name, Telegram bot/group and the
   apply-form style.

The same code also runs on any Node host (VPS, Render, Railway…): set the
env vars above (including the KV pair for cloud storage) and `npm start`.
