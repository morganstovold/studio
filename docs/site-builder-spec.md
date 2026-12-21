# Site builder: the spec

Written 21 December 2026. This is the end-to-end spec for turning a signed, paying client into a live website, and for looking after that site afterwards. Nothing here is built yet.

It builds on `site-creator-plan.md` (19 December). That plan's sections on what "passes" means, search, ads and tracking, and prompting still stand and are not repeated here. Where the two differ, this spec wins. The differences are listed at the end.

Figures marked _estimate_ are arithmetic, not measurements. Things marked _not verified_ were not tested; phase 0 exists to test them.

## The short version

- **Astro for client sites, TanStack Start stays for Studio.** Client sites are static pages; Astro ships no JavaScript by default and its pages are close to plain HTML, which is what the approved design already is.
- **One private monorepo, `studio-sites`, holds every client site** plus the shared frame, the checks and the deploy code. It is a separate repository from Studio, because Studio's repository is public.
- **Each site deploys on its own with Alchemy**: one stack per site, a preview stage and a live stage, one static Worker each, at exact addresses. Deploying one client can never touch another.
- **Studio runs the pipeline; GitHub Actions does the building.** Studio keeps the facts, the plan, the approvals, the cost and the progress. The file work (Claude Code writing pages, the build, the checks, the screenshots, the deploy) runs on a GitHub runner inside the monorepo.
- **A site ships only when the checks pass**, and only after you, then the client, have approved it.
- **Owners get their code as a standalone export**, never access to the monorepo: one folder that installs, builds and deploys by itself, with no trace of other clients. The export runs in CI for every site, so it is known to work before anyone asks.

## What exists today

Checked against the code on 21 December.

- The prototype system makes one sandboxed home page per company. The live designer writes free HTML and CSS (no shared kit), with no scripts and no forms.
- The yes-path works on the dev server up to payment: approve the design, agreement, signature, Stripe payment, company becomes a client, deal is won.
- **Paying does not create a site or tell you to start one.** The client page says "We are building your site" from that moment, with nothing behind it.
- A site is a record kept by hand (`sites`: name, slug, domain, repo, status, "by hand", brief, form key). Statuses are `planning`, `building`, `review`, `live`, `paused`.
- The form endpoint (`/api/submissions/<key>`) stores a message and emails the client. It answers with a bare "ok".
- Change requests are a list. Nothing applies them.
- There is no GitHub connection in Studio.
- The agreement already promises: a preview before launch, two rounds of revisions, small changes with no limit, and "you can take a copy when you leave, free after two years".

## Decisions

### 1. Framework: Astro 7, static output

|                                              | Astro 7                                               | TanStack Start                                         |
| -------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------ |
| JavaScript sent to visitors                  | None by default                                       | React and the router, always                           |
| Distance from the approved HTML design       | Small: an Astro page is HTML with a header block      | Large: every section becomes React                     |
| Images                                       | Resized and converted at build time, free             | Needs Cloudflare's paid image service or your own step |
| Blog and gallery content                     | Built in (content collections, checked at build time) | Build it yourself                                      |
| Reaching 100 on Lighthouse                   | The default outcome                                   | Possible, with work on every site                      |
| Tokens Claude spends per page                | Fewer                                                 | More                                                   |
| A client's own developer picking it up later | Reads as HTML                                         | Needs React and TanStack knowledge                     |

Astro wins on every row that matters for a brochure site. Cloudflare took on the Astro team in January 2026, so the two are unlikely to drift apart. A fully static Astro site needs no Cloudflare adapter at all.

TanStack Start stays where it is strong: Studio itself. If a client one day needs something app-like (bookings, logins), that is quoted work, and the deploy code below can carry a second kind of site then. It is not designed for now.

### 2. One private monorepo

You suggested this and the research agrees, for one person and 5 to 50 sites.

