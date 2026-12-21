# Studio

A CRM for a one-person web studio. It finds local businesses and nonprofits with dated websites, designs a better home page for each, keeps every email in one place, and handles the agreement, the payment and the change requests once they sign up.

I built it to run my own business, [morgannstovold.com](https://morgannstovold.com), and that is still all it is for. The code is public so others can read it, learn from it or adapt it.

## Before you use it

- **It is one person's tool, not a product.** There is no support, no roadmap and no promise that anything stays the same.
- **My details are built in.** The public page (`src/routes/index.tsx`, `src/routes/start.tsx`, `public/work`) is my own site, and `studio.morgannstovold.com` is set in `alchemy.run.ts`. See [Make it yours](#make-it-yours).
- **The agreement wording is not legal advice.** It is what I send my own clients. Have yours checked.
- **Some features cost money.** Prototypes and email drafts call the Claude API with your key. Grading leads does not.

## What it does

- **Lead finder.** Lists the independent businesses or charities of a city from open data, opens each website once and grades how dated it is.
- **Prototypes.** Claude reads an organization's current site and designs a new home page from its own words and photos, then checks the result in a real browser.
- **Outreach and inbox.** Gmail conversations filed by company, with drafts you send by hand.
- **Client page.** One private link per client: the design, the agreement to sign, payment through Stripe, and change requests.
- **Public page and intake.** A front page with an enquiry form that lands in the dashboard.

## Built with

TanStack Start and React 19 on a Cloudflare Worker, with D1 (through Drizzle), R2 and Browser Rendering. Deployed with [Alchemy](https://alchemy.run). Tailwind v4 for styling, Bun for everything else.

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

| Service | What it turns on                                                                   | How it connects                                          |
| ------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Gmail   | Reading, sending and filing client email                                           | Google sign-in, after adding a client ID and secret once |
| Stripe  | Plans, quotes and invoices                                                         | A restricted or secret key                               |
| Claude  | Email drafts, website reviews, finding websites, prototypes, search in plain words | An API key                                               |

**Gmail:** in Google Cloud, turn on the Gmail API, set the consent screen to Internal, and create a "Web application" OAuth client. Redirect addresses: `http://localhost:1440/api/google/callback` and the same path on your deployed studio address.

**Stripe:** connecting from the live site sets up the webhook. To do it by hand, send these events to `/api/stripe/webhook`: `customer.subscription.created`, `.updated`, `.deleted`, and `invoice.finalized`, `.paid`, `.payment_failed`, `.voided`.

## Agreements

Settings → Agreement holds the standard wording. Fields such as `{{client}}` and `{{monthly price}}` fill themselves in. To change it for one client, open their Billing tab. Sent agreements never change.

## Lead finder

**Find leads** adds the independent businesses of a city from the open [Overture Maps](https://overturemaps.org) list, or its charities from the IRS list. Neither needs a key. Chains, franchises, government and closed places are left out. Cities are located with OpenStreetMap's Nominatim.

Each website is then opened once and graded for how old it looks and how big the organization seems. This runs while the Lead finder is open, a few at a time, and more slowly in the background. Grading never uses Claude. The list shows only strong leads: graded, reachable, with a clearly dated website and a score of at least 67 (`BAR` in `src/lib/score.ts`). Everyone else is kept but set aside: use the Fit filter to see them. Leads you add by hand always show.

Grading also looks for recent dates and job openings, ad code, the company credited in the footer, and the year the web address was registered (from the public registry, for `.com`, `.net` and `.org`). A very old website whose newest date is five or more years back is marked "Check they’re open". When a strong lead has no email address, their contact page is read too. The rules are in `src/lib/audit.ts`, `src/lib/signals.ts` and `src/lib/score.ts`. After changing them, raise `RULES` in `src/server/prospects.server.ts` to score everyone again.

## Prototypes

Claude reads an organization's website, collects its photos and colors, writes a design brief, finds stock photos where their own are not good enough, and designs a new home page. Then it draws the page on a large screen and a phone, looks at the screenshots, and fixes what is wrong, such as a cut-off face, words at the edge of the screen or too much text, before you see it. The design guide is in `src/lib/design.ts`: how to open a page, ways to build each section, and what suits each trade. Ask for changes in plain words. Each one becomes a new version. Nothing is visible to anyone else until you share a version. Shared links last 30 days, say the page is a concept, and cannot run code. Until Studio is online, links only open on this computer, so emails leave them out.

Stock photos come from [Pixabay](https://pixabay.com/api/docs/), with a free key added in Settings. Pexels stopped giving out new keys in December 2026; a Pexels key that is already connected is still used first, because its photos are larger. Without a library, only organizations with at least five good photos of their own can get a prototype. Sample photos are credited at the top of the page and should be replaced with real ones.

Pages are built from the shared layouts in `src/lib/kit.ts`, which hold up on every screen size. Claude chooses and fills them, and sets the colors and type. Each finished page is drawn and measured at six widths, from a small phone to a very wide screen, and then looked at and fixed in up to two rounds. What is still wrong after that is named on the prototype.

No two sites should look related. Each new site is dealt three art directions from `src/lib/directions.ts`, never one used by the sites made just before it, and Claude picks the one that suits the business. The direction sets the look of the whole page through a few attributes on `<body>`, which the shared layouts in `src/lib/kit.ts` follow. To add a direction, add it to that list.

The prototype is the first page of the real site. Every page names its colors and type as variables and marks each section with the layout it uses, and the brief, with the list of pages the finished site will have, is kept with the prototype. "Download the build pack" on a prototype gives one file with the theme, the shared layouts, each section on its own, the pictures and where they came from, and what is still to ask the client. `src/lib/pack.ts` makes it.

The screenshots come from a real browser (Cloudflare Browser Run). On your own computer the first design downloads a copy of Chrome for this, about 150 MB, kept in `~/Library/Caches/.wrangler`. If no browser is available the design is still made, without this check. Online, the free plan includes 10 minutes of browser time a day, and a design uses a few seconds.

Claude Opus 5.5 plans each design and checks the finished page. Claude Sonnet 5.5, at half the price, builds the page and makes the small changes you ask for. A new design costs roughly $0.35 to $0.75, which is an estimate. The running cost is shown on each prototype.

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

- **The studio address** (mine is `studio.morgannstovold.com`) is the dashboard, the client pages (`/portal/…`) and the prototypes (`/c/…`). The dashboard has no prefix there: `/companies`, `/settings`.
- **The main address** is the public page and its enquiry form. Everything else on it redirects to the studio address. Set `SITE_DOMAIN` in `.env` to attach it. The deploy then also makes an invisible Turnstile widget for the form.

While developing, `localhost:1440` serves both. `studio.localhost:1440` and `site.localhost:1440` behave like the two real addresses.

## Make it yours

- **Addresses:** `APP_DOMAIN` in `alchemy.run.ts`, and `SITE_DOMAIN` in `.env`. Client sites are previewed at `<name>.<your domain>`; search the code for `morgannstovold.com` to find the places that show it.
- **Public page:** `src/routes/index.tsx` and `src/routes/start.tsx`, styled by `src/home.css`, with pictures in `public/work`. Replace all of it. It is about me.
- **Plans and prices:** `src/lib/plans.ts`.
- **Agreement:** Settings → Agreement in the running app. The starting text is in `src/lib/agreement.ts`.
- **Lead scoring:** `src/lib/score.ts`, `src/lib/audit.ts` and `src/lib/signals.ts`.
- **Design rules for prototypes:** `src/lib/design.ts`, `src/lib/kit.ts` and `src/lib/directions.ts`.

## Find your way around

- `src/routes` screens, `src/components` shared pieces
- `src/server/fns.ts` everything the CRM can do, `portal.ts` everything a client can do
- `src/server/*.server.ts` Gmail, Stripe, Claude, lead finder, intake
- `src/lib` rules with no outside parts: scoring, website checks, agreement wording, plans
- `src/db/schema.ts` the database. After a change: `bun run db:generate`
- `docs` design notes and plans, `bench` the trials used to tune the prototype designer

## License

[MIT](LICENSE). The public page's words and pictures (`src/routes/index.tsx`, `src/routes/start.tsx`, `public/work`) describe me and my work, so please replace them instead of reusing them.
