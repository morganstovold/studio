# Studio

A CRM for a one-person web studio. It finds local businesses and nonprofits with dated websites, keeps every email in one place, and handles the agreement, the payment and the change requests once they sign up.

I built it to run my own business, [morgannstovold.com](https://morgannstovold.com), and that is still all it is for. The code is public so others can read it, learn from it or adapt it.

## Before you use it

- **It is one person's tool, not a product.** There is no support, no roadmap and no promise that anything stays the same.
- **My details are built in.** The public page (`src/routes/index.tsx`, `src/routes/start.tsx`, `public/work`) is my own site, and `studio.morgannstovold.com` is set in `alchemy.run.ts`. See [Make it yours](#make-it-yours).
- **The agreement wording is not legal advice.** It is what I send my own clients. Have yours checked.

## What it does

- **Lead finder.** Lists the independent businesses or charities of a city from open data, opens each website once and grades how dated it is.
- **Outreach and inbox.** Gmail conversations filed by company, with drafts you send by hand.
- **Client page.** One private link per client: their new site, the agreement to sign, payment through Stripe, and change requests.
- **Public page and intake.** A front page with an enquiry form that lands in the dashboard.

## Built with

TanStack Start and React 19 on a Cloudflare Worker, with D1 (through Drizzle) and R2. Deployed with [Alchemy](https://alchemy.run). Tailwind v4 for styling, Bun for everything else.

## Run it

```bash
bun install
bun run dev
```

Opens on <http://localhost:1440>: the public page at `/`, the dashboard at `/app`. The database and files live in `.alchemy/` on your machine. Deleting that folder deletes your local records.

Database changes apply when `bun run dev` starts, so restart it after pulling one in.

`bun run check` runs types, lint and tests.

## Connect services

Open Settings → Connections and press Connect. Each one lists its steps. Keys are encrypted before they are stored, and only their last four characters are shown again. Keys in `.env` (see `.env.example`) also work, and ones saved in Settings win.

| Service | What it turns on                         | How it connects                                          |
| ------- | ---------------------------------------- | -------------------------------------------------------- |
| Gmail   | Reading, sending and filing client email | Google sign-in, after adding a client ID and secret once |
| Stripe  | Plans, quotes and invoices               | A restricted or secret key                               |

**Gmail:** in Google Cloud, turn on the Gmail API, set the consent screen to Internal, and create a "Web application" OAuth client. Redirect addresses: `http://localhost:1440/api/google/callback` and the same path on your deployed studio address.

**Stripe:** connecting from the live site sets up the webhook. To do it by hand, send these events to `/api/stripe/webhook`: `customer.subscription.created`, `.updated`, `.deleted`, and `invoice.finalized`, `.paid`, `.payment_failed`, `.voided`.

## An assistant of your own

Studio makes no AI calls. If you run an assistant of your own, it can read Studio and make a few small changes at `/mcp` on the studio address, which speaks the Model Context Protocol over HTTP. Set `JARVIS_KEY` in `.env` to a long random secret and give the assistant the same one, sent as `Authorization: Bearer <key>`. With no key set, `/mcp` answers "not found".

It can read tasks, companies, leads, deals, email, sites, deploys, change requests, shoots, enquiries, the outreach queue and money. Every list is read a page at a time (`limit` and `cursor`, answered with `total` and `next_cursor`) and gives a short line for each record; the tool ending in `_get` has the whole of one.

It can also make changes that only you see: add and change tasks, add a note to a company or a change request, move a deal, leave a draft reply in a conversation, search a city for businesses, check a lead's website again, start or pause a grading run, set a lead aside, turn a lead or an enquiry into a company, queue a company for outreach or set it aside, write the outreach email for you to read, and make a site's record.

Two tools do something people outside see, and are marked as ones that cannot be undone, so an assistant that honours the mark asks you first: setting a change request to received, in progress or done, which shows on the client's page at once, and starting a deploy, which replaces what a site's address serves. It cannot send email, move money, change a client's plan, delete anything, or see the keys under Settings or the address of a client's page. Queueing a company for outreach sends nothing: you press Send.

A call that fails says why in one sentence and marks what kind of failure it was: wrong input, something Studio will not do, busy (try again), or a fault. A read the database was too busy for is asked again a few times before it gives up. The tools are in `src/server/mcp-tools.server.ts`.

Studio can also tell the assistant when something happens, without being asked: a new enquiry, a reply from a company, a failed deploy, and leads that grade as strong ones. Set `JARVIS_URL` to the assistant's address and `EVENTS_KEY` to the secret it expects; Studio then sends a short note to `<JARVIS_URL>/events`. Only a new enquiry and a failed deploy to a client's own domain are marked urgent. The note names who and what, never what they wrote. Leave either setting empty and nothing is told.

## Agreements

Settings → Agreement holds the standard wording. Fields such as `{{client}}` and `{{monthly price}}` fill themselves in. To change it for one client, open their Billing tab. Sent agreements never change.

## Lead finder

**Find leads** adds the independent businesses of a city from the open [Overture Maps](https://overturemaps.org) list, or its charities from the IRS list. Neither needs a key. Chains, franchises, government and closed places are left out. Cities are located with OpenStreetMap's Nominatim.

Each website is then opened once and graded for how old it looks and how big the organization seems. This runs while the Lead finder is open, a few at a time, and more slowly in the background. Grading uses plain rules and costs nothing. The list shows only strong leads: graded, reachable, with a clearly dated website and a score of at least 67 (`BAR` in `src/lib/score.ts`). Everyone else is kept but set aside: use the Fit filter to see them. Leads you add by hand always show.

Grading also looks for recent dates and job openings, ad code, the company credited in the footer, and the year the web address was registered (from the public registry, for `.com`, `.net` and `.org`). A very old website whose newest date is five or more years back is marked "Check they’re open". When a strong lead has no email address, their contact page is read too. The rules are in `src/lib/audit.ts`, `src/lib/signals.ts` and `src/lib/score.ts`. After changing them, raise `RULES` in `src/server/prospects.server.ts` to score everyone again.

## Put it online

You need a Cloudflare account with your domain on it, and the Workers paid plan.

1. In the Cloudflare dashboard, open Zero Trust once and pick a team name. The free plan is enough.
2. Copy `.env.example` to `.env`. Set `ACCESS_TEAM=<team>.cloudflareaccess.com` and `OWNER_EMAIL` to the one address allowed to sign in.
3. `bun run deploy`

The deploy makes two Cloudflare Access applications: one that lets only that address into the studio address, and one that leaves the client-facing paths open (`OPEN_PATHS` in `alchemy.run.ts`). The app still checks sign-in itself on every private request. Without the two settings the deployed app refuses everyone. To set Access up by hand instead, leave them out and set `AUTH=access:<team>.cloudflareaccess.com:<audience tag>`.

Never change the stack name in `alchemy.run.ts` after deploying. The key that encrypts the saved connections is kept under it, so a new name loses the Gmail connection and every saved key.

Only the exact addresses are claimed. Other sites on the domain are not affected.

### Two addresses

One app answers on two addresses (`src/lib/hosts.ts`):

- **The studio address** (mine is `studio.morgannstovold.com`) is the dashboard and the client pages (`/portal/…`). The dashboard has no prefix there: `/companies`, `/settings`.
- **The main address** is the public page and its enquiry form. Everything else on it redirects to the studio address. Set `SITE_DOMAIN` in `.env` to attach it. The deploy then also makes an invisible Turnstile widget for the form.

While developing, `localhost:1440` serves both. `studio.localhost:1440` and `site.localhost:1440` behave like the two real addresses.

## Make it yours

- **Addresses:** `APP_DOMAIN` in `alchemy.run.ts`, and `SITE_DOMAIN` in `.env`. Client sites are previewed at `<name>.<your domain>`; search the code for `morgannstovold.com` to find the places that show it.
- **Public page:** `src/routes/index.tsx` and `src/routes/start.tsx`, styled by `src/home.css`, with pictures in `public/work`. Replace all of it. It is about me.
- **Plans and prices:** `src/lib/plans.ts`.
- **Agreement:** Settings → Agreement in the running app. The starting text is in `src/lib/agreement.ts`.
- **Lead scoring:** `src/lib/score.ts`, `src/lib/audit.ts` and `src/lib/signals.ts`.

## Find your way around

- `src/routes` screens, `src/components` shared pieces
- `src/server/fns.ts` everything the CRM can do, `portal.ts` everything a client can do
- `src/server/*.server.ts` Gmail, Stripe, lead finder, intake
- `src/server/records.server.ts` what the screens read and change, shared with `mcp.server.ts`, your assistant's address
- `src/lib` rules with no outside parts: scoring, website checks, agreement wording, plans
- `src/db/schema.ts` the database. After a change: `bun run db:generate`
- `docs` design notes and plans

## License

[MIT](LICENSE). The public page's words and pictures (`src/routes/index.tsx`, `src/routes/start.tsx`, `public/work`) describe me and my work, so please replace them instead of reusing them.
