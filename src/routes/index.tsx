import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { Mark } from "~/components/mark.tsx";
import { intakeCheck } from "~/server/fns.ts";

const MAIL = "mailto:me@morgannstovold.com";
const WRITE = `${MAIL}?subject=A%20website%20for%20my%20business`;
const ABOUT =
  "Morgan Stovold designs, builds and looks after websites for local businesses and nonprofits in the Bay Area. You see the design before you pay anything.";

const BEAT = "M0 60 H760 q10 -12 20 0 H808 l7 9 l11 -62 l12 82 l8 -29 H900 q16 -18 32 0 H1200";

/** What rises into place as it is scrolled to. Nothing inside the form: its parts come and go. */
const RISES =
  ".block > .head, .shots > *, .rows > li, .plans > article, .work > li, .tools > li, .about figure, .about .words, .path > li, .promises > li, .said";

const SOCIAL = [
  ["GitHub", "https://github.com/morganstovold"],
  ["LinkedIn", "https://www.linkedin.com/in/morgan-stovold-428b0b354/"],
  ["Instagram", "https://www.instagram.com/morgan_stovold/"],
] as const;

/** Morgan's own products. */
const TOOLS: {
  title: string;
  kind: string;
  year: string;
  /** Left out while there is nothing public to visit. */
  url?: string;
  image: string;
  summary: string;
  stack: string;
  note?: string;
}[] = [
  {
    title: "Rigline",
    kind: "Ambulance operations",
    year: "2026",
    image: "/work/rigline.webp",
    summary:
      "Operations software for private ambulance companies. One system carries a call from dispatch through charting and review to the hand-off to billing.",
    stack: "TypeScript, Effect, TanStack Start, React, Postgres",
    note: "In development, not public yet",
  },
  {
    title: "Ringdown",
    kind: "EMS training",
    year: "2026",
    url: "https://ringdown.morgannstovold.com",
    image: "/work/ringdown.webp",
    summary:
      "A 911 call simulator for EMTs. You run the call from dispatch to hospital handoff with AI patients, family, and a partner, and the debrief cites the protocol.",
    stack: "TanStack Start, Cloudflare Workers, Durable Objects, Claude, Stripe",
  },
  {
    title: "EMT Job Watch",
    kind: "Job alerts",
    year: "2026",
    url: "https://jobs.morgannstovold.com",
    image: "/work/jobwatch.webp",
    summary:
      "A watcher for 30 job boards around the Bay Area and Sacramento. Anyone can subscribe to an email or push when a 911 EMT or firefighter recruit opening goes up.",
    stack: "TypeScript, Cloudflare Workers, D1, Queues",
  },
];

const PATH: { when: string; what: string; note?: string; ahead?: boolean }[] = [
  { when: "2019", what: "Writes first lines of code", note: "Games, scripts, and a lot of broken websites." },
  {
    when: "2025",
    what: "Freelancing for local businesses",
    note: "Websites for local businesses and a nonprofit.",
  },
  { when: "Mar 2026", what: "Certified EMT" },
  { when: "Jun 2026", what: "Working as an EMT", note: "On an ambulance across the Bay Area." },
  { when: "Jan 2027", what: "Paramedic school", note: "American River College. January to about December 2027." },
  { when: "Goal", what: "Paramedic firefighter", ahead: true },
];

