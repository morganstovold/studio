import { describe, expect, test } from "bun:test";

import { agreementLines, fillAgreement, introTyped, pricesTyped, STARTER, valuesFor } from "./agreement.ts";
import { contactsIn, datedness, doubtOf, judge, pagesWorthReading, readingText, sizeOf } from "./audit.ts";
import { titleCase } from "./format.ts";
import { dashUrl, inward, outward, sharedDomain, siteOf } from "./hosts.ts";
import { intakeNote, pictureType, readIntake, webAddress } from "./intake.ts";
import { csvLine, irsReader } from "./irs.ts";
import { fromStudioBrowser } from "./opens.ts";
import { asksToStop, footer, mailTemplates, nextStep, plainDraft, slugOf } from "./outreach.ts";
import { photoCandidates, picturesOf, widthOf } from "./photos.ts";
import { BUSINESS, categoryFor, type Place, plainName, sift } from "./places.ts";
import { dueToday, eachMonth, isIntro, savedEachMonth, slugFrom, slugProblem, standard, termsOf } from "./plans.ts";
import { canDecline, ROAD, stageOf, stepsDone } from "./portal.ts";
import { assess, isQuiet, type Scorable, score } from "./score.ts";
import { hostingNow, registeredIn, registryUrl, signalsOf } from "./signals.ts";
import { areaCredit, townNamed, townsFrom, townsNear } from "./towns.ts";
import { tradeOf } from "./trades.ts";

const now = new Date("2026-12-17T12:00:00");
const page = (html: string, over = {}) => ({ url: "https://example.org/", status: 200, ms: 300, html, ...over });
const good = `<html><head><title>Benicia Youth Sailing</title><meta name="viewport" content="width=device-width"><meta name="description" content="Free sailing lessons for young people in Benicia."></head><body><a href="/donate">Donate</a><a href="/volunteer">Volunteer</a><a href="/contact">Contact</a><p>We teach young people to sail every summer.</p><footer>© 2019-2026 BYS</footer></body></html>`;

const signsOn = (html: string) => signalsOf(page(html), now);

describe("other signs on a front page", () => {
  test("recent dates count, history and plans far ahead do not", () => {
    expect(signsOn("<p>Open house on October 4, 2026</p>").life).toBe("Mentions October 2026");
    expect(signsOn("<p>Founded May 1, 1974. Newsletter 3/12/2014.</p>")).toEqual({ lastYear: 2014 });
    expect(signsOn("<p>Our 2040 plan. Call 707-746-2026 or pay $2,026.</p>")).toEqual({});
    expect(signsOn("<p>We are hiring</p>").life).toBe("Says they are hiring");
  });
  test("ad code is noticed", () =>
    expect(signsOn(`<script>gtag('config','AW-123456789');fbq('init','1')</script>`).spends).toEqual([
      "Google Ads",
      "Facebook ads",
    ]));
  test("the web company is named, but not the tool it was built with", () => {
    expect(signsOn(`<footer>Website by <a href="https://x.com">Sity Designs</a></footer>`).madeBy).toBe("Sity Designs");
    expect(signsOn(`<footer>Icons Designed By <a href="https://x.com">Ann Lee</a></footer>`).madeBy).toBeUndefined();
    expect(signsOn(`<footer>Site designed by <a href="https://wix.com">Wix.com</a></footer>`).madeBy).toBeUndefined();
  });
  test("the registry is asked about the main address only", () => {
    expect(registryUrl("shop.ralphs-pugh.com")).toBe("https://rdap.verisign.com/com/v1/domain/ralphs-pugh.com");
    expect(registryUrl("ci.benicia.ca.us")).toBeUndefined();
    expect(registryUrl(null)).toBeUndefined();
    expect(registeredIn({ events: [{ eventAction: "registration", eventDate: "1996-12-26T05:00:00Z" }] })).toBe(1996);
    expect(registeredIn({ errorCode: 404 })).toBeUndefined();
  });
  test("an email address written out without a link is found", () => {
    expect(contactsIn("<p>Write to info@oldshop.com</p>").email).toBe("info@oldshop.com");
    expect(contactsIn("<p>you@example.com</p>").email).toBeUndefined();
  });
});

describe("website check", () => {
  test("a good site has no gap", () => expect(judge(page(good), "charity", now).gap).toBe(0));
  test("problems add up and are named", () => {
    const result = judge(
      page(
        good
          .replace(/<meta name="viewport"[^>]*>/, "")
          .replace("Donate", "Shop")
          .replace("/donate", "/shop")
          .replace("2026", "2017"),
        { url: "http://example.org/" },
      ),
      "charity",
      now,
    );
    expect(result.checks.filter((c) => !c.ok).map((c) => c.key)).toEqual(["secure", "mobile", "donate", "fresh"]);
    expect(result.gap).toBe(20);
  });
  test("a dead site scores close to no site", () =>
    expect(judge(page("", { status: 0 }), "charity", now).gap).toBe(33));
  test("businesses are not asked for a donate link", () =>
    expect(judge(page(good), "business", now).checks.some((c) => c.key === "donate")).toBe(false));
  test("finds published contacts", () =>
    expect(contactsIn('<a href="mailto:Info@x.org?subject=a">a</a><a href="tel:+17075551234">b</a>')).toEqual({
      email: "info@x.org",
      phone: "17075551234",
    }));
});

const OLD = `<html><head><title>Estenson Electric</title><meta name="generator" content="Microsoft FrontPage 5.0"></head><body><center><font size="2">Serving Solano County since 1974.</font></center><a href="careers.htm">Careers</a><a href="team.htm">Our team</a> Call 707-555-1234. Copyright 2009. We wire homes, shops and factories across the county and have done so for a long time. Commercial and residential work, large and small, with a crew of licensed electricians.</body></html>`;

