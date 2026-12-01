# StockEdge: Free Stock-Market Learning Community Website

A complete website for a free stock-market learning community for India.
It teaches the Indian stock market (NSE and BSE) completely free, from
beginner to advanced and expert level. The site only teaches; it never
manages money, opens accounts, or tells anyone what to buy or sell.

- **Public pages:** Home, About, What You Will Learn, Contact, Privacy,
  Terms, plus an **Apply page** (`/apply`) whose form can be shown in
  **two styles** (single-page, or a 3-step wizard), switchable from the
  admin panel. The home page carries live NIFTY 50 charts, a live market
  snapshot, market breadth, top movers, a brokerage and charges
  calculator, a profit and loss calculator and a candlestick guide, all
  fed by the server-side `/api/market` endpoints.
- **Automatic lead routing:** every submitted application is saved,
  assigned to the next team member in a **round-robin**, and posted to a
  **Telegram group** with the assigned member **@mentioned**.
- **WhatsApp learning group:** set the group invite link in
  **Configurations** (`whatsappGroupLink`). When set, a floating
  "Join Community" button appears on every public page, and the apply
  success screen leads with a big Join Community button for the group.
  Below it, the visitor can also see "talk to the team" buttons
  (WhatsApp / Telegram / Call / Email) built from the *assigned* team
  member's saved contact methods.
- **Admin panel** (`/admin`, password-protected): dashboard stats, leads
  list with **private per-lead notes**, **Sales Persons** management
  (CRUD + round-robin order), and **Configurations** (site name, WhatsApp
  learning group link, Telegram bot token + group chat ID, form style)
  including a step-by-step Telegram setup guideline.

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
4. The visitor sees an "Application received" success screen. When a
   WhatsApp group link is configured, it leads with a big
   **Join Community** button for the learning group; below it,
   instant-contact buttons for the assigned team member appear, **only
   if** that member has contact methods saved.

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
