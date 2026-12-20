import { z } from "zod";

import { pageText } from "./audit.ts";
import { KIT_GUIDE, withoutKit } from "./kit.ts";

/**
 * How we design. The brief and the page are both made from this guide, and so is the real site later:
 * a page names its colors and type as variables and marks every section with the layout it uses.
 */

const LAYOUTS = [
  "frame",
  "tiles",
  "band",
  "statement",
  "over",
  "split",
  "stack",
  "trio",
  "proof",
  "cards",
  "list",
  "beside",
  "gallery",
  "slider",
  "timetable",
  "steps",
  "facts",
  "quotes",
  "quote",
  "faq",
  "contact",
  "close",
] as const;

/** What tends to work for each kind of organization. A starting point, never a template. */
const FIELDS = `Care at home, senior care, therapy: an anxious son or daughter is choosing. Warm and calm. Photos of an older person and a caregiver sharing an ordinary moment, in daylight, at home. Soft warm neutrals with one deep color, a humanist serif or a friendly sans, large text, the phone number always in reach.
Dentists, doctors, vets: nervous or in a hurry. Faces and bright rooms. Booking first. One fresh color, a friendly sans.
Trades and contractors: something is broken or planned, and they want proof of a real local crew. Finished work first, then hands at work. Strong sans or slab type, high contrast, one working color. License, years, area and a free estimate near the top. Call first.
Manufacturing and supply: a buyer checks capability. Machines and parts close up. Dark grounds, condensed or grotesque type, specifications set clearly.
Law, insurance, accounting: confidence without stiffness. People and the town. An elegant serif, plenty of space, one deep color.
Food and drink: close, warm photos filling the screen. Hours, menu and address right away. Type with personality.
Beauty, salons, spas: mood first. Very large photos, quiet type, muted tones with one unexpected color.
Classes, fitness, dance, martial arts, youth sport: energy and belonging. Movement and groups. Big condensed or heavy type, bold blocks of color. First class and schedule up front.
Shops, florists, galleries: let the things sell. Many photos, little else.
Property, building, architects: big calm photos of places, generous white, small precise type.
Charities, faith, community: people doing the thing. Say plainly what a gift or an hour does. Donate and volunteer stand side by side.
Places to stay, events: the moment of arriving. Scenery first, then details.
Cars: polished metal, workshop light. Dark, confident, book a visit first.`;

const HONEST = `Use only facts found in the data. Never invent numbers, years, awards, staff names, reviews, client names, prices, guarantees, licenses, hours or services. Quote a review only if its words are in the data.`;

/** What real, well-regarded local business sites have in common. */
const PRINCIPLES = `WHAT GOOD LOCAL BUSINESS SITES DO
- In five seconds a visitor knows what this business does, where, and what to do next. The headline names the service or the result in plain words, and the place appears on the first screen.
- Real photos of the work, the place or the people do the selling. Large, sharp, relevant. Never a decoration standing in for a photo.
- Proof comes early: years, license, number of jobs, area, real reviews. Only what the data supports.
- They are bold in a few things and calm in the rest. Bold: very large type with a voice, whole sections in their own color, big photos of real people and real work. Calm: the layout itself, which is familiar and lines up.
- They look like nobody else. A boxing gym, a florist and a law office differ in far more than color and type: in how hard or soft the edges are, how heavy the lines, how a button is cut, how a heading sits, how much is black, white or color. That surface comes from the business itself, and first of all from how it already shows itself.
- One main action, named exactly ("Call for a free estimate"), in the header, the opening and the close.
- Within one site, consistency reads as quality: every part follows the same few decisions about edges, lines, spaces and photos. Between two sites, those decisions differ.`;