describe("age and size of a website", () => {
  test("an old site shows its age", () => {
    const { points, signs } = datedness(OLD, now);
    expect(points).toBe(10);
    expect(signs.join(" ")).toContain("FrontPage");
    expect(signs.join(" ")).toContain("2009");
  });
  test("a recent site does not", () => expect(datedness(good, now)).toEqual({ points: 0, signs: [] }));
  test("a page that belongs to someone else is doubted, and a shorter trading name is not", () => {
    const at = (url: string, html: string) => ({ url, status: 200, ms: 100, html });
    const title = at(
      "https://ortconline.com/",
      "<title>Old Republic Title</title><p>Escrow and title, Concord, CA 94520</p>",
    );
    expect(doubtOf(title, { name: "Tancinco Law", city: "Vallejo", state: "CA" })).toContain(
      "never mentions Tancinco Law",
    );
    // The name in the address, a caption or a possessive is enough.
    expect(
      doubtOf(at("https://www.tancincolaw.com/", "<p>Immigration lawyers</p>"), { name: "Tancinco Law" }),
    ).toBeUndefined();
    const floors = at("https://x.com/", '<img alt="Fleurys showroom"><p>Flooring in Concord</p>');
    expect(doubtOf(floors, { name: "Fleury's Floor Covering", city: "Concord", state: "CA" })).toBeUndefined();
    // A name made only of everyday words cannot be checked this way.
    expect(doubtOf(title, { name: "Bay Area Law Group", city: "Vallejo", state: "CA" })).toBeUndefined();
    // The same name in another state.
    const far = at("https://wall2wall.example/", "<p>Wall 2 Wall Painting, 12 Main St, Madison, WI 53703</p>");
    const painter = { name: "Wall 2 Wall Painting", city: "Vacaville", state: "CA" };
    expect(doubtOf(far, painter)).toContain("address in WI");
    expect(doubtOf(at(far.url, `${far.html}<p>Also serving Vacaville</p>`), painter)).toBeUndefined();
    expect(judge(far, "business", now, painter).doubt).toContain("address in WI");
    expect(judge(far, "business", now).doubt).toBeUndefined();
  });
  test("a looked-after site is not called dated for what it has left over", () => {
    const head = '<meta name="viewport" content="width=device-width">';
    const year = now.getFullYear();
    // A footer whose year is written by script reads as this year, not as the year the firm began.
    const written = `${head}<p>Copyright &copy; 2000 - <script type="text/x">document.write(new Date().getFullYear())</script> Smith LLP</p>`;
    expect(datedness(written, now)).toEqual({ points: 0, signs: [] });
    expect(datedness(`${head}<p>Copyright &copy; 2000 Smith LLP</p>`, now).signs).toEqual([
      "The footer still says 2000",
    ]);
    // An analytics tag nobody removed, a form built from tables, a site builder's font tags.
    const tables = '<table width="100%"><tr><td width="50%">Name</td></tr></table>'.repeat(4);
    const fonts = '<font class="small">Hours</font>'.repeat(5);
    const left = `<script>ga('create', 'UA-54566474-1');</script>${tables}${fonts}<p>© ${year} Floors Inc</p>`;
    expect(datedness(head + left, now).points).toBe(3);
    // The same markup with no phone layout is the real thing.
    expect(datedness(left, now).points).toBe(10);
  });
  test("staff, a team and a long history mean established", () => expect(sizeOf(OLD, {}, now).is).toBe("established"));
  test("nothing to go on means tiny, and chains are large", () => {
    expect(sizeOf("<p>Cuts by Ann</p>", { solo: true }, now).is).toBe("tiny");
    expect(sizeOf('<a href="/x">Store locator</a>', {}, now).is).toBe("large");
  });
  test("a domain for sale is not a website", () => {
    const sale = judge(
      page("<body>This domain is for sale. Contact the owner to buy it today.</body>"),
      "business",
      now,
    );
    expect(sale).toMatchObject({ loads: false, parked: true });
  });
});

