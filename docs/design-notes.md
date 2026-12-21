# Design notes: what to borrow from Harvey

Studied on 20 December 2026: harvey.ai home, three product pages (Spaces, Intake, Command Center), the product
screenshots on those pages, and their post on rebuilding their design system. These notes are about principles
to borrow. Their fonts, artwork, wording and layouts are theirs; nothing here should be copied as is.

## Why it looks expensive

It is restraint more than decoration. Six things carry almost all of it.

1. **One warm grey family and no brand colour.** Page ground is an ivory white (#fafaf9), text is a warm
   near-black (#0f0e0d), and every grey between has the same slight warmth. Their post says they locked the
   hue so greys never drift blue or brown. Buttons are ink on ivory, or ivory on ink. Colour appears only as
   status.
2. **A serif for the big lines, a sans for everything else.** Headlines and page titles are a book serif at
   normal weight (48px on the home page, tight line height, slightly tightened spacing). Body, labels, tables
   and buttons are a plain grotesque at 14 to 16px. Nothing is bold: headings are 400, labels 500.
3. **Small type, lots of air.** Section intros are 14px in a mid grey. Sections are separated by 100px or more
   of empty space and a single hairline. The home page hero is one headline, two lines of text and one button
   in an otherwise empty screen.
4. **Almost square corners.** Buttons and inputs use 4px. Cards in the product use about 8 to 12px. Nothing is
   pill-shaped except status tags.
5. **The product is the illustration.** No stock art and no icons-in-circles. Every section shows a real
   screen, cropped, sitting on a dark painted texture so the white interface glows. Screens are shown large
   and cut off at the edge, not shrunk to fit.
6. **Light to dark as you scroll.** The page starts ivory, and ends on ink for numbers, security and the
   footer. One shift, not alternating bands.

## Their product screens

Seen in the Command Center, a shared workspace ("Project Titan"), a contract review list and a request inbox.

- **Dark rail, light canvas.** A narrow ink sidebar (wordmark, a few items, recents, the user at the bottom)
  against an ivory work area. In denser screens the rail collapses to icons with tiny labels under them.
- **Serif page title, sans everything else.** "Whitford Lane's Command Center" and "Contract Intelligence" are
  set in the serif at about 28px. It makes a table screen feel like a document.
- **Stat tiles are a number and a label.** The number is serif, about 28px, with a 12px grey label under it,
  on a soft grey tile with no border and no icon. A change ("up 5%") sits beside the number in small green.
- **One sentence of summary above the data.** "There are 15 recommended actions" and "auto-reviewed 10
  contracts for you since your last visit" sit in a quiet strip under the title. The screen tells you what
  changed before it shows you the table.
- **Tables without boxes.** A soft grey header row, hairlines between rows, two-line first cell (name, then a
  grey second line), small status tags, and nothing else. No zebra stripes, no cell borders.
- **Status tags are tiny and tinted.** A dot plus two words on a pale tint: amber for in progress, blue for
  ready for review, green for done.
- **Charts are monochrome.** Thin grey bars, one darker series, one muted accent for "needs attention".
- **The shared workspace header.** A small grey line above the title ("Client matter #"), the title in serif
  with a square monogram tile, an "External" tag beside it, the people on the right, then plain text tabs
  (Home, Tasks, Vault, History) with the active one on a white chip. The main column holds sections with a
  title, a one-line grey description and "View all" on the right. A right-hand column holds History: a list of
  short items each with a status and a time.
- **Requests.** Grouped by "This week" and "This month" on soft grey bars. Each request is one line of title
  with a tag, then a grey line: who, a reference number, where it came from, the date. A request's own page
  has the conversation on the left and a Details column on the right (Status, owner, dates).
- **Section headings on feature pages** are a short label, then a thin rule, then a grey sentence. Lists of
  features are just that, repeated, with no cards.

## What Studio already has

Studio's styles already use named roles (ink, muted, line, surface, accent) with light and dark values, which
is the same idea as their rebuilt token system. So this is a change of values and a few components, not a
rebuild. Today: Inter for text, Iowan/Palatino for serif, a green-tinted grey family with a green accent in
the dashboard, and a separate navy and brass theme with 2px corners on the client page.

## Recommendations

### One system, three surfaces

Use one set of tokens for the homepage, the client page and the dashboard, so a prospect who goes from the
public site to their private page to a signed agreement feels one studio.

- **Greys:** one warm-neutral family, ivory to ink, replacing both the green-tinted greys and the navy theme.
  Dark mode is the same family reversed.
- **Accent:** ink. Keep one quiet signature colour for the studio (the brass from the client page is the
  natural one) and use it rarely: a rule, a marker, the active step.
- **Type:** a serif for page titles, hero lines and big numbers; Inter stays for everything else. The serif
  must be one we can self-host under an open licence (Newsreader, Source Serif 4 and Instrument Serif are the
  candidates to try side by side). Weights 400 and 500 only.
- **Corners:** 4px for buttons, inputs and tags; 8px for cards and panels.
- **Status colours:** keep the existing tinted tags, checked for contrast on the new grounds.

### Stovold Studio homepage

Audience is a local owner, not a legal buyer, so borrow the calm and drop the jargon.

1. Hero: one serif line about what you do for a local business, two plain lines, one button. Nothing else.
2. Proof by showing: before and after of a real client's site, large, on a dark ground. This takes the place
   of their product screenshots and is the strongest thing on the page.
3. How it works: three or four labelled rows with hairlines (design first, you approve, we build, we look
   after it). No cards.
4. Plans: three columns, ink on ivory, the price in serif.
5. Who makes it: a short note from Morgan with a photo. Their site has none of this and yours should, because
   "personal over automated" is the point of the studio.
6. Closing section on ink: the promises (speed, accessibility, changes included) and the contact line.

It should be built with the site creator's own frame, so the studio's site is the first proof that the frame
scores 100.

### Client page

Their shared workspace and request screens map onto it almost one to one.

- Header: small grey line ("Prepared for"), the client's name in serif with a monogram tile, a "Private" tag.
- One summary sentence under the title saying what changed since their last visit and what is waiting on them.
- Main column: the current step as a single clear panel (design to look at, agreement to sign, payment,
  preview to approve). Below it, their requests as a list with status tags.
- Right column: "Where things stand" as a short list with done, current and next, and under it History with
  times.
- Once they are a client, plain tabs: Home, Requests, Billing, Agreement.
- The agreement and invoices read as documents: serif title, generous line length, the bold sections kept.

### Morgan's dashboard

- Dark rail with the wordmark, the existing groups, and the count beside Outreach.
- Serif page titles on every screen.
- Home: stat tiles as serif number plus label, and one summary sentence above them ("9 leads to contact, 1
  prototype waiting on you, nothing overdue").
- Tables restyled: soft header row, hairlines, two-line first cell, small tags.
- Company page header in the workspace style: monogram, serif name, status tag, tabs.
- Charts, when Money grows one, in greys with a single accent.

## Order of work

1. Tokens: the grey family, accent, corners and the serif, in `src/styles.css`. Every screen shifts at once.
2. Dashboard pieces that set the tone: rail, page titles, stat tiles, tables, tags.
3. Client page rebuilt on the same tokens with the workspace layout.
4. Homepage, built on the site creator frame once phase 1 of that plan exists; a simple static version can
   go up sooner if wanted.

## Open questions for Morgan

- Light first or dark first for the dashboard? Their product is light with a dark rail; Studio currently
  follows the system setting.
- Keep brass as the one signature colour, or go fully neutral?
- Should the homepage wait for the site creator frame, or go up now as a hand-built page?