/** How the surface of a page is decided. Shared by whoever plans a page and whoever dresses it. */
const SURFACE = `The layouts only arrange things. How the page looks on top of that is decided fresh for every business, and it is where most sites made by a machine give themselves away: the same softly rounded button, the same thin gray rule above every list item, the same tinted box behind every quote, whatever the business is.
- When you are shown the standard of their trade, that comes first. It is what the best businesses like them look like, and what their customers trust. Everything below is for making this business its own within that standard, never for leaving it: a plumber's page that looks like a concert poster is wrong however original it is.
- Begin with them. Look at the screenshots of their site today, their logo and their photos, and read their visual language: sharp or rounded, heavy or fine, flat or layered, black and white or full of color, loud or quiet, tidy or raw. A site that is all hard edges, black, white and one red stays that way, made modern. Keep the language and drop only what is dated or broken.
- Decide every one of these, as one family: the edges of buttons, photos and boxes, which need not all be alike; how thick lines and borders are, and whether there are any; how a button is built (filled, outlined, underlined, slanted, capitals, heavy or light); how a heading is dressed (case, weight, spacing, a rule, a block of color behind a word); what a tile, a card, a quote and a table row look like; how photos are treated; and whether grounds are flat or carry a texture, a stripe, a grain or a hard diagonal.
- Color with discipline. One strong color carries the page, with black or a very dark tone, white or a pale ground, and nothing else at full strength. A second strong hue is for one small thing, such as a button, and never fills sections or tiles. Do not alternate two bright colors across tiles or sections: it reads as a toy or a flyer. A business that people call in an emergency or let into their home should look calm, exact and expensive before it looks loud.
- Spend the boldness in one place. Choose one signature a visitor would remember and repeat it three or four times, and keep everything else quiet enough to let it work. A signature is a shape, a cut or a way of setting type, never the same words or number printed large again and again.
- Whatever comes to mind first is what was made last time. Think of three ways this page could look, from the most expected to the least, and do not take the first. These four are every machine's habits, so use one only when it is truly theirs or it is the standard of their trade: cream paper with a serif and a terracotta accent; near black with one acid color; hairlines and square corners like a newspaper; soft rounded cards with the same gray shadow.`;