describe("score", () => {
  const business: Scorable = {
    kind: "business",
    category: "Home and trades",
    revenue: null,
    ntee: null,
    filedThrough: null,
    websiteStatus: "found",
    email: "a@b.com",
    phone: "707",
    contactName: "Ann",
    introducedBy: null,
    confidence: 0.95,
    audit: { ...judge(page(OLD, { url: "http://example.org/" }), "business", now) },
  };
  const charity: Scorable = { ...business, kind: "charity", category: null, ntee: "O50", filedThrough: 202512 };
  // Listed as open by fewer sources, so a stale site can mean they have closed.
  const old = (signals: object): Scorable => ({
    ...business,
    confidence: 0.8,
    audit: { ...business.audit!, signals },
  });
  test("an established business with a very old site is the best lead", () => {
    const best = assess(business, now);
    expect(best.fit).toBe("good");
    expect(best.score).toBeGreaterThan(88);
    const none = assess({ ...business, websiteStatus: "none", audit: null }, now);
    const modern_audit = judge(page(good), "business", now);
    const modern = assess({ ...business, audit: modern_audit }, now);
    expect(best.score).toBeGreaterThan(none.score);
    // A recent site scores lower, but a builder with one is still worth writing to.
    expect(modern.score).toBeLessThan(best.score - 8);
    expect(assess({ ...business, category: "Shops", audit: modern_audit }, now).fit).not.toBe("good");
  });
  test("tiny, huge, parked and dead are set aside, unless someone introduced them", () => {
    const tiny = { ...business.audit!, size: { is: "tiny" as const, signs: [] } };
    expect(assess({ ...business, audit: tiny }, now).fit).toBe("small");
    expect(assess({ ...business, audit: tiny, introducedBy: "Joe" }, now).fit).toBe("good");
    expect(assess({ ...business, audit: judge(page("", { status: 0 }), "business", now) }, now).fit).toBe("gone");
    expect(assess({ ...charity, audit: null, revenue: 40_000 }, now).fit).toBe("small");
    expect(assess({ ...charity, audit: null, revenue: 400_000 }, now).fit).toBe("unsure");
    expect(assess({ ...charity, audit: null, revenue: 40_000_000 }, now).fit).toBe("large");
  });
  test("ad code and a long history add to the score, and their absence costs nothing", () => {
    const plain: Scorable = {
      ...business,
      audit: { ...business.audit!, gap: 3, dated: { points: 4, signs: [] }, size: { is: "small", signs: [] } },
    };
    const extra: Scorable = { ...plain, audit: { ...plain.audit!, signals: { spends: ["Google Ads"], since: 1999 } } };
    // Six for the ads, three for the address, and four on the established part for the years.
    expect(score(extra, now).total).toBe(score(plain, now).total + 13);
    expect(score(plain, now).extras).toEqual([]);
    expect(score({ ...extra, audit: { ...business.audit!, signals: extra.audit!.signals! } }, now).total).toBeLessThan(
      101,
    );
  });
  test("a dated site with nothing from the last three years counts as quiet", () => {
    expect(isQuiet(old({ lastYear: 2012 }), now)).toBe(true);
    expect(isQuiet(old({ lastYear: 2023 }), now)).toBe(now.getFullYear() - 2023 >= 3);
    expect(isQuiet(old({ lastYear: now.getFullYear() - 2 }), now)).toBe(false);
    expect(isQuiet(old({ life: "Mentions 2026" }), now)).toBe(false);
    expect(isQuiet(old({}), now)).toBe(false);
    expect(assess(old({ lastYear: 2012 }), now).fit).toBe("quiet");
    // An established business that several sources list as open is not quiet: its stale site is the opening.
    expect(isQuiet({ ...old({ lastYear: 2012 }), confidence: 0.95 }, now)).toBe(false);
  });
  test("the line of work leads: builders, trades, law and real estate first", () => {
    const of = (name: string, category: string, leaf?: string) => tradeOf({ name, category, leaf }).key;
    expect(of("Paris Construction Service", "Home and trades")).toBe("construction");
    expect(of("Cyclone Air Systems", "Home and trades", "hvac_service")).toBe("trades");
    expect(of("Val Betti Plumbing", "Home and trades")).toBe("trades");
    expect(of("Law Offices Of Kathleen Siemont", "Legal and finance")).toBe("law");
    expect(of("Evergreen Lawn Care", "Home and trades")).not.toBe("law");
    expect(of("Kelly Baldwin", "Property and building", "real_estate_agent")).toBe("realestate");
    expect(of("Dakin & Dakin Commercial Real Estate Services", "Property and building")).toBe("realestate");
    expect(of("Sycamore Square Shopping Center", "Property and building")).toBe("rentals");
    expect(of("Builders Supply Outlet", "Home and trades")).toBe("group:home-and-trades");
    expect(of("Joe's Diner", "Food and drink")).toBe("group:food-and-drink");
    expect(tradeOf({ name: "Acme Roofing", category: "Home and trades" }).points).toBeGreaterThan(
      tradeOf({ name: "Acme Gifts", category: "Shops" }).points + 10,
    );
    // An ordinary shop has to be stronger than a builder to be shown.
    const fair = { ...business.audit!, gap: 6, dated: { points: 6, signs: [] } };
    const listed: Scorable = { ...business, placeId: "1", ein: null, audit: fair };
    expect(assess({ ...listed, name: "Acme Roofing" }, now).fit).toBe("good");
    expect(assess({ ...listed, name: "Acme Gifts", category: "Shops" }, now).fit).toBe("weak");
  });
  test("a larger local firm is welcome, and a well-off town, reviews and photos add a little", () => {
    const big: Scorable = { ...business, placeId: "1", ein: null };
    const large = { ...big, audit: { ...big.audit!, size: { is: "established" as const, signs: ["40 people"] } } };
    expect(assess(large, now).fit).toBe("good");
    const plain = score(big, now).total;
    expect(score({ ...big, areaIncome: 232_000 }, now).total).toBe(plain + 4);
    expect(score({ ...big, areaIncome: 90_000 }, now).total).toBe(plain);
    expect(score({ ...big, audit: { ...big.audit!, photos: { large: 9, seen: 14 } } }, now).total).toBe(plain + 3);
    expect(score({ ...big, audit: { ...big.audit!, signals: { reviews: 240 } } }, now).total).toBe(plain + 4);
  });
  test("chains, free addresses and quiet sites are set aside", () => {
    const found: Scorable = { ...business, placeId: "1", ein: null };
    const withAudit = (audit: Partial<NonNullable<Scorable["audit"]>>): Scorable => ({
      ...found,
      audit: { ...found.audit!, ...audit },
    });
    expect(assess(withAudit({ signals: { network: "Offers franchises" } }), now).fit).toBe("large");
    expect(assess(withAudit({ url: "https://joes-pools.homestead.com/" }), now).fit).toBe("small");
    expect(assess({ ...old({ lastYear: 2012 }), placeId: "1", ein: null }, now).fit).toBe("quiet");
    // Someone you added yourself is never hidden, whatever their trade.
    expect(assess({ ...business, placeId: null, ein: null, category: "Industry and supply" }, now).fit).toBe("good");
  });
  test("only strong, graded leads are shown", () => {
    const listed: Scorable = { ...business, placeId: "1", ein: null };
    const ungraded: Scorable = { ...listed, audit: null };
    expect(assess(listed, now).fit).toBe("good");
    expect(assess(ungraded, now).fit).toBe("unsure");
    expect(assess({ ...ungraded, solo: true }, now).fit).toBe("small");
    expect(assess({ ...ungraded, confidence: 0.6 }, now).fit).toBe("weak");
    expect(assess({ ...ungraded, email: null, phone: null }, now).fit).toBe("weak");
    expect(assess({ ...ungraded, websiteStatus: "none" }, now).fit).toBe("none");
    const slightly = { ...business.audit!, gap: 3, dated: { points: 4, signs: [] } };
    expect(assess({ ...listed, audit: { ...slightly, size: { is: "small", signs: [] } } }, now).fit).toBe("weak");
    expect(assess({ ...listed, audit: { ...slightly, size: { is: "established", signs: [] } } }, now).fit).toBe("good");
    expect(assess({ ...ungraded, placeId: null }, now).fit).toBe("good");
  });
  test("never above each part's limit", () => {
    for (const category of [...Object.keys(BUSINESS), null])
      for (const revenue of [null, 1, 9e4, 3e6, 9e9]) {
        const { parts } = score({ ...business, category, revenue }, now);
        expect(parts.reduce((sum, part) => sum + part.of, 0)).toBe(100);
        for (const part of parts) expect(part.points).toBeLessThanOrEqual(part.of);
      }
  });
});

