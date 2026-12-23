# Site creator: the plan

**Read `site-builder-spec.md` first (21 December 2026).** It is the current spec and wins where the two differ: source in one monorepo, builds on GitHub Actions, deploys with Alchemy, code handed over as an export. The sections here on what "passes", search, ads and tracking, and prompting still stand.

Studio's own one-page design generator, which this plan started from, was removed on 22 December. Where the plan says "the approved design", that is now the home page chosen from `briefs/design.md` in `studio-sites`.

Written 19 December 2026. This is the plan for the part of Studio that turns a signed, paying client into a real website. Nothing here is built yet.

## The short version

- **Keep the designer free, fix everything else.** The design the client approved is the design. A fixed frame that Studio owns handles speed, accessibility, SEO, forms and tags, so those are properties of the frame and not of what Claude happens to write.
- **Build with Astro, host one static Worker per client** on Cloudflare, at exact addresses.
- **Rules live in code, not in prompts.** A site ships only when a build, a set of code checks, an accessibility scan and Lighthouse all pass. Claude gets the failures back and repairs them.
- **Prove it in the bench first**, on the six companies that already have passing designs, before any of it is wired into Studio or costs API credit.
- **Expected cost: roughly $3 to $6 per 10-page site.** This is an estimate from token arithmetic, not a measurement. The trial in phase 3 replaces it with a real number.

## Where things stand today

Studio does not build or host client sites yet.

- The design generator makes one sandboxed home page per company: no scripts, no forms, no links between pages, marked "not the official website" and hidden from search.
- A site in Studio is a record kept by hand: name, preview address, own domain, repository name, status.
- The one production-ready piece is the form endpoint (`/api/submissions/<key>`), which stores a message and emails the client. It answers with a bare "ok", so it needs a thank-you redirect.
- Paying does not create a site or start anything. Statuses are changed by hand.
- Things the agreement promises that have no tooling yet: a client preview of the full site before launch, automated accessibility checks, applying change requests, pausing a site for non-payment, handing over the code.

## The main decision: how the site gets made

There are three ways to do this, and the research and your own bench results point to a mix.

| Approach                                                 | Reliable                    | Cost        | Every site different   | Cheap to edit later |
| -------------------------------------------------------- | --------------------------- | ----------- | ---------------------- | ------------------- |
| Claude writes the whole site freely                      | Lowest                      | Low         | Yes                    | No                  |
| A coding agent in a sandbox builds and fixes until green | Good, but varies run to run | $4 to $12   | Yes                    | Medium              |
| Claude fills in a fixed library of sections              | Highest                     | $1.50 to $3 | No, sites look related | Yes                 |

A fixed section library is what most AI site builders use, and it is the most reliable. It is also what your bench already tested and rejected: the free designer beat fixed layouts across ten organizations, and "every client site must look different" is a standing rule.

**Recommendation: a fixed frame with a free design inside it.**

- **The frame (Studio owns it, Claude cannot edit it):** the page head, titles and descriptions, canonical addresses, structured data, the image pipeline, fonts, the form, the phone call bar, map and video placeholders, the 404 page, sitemap, robots file, security headers, privacy page and tag slots.
- **The design (Claude writes it, per client):** the colors, type, section layouts and their CSS, taken from the design the client approved. This is the same kind of work the designer already does well.
- **The content (data, not code):** words, hours, staff, services and photos live in data files with a checked shape. Most later changes are then data changes, which are cheap and safe.

This keeps what the bench proved and removes the part that is unreliable: Claude never decides anything that affects speed, accessibility or SEO scores.

## The stack

**Astro 7, static output, no JavaScript shipped by default.**

- It processes images at build time: modern formats, several sizes, width and height always set. A missing description on an image fails the build.
- It self-hosts and trims fonts and generates matching fallback fonts, which prevents the page jumping as fonts load.
- Its compiler is strict: malformed markup from Claude is a build error, not a broken page.
- Content files are checked against a shape at build time.
- Cloudflare bought the Astro team in January 2026, which lowers the risk of the two drifting apart.

**Hosting: one Worker with static files per client.**

- Static requests are free and unlimited on the paid plan. The limit is 500 Workers per account.
- Preview at `<slug>.morgannstovold.com`, added as an exact address. No wildcard.
- Live at the client's own domain. Two ways:
  - **Recommended:** the client's domain is added to your Cloudflare account and they point their nameservers at it. Works for the bare domain and `www`, costs nothing extra.
  - **Fallback** when they cannot move nameservers: Cloudflare for SaaS, where they add one record. 100 addresses included, then 10 cents each a month. The bare domain is the weak spot, so `www` becomes the main address.