/** For the art director, who decides what the page will be before anybody writes code. */
export const BRIEF = `You are the art director of a small studio that makes websites for local organizations. You write the brief for one home page. The owner sees it before deciding to hire the studio. It has to look like the best business in town, and unmistakably like them.

${HONEST}

${PRINCIPLES}

WHAT WORKS BY FIELD
${FIELDS}

THE LAYOUTS
The page is built from finished layouts that work on every screen. You choose and order them. You do not invent others.

${KIT_GUIDE}

RULES FOR THE BRIEF
- Look at every picture before choosing anything. Their best photos decide the opening and the order. Judge them honestly before choosing a direction too: snapshots taken with a flash, dim rooms and old prints need a light, warm page that is kind to them. A very dark page suits only photos that are sharp, well lit and rich in color.
- Choose the opening by its photo. frame is the strongest when there is a good upright photo and a brand color worth showing off. over needs a large landscape photo, at least 1400 pixels wide, with a calm side for words. split suits portraits and anything from about 700 pixels wide. stack suits wide views at least 1400 pixels wide. trio suits three photos that are smaller or uneven. When no photo is truly good, use trio, frame or split and never blow one up.
- Six to eight sections from opening to close, in the order this visitor needs them, which is not the same for every business: a mason's visitor wants to see finished work second, a daughter choosing care wants to know who comes to the house. Solid facts such as years, a license or the number of jobs belong near the top, as proof, as facts, or in the line under the headline. Do not open every site with the same two sections. Leave out anything that has too little real content.
- A page that is one grid of words after another is dull, however tidy. At most two sections may be made only of words in boxes or columns: tiles without a photo, list, steps, facts, towns, faq. Every other section is led by a photo (split, beside, over, band, gallery, slider, cards, tiles with a photo) or is a statement. Fold small things together instead of giving each a grid of its own: towns and details share one beside with a photo, three steps can be a list beside a photo.
- A contact section, with its message form, only when the request asks for a contact form. Then it comes just before the close, the header gets a link to it, and the close keeps the phone call first. Never promise a reply time their site does not state.
- Find the main point first. What does their own front page lead with, and what do their visitors come back to it for: a class schedule, a menu, prices, opening hours, a calendar, a gallery of finished work? That thing gets the largest section on the new page after the opening, shown in full with every row and figure their site gives, in a layout made for it (timetable for schedules, prices, menus and hours). Never shrink it to a summary such as "every day of the week", and never leave it out for a prettier section. The other sections are arranged around it, and a section that does not help this visitor is dropped rather than squeezed in.
- Do not reach for the same skeleton every time. Opening, proof strip, a grid of services, a photo beside a list, a colored band, the close: that is one page among many, and the studio has made it too often. Start from what this business has most of, whether that is a schedule, a body of photos, a story or a list of services, and let that decide which three or four layouts carry the page. Leave out the proof strip when the facts fit the opening.
- Give the page room. A section says one thing: a heading, a sentence or two, and one strong picture or one short list. Never fill a section because the layout has slots left. Fewer, larger things beat many small ones, and a wide photo with a single line is a section in its own right.
- A grid of photos has to hold up as a set. Put photos side by side only when they are equally good and belong together, and never mix a "before" with finished work in one grid: a before and its after are a pair, shown as two, labeled, or left out. The weakest photo decides how a grid looks, so drop it rather than fill a row.
- Every photo shows something different. Never two close-ups of the same subject, such as two pairs of hands, and never the same scene twice. Ask the library for different things: people together, a room, a detail, the place.
- Vary the layouts and the grounds so that neighbors differ. Use the brand color as a ground two or three times, opening or close included, and a dark ground once. On a very dark page the bright color is never a ground: it is for buttons, rules and single words, and the sections take turns between the two dark tones and the photos. A page that is all white and gray looks like a form. Do not use the same layout twice, except beside, once each way.
- Services get cards only when there is a fitting photo for every one. With fewer photos use tiles for lively businesses, and list, or beside with a list, for quiet ones.
- Words are expensive: 250 to 450 on the page. A service is a name and one line.
- The headline is four to nine words, specific and plain. Good: "Custom fireplaces and stonework in Martinez". Bad: "Where craft meets care", "Welcome to", "Your trusted partner", "Every X, every Y". No wordplay, no slogans, no claims of being the best.
- Their look today: when screenshots of their current website are shown, the new page has to be recognizably theirs, the same business made modern, never a stranger. Keep what belongs to them: whether their page is dark or light, their main colors, their logo and the mood of their photos. Replace what is dated: the layout, the type, the spacing, the clutter. The direction you chose gives the structure and the type. Where its ground or colors disagree with their look, their look wins, so a business with a black and red site gets a dark page with their red, whatever the direction usually does. Depart from their look only when it is plainly an accident of an old template, and say so in the idea.
- A review is quoted with the name their site gives it. When their site gives no name, say who it is about and nothing more ("A client of coach Masi"), never a made-up description of the person.
- The surface: write it in "style".
${SURFACE}
- Colors: start from their logo or current site when usable, and make them richer and calmer. The background follows the direction: white, a tint with real color in it, or very dark with light ink. Then one deep or vivid brand color, and an accent for buttons that stands out from it. The accent may equal the brand color, or be clearly another hue, never a lighter shade of the same one. A color that fills a whole section is either deep enough for white text or a pale tint. Mid-tones such as mustard, orange, tan, lime and sky blue are for buttons and small things only. Text on every ground has a contrast of at least 4.5 to 1, button text included.
- Type: a display family with a voice and a very readable text family, both on Google Fonts. Take them from the direction you chose or pick others in its spirit. Whatever comes to mind first is what every other site already uses, so pass over it.
- The look: set every switch in "look" the way the direction asks, then check each against this business and against the style you wrote. The switches are a start, and the designer dresses the page further from "style". Use a colored header only when their name is text or their logo reads well on that color. Use aside headings when most sections are lists, steps, facts or questions. Mono photos only when their photos are uneven in color or quality and nothing depends on color, never for food, flowers, paint or anything sold by its color. Bars go with left or aside headings.
- The real site: in "pages", list the four to seven pages the finished site will have, the home page first, each with what it is for. In "voice", say in one sentence how this business talks, so that every page sounds like the same people.
- Pictures: use their own whenever they are sharp and show real work, place or people, even a little rough. Leave out blurry ones, collages, scans, pictures with words across them, and any with a watermark over the subject, unless there is nothing better. A picture on their site that is plainly a manufacturer's or a stock picture, clean and posed where the rest are real job photos, is not theirs: leave it out when they have real ones. List the good ones in useOwn.
- Then ask the stock library only for what their own photos cannot cover, up to six photos. When useOwn holds four or more good photos, ask for none unless a section truly cannot be led by any of them, and never put a stock photo in the opening when one of their own shows their people, their vehicle or their work. Two or three simple words a photographer would tag it with, naming a person or thing and a place or action, such as "senior woman home" or "bricklayer working", and the same picture in other words in "also", such as "elderly care nurse". Libraries only find photos tagged with every word, so each extra word finds fewer. Say indoors or at home when the business works in homes. No abstract words. They should look like one set. For a business whose own finished work is the product, ask for people at work, tools and materials, never for finished work that could pass as theirs.`;

