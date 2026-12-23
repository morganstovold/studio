# Steps for one client

What you do, in order, to take one business from a lead to a live site. Written 22 December. The design reasons are in `site-builder-spec.md`; this page is only the steps.

Two folders are involved:

- **Studio** (`~/projects/studio`): the companies, the emails, the agreement, the payment, the client's page.
- **studio-sites** (`~/projects/studio-sites`): the websites. Every command below runs there.

One name ties them together: the company's **preview name** in Studio (the last part of `/preview/<name>`) is the site's folder name, its preview address and its form address. Nothing else has to be copied between the two.

## Once, before the first client goes live

In `studio-sites`, run `bun run setup`. It gives the deploy job what it needs to put a site on a client's own domain, and reads the shared key from Studio's `.env` by itself. Once in total, never per client. **Not run yet.** Previews do not need it.

## 1. Build the site

1. `bun run site new <name>` makes the folder.
2. In Claude Code, in `studio-sites`, give it `briefs/workup.md` with their website address and anything they told you. It writes the facts, the plan and the photos list, and ends with a report. Read "Urgent for the client" and "Ask the client".
3. Give it `briefs/design.md`. It makes three home pages. Copy the one you pick to `sites/<name>/design/prototype.html`.
4. Give it `briefs/first-build.md`. It builds every page.
5. Contact form: if their current site has one, `site.json` gets `"form": { "endpoint": "https://studio.morgannstovold.com/api/submissions" }`. Otherwise `"form": null`. That is the whole setup; the form works on the preview address and on their own domain without changes.
6. `bun run site all <name>` until it passes. It writes `checked.json`, the proof the deploy job asks for.

## 2. Put up the preview

1. Commit and push.
2. `bun run ship <name>`. It starts the deploy and follows it to the end.
3. The site is at `https://<name>.morgannstovold.com`, hidden from search engines. Studio adds the site to the company's page by itself and notes it on the timeline.
4. Look at it on your phone. Then email the business that address.

If you had already sent them the early one-page design, switch on **Replace design** on the site's page. Their old link then opens the new preview.

Later changes: edit, `bun run site all <name>`, commit, push, `bun run ship <name>`.

After a change to the shared frame (anything under `packages/`), run `bun run sites`. It rebuilds every site, keeps the proof of each one whose built files did not change, and runs the full check only on the rest. A full check uses about four of the laptop's ten cores.

## 3. They say yes

In Studio, as today: send the agreement, they sign, they pay through their client page.

On the site's own page in Studio (Sites, then the site), set **the email a copy of their form messages goes to**. A new site has none, so messages are kept in Studio but nobody is emailed.

## 4. Put it on their domain

1. In Studio, open the site's page (Sites, then the site) and type their domain in **Own domain**. That is the only place a domain is typed. Studio starts the deploy for it, which registers `www.theirdomain.com` with Cloudflare. It takes about two minutes and the page ticks the first step when it is done.
2. Send the client their page link (there is a copy button beside the steps). It shows a **Connect your domain** card with the two things to do at their domain company: point `www` at `sites.morgannstovold.com`, and forward the bare domain to `https://www.theirdomain.com`. The card checks every 30 seconds.
3. When the address answers, Studio marks the site live and notes it on the timeline. Nothing for you to click. The site's page shows the same steps with a "Check now" button.

Their email is not touched: only the `www` record changes.

Changing the domain later is the same step 1: type the new one.

## Deploying without the terminal

The site's page has **Deploy preview**, and **Deploy again** for the live address. Both deploy what is pushed to the sites repository, so `bun run site all <name>`, commit and push still come first. `bun run ship <name>` does the same from the terminal.

Studio starts these deploys with the GitHub sign-in of the machine that deployed Studio (`gh auth login`). If GitHub ever refuses it, deploy Studio again.

## What is not proven yet

- Section 4 has never run against a real domain. The `stovold` domain test is the first run.
- Removing a domain is not built: clearing the field does not take the old address down.
- The form's check that a person sent the message (a short "Sending your message" page from Studio, then the thank-you page) has only been tried from an automated browser, which Cloudflare refuses, as it should. Send one message from your own phone to confirm.
- A client whose domain company cannot forward the bare domain needs the other route (their domain moved to our Cloudflare account). That route is described in the spec and not built.