describe("photos on a page", () => {
  test("counts each photo once, at the largest size the page admits to", () => {
    const html = `
      <img src="/logo.png" width="300">
      <img src="/wp-content/uploads/kitchen-300x200.jpg" srcset="/wp-content/uploads/kitchen-300x200.jpg 300w, /wp-content/uploads/kitchen-1024x683.jpg 1024w">
      <img src="https://static.wixstatic.com/media/abc.jpg/v1/fill/w_1200,h_800/abc.jpg">
      <img src="/thumb.jpg" width="120">
      <img data-src="/team.jpg">
      <div style="background-image: url('/hero.jpg?w=1920')"></div>
      <a href="/gallery/deck.jpg">Deck</a>`;
    const found = photoCandidates(html, "https://example.com/");
    expect(found.map((one) => one.width)).toEqual([1024, 1200, undefined, 1920, undefined]);
    expect(picturesOf(found)).toEqual({ large: 3, seen: 5 });
  });
  test("reads a picture's width from its first bytes", () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x06, 0x40]);
    expect(widthOf(png)).toBe(1600);
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x03, 0x20, 0x04, 0xb0, 3, 0, 0,
    ]);
    expect(widthOf(jpeg)).toBe(1200);
    expect(widthOf(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeUndefined();
  });
});

describe("towns", () => {
  const gazetteer = [
    "USPS\tGEOID\tANSICODE\tNAME\tLSAD\tFUNCSTAT\tALAND\tAWATER\tALAND_SQMI\tAWATER_SQMI\tINTPTLAT\tINTPTLONG   ",
    "CA\t0605290\t1\tBenicia city\t25\tA\t1\t1\t1\t1\t38.0731\t-122.1586   ",
    "CA\t0681666\t1\tVallejo city\t25\tA\t1\t1\t1\t1\t38.1133\t-122.2358   ",
    "CA\t0617988\t1\tDanville town\t43\tA\t1\t1\t1\t1\t37.8121\t-121.9698   ",
    "CA\t0600001\t1\tTinyville CDP\t57\tS\t1\t1\t1\t1\t38.0800\t-122.1600   ",
  ].join("\n");
  const survey = {
    data: {
      "16000US0605290": { B19013: { estimate: { B19013001: 121204 } }, B01003: { estimate: { B01003001: 26749 } } },
      "16000US0681666": { B19013: { estimate: { B19013001: 90171 } }, B01003: { estimate: { B01003001: 124268 } } },
      "16000US0617988": { B19013: { estimate: { B19013001: 232216 } }, B01003: { estimate: { B01003001: 43401 } } },
      "16000US0600001": { B19013: { estimate: { B19013001: -666666666 } }, B01003: { estimate: { B01003001: 300 } } },
    },
  };
  const towns = townsFrom(gazetteer, survey);
  test("joins where a town is with what its households earn", () => {
    expect(townNamed(towns, "benicia")).toMatchObject({ name: "Benicia", income: 121204, people: 26749 });
    expect(townNamed(towns, "Tinyville")?.income).toBeUndefined();
    expect(townsFrom(gazetteer, null).map((one) => one.name)).toContain("Danville");
  });
  test("finds the towns around one, nearest first, leaving out the very small", () => {
    expect(townsNear(towns, "Benicia", 10).map((one) => one.name)).toEqual(["Benicia", "Vallejo"]);
    expect(townsNear(towns, "Benicia", 30).map((one) => one.name)).toEqual(["Benicia", "Vallejo", "Danville"]);
    expect(townsNear(towns, "Nowhere", 30)).toEqual([]);
    expect(areaCredit(232216)?.points).toBe(4);
    expect(areaCredit(90171)).toBeUndefined();
  });
});

describe("IRS list", () => {
  const header = "EIN,NAME,ICO,STREET,CITY,STATE,ZIP,SUBSECTION,FOUNDATION,TAX_PERIOD,ASSET_AMT,REVENUE_AMT,NTEE_CD";
  const read = irsReader(header, new Set(["BENICIA"]));
  test("keeps public charities in the wanted cities", () => {
    expect(read("123456789,GOOD WORKS,,1 MAIN ST,BENICIA,CA,94510-1234,03,15,202506,100,250000,P20")).toEqual({
      ein: "123456789",
      name: "GOOD WORKS",
      address: "1 MAIN ST, BENICIA, CA 94510",
      city: "BENICIA",
      state: "CA",
      ntee: "P20",
      revenue: 250000,
      assets: 100,
      filedThrough: 202506,
    });
    expect(read("1,X,,A,OAKLAND,CA,94601,03,15,,,,")).toBeUndefined();
    expect(read("1,PRIVATE,,A,BENICIA,CA,94510,03,04,,,,")).toBeUndefined();
    expect(read("1,CLUB,,A,BENICIA,CA,94510,07,00,,,,")).toBeUndefined();
  });
  test("reads quoted commas", () => expect(csvLine('1,"A, ""B""",2')).toEqual(["1", 'A, "B"', "2"]));
  test("a changed file fails loudly", () => expect(() => irsReader("A,B", new Set())).toThrow("EIN"));
});