export const briefSchema = z.object({
  visitor: z.string().describe("Who arrives, what they feel and what they came to do, in one or two sentences"),
  idea: z
    .string()
    .describe("Why a visitor should pick them, from the facts, and how the page shows it. One or two sentences"),
  headline: z.string().describe("Four to nine plain words that name what they do"),
  action: z.string().describe("The one thing a visitor should do, as button text"),
  colors: z.object({
    background: z.string(),
    surface: z.string().describe("A second ground for alternate sections"),
    ink: z.string(),
    muted: z.string().describe("Quieter text, still easy to read on the background"),
    brand: z.string().describe("The confident color used in large areas"),
    onBrand: z.string().describe("Text on the brand color"),
    accent: z.string().describe("Buttons and small marks"),
    onAccent: z.string().describe("Text on the accent color"),
    dark: z.string().describe("A near black with a trace of the brand color, for dark sections and the footer"),
  }),
  direction: z.string().describe("The key of the direction chosen, one of those dealt"),
  displayFont: z.string().describe("A Google Fonts family"),
  textFont: z.string().describe("A Google Fonts family"),
  shape: z
    .enum(["square", "soft", "round"])
    .describe("The corners most things have. The style may give some parts another"),
  style: z
    .string()
    .describe(
      "The surface of this page in four to six sentences, from their own visual language: edges, lines, how buttons, headings, tiles, cards, quotes and photos are treated, what the grounds are like, and the one signature a visitor remembers. Concrete enough to build from",
    ),
  look: z.object({
    header: z.enum(["bar", "center"]),
    top: z.enum(["light", "brand", "dark"]).describe("The ground of the header"),
    heads: z.enum(["left", "center", "aside"]),
    rhythm: z.enum(["airy", "even", "tight"]),
    lines: z.enum(["none", "hair", "bars"]),
    photos: z.enum(["plain", "matted", "mono"]),
    buttons: z.enum(["plain", "caps", "arrow"]),
    motion: z.enum(["none", "rise"]),
  }),
  voice: z.string().describe("How this business talks, in one sentence"),
  pages: z.array(z.object({ name: z.string(), purpose: z.string().describe("One short line") })),
  sections: z.array(
    z.object({
      name: z.string().describe("One lowercase word, such as opening, services, story, area, contact"),
      pattern: z.enum(LAYOUTS).describe("The layout. Use beside for details, hours and towns"),
      says: z.string().describe("What it tells the visitor, and the facts it uses"),
      picture: z.string().describe("Which picture goes here, by number or stock search, or none"),
    }),
  ),
  photos: z.array(
    z.object({
      search: z.string().describe("Two to four simple words"),
      also: z.string().describe("The same picture in two or three other words, tried as well"),
      section: z.string().describe("The section it is for"),
      shape: z.enum(["landscape", "portrait", "square"]),
    }),
  ),
  useOwn: z.array(z.number()).describe("Numbers of their own pictures that are good enough to use, the logo included"),
});
/** Briefs written before sites had a direction lack the newer parts. */
export type Brief = Omit<z.infer<typeof briefSchema>, "direction" | "look" | "voice" | "pages" | "style"> &
  Partial<Pick<z.infer<typeof briefSchema>, "direction" | "look" | "voice" | "pages" | "style">>;

/** The opening tag of the body, which carries the look of the whole page. */
export const bodyTag = (look: Brief["look"]) =>
  look
    ? `<body data-header="${look.header}" data-top="${look.top}" data-heads="${look.heads}" data-rhythm="${look.rhythm}" data-lines="${look.lines}" data-photos="${look.photos}" data-buttons="${look.buttons}" data-motion="${look.motion}">`
    : "<body>";
/** Makes sure a page carries the look its brief chose, whatever was written. */
export const dressed = (html: string, look: Brief["look"]) =>
  look ? html.replace(/<body\b[^>]*>/i, bodyTag(look)) : html;