/** The public front page: what a visitor sees before they are anyone's client. */
export const Route = createFileRoute("/")({
  ssr: true,
  loader: () => intakeCheck(),
  head: () => ({
    meta: [
      { title: "Morgan Stovold | Websites for local businesses, built and looked after" },
      { name: "description", content: ABOUT },
      { property: "og:title", content: "Morgan Stovold | Websites for local businesses" },
      { property: "og:description", content: ABOUT },
      { property: "og:type", content: "website" },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const page = useRef<HTMLDivElement>(null);
  // The page is whole without this. With it, what is below the fold rises in as it is reached.
  useEffect(() => {
    const root = page.current;
    if (!root || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in");
          seen.unobserve(entry.target);
        }
        // A jump down the page skips what is above it; that has been passed, so it does not wait.
        for (const el of root.querySelectorAll(".rise:not(.in)")) {
          if (el.getBoundingClientRect().bottom > 0) continue;
          el.classList.add("in");
          seen.unobserve(el);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const among = new Map<Element | null, number>();
    for (const el of root.querySelectorAll<HTMLElement>(RISES)) {
      if (el.getBoundingClientRect().top < innerHeight) continue;
      // Neighbours arrive one after another.
      const at = among.get(el.parentElement) ?? 0;
      among.set(el.parentElement, at + 1);
      el.style.setProperty("--i", String(Math.min(at, 5)));
      el.classList.add("rise");
      seen.observe(el);
    }
    return () => seen.disconnect();
  }, []);
  const { studio } = Route.useLoaderData();
  return (
    <div className="home" ref={page}>
      <a className="skip" href="#main">
        Skip to the page
      </a>
      <header className="top">
        <div className="wrap">
          <a className="name" href="#top" aria-label="Morgan Stovold, top of page">
            <Mark className="size-7" />
            Morgan Stovold
          </a>
          <nav aria-label="Page">
            <ul>
              <li className="wide">
                <a href="#work">Work</a>
              </li>
              <li className="wide">
                <a href="#how">How it works</a>
              </li>
              <li className="wide">
                <a href="#plans">Plans</a>
              </li>
              <li className="wide">
                <a href="#about">About</a>
              </li>
              <li>
                <Link className="button" to="/start" viewTransition>
                  Start a project
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </header>

      <main id="main">
        <div className="wrap" id="top">
          <section className="hero" aria-labelledby="hero-title">
            <div className="backdrop" aria-hidden="true" />
            <p className="label">Developer &amp; EMT · Benicia, California</p>
            <h1 className="serif" id="hero-title">
              A website your business can be proud of, looked after for you.
            </h1>
            <p className="lede">
              I’m Morgan Stovold. I design, build and run websites for local businesses and nonprofits. You see your new
              design before you pay anything.
            </p>
            <div className="actions">
              <Link className="button" to="/start" viewTransition>
                Start a project
              </Link>
              <a className="button quiet" href="#work">
                See the work
              </a>
            </div>
            {/* One heartbeat on a flat line: the other job, and the steady hands it asks for. */}
            <svg className="pulse" viewBox="0 0 1200 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={BEAT} />
              <path d={BEAT} pathLength={1} />
            </svg>
            <dl className="facts">
              <div>
                <dt>Design first</dt>
                <dd>A first design of your site, made from your current one, before any payment.</dd>
              </div>
              <div>
                <dt>One flat price</dt>
                <dd>Hosting, security and small changes are part of the plan.</dd>
              </div>
              <div>
                <dt>One person</dt>
                <dd>You deal with Morgan, from the first email to every change after launch.</dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="page-title">
            <div className="stage">
              <p className="label">Your private page</p>
              <h2 className="serif" id="page-title">
                Everything in one place, and nothing to install.
              </h2>
              <p className="say">
                Each client gets one private link. Your design, the agreement, payment and every change request live
                there, so you always know where things stand.
              </p>
              {/* A picture made of markup. Screen readers get the caption under it instead. */}
              <div className="sample" aria-hidden="true">
                <div aria-hidden="true">
                  <p className="eyebrow">Prepared for</p>
                  <p className="title">
                    Harbor Street Bakery <span className="tag">Private</span>
                  </p>
                  <div className="panel">
                    <b>Your design is ready to look at</b>
                    <span>Open it on your phone and your computer. Tell me what to change, or approve it.</span>
                    <span className="fake">View the design</span>
                  </div>
                  <div className="panel">
                    <b>Ask for a change</b>
                    <span>New hours, a new photo, a new staff member. Small changes are part of your plan.</span>
                  </div>
                </div>
                <div className="side" aria-hidden="true">
                  <p className="eyebrow">Where things stand</p>
                  <ol className="steps" style={{ marginTop: "0.75rem" }}>
                    <li className="now">Design</li>
                    <li>Plan and price</li>
                    <li>Agreement</li>
                    <li>Payment</li>
                    <li>Build</li>
                    <li>Launch</li>
                  </ol>
                </div>
              </div>
            </div>
            <p className="caption">
              An illustration of a client’s private page, with a made-up business name: the current step on the left and
              the list of steps on the right.
            </p>
          </section>
        </div>

        {/* The steps sit on a ground of their own, so the page changes underfoot between the pictures. */}
        <div className="tint">
          <div className="wrap">
            <section className="block how" id="how" aria-labelledby="how-title">
              <div className="head">
                <p className="label">How it works</p>
                <h2 className="serif" id="how-title">
                  You approve <em>every step</em> before the next one starts.
                </h2>
                <p className="lede">Four steps, and nothing moves forward until you say so.</p>
              </div>
              <ol className="rows">
                <li>
                  <span className="n" aria-hidden="true">
                    01
                  </span>
                  <h3>A design, before anything else</h3>
                  <p>
                    I make a first design of your new site from the one you have now: your services, your words, your
                    photos. Nothing is invented about your business. Looking costs nothing.
                  </p>
                </li>
                <li>
                  <span className="n" aria-hidden="true">
                    02
                  </span>
                  <h3>A plain agreement and one price</h3>
                  <p>
                    If you like it, you get a short agreement in plain language and a flat price. You sign and pay on
                    your private page.
                  </p>
                </li>
                <li>
                  <span className="n" aria-hidden="true">
                    03
                  </span>
                  <h3>I build it, you check it</h3>
                  <p>
                    I build the full site and you see it before anyone else does. It goes live only when you say so, and
                    I move your web address over for you.
                  </p>
                </li>
                <li>
                  <span className="n" aria-hidden="true">
                    04
                  </span>
                  <h3>I keep looking after it</h3>
                  <p>
                    Hosting, security updates and small changes are included. Send a request from your private page and
                    I aim to finish it within two business days.
                  </p>
                </li>
              </ol>
            </section>
          </div>
        </div>

        <div className="wrap">
          <section className="block" aria-labelledby="see-title">
            <div className="head">
              <p className="label">What you get</p>
              <h2 className="serif" id="see-title">
                A site that fits every screen, and a simple way to keep it current.
              </h2>
            </div>
            {/* Pictures made of markup, with made-up names. Each has its words beside it for screen readers. */}
            <div className="shots">
              <figure className="shot wide olive">
                <figcaption>
                  <b>Your design, on every screen</b>
                  <span>Look at it on your computer and your phone before you decide anything.</span>
                </figcaption>
                <div className="devices" aria-hidden="true">
                  <div className="browser">
                    <div className="chrome">
                      <i />
                      <i />
                      <i />
                      <span>harborstreetbakery.com</span>
                    </div>
                    <div className="site">
                      <div className="site-nav">
                        <b>Harbor Street Bakery</b>
                        <span>Menu</span>
                        <span>Hours</span>
                        <span>Visit</span>
                        <em>Order ahead</em>
                      </div>
                      <div className="site-hero">
                        <div>
                          <p className="site-kicker">Baked every morning since 1998</p>
                          <p className="site-title">Bread worth getting up early for.</p>
                          <p className="site-text">Sourdough, pastries and coffee, two blocks from the water.</p>
                          <em>See today’s menu</em>
                        </div>
                        <div className="site-photo" />
                      </div>
                      <div className="site-row">
                        <div>
                          <b>Open today</b>
                          <span>6:30 am to 2 pm</span>
                        </div>
                        <div>
                          <b>Find us</b>
                          <span>214 Harbor Street</span>
                        </div>
                        <div>
                          <b>Call</b>
                          <span>(555) 010-0142</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="phone">
                    <div className="site">
                      <div className="site-nav">
                        <b>Harbor Street Bakery</b>
                      </div>
                      <div className="site-photo" />
                      <p className="site-title">Bread worth getting up early for.</p>
                      <p className="site-text">Sourdough, pastries and coffee, two blocks from the water.</p>
                      <em>See today’s menu</em>
                    </div>
                  </div>
                </div>
              </figure>

              <figure className="shot slate">
                <figcaption>
                  <b>Changes without the back and forth</b>
                  <span>Send a request from your private page and watch it move to done.</span>
                </figcaption>
                <div className="card" aria-hidden="true">
                  <p className="card-title">Your requests</p>
                  <ul className="reqs">
                    <li>
                      <span>
                        <b>New holiday hours</b>
                        <small>Sent Monday · part of your plan</small>
                      </span>
                      <em className="done">Done</em>
                    </li>
                    <li>
                      <span>
                        <b>Swap the front photo for the new storefront</b>
                        <small>Sent Tuesday · part of your plan</small>
                      </span>
                      <em className="doing">In progress</em>
                    </li>
                    <li>
                      <span>
                        <b>Add a catering page</b>
                        <small>Sent today · I will send a quote first</small>
                      </span>
                      <em>New</em>
                    </li>
                  </ul>
                </div>
              </figure>

              <figure className="shot umber">
                <figcaption>
                  <b>Nothing signed blind</b>
                  <span>
                    Before any payment you get the agreement in plain language. The price, what you own and how to leave
                    are summed up at the top, and you sign it on your private page.
                  </span>
                </figcaption>
                <div className="card paper" aria-hidden="true">
                  <p className="card-title">Website service agreement</p>
                  <p className="paper-head">The short version</p>
                  <p className="paper-text">
                    We build and look after your website for a setup fee and a flat plan price. You own your name,
                    domain, words and photos. After the first term you can leave with 30 days’ notice.
                  </p>
                  <div className="lines">
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="sign">
                    <span>Type your name to sign</span>
                    <em>Sign the agreement</em>
                  </div>
                </div>
              </figure>
            </div>
            <p className="caption">Illustrations with a made-up business.</p>
          </section>

          <section className="block" id="plans" aria-labelledby="plans-title">
            <div className="head">
              <p className="label">Plans</p>
              <h2 className="serif" id="plans-title">
                A setup fee, then one flat price each month.
              </h2>
            </div>
            <div className="plans">
              <article>
                <h3>Starter</h3>
                <p className="price">
                  $39 <small>a month</small>
                </p>
                <p className="setup">$99 setup</p>
                <ul>
                  <li>One page with your services, photos, hours and contact details</li>
                  <li>Hosting and security updates</li>
                  <li>Small changes included</li>
                </ul>
              </article>
              <article>
                <h3>Essential</h3>
                <p className="price">
                  $79 <small>a month</small>
                </p>
                <p className="setup">$250 setup</p>
                <ul>
                  <li>Up to 5 pages</li>
                  <li>Hosting and security updates</li>
                  <li>Small changes included</li>
                </ul>
              </article>
              <article>
                <h3>Managed</h3>
                <p className="price">
                  $149 <small>a month</small>
                </p>
                <p className="setup">$250 setup</p>
                <ul>
                  <li>Up to 12 pages</li>
                  <li>A blog and a gallery you update yourself, any time</li>
                  <li>Hosting, security updates and small changes included</li>
                </ul>
              </article>
            </div>
            <dl className="every">
              <div>
                <dt>Photos and galleries</dt>
                <dd>
                  Any plan can include a photo gallery or a showcase of your work. Send me new photos and I add them.
                </dd>
              </div>
              <div>
                <dt>Professional photography</dt>
                <dd>
                  No good pictures of your work? I can bring in an experienced local photographer to shoot your
                  business, your people and your finished jobs. The photos are yours to use anywhere.
                </dd>
              </div>
              <div>
                <dt>It all stays yours</dt>
                <dd>Your name, web address, words and photos belong to you on every plan.</dd>
              </div>
              <div>
                <dt>Monthly or yearly</dt>
                <dd>
                  Paying monthly starts with a three-month term. Pay for a year and two months are free. After that
                  first term you can leave with 30 days’ notice.
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {/* The work sits on a dark band, so the screenshots are the brightest thing in it. */}
        <div className="band">
          <div className="wrap">
            <section className="block" id="work" aria-labelledby="work-title">
              <div className="head">
                <p className="label">Work</p>
                <h2 className="serif" id="work-title">
                  Tools for <em>the other job.</em>
                </h2>
                <p className="lede">
                  Software I built for ambulance crews, and use myself. Client websites will join them here as they
                  launch.
                </p>
              </div>
              <ul className="tools">
                {TOOLS.map((w) => (
                  <li key={w.title}>
                    {w.url ? (
                      <a
                        href={w.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label={`${w.title}, opens in a new tab`}
                      >
                        <img src={w.image} alt="" width={1600} height={1000} loading="lazy" decoding="async" />
                      </a>
                    ) : (
                      <img src={w.image} alt="" width={1600} height={1000} loading="lazy" decoding="async" />
                    )}
                    <div>
                      <p className="label">
                        {w.kind} · {w.year}
                      </p>
                      <h3 className="serif">{w.title}</h3>
                      <p>{w.summary}</p>
                      <p className="stack">{w.stack}</p>
                      {w.url && (
                        <a className="visit" href={w.url} target="_blank" rel="noreferrer noopener">
                          {new URL(w.url).host} <span aria-hidden="true">↗</span>
                        </a>
                      )}
                      {w.note && <p className="stack">{w.note}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        <div className="wrap">
          <section className="block about" id="about" aria-labelledby="who-title">
            <figure>
              <img
                src="/work/morgan.webp"
                alt="Morgan Stovold smiling with his arms crossed, wearing a cream sweater, in front of an oak tree"
                width={960}
                height={1200}
                loading="lazy"
                decoding="async"
              />
              <figcaption className="label">Morgan Stovold · Benicia, California</figcaption>
            </figure>
            <div>
              <div className="head">
                <p className="label">Who you work with</p>
                <h2 className="serif" id="who-title">
                  Two jobs, one habit.
                </h2>
              </div>
              <div className="words">
                <p>
                  I’m Morgan. I started programming in 2019 and have been building ever since: websites for local
                  businesses, and tools that solve my own problems.
                </p>
                <p>
                  In 2026 I earned my EMT certification and went to work as an EMT in the Bay Area. In January 2027 I
                  start paramedic school at American River College, and the goal after that is paramedic firefighter.
                  The websites I build are what pay for it, so every client matters to me.
                </p>
                <p>
                  I still build, and the two jobs ask for more of the same than you’d think: stay calm, communicate
                  clearly, and do it right the first time.
                </p>
                <p>
                  It is just me. There is no sales team and no ticket queue. The person who designs your site is the
                  person who answers your email.
                </p>
              </div>
              <h3 className="label path-title">The path so far</h3>
              <ol className="path">
                {PATH.map((step) => (
                  <li key={step.when} className={step.ahead ? "ahead" : undefined}>
                    <p className="label">{step.when}</p>
                    <p className="serif">{step.what}</p>
                    {step.note && <p className="small">{step.note}</p>}
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </div>

        <div className="wrap">
          <figure className="said">
            <blockquote>
              <p className="serif">
                I was born and raised in Benicia, and I work as an EMT in the Bay Area. I build websites for local
                businesses because a good one should not be out of reach for the shops and services I grew up around.
              </p>
            </blockquote>
            <figcaption className="label">Morgan Stovold</figcaption>
          </figure>
        </div>

        <section className="close" aria-labelledby="close-title">
          <div className="wrap">
            <h2 className="serif" id="close-title">
              See your new site <em>before</em> you decide anything.
            </h2>
            <p className="lede">
              A few questions, about two minutes. I read every one myself and write back within two working days.
            </p>
            <div className="actions">
              <Link className="button" to="/start" viewTransition>
                Start a project
              </Link>
              <a className="button quiet" href={WRITE}>
                Or write to me@morgannstovold.com
              </a>
            </div>
            <ul className="promises">
              <li>
                <b>Built to be fast</b>
                <span>Light pages that load quickly on a phone, where most of your customers are.</span>
              </li>
              <li>
                <b>Built for everyone</b>
                <span>Made toward the WCAG 2.2 AA accessibility guidelines and checked before launch.</span>
              </li>
              <li>
                <b>Reviewed by a person</b>
                <span>AI tools help with the work. I review everything before it is published.</span>
              </li>
              <li>
                <b>Yours to keep</b>
                <span>Your name, web address, words and photos stay yours, whatever happens.</span>
              </li>
            </ul>
            <footer>
              <span>Morgan Stovold · Benicia, California</span>
              <span>
                <a href={MAIL}>me@morgannstovold.com</a>
                {SOCIAL.map(([label, href]) => (
                  <span key={label}>
                    {" · "}
                    <a href={href} target="_blank" rel="noreferrer noopener me">
                      {label}
                    </a>
                  </span>
                ))}
                {" · "}
                <a href={studio}>Sign in</a>
              </span>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
}