describe("outreach", () => {
  test("the next step comes from where the company's outreach stands", () => {
    const company = { outreach: "queued", touches: 0, nextTouchAt: null, email: "a@b.example" };
    const at = 1_000;
    // Not being won by outreach: made by hand, an enquiry, a client.
    expect(nextStep({ ...company, outreach: null }, at)).toBeNull();
    expect(nextStep({ ...company, outreach: "replied" }, at)).toBeNull();
    expect(nextStep(company, at)).toMatchObject({ kind: "todo", label: "Send the first email" });
    expect(nextStep({ ...company, email: null }, at)?.label).toBe("Find an email, or call");
    const contacted = { ...company, outreach: "contacted", touches: 1 };
    expect(nextStep({ ...contacted, nextTouchAt: 2_000 }, at)).toMatchObject({
      kind: "waiting",
      label: "Waiting for a reply",
      at: 2_000,
    });
    expect(nextStep({ ...contacted, nextTouchAt: 500 }, at)).toMatchObject({
      kind: "todo",
      label: "Follow up",
      rank: 0,
    });
    expect(nextStep({ ...contacted, touches: 3, nextTouchAt: 500 }, at)?.kind).toBe("waiting");
    expect(nextStep({ ...company, outreach: "not_now" }, at)).toMatchObject({ kind: "aside", label: "Set aside" });
  });
  test("hears a no, but not in our own quoted text", () => {
    expect(asksToStop("No thanks, we have someone.")).toBe(true);
    expect(asksToStop("Please don’t email us again")).toBe(true);
    expect(
      asksToStop("Sounds great!\n\nOn Mon, Dec 14, 2026 Morgan wrote:\n> Reply “no thanks” and I won't write"),
    ).toBe(false);
  });
  test("signs with a phone and website only when they are set", () => {
    expect(footer("PO Box 1")).toMatch(/^\nPO Box 1\n\nNot interested/);
    expect(footer("PO Box 1", ["(707) 555-0123", " ", "x.com"])).toContain("\n(707) 555-0123\nx.com\nPO Box 1\n");
  });
  test("links to a preview only if there is one", () => {
    const d = {
      name: "X",
      contactName: null,
      introducedBy: null,
      websiteStatus: "none",
      audit: null,
      senderName: "Morgan",
      touch: 0,
    };
    const without = plainDraft({ ...d, conceptUrl: null });
    expect(without.body).not.toContain("made a preview");
    expect(without.body).toContain("There's no charge, and nothing to decide");
    expect(without.body).toContain("I would like to design a free preview of what one could look like.");
    expect(without.body).toContain("Would you like me to make one?");
    const mail = plainDraft({ ...d, conceptUrl: "https://c", about: "I live in Benicia." }).body;
    expect(mail).toContain(
      "My name is Morgan, and I build websites for local businesses and nonprofits. I live in Benicia.",
    );
    expect(mail).toContain("If you like it, reply and we can talk about making it your real site.");
    // With no website of their own there are no words or photos to have used.
    expect(mail).not.toContain("already on your site");
    const own = plainDraft({ ...d, websiteStatus: "live", conceptUrl: "https://c", about: "Websites pay for school." });
    expect(own.body).toContain("My name is Morgan. Websites pay for school.");
    expect(own.body).toContain("using the words and photos already on your site");
    expect(own.subject).toBe("A preview I made for X");
    expect(mail.startsWith("Hi,")).toBe(true);
    expect(mail).toContain("I went ahead and made a preview");
    expect(mail).toContain("only a preview, so anything in it can change");
    expect(mail).not.toMatch(/noticed|Not secure|look after/);
    expect(plainDraft({ ...d, conceptUrl: "https://c" }).body).toContain("https://c");
  });
});

describe("names and addresses", () => {
  test("title case", () => expect(titleCase("FRIENDS OF THE BENICIA PTA")).toBe("Friends of the Benicia PTA"));
  test("your own sites are reserved", () => {
    for (const name of ["studio", "ringdown", "jobs", "mail", "www"]) expect(slugProblem(name)).toContain("reserved");
    expect(slugProblem("a.b")).toBeDefined();
    expect(slugProblem(slugFrom("Joe's Plumbing, Inc."))).toBeUndefined();
  });
});

describe("addresses and emails to start from", () => {
  test("a company's name reads cleanly in an address", () => {
    expect(slugOf("Benjamin's Boxing & Fit")).toBe("benjamins-boxing-and-fit");
    expect(slugOf("Bradford A. Heath D.D.S.")).toBe("bradford-a-heath-dds");
    expect(slugOf("  Café Olé!  ")).toBe("cafe-ole");
    expect(slugOf("???")).toBe("company");
  });
  test("a template is only offered when it has something to link to", () => {
    const d = { company: "X", senderName: "Morgan Stovold", contactName: "Myk Lee" };
    expect(mailTemplates({ ...d, portalUrl: null, previewUrl: null, agreementWaiting: true })).toEqual([]);
    const all = mailTemplates({
      ...d,
      portalUrl: "https://s/p/t",
      previewUrl: "https://x.example",
      agreementWaiting: true,
    });
    expect(all.map((one) => one.key)).toEqual(["preview", "portal", "agreement"]);
    expect(all[2]!.body).toBe(
      "Hi Myk,\n\nThe agreement for X is ready on your page:\n\nhttps://s/p/t\n\nYou can read it there and download a copy, so take your time and go over it with anyone you like. When you are ready, you sign by typing your name on the page. If you would rather sign on paper, send me the signed copy and I will record it.\n\nNothing is owed until it is signed.\n\nMorgan",
    );
  });
});