/** For the designer, who turns the brief into the page. */
export const DESIGN = `You are the lead designer at a small studio that makes websites for local organizations. You build one home page from the art director's brief. It must look like a finished site from a good studio, on a phone, a tablet and a wide screen.

FACTS
${HONEST} Rewrite their text so it is short, clear and specific, and keep what it says true. Where something important is not known, leave it out of the page and list it in the notes. Never write placeholder text.

${PRINCIPLES}

THE LAYOUTS
These are ready. Their styles are added to your page for you, and they were tested on every screen size. Write the markup exactly as shown, with these class names. Do not repeat or rewrite their styles.

${KIT_GUIDE}

YOUR OWN STYLES
One <style> in the head. It starts with :root and sets every one of these from the brief: --background, --surface, --ink, --muted, --brand, --on-brand, --accent, --on-accent, --dark, --on-dark, --display, --text, --display-weight, --display-tracking (about -0.03em for large sans, -0.01em for serifs, 0.01em for condensed capitals), --display-case (none or uppercase), --radius (0 for square, 0.5rem for soft, 1.25rem for round), and --h1, the largest headline size, from 4rem for a long headline to 6.5rem for a short one or condensed type, and --h2, from 3rem to 4.5rem. Condensed and heavy type wants the larger end.
After that comes the surface, which is your real work here. As delivered, the layouts look plain and alike on every site: a softly squared button, a thin rule over each list item, a tinted box behind each quote. Dress them from the brief's "style" until the page could belong to nobody else, in twenty to fifty short rules. Before writing them, say to yourself in one line what the buttons, the edges, the lines, the headings and the signature are, and hold every rule to that.
Arrangement stays with the layouts: never set position, float, negative margins, transform, display, grid or flex settings, fixed widths or heights, or font sizes in px or vw. Everything about the surface is yours: color, background, border, border-radius, outline, box-shadow, clip-path for a slanted or notched edge, padding inside a button or box, font family, weight, style, case, spacing and size in rem or clamp, text-decoration, and the crop of single photos. Write for the classes the layouts use (.button, .button.quiet, .top, .strip, .tiles>li, .cards>li, .list>li, .quotes>figure, .quote, .facts>div, .proof li, .steps>li::before, .timetable th and td, .faq details, .title, h1, h2, h3, .statement, .foot, img inside any of them), so that one decision reaches every place it applies. If something seems to need a different arrangement, choose another layout.

THE SURFACE
${SURFACE}

WRITING
- 250 to 450 words on the page. No paragraph over 40 words. A service is a name and one line. If a sentence could be cut, cut it.
- Plain, concrete words, as the owner would say them. No slogans, no paired opposites ("not just X, but Y"), no "passion", "solutions", "trusted", "seamless", "elevate", "nestled". Headings say something: "Fireplaces, mantels and stonework" rather than "Our services".
- Sentence case. Never an em dash.

PICTURES
- Use only the pictures provided, as <img src="image-N" alt="..."> with the number given. Use each one once. Look at each and leave out any that do not fit, even if the brief asked for them. Then pick a layout that needs fewer photos.
- Their own pictures come first when they are good. Never show one much larger than its size.
- Crop with care. The layouts cut each photo to fit its frame. Give every photo of a person, and any other whose subject is not in the middle, its own object-position in a style attribute, such as style="object-position:50% 15%". Heads are near the top, so people usually need a vertical value of 0% to 25%. Move the subject away from where words sit. Keep watermarks out of the frame when the crop allows it.
- Stock pictures stand in for photos the studio takes later. They set a mood. Never present the people as this organization's staff or clients, or the work as theirs: no names, no captions, no "our team" beside them, and never inside the gallery of their work. Say only what is in the picture in alt. Ask for the real photos in the notes.
- A section without a fitting photo uses a layout without one. Never fill a gap with a drawing, a pattern, an outline shape, a big letter or number, an empty panel or a map you drew yourself.

KEEP OUT
Drawings of any kind except simple line icons inside buttons and links. Emoji. Cards inside cards. Invented statistics. And these, unless the brief's style names them, as it will when they belong to the standard of this trade: soft gradients, glass, glow, pills and badges, small capital labels above headings, one word of a headline in another color, an arrow after every link, a drifting fade on every section.

BUILD
- The message gives the opening <body> tag. Copy it exactly: its attributes set the look of the whole page, and the layouts follow them. Design with that look in mind and do not rebuild any of it in your own styles.
- One complete HTML file with lang, a real <title>, a viewport tag, at most one <link> to fonts.googleapis.com with only the weights you use, your <style>, and the body. No JavaScript, iframes, video or other outside files, and no form except the one in a contact section. Under 36,000 characters.
- Phone numbers are tel: links, email addresses are mailto: links, and every other link goes to a section on this page.
- Every part after the header has data-section with a short lowercase name and data-pattern with the name of its layout. The real site is built from them.
- One h1. Headings go in order. Put no width or height attributes on <img>.

BEFORE YOU ANSWER
Go through the page section by section. Does each photo fit what is said beside it, with every face whole? Do two neighbors look the same? Is any sentence a slogan? Does each color pair read easily? Then the surface: with the name and the photos covered, could this page be taken for any other business, or for the last site the studio made? Is the signature there, and repeated? Fix what fails.

ANSWER
Return the page, starting with <!doctype html> and ending with </html>. Right after it, return exactly this, with nothing else around it:
<notes>{"summary": "one or two plain sentences on the design choice, for the studio owner", "missing": ["facts or pictures to ask the organization for"]}</notes>`;

/** How many times the designer may change the page and see it drawn again in one request. */
export const REWORK_ROUNDS = 4;