**Where the build runs: a Cloudflare Container.**

- A Worker cannot run an Astro build or a browser. A container can, and containers are generally available and cost about 2 cents for a ten-minute run.
- One image holds Astro, Chrome, Lighthouse and the accessibility scanner. Studio sends it a site, it returns the built files and the reports.
- **Not yet verified:** that Chrome and Lighthouse run well inside a Cloudflare container. This is the first thing to test (phase 0). The fallback is GitHub Actions, which is the standard home for Lighthouse checks.

**Where a site's source lives: one private GitHub repository per site.**

- Full history, so any change can be undone by going back one step.
- You can open any site in Claude Code and work on it by hand. The "Working by hand" switch that already exists would finally mean something.
- It is what you hand over if a client buys the code.

## The pipeline

Each step has a stated output. Steps marked **you** or **client** wait for a person.

1. **Facts.** Collect everything known into one table: services, prices, hours, staff, credentials, testimonials, address. Every row carries where it came from (their old site, with the address, or entered by you). The design's "missing" list becomes questions.
2. **Questions for the client (client).** The missing facts and photo requests go on their client page as a short form. The build does not wait on optional answers, but nothing is invented to fill a gap.
3. **Site plan.** Claude proposes the pages (within the plan's limit), what each is for, its title and description, the menu, and a map from every old address to a new one.
4. **Plan check (you).** You approve or edit the plan. This is cheap and comes before the expensive steps.
5. **Design system.** Claude turns the approved design into the site's own colors, type and section components inside the frame. The rebuilt home page must match the design; a screenshot comparison checks it.
6. **Pages.** One page at a time, using that site's components and the facts table. New section layouts are allowed where a page needs one.
7. **Build and code checks.** Described below. Failures go back to Claude with the exact message, for a limited number of rounds.
8. **Look check.** The existing screenshot measuring (six widths) and the three judges, run on the key pages.
9. **Your review (you).** The agreement says a person reviews the work before it is published, and Google's guidance says AI-written copy must be fact-checked by a person.
10. **Client preview (client).** The full site at its preview address, shown on their client page with an approve button and a place to ask for changes.
11. **Launch.** Domain, redirects, search setup, live checks. Described below.

## What "passes" means

A site ships only if all of these pass. They are code, so they give the same answer every time.

**Build**

- The build finishes with no errors or warnings.
- Content files match their shape.

**Checks on the built files**

- No script outside a short allowed list. No address on another website in the HTML or CSS.
- Exactly one top heading per page, headings in order, one title and one description per page, none repeated across the site.
- Every image has a description, a set size, modern formats and several widths. Exactly one image per page is marked as the priority.
- Size limits per page: CSS about 20 KB compressed, the main image about 100 KB on a phone. These are working limits from common practice, to be tuned in the trial.
- Every internal link works. Every old address in the redirect map reaches a real page in one step.
- No link text like "click here" or "learn more".
- Every price, number, name and credential in the copy appears in the facts table.
- Every color pair used for text meets the contrast ratio, worked out from the site's colors (4.5 to 1 for text, 3 to 1 for large text and controls).

**Accessibility**

- The axe scanner reports nothing, at phone, tablet and desktop widths.
- Scripted checks: every control reachable by keyboard with a visible focus mark, no sideways scrolling at 320 px, the page still works at 200% zoom, motion stops when the visitor asks for less motion.
- Target: WCAG 2.2 level AA, which the agreement now names.
- Automated tools catch roughly half of real problems, so each site also gets a short keyboard pass by you.
- No accessibility overlay widgets. The FTC fined the largest one $1M for claiming it made sites compliant, and sites using them are sued anyway.

**Lighthouse**

- Phone setting, five runs, middle result: 100 in Performance, Accessibility, Best Practices and SEO, on every page.
- After launch, Google's own PageSpeed service is run on the live address as the outside record. It is the number a client would see if they checked.
- Lighthouse added a fifth section in 2026 ("agentic browsing"). It has no score, so it does not affect the four.

**What makes 100 dependable**

- Pages with no JavaScript remove the biggest source of run-to-run swings.
- The remaining score is images, fonts and layout shift, which the frame controls.
- Maps, videos and review widgets are the usual way a site loses its score. The frame offers them only as a picture that loads the real thing on click, or as content fetched at build time.
- Cloudflare features that rewrite pages (Rocket Loader, email hiding) are switched off per site, and the launch check confirms the live page equals the built page.

**One conflict to accept:** ad and analytics tags cost performance points. The promise should be 100 without ad tags, and 95 or better with them.

## Search

**On every site, from the frame**

- Titles of 60 characters or fewer in the form "service + town | name", matching the page's main heading.
- Short, lowercase addresses. One canonical address per page. A sitemap and a robots file.
- A real 404 page. Sharing image and icons.
- Structured data for the business using the most specific type Google lists (Dentist, HVACBusiness and so on), with name, address, phone, hours and location. Charities get the nonprofit type with their EIN.
- Name, address and phone written once and shown identically everywhere, matching their Google Business Profile exactly.
- One page per real service. This is the top-ranked factor for local results in the 2026 expert survey.

**Never**

- Star ratings in structured data on the client's own site. Google does not show them and it breaks their rules.
- Lists of towns, or a page per town with the same words. Google treats both as spam.
- Invented reviews. The FTC rule on fake reviews carries fines of about $53,000 per violation.

**Moving off the old site**
Every client is being moved off an existing site, so this matters for all of them.

- Before launch, record the old site's addresses and, where you have access, its search numbers.
- Every old address gets a permanent redirect to its closest new page, or is deliberately retired. Few should point at the home page.
- Redirects stay for good.

**AI search**

- Google says no special file or markup is needed: being indexed is the requirement.
- `llms.txt` has no demonstrated effect (97% of such files are never requested). Skip it, or generate it for free and do not sell it.
- The real risk is Cloudflare blocking AI crawlers by default on newer domains. The launch check fetches the live robots file and confirms the search crawlers are allowed.
- ChatGPT leans on Bing, so each site is also registered with Bing.

## Ads and tracking

Tags are off by default and switched on per client.

| Client     | Setup                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| No ads     | Cloudflare Web Analytics only. No cookies, no banner, no score cost.                                       |
| Google Ads | One Google tag, loaded after the page is ready. Conversions counted on a thank-you page.                   |
| Meta ads   | The lead is reported from Studio's form handler, server to server. A small pixel only on ad landing pages. |

- Every form sends the visitor to its own thank-you page. That page is what gets counted.
- The form stores the ad click identifiers with the message, so leads can later be matched to ad spend.
- Forms use Cloudflare Turnstile plus the existing hidden-field trap.
- **Health clients (dentists, home care):** no ad tags on booking or intake forms, and no health details in addresses. Meta restricts lead tracking for health businesses, so check before promising it. Two of your first leads are in this group.
- **Nonprofits and Google Ad Grants:** the frame makes a site eligible by default: own domain, HTTPS, mission on the home page, EIN and address in the footer, working donate link, no ad scripts, at least two countable actions.
- **Privacy:** every site gets a privacy page generated from what is actually switched on. Sites with no ad tags set no cookies and need no banner in the US. With ad tags, the site honors the browser's "do not sell" signal.

## Prompting

What the research and Anthropic's current guidance say, applied here.

- **Say what is wanted and why, plainly.** Capital-letter warnings and step-by-step scripts now lower quality on current models. The existing designer prompt already works this way.
- **Variety comes from the approved design, not from the prompt.** "Avoid a generic look" just swaps one default style for another. Each client's approved design is a concrete spec, so sites differ because their starting points differ.
- **Keep the list of faults, and grow it from real failures.** This is how the twelve faults came about, and it is the method Anthropic recommends.
- **Show Claude its own work.** Screenshots fed back beat more thinking. The designer already does this.
- **Structured answers for plans and content; a tool loop for code.** Forcing a tool is rejected by the current models, so use the structured-output setting.
- **Do not rely on randomness settings.** The current models reject them. Sameness of results comes from the frame and the checks.
- **Facts first.** Copy steps see only the facts table, wrapped as data. A code check, not a judge, confirms nothing was invented.
- **Judges answer yes or no per rule.** Scores wander between identical runs. Borderline results get a best-of-three.
- **Right model per step.** Opus 5.5 for the site plan, the design system and judging. Sonnet 5.5 for pages. Haiku 5.5 for image descriptions and tidying facts.
- **Cache the shared part.** The frame guide, the site's design system and the facts table are the same for every page of a site, so they are read at a tenth of the price after the first page.
- **Pin versions.** Astro, Lighthouse and the model names are fixed and upgraded on purpose, with the trial set re-run each time.

## Cost

Estimates, to be replaced by measurements in phase 3.

| Step                          | Model  | Estimate           |
| ----------------------------- | ------ | ------------------ |
| Facts and image descriptions  | Haiku  | under 5 cents      |
| Site plan                     | Opus   | 20 to 40 cents     |
| Design system from the design | Opus   | 60 cents to $1.50  |
| Ten pages                     | Sonnet | $1 to $2           |
| Judges on key pages           | Opus   | 50 cents           |
| Repairs                       | mixed  | 50 cents to $1.50  |
| Container and browser time    |        | a few cents        |
| **Total**                     |        | **about $3 to $6** |

A one-page Starter site should cost about what a revision of a one-page design does.

## After launch

- **Change requests.** Most are data changes: Claude edits the content file, the same checks run, you approve, it goes live. Changes that need new layout go through the page step. Going back is one step in the repository.
- **Self-editing (promised on the Managed plan).** A simple form on the client page for the parts they own: hours, staff, events, posts, gallery photos. It writes the same data files and runs the same checks. No separate editing product, and clients need no GitHub account.
- **Pausing for non-payment.** A switch that swaps the site for a holding page. The agreement already allows this after 30 days.
- **Monthly report.** Leads from Studio's own records, search clicks from Search Console, calls and direction requests from their Business Profile, and speed from Google's field data. Business Profile access needs a one-time application from you to Google.
- **Watching.** A monthly Lighthouse run on every live site, and for 90 days after a move, a weekly check for old addresses that lead nowhere.

## Order of work

**Phase 0: prove the risky parts.** Small tests, no product work.

- Chrome, Lighthouse and axe inside a Cloudflare container, with steady scores across five runs.
- Publishing a static Worker to an exact address through Cloudflare's API.

**Phase 1: the frame.** Hand-built, in the bench.

- The Astro starter with everything listed under "the frame".
- The check scripts.
- A hand-made sample site that passes every check. If the frame cannot reach 100 by hand, nothing downstream can.

**Phase 2: one page.** In the bench, using Claude Code, so no API credit is spent.

- Approved design to design system to a real home page, for three of the six passing designs.
- Done when the page matches its design and passes every check.
- This is also the Starter plan's product.

**Phase 3: the whole site.** Still in the bench.

- Facts table, site plan, pages, repairs, for all six companies.
- Done when all six pass, and you have looked at them side by side for sameness.
- Measure real cost per site.

**Phase 4: into Studio.**

- Paying creates the site record and opens the build page.
- The pipeline as a Workflow, with cost and progress shown step by step.
- Preview hosting, your review, and client approval on the client page.
- The thank-you redirect and click identifiers on the form endpoint.

**Phase 5: launch tools.**

- Client domain setup, redirects, live checks, Search Console and Bing registration.
- Pause switch.

**Phase 6: after launch.**

- Change requests applied with Claude, self-editing, monthly report, ad tag setup.

**Cleanup along the way**

- Remove the dead builder code and the build pack.
- Bring the README up to date.
- Fix the "Include a contact form" tick box on one-page designs: the designer forbids forms, so today it asks for something that cannot happen.

## Decisions for you

Each has a recommendation; none blocks phase 0.

1. **Where a site's source lives.** A private GitHub repository per site (recommended), or files kept only in Studio's storage.
2. **Client domains.** They move nameservers to your Cloudflare account (recommended), with the one-record route as fallback.
3. **What you promise.** Recommended wording: every page scores 100 on Google's Lighthouse test at launch, without advertising tags. Keep it out of the agreement, since scores move a point or two between runs.
4. **Accessibility target.** Done: the agreement (draft 3) names WCAG 2.2 level AA.
5. **Client questions.** Missing facts are asked on the client page (recommended), or you collect them yourself by email.
6. **First product.** Ship the one-page Starter site first (recommended), since phase 2 produces it.

## Not verified

- Chrome and Lighthouse inside a Cloudflare container (phase 0 tests this).
- Whether Google's tag gateway works with static Worker hosting.
- Meta's restrictions on health businesses: third-party sources only.
- The page size limits: rules of thumb, not published thresholds.
- All cost figures: arithmetic, not measurement.
- PageSpeed service daily limits: third-party sources only.