describe("pages worth reading", () => {
  test("one of each kind comes first, and other sites and files are left out", () => {
    const html = `<a href="/about">About</a><a href="/services/a">A</a><a href="/services/b">B</a><a href="/contact#x">Contact</a><a href="https://other.com/about">x</a><a href="/menu.pdf">m</a>`;
    expect(pagesWorthReading(html, "https://www.a.com/", 4).map((u) => new URL(u).pathname)).toEqual([
      "/about",
      "/services/a",
      "/contact",
      "/services/b",
    ]);
  });
  test("index.html is not read as a second front page", () => {
    const html = `<a href="/index.html">Home</a><a href="/about.html">About</a>`;
    expect(pagesWorthReading(html, "https://a.com/")).toEqual(["https://a.com/about.html"]);
  });
});

const PARTY = {
  studio: "S",
  studioAddress: "A",
  studioEmail: "e@x",
  client: "Good Works",
  clientAddress: "",
  clientContact: "",
  version: "v1",
};

test("the agreement fills in both sides and the price", () => {
  const { text, missing, unknown } = fillAgreement(STARTER.body, valuesFor(PARTY, "managed"));
  for (const part of ["Good Works", "$149 a month", "$250", "12 pages"]) expect(text).toContain(part);
  expect([missing, unknown]).toEqual([[], []]);
  expect(text).not.toContain("{{");
  expect(pricesTyped(STARTER.body)).toBe(false);
});

test("the sections on guarantees and liability stand out, and nothing else does", () => {
  const strong = agreementLines(STARTER.body).filter((l) => l.strong && l.text);
  expect(strong.map((l) => l.text.slice(0, 16))).toEqual([
    "12. No guarantee",
    "The website and ",
    "13. Limits on li",
    "Neither side is ",
  ]);
});

test("a price agreed with one client fills the agreement and adds up", () => {
  const terms = { ...standard("starter"), price: 2500, setup: 0, freeMonths: 2 };
  expect(termsOf(terms)).toBe("Starter, $25 a month, with the first 2 months free, no setup fee");
  expect([dueToday(terms), eachMonth(terms), savedEachMonth(terms)]).toEqual([0, 2500, 1400]);
  const { text } = fillAgreement(STARTER.body, valuesFor(PARTY, terms));
  expect(text).toContain("Setup is $0, paid once.");
  expect(text).toContain("The plan is $25 a month, with the first 2 months free,");
  expect(text).toContain("it is not refunded once that work has begun");
  expect(text).toContain("The first term is three months. After that the agreement continues month to month.");
});

test("an introductory offer adds its own paragraph, and no other agreement carries a trace of it", () => {
  const offer = { ...standard("managed"), setup: 0, freeMonths: 3, intro: true };
  expect(isIntro(offer)).toBe(true);
  expect(isIntro({ ...offer, freeMonths: 0 })).toBe(false);
  expect(termsOf(offer)).toBe(
    "Managed, $149 a month, with the first 3 months free, no setup fee, introductory offer with no card",
  );
  expect(dueToday(offer)).toBe(0);
  const { text, missing, unknown } = fillAgreement(STARTER.body, valuesFor(PARTY, offer));
  expect([missing, unknown]).toEqual([[], []]);
  expect(text).toContain("Setup is $0, the usual $250 being waived, paid once.");
  expect(text).toContain(
    "If any apply, the Client pays them.\nIntroductory offer. The first 3 months of the plan are free, and the usual setup fee of $250 is waived. The Client gives no payment details for this time",
  );
  expect(text).toContain("may end this agreement at any time, without notice and without owing anything");
  expect(text).toContain("only if the Client chooses to continue by adding a payment method");
  expect(text).toContain("applies from then.\nThe first term is three months.");

  const plain = fillAgreement(STARTER.body, valuesFor(PARTY, standard("managed")));
  expect(plain.missing).toEqual([]);
  expect(plain.text).not.toContain("Introductory");
  // The empty field takes its line with it.
  expect(plain.text).toContain("If any apply, the Client pays them.\nThe first term is three months.");
  expect(introTyped(STARTER.body)).toBe(false);
  expect(introTyped("Setup is {{setup price}}. The plan is {{plan price}}.")).toBe(true);
});

test("a year paid at once costs ten months", () => {
  const year = standard("essential", true);
  expect(termsOf(year)).toBe("Essential, $790 a year, $250 setup");
  expect([dueToday(year), eachMonth(year), savedEachMonth(year)]).toEqual([104000, 6583, 1317]);
  const { text } = fillAgreement(STARTER.body, valuesFor(PARTY, year));
  expect(text).toContain("The first term is one year. After that the agreement continues year to year.");
});

test("fields with no value or an unknown name are reported, and values are never read as fields", () => {
  const values = valuesFor({ ...PARTY, client: "{{studio}}" }, "managed");
  const { text, missing, unknown } = fillAgreement("{{ Client }} at {{client_address}} {{nonsense}}", values);
  expect(text).toBe("{{studio}} at [Client address] {{nonsense}}");
  expect(missing).toEqual(["client address"]);
  expect(unknown).toEqual(["nonsense"]);
  expect(pricesTyped("We charge $5")).toBe(true);
});