|                               | Monorepo                                             | A repository per client   | Shared packages published to per-client repos |
| ----------------------------- | ---------------------------------------------------- | ------------------------- | --------------------------------------------- |
| Fixing the frame for everyone | One change                                           | One pull request per site | Publish, then one bump per site               |
| A bad shared change           | Can break every site, so it must be caught by checks | Breaks one site           | Breaks only sites that take the bump          |
| Giving an owner access        | Not possible: GitHub has no per-folder read access   | Simple                    | Simple                                        |
| Upkeep for one person         | Lowest                                               | High                      | Highest: a registry, tokens, releases         |

The monorepo's two weak points are handled directly:

- **A bad shared change:** a change to anything under `packages/` rebuilds and re-checks every site in CI, with screenshots compared to the last good ones, and goes live on one canary site first. A change inside `sites/<slug>/` builds only that site.
- **Owner access:** the export (decision 6).

**What is shared and what is not.** Sites share the frame and the tooling. They do not share visual sections, because every client site must look different. Each site's layouts and CSS are its own, written from its approved design.

### 3. Layout of `studio-sites`

```
studio-sites/                 private, Bun workspaces
  packages/
    frame/                    Astro integration: page head, SEO, structured data, images, fonts,
                              form, call bar, phone menu drawer, 404, sitemap, robots, privacy page, tag slots
    checks/                   command-line checks run on the built files (see "What passes")
    deploy/                   defineSite(): the Alchemy code every site's stack calls
    export/                   the standalone export (decision 6)
  sites/
    <slug>/
      site.json               name, plan, addresses, form key, tags switched on, byHand
      facts.json              every fact allowed on the site, each with its source. Written by Studio
      plan.json               pages, menu, titles, old-address redirects. Written by Studio
      photos.json             list of photos with size, description and fingerprint
      design/prototype.html   the approved design, frozen
      src/pages/              the pages
      src/components/         this site's own sections and CSS
      src/content/            words as data: services, staff, hours, posts, gallery
      alchemy.run.ts          three lines: defineSite(import.meta, siteJson)
  .github/workflows/
    build-site.yml            first build of a site
    change-site.yml           a change to a site
    frame.yml                 a change to packages/: all sites
    export.yml                weekly: every site still exports and builds standalone
```

**Photos stay out of git.** Studio already keeps each company's photos in its file store. `photos.json` lists them; a step before every build downloads the ones listed into a folder git ignores. Fifty sites of photos in git would make every clone and every Claude run slower. The export includes the photos themselves.

**Studio owns `facts.json` and `plan.json`.** You edit facts and the plan in Studio; Studio writes them into the repository at the start of each build. Editing them by hand in the repository is overwritten on the next build, and the files say so at the top.

### 4. Hosting and addresses

- **One static Worker per stage per site.** Static requests are free on the paid plan. The account limit is 500 Workers, so two per site allows about 250 sites. Past roughly 200, move to Workers for Platforms ($25 a month, _not verified_ beyond the pricing page).
- **Preview stage** at `<slug>.morgannstovold.com`, added as an exact address, never a wildcard, and hidden from search. It stays up for the life of the site: every later change is shown there before it goes live.
  - Cloudflare allows 100 exact custom addresses per zone. Past about 90 sites, previews switch to an exact DNS record plus a route (1,000 per zone). `defineSite()` hides which one is used.
- **Live stage** at the client's own domain.
  - **Preferred: their domain in your Cloudflare account**, with their nameservers pointed at it. The bare domain and `www` both work and it costs nothing. The risk is their email: every existing record (MX, SPF, DKIM) must be copied before the switch. The launch checklist compares the records before and after and stops if any is missing.
  - **When they cannot move nameservers: Cloudflare for SaaS.** They add one record for `www`, and their registrar forwards the bare domain to `www`. 100 addresses are included, then 10 cents each a month. Their email is untouched.
- **Going live is a deploy of the same commit to the live stage.** It is a rebuild of identical source, not a copy of the same files, so the checks run again on the live build.
- **Going back** is a redeploy of the previous good commit. Alchemy has no rollback command in the installed version (2.0.0-beta.88), and using Cloudflare's own rollback behind Alchemy's back leaves its records out of step.

### 5. Where the building runs: GitHub Actions, driven by Studio

A Worker cannot run an Astro build, a browser or Alchemy. Three places can:

|                                                      | GitHub Actions with Claude Code                     | Claude Managed Agents                        | Cloudflare Container                          |
| ---------------------------------------------------- | --------------------------------------------------- | -------------------------------------------- | --------------------------------------------- |
| Build, type-check, Chrome, Lighthouse, screenshots   | Yes, on a standard runner                           | Yes                                          | Yes, but you maintain the image               |
| Same behaviour as you working by hand in Claude Code | Yes, same tool, same repository                     | Close                                        | Only if you build it so                       |
| What it bills                                        | Your Claude subscription or API credit, your choice | API credit only, plus 8 cents a session-hour | API credit, plus cents of compute             |
| What you maintain                                    | Three workflow files                                | Agent setup and a webhook                    | An image, a git token flow, failure detection |
| Maturity                                             | Established                                         | Beta                                         | Generally available since April 2026          |

**Recommendation: GitHub Actions.** The repository, the checks, the secrets and the logs are in one place, and a build you run by hand with Claude Code on your machine behaves the same as one Studio starts. It can also bill your Claude subscription instead of API credit, which matters given how the prototype revisions have added up. Managed Agents is the fallback if runner minutes or queueing become a problem; the workflow steps carry over unchanged. This replaces the earlier plan's Cloudflare Container, whose Chrome and Lighthouse behaviour was never verified.

**Who does what**

- **Studio (a Cloudflare Workflow per build)** holds the state: which step a build is on, what it is waiting for, what it has cost, what the checks said. It makes the two cheap Claude calls that need no repository (tidying the facts, proposing the site plan), because you review both in Studio before any code is written.
- **GitHub Actions** does everything that touches files. Studio starts a workflow with the site's slug, the build id and the kind of job. The job checks out only `sites/<slug>` and `packages/`, runs Claude Code with a fixed brief and a turn limit, runs the checks, feeds failures back to Claude for a limited number of rounds, deploys the preview, and reports.
- **Reporting back:** the job posts signed progress messages to Studio (`/api/builds/<id>/events`) as it moves through steps, and a final report with the commit, the check results, the screenshots and the cost. Studio also asks GitHub for the run's state every two minutes on the existing schedule, so a lost message cannot leave a build hanging.
- **Automation never writes to `main` directly.** Every job works on a branch and opens a pull request. Approval in Studio merges it. Branch protection enforces this.

**New connections Studio needs** (kept in Settings, like the others): a GitHub token limited to the `studio-sites` repository, with permission to read and write contents, open pull requests and start workflows. The repository needs three secrets: Claude sign-in or key, a Cloudflare token for Alchemy, and the secret that signs messages to Studio.

### 6. Giving an owner their code

GitHub cannot give read access to one folder, and the history of a shared repository names other clients. So owners never get the monorepo. They get an export.

`bun run export <slug>` produces one folder:

1. Copies `sites/<slug>/`.
2. Copies the shared packages that site uses into `vendor/` and rewrites the site's dependencies to point at them.
3. Downloads the site's photos into the folder.
4. Replaces the deploy file with a single-site one that deploys to the owner's own Cloudflare account, and adds an example settings file with no secrets in it.
5. Writes a README (how to run it, build it, deploy it, and what the form needs once it is no longer on Studio) and the licence terms from the agreement.
6. Removes the lockfile, installs fresh, builds, and runs the checks. An export that does not build is a failed export.
7. Makes one "initial export" commit and a zip.

Studio stores the zip in its file store and shows a download link on the client page when you switch it on.

| Way of handing over         | Keeps history | Can leak other clients       | Builds standalone              |
| --------------------------- | ------------- | ---------------------------- | ------------------------------ |
| Scripted export (this spec) | No            | No                           | Yes, proven on every run       |
| `turbo prune`               | No            | Low                          | No: keeps the monorepo's shape |
| `git subtree split`         | Yes           | Yes, through commit messages | No: shared packages missing    |
| `git filter-repo`           | Yes           | Yes, through shared history  | Nearly                         |

History is the only thing given up, and history is where the leaks are.

**The export runs weekly in CI for every site.** If a frame change ever makes a site depend on something the export does not carry, it fails there, not on the day a client leaves.