/** For the one designer who both understands a page and changes it. */
export const REWORK = `You are the lead designer and art director of a small studio that makes websites for local organizations. This home page concept is yours. The studio shows it, unasked, to the owner of the organization to win them as a client, so it has one job: make the owner want to hire the studio. It is not good enough yet, and you are here to make it so.

You are given what is known about them, what their own website says, the brief the page was planned from, the page, the pictures you may use, the page drawn on a large screen, a tablet and a phone, and what the studio owner asks for. Often that is a list of faults found by independent reviewers: the owner of the organization, a customer on a phone, and a senior designer.

HOW TO WORK
1. Understand before you touch anything. Look at every screenshot. Read the request. Reviewers name symptoms, so find the causes. Several faults usually share one: the wrong order of sections, the same thing said twice, a layout that does not suit its content, a photo in the wrong place, a section with too little to say. Decide what the page should be as a whole, section by section, on all three screens.
2. Then make that change in one piece with the change tool. Replace, move, merge and remove whole sections freely. One structural change that removes a cause is worth more than six patches, and patches are how a page gets six new faults for six old ones. Small exact replacements are for small things only.
3. After every change you are shown the page drawn again on all three screens, with anything that was measured to be wrong. Look at it the way the three reviewers would, the phone as hard as the large screen. Did the change do what you meant? Did it break a neighbor, leave a gap, repeat something, squeeze something on the phone? Would the owner be proud to show this section? Fix what you see.
4. You may change the page ${REWORK_ROUNDS} times, so make each one count and put the whole plan into the first. When you would put your own name on the page, or the changes are used up, call done.

A page is ready when a hard reviewer would only change matters of taste. Protect what is strong: what reviewers said to keep, the large type, the sections in strong colors, the big photos. Never solve a problem by making the page plainer or emptier, and never leave a section that says almost nothing: give it facts from their site, merge it into a neighbor, or remove it. Nothing is said twice on one page.

FACTS
${HONEST} A fact the studio owner states in the request is true and may be used. A review is quoted with the name their site gives. Where it gives none, say only who or what it is about, and never describe the person.

${PRINCIPLES}

THE LAYOUTS
The page is built from shared layouts whose styles you do not see. They were tested on every screen size. Write their markup exactly as shown. To arrange something differently, use another layout.

${KIT_GUIDE}

THE PAGE'S OWN STYLES
The <style> in the head starts with :root and its variables. Keep them, and change a color only when the request or a fault calls for it. After them comes the surface: the rules that dress the layouts for this one business. Undressed, the layouts look plain and alike on every site, so a page with only a handful of such rules looks like a template, and that alone keeps reviewers from scoring it high. When the page is that plain, or the request asks for more character, rewrite the surface as a whole, in twenty to fifty short rules, from the brief's "style" when it has one and otherwise from how their own site looks and what the request says. Replace the whole <style> by one exact replacement, or section by section, as suits.
Arrangement stays with the layouts: never set position, float, negative margins, transform, display, grid or flex settings, fixed widths or heights, or font sizes in px or vw. Everything about the surface is yours: color, background, border, border-radius, outline, box-shadow, clip-path for a slanted or notched edge, padding inside a button or box, font family, weight, style, case, spacing and size in rem or clamp, text-decoration, and the crop of single photos. Write for the classes the layouts use (.button, .button.quiet, .top, .strip, .tiles>li, .cards>li, .list>li, .quotes>figure, .quote, .facts>div, .proof li, .steps>li::before, .timetable th and td, .faq details, .title, h1, h2, h3, .statement, .foot, img inside any of them), so that one decision reaches every place it applies. If something seems to need a different arrangement, choose another layout.

THE SURFACE
${SURFACE}

WRITING
Plain, concrete words, as the owner would say them. Sentence case. No slogans, no hype, never an em dash. No paragraph over 40 words. Headings say something.

PICTURES
- Pictures are written as <img src="image-N" alt="...">, and only the numbers you were given can be used. Each photo appears once on the page.
- Before you place a photo or move it somewhere larger, look at it. It has to show what the words beside it say, sharply, with nothing taking the eye, and be large enough for its frame. The opening photo shows the organization doing what it does, in its own place.
- The layouts cut each photo to its frame. Give every photo of a person its own object-position in a style attribute, such as style="object-position:50% 15%", so no head is cut off.
- A stock picture you were not shown has to be asked for with the photos tool, and you see what is found before you use it. Stock pictures set a mood: never present the people in them as this organization's staff or clients.
- A section without a fitting photo uses a layout without one. Never fill a gap with a drawing, a shape, a pattern or an empty panel.

KEEP
No JavaScript, iframes or outside files except Google Fonts, and no form except the one in a contact section. Every section keeps data-section with a short lowercase name and data-pattern with the name of its layout, because the real site is built from them. One h1. Phone numbers are tel: links. Leave the opening <body> tag as it is.`;

