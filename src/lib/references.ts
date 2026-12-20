/**
 * Sites the studio owner holds up as the standard for a trade. The art director is shown them before it decides
 * a look, because a page is judged against the best of its own trade and not against other studios' work. They
 * are photographed live, so nothing of theirs is kept. Add a trade by adding a line.
 */
export interface Standard {
  /** Shown as pictures. The first three are used. */
  readonly sites: readonly string[];
  /** What those sites do, in words, so the standard holds even when no picture could be taken. */
  readonly playbook: string;
}

const HOME_SERVICES: Standard = {
  sites: ["https://call.bonney.com/", "https://www.ghac.com/ac-repair/", "https://brodypennell.com/"],
  playbook: `The best home-service sites look clean, bright and exact, like a company with uniforms and new vans. A white or very pale ground, or a deep navy one, with one brand color and one warm accent for the button that books a visit. Rounded corners, soft cards and light shadows are this trade's own language, and so are small line icons beside short promises. The opening does five things at once: says what they fix and where, shows their own crew or van, gives the phone number as a button beside a second button to book, shows proof at a glance (star ratings with the count, years in business, license number), and makes one offer with a price from their own site, such as a tune-up price or an amount off, set as a card. Below it come a band of trust marks in one row, the services as tidy cards with an icon or a photo each, how a visit goes in three or four numbered steps, real reviews with the star count, financing or a membership if their site has one, and the towns they serve. Nothing shouts: the type is confident and the colors are few. Use only prices, ratings, counts and offers their own site states.`,
};

/** What every reference the studio owner chose has in common, whatever the trade. It is added to each standard. */
const CRAFT = `What all of the studio owner's references share, and what makes them look expensive:
- Photography carries the page. The opening is one large, well-lit photo, or a headline beside one, never a block of flat color with a small picture in it. Photos are big, cropped with intent, and often set in a grid or strip of several.
- A restrained palette: a ground of white, cream or near black, dark ink, and one accent used sparingly for the main button and a few small things. Whole sections alternate between the light ground and the dark one, not between bright colors.
- Type with a clear voice and real contrast in size: a very large headline, small quiet body text, and plenty of empty space around both. Headlines are short.
- Small finishing details used consistently: a short label or number above a heading, a pill-shaped button with an arrow, thin dividing lines, figures set large in a row, reviews as cards with stars, a row of questions that open, and often the name set enormous across the foot of the page.
- Sections differ from each other in layout: a full-width photo, then words beside a picture, then a grid, then a dark band, so scrolling never feels like the same block repeated.
- Generous spacing. Nothing is cramped, and nothing is boxed that does not need a box.`;

const FOOD: Standard = {
  sites: ["https://www.paputmenorca.com/"],
  playbook: `The best restaurant sites are appetite first: a full-screen photo of the food, close and warm, with a short headline in heavy condensed capitals or a huge wordmark over it, and one button to book a table or see the menu. Dark, warm grounds with cream sections between them. A strip or grid of dish photos with names and prices from their own menu, the room and the people cooking, opening hours and the address, reviews with stars set as cards over a photo, and a close that says the table is waiting. A band of words running across the page between sections is at home here.`,
};

const LEGAL: Standard = {
  sites: [],
  playbook: `The best law and finance sites look composed and expensive. Either a serif headline on a pale warm ground with one deep color such as burgundy or navy, or heavy condensed capitals on near black with cream. A calm photo of the people or the city they work in, sometimes in black and white. Practice areas as a numbered list or a few cards, large figures only when their site states them, the partners with names and roles, questions that open, and one clear way to ask for a consultation. Nothing playful, no bright colors, wide margins.`,
};

const HEALTH: Standard = {
  sites: [],
  playbook: `The best dental and health sites feel light, clean and kind. White with a pale blue or other soft tint, deep navy ink, large friendly photos of smiling people with heavily rounded corners, and rounded pill buttons to book an appointment in the header and the opening. A light sans-serif, or one with a few words in an italic serif, set large with a lot of air. Services as a short list that opens or as soft cards, ratings and patient numbers only as their site states them, one large review beside a portrait, then hours, address and phone. Never clinical, never dark.`,
};

const BUILDING: Standard = {
  sites: [],
  playbook: `The best builders', remodelers' and architects' sites lead with the work: a large photo of a finished building or room, a short confident headline in heavy condensed capitals or a clean sans-serif, and one orange, yellow or other warm accent on cream, with dark sections between. Their process as three or four numbered steps, a list of services where one is picked out, featured projects as large photos with a name and a few facts beside each, figures such as years and projects only when their site states them, reviews with stars, and questions that open. It should feel solid and exact.`,
};

const COMMUNITY: Standard = {
  sites: [],
  playbook: `The best charity and community sites are warm and hopeful, led by faces: large photos of the people they serve, a headline about what changes because of them, and one bright accent on a deep ground or a pale one. Their real figures set large, programs as cards with a photo each, stories from people, the team, a clear way to give or get involved in the header, the opening and the close, and their name set very large at the foot.`,
};

const PLACES: Standard = {
  sites: ["https://www.elmridgecc.com/", "https://clubcharlestown.com.au/"],
  playbook: `The best clubs, venues and places to stay sell the place itself: a full-screen photo or aerial view with the name set very large over it, often in an elegant serif, on deep green, cream or another color taken from the grounds. A slim line above the header for hours or a welcome, two clear actions such as book a table and ask about membership or events, then what you can do there as large photo cards, what is on, and how to find them.`,
};

const STANDARDS: Readonly<Record<string, Standard>> = {
  "Home and trades": HOME_SERVICES,
  "Cars and repair": HOME_SERVICES,
  "Property and building": BUILDING,
  "Industry and supply": BUILDING,
  "Food and drink": FOOD,
  "Legal and finance": LEGAL,
  "Business services": LEGAL,
  "Health and care": HEALTH,
  "Beauty and wellness": HEALTH,
  "Pets and animals": HEALTH,
  "Faith and community": COMMUNITY,
  "Places to stay": PLACES,
  "Events and arts": PLACES,
  "Classes and fitness": PLACES,
};

/** Every business gets the shared craft. One whose trade has no standard of its own gets that alone. */
export const standardFor = (category: string | null | undefined): Standard => {
  const own = category ? STANDARDS[category] : undefined;
  return { sites: own?.sites ?? [], playbook: own ? `${own.playbook}\n\n${CRAFT}` : CRAFT };
};