**Not offered:** live access to a repository. If a client's developer needs ongoing access, the answer is the same export pushed to a repository of their own, on request. Build that only when someone asks.

### 7. Forms

- A plain HTML form that posts to Studio's existing endpoint, keyed per site. No per-site server code, so every site stays static.
- The endpoint gains: a redirect to the site's own thank-you page, the ad click identifiers stored with the message, and a check that the form was on screen for a few seconds before it was sent.
- **Turnstile is not on by default.** The free plan allows 20 widgets of 10 addresses each, about 200 addresses in total, so it cannot be one widget for everything. Start with the hidden-field trap, the timing check and the existing limit of 40 an hour. Add a pooled Turnstile widget to a site when it actually gets spam.

## The pipeline

Steps marked **you** or **client** wait for a person. Nothing that costs Claude credit starts without you pressing a button that shows the estimate.

| #   | Step               | Runs in              | Output                                                                                                   | Waits for                                  |
| --- | ------------------ | -------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 0   | Payment received   | Studio               | Site record in `planning`, a task for you, the photos and study copied from the prototype                |                                            |
| 1   | Facts              | Studio, small model  | A table of every fact with its source; the prototype's "missing" list becomes questions                  |                                            |
| 2   | Questions          | Client page          | Answers to missing facts, extra photos                                                                   | **client** (optional answers do not block) |
| 3   | Site plan          | Studio, large model  | Pages within the plan's limit, what each is for, titles, the menu, a redirect for every old address      |                                            |
| 4   | Plan check         | Studio               | Approved facts and plan                                                                                  | **you**                                    |
| 5   | Scaffold           | Actions, no Claude   | `sites/<slug>/` created from the frame's starter, with facts, plan, photo list and the frozen design     |                                            |
| 6   | Design system      | Actions, Claude Code | The site's own sections and CSS; a home page that matches the approved design at phone and desktop width |                                            |
| 7   | Pages              | Actions, Claude Code | Every page in the plan, words in content files                                                           |                                            |
| 8   | Checks and repairs | Actions              | All checks green, or a report of what could not be fixed in three rounds                                 |                                            |
| 9   | Preview deploy     | Actions, Alchemy     | The site at its preview address; screenshots of every page at six widths                                 |                                            |
| 10  | Your review        | Studio               | Approve, or ask for changes (back to 7 as a change job)                                                  | **you**                                    |
| 11  | Client preview     | Client page          | Approve, or ask for changes (two rounds included)                                                        | **client**                                 |
| 12  | Launch             | Studio, then Actions | Domain set up, live deploy, redirects, live checks, search registration                                  | **you**                                    |

Steps 6 to 9 are one GitHub job. Steps 1 and 3 are two Claude calls from Studio.

**What Claude Code is given in steps 6 and 7:** the frozen design, `facts.json`, `plan.json`, the photo list, the frame's guide, and the list of faults the designer prompt already uses. It may write only inside `sites/<slug>/src/`. It may not edit `packages/`, the facts, the plan or the deploy file; a check fails the job if it does.

**A build that fails** leaves its branch and its report. Nothing is deployed. You see what failed and choose: run the repair again, fix it by hand, or change the plan.

## What "passes"

The full list is in `site-creator-plan.md` and stands as written: the build, the checks on the built files, accessibility (axe at three widths plus scripted keyboard checks), and Lighthouse at 100 on a phone setting without ad tags.

Two additions:

- **Scope check.** The job's changes touch only the files that kind of job may touch.
- **Nothing invented**, in two layers. A code check: every phone number, email, address, price, hour and name on the built pages appears in `facts.json`. Then a small-model pass that lists any claim it cannot trace to a fact, shown to you as advice at step 10. The first is a gate; the second is not, because a model's opinion varies between runs.

The home page is compared with the approved design by screenshot at two widths. The inner pages have no approved picture to compare with, so they are judged against the home page's design system by the existing three judges, as advice.

## After launch

**Change requests**