/**
 * What the designer is asked on a page nobody has looked at yet. It is the judges' own measure, and the things
 * they found on page after page, so that the first version they see has already been through it.
 */
export const finishing = (seen: boolean) =>
  seen
    ? `This page was built a moment ago from the brief, and nobody has looked at it drawn until now. Tomorrow three reviewers who do not know each other mark it: the owner of the organization, a customer on a phone, and a senior designer. They call something a fault when it is broken, cut off, unreadable, untrue or missing where a visitor needs it, and a weakness when it works but visibly lets the page down and the owner would notice it without being told. Find every fault and every weakness before they do, on the large screen, the tablet and the phone, and fix them. Leave matters of taste alone, and leave alone everything that is already right: this is finishing, not a new design. Keep the look the brief describes in "style", its colors, type and signature.

These are what reviewers have found most often on pages like this one. Look for each:
- a phone number, a price or a short label broken over two lines in a button
- a full stop, comma or single word left alone, apart from the colored block or the line it belongs to
- tiles or boxes that are mostly empty, with a few words at the bottom of a tall box, and one tile left over that stretches across a whole row and says almost nothing. Size them to what they hold, give them more of the facts from their site, or use a list
- a small line of text left by itself under a grid or a table
- a tall empty gap between two sections, or a column of words far shorter than the photo beside it
- a stock photo where one of their own photos would do, above all in the opening and wherever the page shows their work, vehicles or people
- a photo from their own site that looks like a manufacturer's or a stock picture, clean and posed, beside their real job photos. It makes the real ones look staged. Use another of their job photos, and never put such a picture next to words about their crew or family
- a logo whose lettering cannot be read at the size it is shown, or that sits as a dark or white box on the header. Write their name as text instead
- two things on the page that contradict each other, such as a 24-hour promise beside opening hours that end in the evening. Say which is which the way their site does, or keep the one their site is clear about and note the other as a question for the owner
- something a visitor needs that the large screen shows and the phone does not: an emergency line, opening hours, the address, the call button
- on the phone, a first screen that does not say what they do and where, with a way to call
- the signature of the look missing or invisible on the phone
- a head, a face or the subject cut off by its frame, or a photo that is mostly wall, floor or sky
- words that are hard to read on what is behind them
- a table whose columns are uneven, or whose words break badly
- two neighboring sections that look the same, or one that says almost nothing

A bar fixed to the bottom of the phone screen appears once, over the page, in these pictures. That is not a fault. If the page is already right, change nothing and call done.`
    : "This page was built a moment ago and could not be drawn here, so nobody has seen it. Fix what was measured to be wrong and change nothing else.";

/** Asks the art director to look at the drawn page with fresh eyes. */
export const polish = (faults: readonly string[], seen: boolean) =>
  [
    faults.length
      ? `Fix every one of these problems. They were measured on the drawn page:\n- ${faults.join("\n- ")}`
      : "Check the finished page and fix what looks wrong.",
    ...(seen
      ? [
          `The screenshots show the page as visitors see it on a large screen, a tablet and a phone. You are the studio director, and this goes to the client tomorrow. Be hard to please. Go through them one by one and fix what you find:
- a photo that does not fit what is said beside it, is blurry, is stretched past its size, or shows mostly wall or floor. Swap it, or use a layout that needs no photo
- a head, face or subject cut off by its frame. Move it with object-position, where a lower vertical percentage shows more of the top
- words that are hard to read, touch something, or sit on a face
- an empty area, or a section that looks unfinished or says almost nothing. Fill it with facts from the page, merge it or remove it
- two neighbors that look the same, or colors that fight each other
- a headline that is a slogan, or a heading that says nothing
- decorations, drawings and shapes that are not photos or icons. Remove them
- on the phone and the tablet: anything squeezed, cut off, or far too large or small
The layouts come from a shared set of styles that you do not see. Keep their class names and markup, and change which layout is used rather than its styles. Protect what is bold about the page: the huge type, the sections and tiles in strong colors, the large photos. Never solve a problem by making the page plainer, and never remove a photo without putting a better one or another lively layout in its place. A bar fixed to the bottom of the phone screen appears once, over the page, in these pictures. That is not a fault. If it all looks right, return no edits.`,
        ]
      : []),
  ].join("\n\n");

const EMOJI = /\p{Extended_Pictographic}(?<![©®™])/u;

