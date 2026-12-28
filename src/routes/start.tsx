import { createFileRoute, Link } from "@tanstack/react-router";

import { IntakeForm } from "~/components/intake.tsx";
import { shareTags } from "~/lib/hosts.ts";
import { intakeCheck } from "~/server/fns.ts";

const BEAT = "M0 60 H560 q10 -12 20 0 H608 l7 9 l11 -62 l12 82 l8 -29 H700 q16 -18 32 0 H1200";
const ABOUT = "Tell Morgan Stovold about your business and the website you want. A few questions, about two minutes.";
const SHARED = shareTags("/start", "Start a project with Morgan Stovold", ABOUT);

/** The enquiry form on a page of its own: what happens next on the left, the questions on the right. */
export const Route = createFileRoute("/start")({
  ssr: true,
  loader: () => intakeCheck(),
  head: () => ({
    meta: [
      { title: "Start a project | Morgan Stovold" },
      { name: "description", content: ABOUT },
      ...SHARED.meta,
    ],
    links: SHARED.links,
  }),
  component: StartPage,
});

function StartPage() {
  const { siteKey } = Route.useLoaderData();
  return (
    <div className="home begin">
      <a className="skip" href="#form">
        Skip to the form
      </a>
      <aside className="halfdark">
        <div className="backdrop" aria-hidden="true" />
        <Link className="name" to="/" viewTransition>
          <span aria-hidden="true">←</span> Morgan Stovold
        </Link>
        <div className="pitch">
          <p className="label">Start a project</p>
          <h1 className="serif">
            Tell me what <em>you need.</em>
          </h1>
          <p className="lede">
            A few questions, about two minutes. I read every one myself and write back within two working days.
          </p>
          <ol className="next">
            <li>I look at your current site, if you have one.</li>
            <li>You get a reply by email, usually with a first design to look at.</li>
            <li>You decide whether to go further. Nothing is owed until you do.</li>
          </ol>
        </div>
        <div className="foot">
          <svg className="pulse" viewBox="0 0 1200 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={BEAT} />
            <path d={BEAT} pathLength={1} />
          </svg>
          <p>
            <img src="/work/morgan.webp" alt="" width={960} height={1200} />
            <span>
              <b>Morgan Stovold</b>
              Developer &amp; EMT · Benicia, California
            </span>
          </p>
        </div>
      </aside>
      <main id="form">
        <IntakeForm siteKey={siteKey} />
      </main>
    </div>
  );
}