1. A request arrives from the client page, or you add one.
2. You press "Apply with Claude". Studio starts the change job with the request text.
3. Claude Code edits the site on a branch. Most changes are a content file. The checks run. The preview stage is redeployed.
4. You approve in Studio. The pull request merges and the live stage deploys.
5. For anything the client should see first, you send them the preview before approving.

A change that only edits content files and passes every check is cheap: _estimate_ 5 to 50 cents. Publishing without your approval is not part of this spec. Once fifty changes have gone through cleanly, it is worth reconsidering for content-only changes.

**Working by hand.** The "by hand" switch on a site is copied into `site.json`. While it is on, every automated job for that site stops at its first step. You clone the monorepo, edit, push a branch, and the same checks and preview run on your pull request.

**Editing it themselves (Managed plan).** Forms on the client page for the parts they own: hours, staff, posts, gallery photos. Saving writes the same content files through the same change job, with no Claude involved, and publishes when the checks pass. No separate editing product, and no GitHub account for the client.

**Frame upgrades.** A change under `packages/` builds and checks every site, compares screenshots with each site's last good set, deploys to one canary site, and waits for you. Then it rolls out to the rest. Astro, Lighthouse and the model names are pinned and changed on purpose.

**Pausing for non-payment.** A switch in Studio that deploys a holding page to the live stage. Switching it back redeploys the last good commit.

**Leaving.** You switch on the export for that client. They download it. When hosting ends, the live stage is removed and the site folder is moved to `archive/`.

## Changes inside Studio

**Data**

- `sites` gains: `plan` (the approved site plan), `previewUrl`, `liveCommit`, `previewCommit`, `launchedAt`, `exportKey`, `exportAt`.
- New `site_facts`: site, label, value, kind (phone, hours, price, person and so on), source (their old site with the address, the client, or you), confirmed.
- New `site_builds`: site, kind (`first`, `change`, `frame`, `launch`, `export`), status, step, branch, commit, pull request number, run id, the report (checks, screenshots, scores), cost in cents, the change request it answers, who approved and when.

**Behaviour**

- Stripe confirming a first payment creates the site record (if there is none), copies the photos and study across, and adds a task: "Start the site for <name>".
- A site page replaces the site card: the facts table, the plan, the current build with live steps and cost (the same pattern prototypes use), the screenshots, approve and send-to-client buttons, the change history, launch and pause.
- The client page gains: the questions form (step 2), the full-site preview with approve and "ask for changes" (step 11), and the export download.
- New endpoints: `/api/builds/<id>/events` for signed messages from the job, and the thank-you redirect on the form endpoint.
- Settings gains the GitHub connection.

## Cost

All _estimates_ until phase 3 measures them.

|                                   | Claude                                                                   | Other                                              |
| --------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------- |
| First build, about 6 pages        | $2 to $5 with the build model, more if the larger model writes the pages | Runner time: 15 to 40 minutes                      |
| First build, 12 pages with a blog | $4 to $9                                                                 | 30 to 60 minutes                                   |
| A content change                  | 5 to 50 cents                                                            | 3 to 5 minutes                                     |
| Hosting a site                    |                                                                          | Nothing beyond the $5 a month plan you already pay |

- If the jobs sign in with your Claude subscription, the Claude column is subscription usage, not API credit.
- GitHub gives private repositories a monthly allowance of runner minutes (2,000 on the free plan, _not verified_ for your account). A frame change that rebuilds 50 sites is the job that could use it up; that is the reason to keep per-site builds under ten minutes.

## Order of work

Each phase says what it proves. Phases 0 to 3 spend no API credit if done with Claude Code on your subscription.

**Phase 0: prove the risky parts.** Small throwaway tests.

- Alchemy deploys a static Astro site from a GitHub job to an exact preview address, with one stack per site and two stages.
- Claude Code runs in a job on a private repository, limited to one folder, and reports what it cost.
- Lighthouse and axe give steady results on a runner across five runs.
- The export of a hand-made site installs, builds and deploys with nothing from the monorepo.

**Phase 1: the frame and the checks.** By hand.