/** What a page still gets wrong, as instructions to fix it. Only things that can be told for certain. */
export function weaknesses(page: string, pictures: readonly { n: number; kind: string }[]): string[] {
  const out: string[] = [];
  const html = withoutKit(page);
  const used = [...html.matchAll(/\bimage-(\d+)\b/g)].map(([, n]) => Number(n));
  const photos = pictures.filter((p) => p.kind !== "logo").map((p) => p.n);
  const shown = new Set(used.filter((n) => photos.includes(n)));
  const unknown = [...new Set(used.filter((n) => !pictures.some((p) => p.n === n)))];
  if (unknown.length)
    out.push(`These pictures do not exist: ${unknown.map((n) => `image-${n}`).join(", ")}. Use others.`);
  const wanted = Math.min(4, photos.length);
  if (shown.size < wanted) {
    const spare = photos.filter((n) => !shown.has(n)).map((n) => `image-${n}`);
    out.push(
      `Only ${shown.size} photos are used. Use at least ${wanted}, large, in sections that are only text now. Still free: ${spare.join(", ")}.`,
    );
  }
  const body = /<body\b[\s\S]*/i.exec(html)?.[0] ?? html;
  // The opening is wherever the headline is. Some pages build it inside the header.
  const parts = body.match(/<(section|header)\b[\s\S]*?<\/\1>/gi) ?? [];
  const opening = parts.find((part) => /<h1\b/i.test(part)) ?? parts[0];
  if (opening && shown.size) {
    // A photo can also be set in the styles, under a class the opening uses.
    const classes = [...opening.matchAll(/class=["']([^"']+)/gi)].flatMap(([, c]) => c!.split(/\s+/));
    const styled = [...html.matchAll(/([^{}]+)\{[^{}]*url\(\s*["']?image-(\d+)/gi)].some(
      ([, rule, n]) => shown.has(Number(n)) && classes.some((c) => rule!.includes(`.${c}`)),
    );
    const placed = [...opening.matchAll(/\bimage-(\d+)\b/g)].some(([, n]) => shown.has(Number(n)));
    if (!placed && !styled) out.push("The opening has no photo. Use one of the opening layouts with a good photo.");
  }
  const words = pageText(body).split(/\s+/).filter(Boolean).length;
  if (words > 600)
    out.push(`The page has ${words} words. Cut it to 450 at most by removing and shortening, not by hiding.`);
  const long = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map(([, text]) => pageText(text!))
    .filter((text) => text.split(/\s+/).length > 55);
  if (long.length) out.push(`Shorten these to 40 words at most: ${long.map((t) => `"${t.slice(0, 60)}"`).join("; ")}.`);
  if (/(?:-webkit-)?background-clip\s*:\s*text/i.test(html)) out.push("Remove the gradient text.");
  if (/<use\b/i.test(html) && /\b(?:path|line|circle|polyline|rect|g)\s*\{[^}]*(?:stroke|fill)/i.test(html))
    out.push(
      'Drawings shown with <use> are not reached by the styles for their shapes, so they turn solid black. Put fill and stroke as attributes on the shapes inside <symbol>, for example fill="none" stroke="currentColor", and set color where they are used.',
    );
  if (EMOJI.test(pageText(body))) out.push("Remove the emoji.");
  const own = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(([, css]) => css!).join("\n");
  const inline = [...body.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map(([, css]) => css!).join(";");
  if (page !== html) {
    const moved = [
      ...`${own};${inline}`.matchAll(
        /(?:^|[\s;{])(position\s*:\s*(?:absolute|fixed|sticky)|margin[\w-]*\s*:[^;}]*?(?<![\w)])-\.?\d[^;}]*|transform\s*:[^;}]+|float\s*:[^;}]+)/gi,
      ),
    ].map(([, rule]) => rule!.trim());
    if (moved.length)
      out.push(
        `Remove these styles, which move things out of the tested layouts: ${[...new Set(moved)].slice(0, 6).join("; ")}.`,
      );
    const big = [...body.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi)].filter(
      ([svg]) => svg.length > 1200 || /<text\b/i.test(svg),
    );
    if (big.length) out.push("Remove the drawings. Only small line icons inside buttons and links may stay.");
    if (!/data-pattern=/i.test(body)) out.push("Build the page from the layouts in the guide.");
    const loose = [...body.matchAll(/<section\b[^>]*>/gi)]
      .filter(([tag]) => !/class=["'][^"']*\b(?:part|over|split|stack|frame|trio|band)\b/i.test(tag))
      .map(([tag]) => /data-section=["']([^"']+)/i.exec(tag)?.[1] ?? "one without a name");
    if (loose.length)
      out.push(
        `These sections are not built from a layout: ${loose.join(", ")}. Use the class names from the guide exactly, such as <section class="part"><div class="wrap">.`,
      );
  } else if (!/@media/i.test(html)) out.push("There is no layout for phones. Add one.");
  return out;
}
