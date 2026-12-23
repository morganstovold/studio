# Onboarding a client, start to finish

What you do, in order, to take one business from a lead to a live, paying client. Written 22 December. The reasons behind the design are in `site-builder-spec.md`; this page is only the steps.

## The short version

| # | Step | Where | Who |
|---|------|-------|-----|
| 1 | Build the site and put up its preview | Terminal, `studio-sites` | You |
| 2 | Email them the preview | Studio, company page | You |
| 3 | Set the price, send the agreement | Studio, company page, Billing tab | You |
| 4 | Sign, then pay | Their client page | Client |
| 5 | Type their domain | Studio, the site's page, Domain tab | You |
| 6 | Add two records at their domain company | Their client page | Client |
| 7 | Live. Their page becomes their dashboard | Automatic | Nobody |

The company page in Studio has a **Where they stand** box that shows which of these steps the client is on and what is yours to do next. When in doubt, open the company and read that box.

One name ties everything together: the site's **folder name** in `studio-sites` is its preview address (`<name>.morgannstovold.com`) and its form address. It is picked once, in step 1, and never changed.

## 1. Build the site and put up its preview

In `~/projects/studio-sites`:

1. `bun run site new <name>` makes the folder. The name must be the one Studio shows on the company's Website tab (it comes from "Known as", or the company's name). Set a short "Known as" first if the name is long: it becomes the preview address.
2. In Claude Code, give it `briefs/workup.md` with their current website address and anything they told you. Read "Urgent for the client" and "Ask the client" in its report.
3. Give it `briefs/design.md`, pick one of the three home pages, then give it `briefs/first-build.md`. It builds every page.
4. `bun run site all <name>` until it passes.
5. Commit and push. The preview deploys by itself, about two minutes.

The site is now at `https://<name>.morgannstovold.com`, hidden from search engines. Studio creates the site's record on the first deploy and attaches it to the company. Look at it on your phone before anyone else does.

**Contact form:** if their current site has one, the build sets it up. On the site's page in Studio, Form messages tab, type the address a copy of each message should go to. Until you do, messages are kept in Studio and nobody is emailed.

## 2. Email them the preview

On the company's page, write the email and include the preview address. If their client page is not on yet, switch it on (Billing tab, Client page) so the same email can carry their private link. Their page shows an **Open your site** button and a **This looks right** button. When they press it you get a task to talk plan and price.

## 3. Price and agreement

On the company's page, Billing tab:

1. **Price**: set the plan, the monthly price and any setup fee.
2. **Agreements**: New agreement, check it, send it.

Their client page now shows the plan, the price and the agreement to sign.

## 4. They sign and pay

Nothing for you to do. On their page they type their name to sign, then pay through Stripe. When the payment lands, Studio marks the company a **Client**, marks the deal won, moves Where they stand to "Build", and adds a task for you to finish and launch the site. Signing and a failed payment add tasks too.

## 5. Type their domain

Do this when they have seen the preview and are happy with it.

1. Open the site's page (Sites, then the site), **Domain** tab.
2. Type their domain, for example `cycloneair.com`.

That starts the production deploy, about two minutes. It is our half of the connection and needs nothing from the client. An amber box on the site's page stays until it has passed; if it fails, the Deploys tab shows which step and the log.

## 6. They add two records

Send them their client page link (there is a copy button on the Domain tab). Once our half is done, their page shows **Connect your domain** with click-by-click steps for their domain company, which Studio detects by itself:

- a `www` record pointing at `sites.morgannstovold.com`
- the bare domain forwarded to `https://www.theirdomain.com`

Their email is not touched. If they would rather not do it, do it together on a call: the same two values are on the site's Domain tab.

## 7. Live

Studio checks every domain every few minutes. When theirs answers, the site is marked **Live** by itself and their client page turns into their dashboard: visitors, change requests, billing, domain health and status.

## After launch

**Making a change**

1. Edit in `studio-sites`, `bun run site all <name>`, commit, push. The **preview** updates by itself.
2. Look at the preview.
3. On the site's page, Deploys tab, press **Deploy production**.

Preview and production are separate. Their real site never changes until you press that button. Production publishes whatever is pushed at that moment, so check the preview first.

**A client asks for a change:** it arrives under Change requests and on the company's page. Mark it in progress, make the change as above, mark it done. They see each status on their dashboard.

**Something breaks:** the top of the Sites page says if any site is down and why (their DNS, our hosting, or Cloudflare itself). The site's Domain tab has the detail and the history. The client sees a plain-words notice on their dashboard, including whether they need to do anything.

**A change to the shared frame** (anything under `packages/` in `studio-sites`): run `bun run sites`. It re-checks only the sites whose built files changed.

**Taking a site off its domain:** the site's Domain tab, **Remove this domain**. The live site and its address come down and the site goes back to its preview. The client's own records at their domain company are theirs to remove.

## Set up once, already done

- `bun run setup` in `studio-sites`: lets deploys put sites on client domains.
- Cloudflare for SaaS on `morgannstovold.com`.
- Stripe's customer portal, so "Manage billing" on a client's dashboard works.

Studio starts deploys with the GitHub sign-in of the machine that deployed Studio. If GitHub ever refuses a deploy button, deploy Studio again.

## Not built yet

- A client whose domain company cannot forward the bare domain needs their domain moved to our Cloudflare account. Described in the spec, not built.
- A site going down adds a task and shows on the Sites page, but nothing texts or emails you.
- The down check reads DNS and Cloudflare's own status for the address. It would not notice a deploy that published broken pages, which is what the checks before every deploy are for.