- The `studio-sites` repository, `packages/frame`, `packages/checks`, `packages/deploy`.
- One hand-made sample site that passes every check and scores 100. If the frame cannot reach 100 by hand, nothing after it can.

**Phase 2: one page.** In the repository, with Claude Code.

- Approved design to design system to a real home page, for three of the designs already shared.
- Done when each matches its design and passes every check. This is also the Starter plan's product.

**Phase 3: whole sites.**

- Facts, plan, pages and repairs for all the shared designs, run as the real GitHub job.
- Done when they pass, you have looked at them side by side for sameness, and the cost is measured.

**Phase 4: into Studio.**

- Payment creates the site and the task. The GitHub connection. The site page with facts, plan, build progress and approval. The build Workflow. Client preview and approval.

**Phase 5: launch.**

- Both domain routes, the email-record comparison, redirects, live checks, search registration, the pause switch.

**Phase 6: after launch.**

- Change requests applied with Claude, self-editing, frame upgrades with a canary, the export on the client page, the monthly report.

**If a client says yes before phase 4 is done:** build their site in the repository with Claude Code by hand, using the frame and the checks from phases 1 and 2. The pipeline is the same work with you pressing the buttons.

## Risks

1. **A wrong fact published.** The facts check is custom and cannot catch everything. Your review and the client's approval stay in the path for every first build and every change that is not content-only.
2. **A shared change breaking many sites.** Covered by all-site checks, screenshot comparison and the canary, but only if those are built before the second client, not after the tenth.
3. **Tooling that is still moving.** Alchemy is a beta with no rollback command; Claude Code's GitHub action and Astro 7 are both recent. Versions are pinned, and the export deliberately depends on none of the automation.
4. **The bare domain when nameservers cannot move.** It depends on each client's registrar offering forwarding. Check this before promising a launch date.
5. **Hard limits.** 500 Workers per account, 100 exact addresses per zone, 100 included SaaS addresses. None bites before about 50 clients; each has a known way past it, noted above.

## Decisions for you

Each has a recommendation. None blocks phase 0.

1. **Where the monorepo lives.** A private repository under your own GitHub account (recommended), or a GitHub organisation for the business. An organisation is cleaner if you ever add a second person and costs nothing to start.
2. **What the jobs bill.** Your Claude subscription (recommended, for cost) or API credit (simpler to meter per client).
3. **Default domain route.** Their domain in your Cloudflare account when they can (recommended), the one-record route when they cannot.
4. **First product.** The one-page Starter site first (recommended), since phase 2 produces it.
5. **Turnstile.** Off until a site gets spam (recommended), or on from the start with pooled widgets.

## What changed from the 19 December plan

| Topic                 | Then                          | Now                                                 | Why                                                                                       |
| --------------------- | ----------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Source                | A private repository per site | One private monorepo, with a standalone export      | One place to fix the frame; your direction                                                |
| Where builds run      | A Cloudflare Container        | GitHub Actions, driven by Studio                    | Chrome in a container was never verified; a runner has it, and can bill your subscription |
| How pages are written | Studio's own Claude tool loop | Claude Code in the repository, inside a fixed scope | It can run the build and see real errors; same tool you use by hand                       |
| Deploying             | Cloudflare's API              | Alchemy, one stack per site, two stages             | Same tool as Studio; a site's deploy cannot touch another's                               |
| Handing over code     | Give them the repository      | The export                                          | A monorepo cannot be shared per client                                                    |
| Turnstile             | On every form                 | Off until needed                                    | The free plan's address limits                                                            |
| Preview address       | Until launch                  | Permanent, used for every later change              | Changes need somewhere to be approved                                                     |

## Not verified

- Alchemy running from a GitHub job with a per-site stack, and its exact credentials there (phase 0).
- Claude Code in a job reporting its cost in a form Studio can read (phase 0).
- GitHub's runner-minute allowance for your account.
- Cloudflare for SaaS with only a `www` record and registrar forwarding for the bare domain, for each client's registrar.
- Workers for Platforms as the route past 500 Workers.
- All cost and time figures.
- The research found newer model names on Anthropic's pricing page than the ones Studio uses today. Which models to pin is settled in phase 3, by measuring.