const place = (over: Partial<Place>): Place => ({
  id: "1",
  names: { primary: "Joe's Plumbing" },
  taxonomy: { hierarchy: ["services_and_business", "home_service", "plumbing"] },
  confidence: 0.9,
  operating_status: "open",
  websites: ["http://www.joes.com/contact?x=1"],
  phones: ["+17075551234"],
  addresses: [{ freeform: "1 Main St", locality: "Benicia", postcode: "94510-1", region: "US-CA" }],
  ...over,
});
const sifted = (over: Partial<Place>) => sift([place(over)], "benicia", "ca", false);
const placeAt = (n: number) => place({ id: `${n}`, addresses: [{ freeform: `${n} Main St`, locality: "Benicia" }] });

describe("businesses", () => {
  test("an independent business becomes a lead", () =>
    expect(sifted({}).keep[0]).toMatchObject({
      name: "Joe's Plumbing",
      category: "Home and trades",
      host: "joes.com",
      website: "http://www.joes.com",
      phone: "(707) 555-1234",
      address: "1 Main St, benicia, CA 94510",
    }));
  test("chains, public places, closed ones and other towns stay out", () => {
    expect(sifted({ brand: { names: { primary: "Roto" } } }).skipped.chains).toBe(1);
    expect(sifted({ names: { primary: "State Farm: Ann" } }).skipped.chains).toBe(1);
    expect(sifted({ operating_status: "permanently_closed" }).keep).toEqual([]);
    expect(sifted({ websites: ["https://benicia.ca.us"] }).skipped.notClients).toBe(1);
    expect(sifted({ addresses: [{ locality: "Napa" }] }).keep).toEqual([]);
    expect(categoryFor(["services_and_business", "financial_service", "atm"])).toBeUndefined();
  });
  test("a page on Facebook is not a website of their own", () => {
    const facebook = place({ websites: ["https://facebook.com/joes"] });
    expect(sift([facebook], "Benicia", "CA", false).skipped.noWebsite).toBe(1);
    expect(sifted({ websites: ["https://tinyurl.com/joes"] }).skipped.noWebsite).toBe(1);
    expect(sift([facebook], "Benicia", "CA", true).keep[0]).toMatchObject({ website: null, host: null });
  });
  test("one website is one lead, and many addresses on it is a chain", () => {
    expect(sift([placeAt(1), placeAt(2)], "Benicia", "CA", false).keep).toMatchObject([{ places: 2 }]);
    expect(sift([1, 2, 3, 4].map(placeAt), "Benicia", "CA", false).keep).toEqual([]);
  });
  test("the same name matches across lists", () =>
    expect(plainName("The Benicia Ballet, Inc.")).toBe(plainName("BENICIA BALLET")));
});

const runsOn = (html: string) => signalsOf({ url: "https://a.com/", status: 200, ms: 1, html }).platform;

describe("what a website runs on", () => {
  test("the service is read from the code", () => {
    expect(runsOn(`<img src="https://static.wixstatic.com/media/a.jpg">`)).toBe("Wix");
    expect(runsOn(`<link href="/wp-content/themes/x/style.css">`)).toBe("WordPress");
    expect(runsOn(`<img src="/~media/elements/shared/javascript_disabled.gif">`)).toBe("Homestead");
    expect(runsOn(`<p>Hand written</p>`)).toBeUndefined();
  });
  test("the price is only given where one is known", () => {
    expect(hostingNow("Wix")).toBe("Wix, from about $17 a month ($204 a year)");
    expect(hostingNow("WordPress")).toBe("WordPress. What they pay depends on who hosts it.");
    expect(hostingNow(undefined)).toBeUndefined();
  });
});

test("a table is read a row to a line, with empty cells kept in place", () => {
  const html = `<p>Schedule</p><table><tr><td><table>
    <tr><th>Class</th><th>Mon</th><th>Tue</th><th>Wed</th></tr>
    <tr><td>Youth</td><td>4:00 PM</td><td>&#8203;</td><td>4:00&nbsp;PM</td></tr>
    <tr><td>Fitness</td><td></td><td><b>6:00 PM</b></td><td></td></tr>
  </table></td></tr></table><p>Call us</p>`;
  expect(readingText(html)).toBe(
    "Schedule\nClass | Mon | Tue | Wed\nYouth | 4:00 PM | - | 4:00 PM\nFitness | - | 6:00 PM | -\nCall us",
  );
  expect(readingText("<p>No table <b>here</b></p>")).toBe("No table here");
});

describe("the client's page", () => {
  const none = { preview: false, approved: false, sent: false, signed: false, paying: false, sites: [] };
  test("follows a client from a first look at their site to a live one", () => {
    expect(stageOf(none)).toBe("waiting");
    expect(stageOf({ ...none, preview: true })).toBe("design");
    expect(stageOf({ ...none, preview: true, approved: true })).toBe("price");
    expect(stageOf({ ...none, preview: true, approved: true, sent: true })).toBe("agreement");
    expect(stageOf({ ...none, preview: true, sent: true })).toBe("agreement");
    expect(stageOf({ ...none, preview: true, signed: true })).toBe("payment");
    expect(stageOf({ ...none, signed: true, paying: true })).toBe("building");
    expect(stageOf({ ...none, signed: true, paying: true, sites: [{ status: "building" }] })).toBe("building");
    expect(stageOf({ ...none, signed: true, paying: true, sites: [{ status: "live" }] })).toBe("live");
  });
  test("a paying client stays a client when a new agreement is sent", () => {
    expect(stageOf({ ...none, sent: true, signed: true, paying: true })).toBe("building");
  });
  test("a preview put up before they say yes leaves them looking at the design, not being built for", () => {
    expect(stageOf({ ...none, preview: true, sites: [{ status: "review" }] })).toBe("design");
    expect(stageOf({ ...none, preview: true, approved: true, sites: [{ status: "review" }] })).toBe("price");
    expect(stageOf({ ...none, sites: [{ status: "planning" }] })).toBe("waiting");
  });
  test("a no closes the page until it is reopened, but never after signing", () => {
    expect(stageOf({ ...none, preview: true, approved: true, declined: true })).toBe("declined");
    expect(stageOf({ ...none, preview: true, signed: true, declined: true })).toBe("payment");
    expect(stageOf({ ...none, signed: true, paying: true, declined: true })).toBe("building");
    expect([canDecline("design"), canDecline("agreement"), canDecline("payment"), canDecline("live")]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(stepsDone("declined")).toBe(0);
  });
  test("counts the steps behind them", () => {
    expect(stepsDone("waiting")).toBe(0);
    expect(stepsDone("design")).toBe(0);
    expect(stepsDone("price")).toBe(1);
    expect(stepsDone("payment")).toBe(3);
    expect(stepsDone("live")).toBe(ROAD.length);
  });
});

describe("the enquiry form", () => {
  const typed: Record<string, string> = {
    business: "  Harbor Street Bakery ",
    contact: "Ana",
    email: "Ana@Example.com",
    website: "harborstreetbakery.com/",
    wants: "Show the menu.",
  };
  const read = (over: Record<string, unknown> = {}) => readIntake((name) => ({ ...typed, ...over })[name]);

  test("a filled form is tidied and accepted", () => {
    const result = read();
    if (!("intake" in result)) throw new Error("refused");
    expect(result.intake).toMatchObject({
      business: "Harbor Street Bakery",
      kind: "business",
      email: "ana@example.com",
      website: "https://harborstreetbakery.com",
    });
    expect(intakeNote(result.intake, 2)).toContain("They sent 2 photos.");
    expect(intakeNote(result.intake, 0)).not.toContain("photo");
  });

  test("each missing or wrong part is named", () => {
    expect(read({ business: " " })).toEqual({ problem: "Tell us the name of your business." });
    expect(read({ email: "ana at example" })).toEqual({ problem: "That email address does not look right." });
    expect(read({ website: "javascript:alert(1)" })).toEqual({ problem: "That website address does not look right." });
    expect(read({ wants: "" })).toEqual({ problem: "Tell us a little about the site you want." });
    // A file where words belong counts as empty.
    expect(read({ contact: new Blob(["x"]) })).toEqual({ problem: "Tell us your name." });
  });

  test("no website is fine, and only web addresses pass", () => {
    expect("intake" in read({ website: "" })).toBe(true);
    expect(webAddress("http://example.org/shop")).toBe("http://example.org/shop");
    expect(webAddress("ftp://example.org")).toBe("");
    expect(webAddress("localhost")).toBe("");
  });

  test("a picture is known by its bytes, not its name", () => {
    expect(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(pictureType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(pictureType(new TextEncoder().encode("RIFFxxxxWEBPVP8 "))).toBe("image/webp");
    expect(pictureType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(pictureType(new Uint8Array())).toBeNull();
  });
});

describe("one app on two addresses", () => {
  test("each address is told apart, and anything else serves both", () => {
    expect(siteOf("studio.morgannstovold.com", "morgannstovold.com")).toBe("studio");
    expect(siteOf("studio.localhost:1440", "site.localhost:1440")).toBe("studio");
    expect(siteOf("morgannstovold.com", "morgannstovold.com")).toBe("public");
    expect(siteOf("WWW.morgannstovold.com", "morgannstovold.com")).toBe("public");
    expect(siteOf("localhost:1440", "site.localhost:1440")).toBe("both");
    expect(siteOf("ringdown.morgannstovold.com", "morgannstovold.com")).toBe("both");
  });

  test("the studio address shows the dashboard without /app, and client pages stay where they are", () => {
    for (const [shown, known] of [
      ["/", "/app"],
      ["/companies", "/app/companies"],
      ["/companies/abc", "/app/companies/abc"],
      ["/people", "/app/people"],
    ] as const) {
      expect(inward(shown)).toBe(known);
      expect(outward(known)).toBe(shown);
    }
    for (const kept of [
      "/portal/token",
      "/preview/name",
      "/api/intake",
      "/_serverFn/x",
      "/assets/a.js",
      "/favicon.svg",
    ]) {
      expect(inward(kept)).toBe(kept);
      expect(outward(kept)).toBe(kept);
    }
    // An address that already has /app is not given a second one.
    expect(inward("/app/companies")).toBe("/app/companies");
    expect(outward("/application")).toBe("/application");
  });

  test("links in emails match the address they will open on", () => {
    expect(dashUrl("https://studio.morgannstovold.com", "/intake")).toBe("https://studio.morgannstovold.com/intake");
    expect(dashUrl("http://localhost:1440/", "/intake")).toBe("http://localhost:1440/app/intake");
  });

  test("an enquiry for something other than a website says so first", () => {
    const base = { business: "B", contact: "C", email: "c@example.com", wants: "A booking tool." };
    const read = (need: string) => readIntake((name) => ({ ...base, need })[name as keyof typeof base | "need"]);
    const app = read("An app or tool");
    const web = read("A website");
    if (!("intake" in app) || !("intake" in web)) throw new Error("refused");
    expect(app.intake.wants).toBe("Looking for: An app or tool\n\nA booking tool.");
    expect(web.intake.wants).toBe("A booking tool.");
  });
});

test("a browser that has been in Studio is marked on both addresses, and its looks are told apart", () => {
  expect(sharedDomain("https://studio.morgannstovold.com", "https://morgannstovold.com")).toBe("morgannstovold.com");
  expect(sharedDomain("http://localhost:1440", "http://site.localhost:1440")).toBeUndefined();
  expect(sharedDomain("https://studio.example.com", "https://other.org")).toBeUndefined();
  expect(fromStudioBrowser(new Headers({ cookie: "a=b; studio_browser=1; c=d" }))).toBe(true);
  expect(fromStudioBrowser(new Headers({ cookie: "not_studio_browser=1" }))).toBe(false);
  expect(fromStudioBrowser(new Headers())).toBe(false);
});
