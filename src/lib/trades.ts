/**
 * What line of work a lead is in, and how well that line suits what Studio sells.
 *
 * The ranking is Morgan's, from the clients Studio has actually gone after: builders and the trades first, then law
 * firms and real estate, then other businesses a customer judges by how professional they look before they call.
 * A shop or a cafe can still be a lead, but it has to earn its place through everything else.
 *
 * A line of work is recognised from the place list's own label for the business when there is one, and otherwise
 * from the words in its name, which is all an older lead has.
 */

export interface Trade {
  readonly key: string;
  readonly label: string;
  /** Out of 25. */
  readonly points: number;
  readonly why: string;
}

interface Rule extends Trade {
  /** The place list's label for the business. */
  readonly leaf?: RegExp;
  /** Words in the name. */
  readonly name?: RegExp;
  /** The broad groups in which the name's words may be trusted. Anywhere, when left out. */
  readonly within?: readonly string[];
  /** Names that only look like this line of work. */
  readonly not?: RegExp;
}

const BUILDING = ["Home and trades", "Property and building", "Business services", "Industry and supply"];
const CARE = ["Health and care", "Beauty and wellness", "Business services"];

/** In order: the first rule that fits is the one used, so the narrow ones come before the broad. */
const RULES: readonly Rule[] = [
  {
    key: "law",
    label: "Law firm",
    points: 24,
    why: "People choose a lawyer by how established and trustworthy the firm looks, and one client is worth thousands.",
    leaf: /attorney|lawyer|law_firm|_law$|^law_|legal_service|estate_planning|bankruptcy|immigration_law|notary_and_legal/,
    name: /\b(law|attorneys?|lawyers?|llp|esq|legal|law ?offices?|law ?group|law ?firm)\b/i,
    not: /\b(lawn|law enforcement|legal ?shield|legal ?zoom|document (prep|assist))\b/i,
  },
  {
    key: "construction",
    label: "Construction and remodeling",
    points: 25,
    why: "Large jobs won on trust. Customers compare builders online, and photos of finished work do the selling.",
    leaf: /general_contractor|^contractor$|construction|home_builder|remodel|renovation|kitchen_and_bath|masonry|concrete|paving|excavat|foundation|drywall|framing|demolition|deck_and|patio|civil_engineer|building_contractor/,
    name: /\b(construction|constructors|builders?|building co|contractors?|contracting|remodel(ing|ers)?|renovations?|design[ -]?build|concrete|masonry|paving|excavat\w+|foundations?|framing|drywall|additions|kitchens?( (and|&) | ?& ?)baths?|home improvements?|restoration|custom homes|development)\b/i,
    within: BUILDING,
    not: /\b(supply|supplies|rental|rentals|equipment|materials|lumber|software|staffing|union|association|inspection)\b/i,
  },
  {
    key: "trades",
    label: "Home trades",
    points: 24,
    why: "Roofers, plumbers, electricians and the like are searched for and compared online, and each job pays well.",
    leaf: /roof|plumb|hvac|heating|air_condition|electrician|electrical|solar|landscap|tree_service|fenc|painting|painter|floor|window|garage_door|pool_|pool$|pest|cabinet|countertop|gutter|insulation|septic|irrigation|glass|carpet_install|siding|waterproof|water_damage|fire_damage|damage_restoration|chimney|paving|locksmith|appliance_repair|handyman|home_service|lawn|garden_service|well_drilling|water_heater|sewer/,
    name: /\b(roof(ing|ers)?|plumb(ing|ers?)|hvac|heating|air conditioning|cooling|electric(al|ians?)?|solar|landscap\w+|tree (service|care|experts?)|arborists?|fenc(e|es|ing)|paint(ing|ers)|floor(s|ing)?|hardwood|windows?|doors?|garage doors?|pools?|pest|termite|cabinet(s|ry)?|countertops?|granite|gutters?|insulation|septic|sprinklers?|irrigation|glass|siding|waterproofing|chimney|sewer|drain|rooter|mechanical|sheet metal|tile|stone|pavers|hardscap\w+|turf|awnings?|shutters|closets?)\b/i,
    within: ["Home and trades", "Property and building"],
    not: /\b(supply|supplies|store|outlet|warehouse|rental|rentals|wholesale|distribut\w+|manufactur\w+|school|academy)\b/i,
  },
  {
    key: "rentals",
    label: "Apartments, centers and storage",
    points: 7,
    why: "Most belong to an owner or a management company somewhere else, who decides about the website.",
    leaf: /^apartment|shopping_center|shopping_mall|mobile_home|self_storage|storage_facility|condominium|housing_complex|office_park/,
    name: /\b(apartments?|shopping center|plaza|town ?center|mobile home|self[- ]storage|mini[- ]storage|storage|villas?|condominiums?|senior apartments|manor|commons|square)\b/i,
    within: ["Property and building"],
  },
  {
    key: "realestate",
    label: "Real estate",
    points: 22,
    why: "Agents and brokerages are chosen by reputation and presentation, and their own site sets them apart from the portal listings.",
    leaf: /real_estate|realtor|property_management|mortgage_broker|commercial_real_estate|home_staging|escrow|title_company|apartment_agent/,
    name: /\b(realty|realtors?|real estate|brokers?|brokerage|properties|property management|homes? (team|group)|estates? (team|group))\b/i,
    within: ["Property and building", "Legal and finance", "Business services"],
    not: /\b(insurance|mortgage|loans?|lending|apartments?|storage|photograph\w+)\b/i,
  },
  {
    key: "design",
    label: "Architecture, engineering and design",
    points: 21,
    why: "Their site is their portfolio. A firm that designs for a living is judged on how its own site looks.",
    leaf: /architect|interior_design|landscape_architect|engineering_service|structural_engineer|surveyor|home_staging|design_service/,
    name: /\b(architects?|architecture|architectural|interiors?|interior design|engineers?|engineering|surveyors?|surveying|design (studio|group|associates))\b/i,
    within: ["Property and building", "Business services", "Home and trades", "Industry and supply"],
    not: /\b(software|web|graphic|sound|audio|recording|tattoo|hair|nail)\b/i,
  },
  {
    key: "dental",
    label: "Dental practice",
    points: 20,
    why: "Patients pick a dentist online, stay for years, and expect a practice to look modern and clean.",
    leaf: /dentist|dental|orthodont|endodont|periodont|oral_surgeon|prosthodont/,
    name: /\b(dental|dentistry|dentists?|orthodontics?|endodontics?|periodontics?|oral surgery|smiles?)\b/i,
    within: CARE,
    not: /\b(lab|laboratory|supply|supplies|insurance|school|assisting)\b/i,
  },
  {
    key: "medical",
    label: "Medical or wellness practice",
    points: 19,
    why: "Private practices compete for patients who look them up first: chiropractors, eye doctors, skin and surgery clinics.",
    leaf: /chiropract|optometr|ophthalmolog|physical_therap|dermatolog|plastic_surg|cosmetic_surg|medical_spa|med_spa|podiatr|audiolog|fertility|pediatric|doctor|physician|family_practice|urgent_care|acupunct|naturopath|orthoped|medical_center|medical_clinic|health_clinic|veterinar|animal_hospital/,
    name: /\b(chiropract\w+|optometr\w+|eye ?care|vision|physical therapy|dermatology|plastic surgery|cosmetic surgery|med(ical)? ?spa|podiatr\w+|audiology|hearing|pediatrics?|orthop(a)?edics?|medical group|family (medicine|practice)|veterinar\w+|animal hospital|pet hospital)\b/i,
    within: [...CARE, "Pets and animals"],
    not: /\b(supply|supplies|equipment|billing|insurance|school|transport\w*)\b/i,
  },
  {
    key: "finance",
    label: "Accounting, insurance and finance",
    points: 17,
    why: "Independent firms that win clients on trust. Many work by referral, so the site has to confirm what a referral said.",
    leaf: /accountant|accounting|bookkeep|tax_|financial_advis|financial_planning|wealth|insurance_agency|insurance$|investing|payroll|employee_benefit/,
    name: /\b(cpas?|accountan(ts?|cy)|accounting|bookkeeping|tax(es)?|financial|wealth|advisors?|insurance|benefits|associates|capital|investments?|planning)\b/i,
    within: ["Legal and finance"],
  },
  {
    key: "care",
    label: "Senior care, child care and funeral homes",
    points: 16,
    why: "Families research these carefully and choose on trust. Most are established and have staff.",
    leaf: /retirement_home|senior|assisted_living|nursing_home|home_health|hospice|day_care|preschool|child_care|montessori|funeral|mortuary|cremation|private_school/,
    name: /\b(senior (living|care)|assisted living|home ?care|hospice|memory care|preschool|montessori|child ?care|day ?care|learning center|funeral|mortuary|chapel|cremation|academy)\b/i,
    within: ["Health and care", "Classes and fitness", "Faith and community", "Business services"],
  },
  {
    key: "venues",
    label: "Venues, wineries and places to stay",
    points: 16,
    why: "People book these from what they see online, so photos and a good site turn straight into bookings.",
    leaf: /winery|vineyard|wedding|event_venue|venue|banquet|hotel|inn$|bed_and_breakfast|resort|lodge|golf|country_club|marina|campground|brewery|distillery|caterer|catering|event_planning|florist/,
    name: /\b(winery|vineyards?|cellars|estate|inn|hotel|resort|lodge|bed (and|&) breakfast|b&b|golf|country club|yacht club|marina|events?|weddings?|catering|banquet|brewery|brewing|distillery|florist|flowers)\b/i,
    within: ["Events and arts", "Places to stay", "Food and drink", "Classes and fitness", "Shops"],
  },
  {
    key: "service",
    label: "Cleaning, moving and other home services",
    points: 15,
    why: "Booked from a search, but smaller jobs and often very small firms.",
    leaf: /clean|janitor|maid|mover|moving|junk|hauling|carpet_clean|pressure_wash|upholster|locksmith|security_system|alarm/,
    name: /\b(clean(ing|ers)|janitorial|maids?|mov(ing|ers)|junk|hauling|pressure wash\w*|security|alarms?)\b/i,
    within: ["Home and trades", "Property and building", "Business services"],
  },
  {
    key: "auto",
    label: "Auto repair and body shops",
    points: 14,
    why: "Searched for when needed and chosen partly by reviews. An established shop with staff can pay, a one-bay shop cannot.",
    leaf: /auto|car_|vehicle|collision|body_shop|tire|transmission|smog|motorcycle|boat|rv_|towing|detailing/,
    name: /\b(auto(motive)?|collision|body shop|tires?|transmissions?|smog|motors?|car care|detailing|towing|marine|rv)\b/i,
    within: ["Cars and repair"],
  },
];

/** Where a lead lands when no rule names its work: the broad group it was filed under. */
const BY_GROUP: Record<string, Omit<Trade, "key">> = {
  "Home and trades": {
    label: "Home services",
    points: 20,
    why: "Work on people's homes, found by searching and compared online.",
  },
  "Property and building": {
    label: "Property and building",
    points: 19,
    why: "Building and property firms, judged on how established they look.",
  },
  "Legal and finance": {
    label: "Professional services",
    points: 17,
    why: "Professional firms that win clients on trust.",
  },
  "Health and care": {
    label: "Health and care",
    points: 17,
    why: "Patients and families look these up before they call.",
  },
  "Places to stay": {
    label: "Places to stay",
    points: 16,
    why: "Booked from what people see online.",
  },
  "Events and arts": {
    label: "Events and arts",
    points: 13,
    why: "Some sell on looks, many run on a small budget.",
  },
  "Cars and repair": { label: "Cars and repair", points: 13, why: "Searched for when needed." },
  "Pets and animals": {
    label: "Pets and animals",
    points: 13,
    why: "Owners look these up, but many are small.",
  },
  "Classes and fitness": {
    label: "Classes and fitness",
    points: 13,
    why: "Members join after looking online, but budgets are small.",
  },
  "Business services": {
    label: "Business services",
    points: 12,
    why: "Most of their work comes through relationships, not a search.",
  },
  "Industry and supply": {
    label: "Industry and supply",
    points: 11,
    why: "Work won through bids and relationships. A site matters to them mostly for hiring and credibility.",
  },
  "Food and drink": {
    label: "Food and drink",
    points: 11,
    why: "People check the menu and hours online, but margins are thin and most stay with a free page.",
  },
  "Beauty and wellness": {
    label: "Beauty and wellness",
    points: 10,
    why: "Booked through apps and social pages more than through a site of their own.",
  },
  Shops: { label: "Shops", points: 8, why: "A local shop rarely gains enough from a site to pay monthly for one." },
  "Faith and community": {
    label: "Faith and community",
    points: 8,
    why: "Run on donations and volunteers, with little to spend.",
  },
};

const OTHER: Trade = {
  key: "other",
  label: "Other",
  points: 10,
  why: "We do not know enough about what they do to say how much a site would bring them.",
};

/** Every line of work a lead can be filed under, best first, for filters. */
export const TRADES: readonly { key: string; label: string }[] = [
  ...RULES.toSorted((a, b) => b.points - a.points).map(({ key, label }) => ({ key, label })),
  ...Object.entries(BY_GROUP)
    .toSorted((a, b) => b[1].points - a[1].points)
    .map(([group, { label }]) => ({ key: groupKey(group), label })),
  { key: OTHER.key, label: OTHER.label },
];

function groupKey(group: string): string {
  return `group:${group.toLowerCase().replace(/[^a-z]+/g, "-")}`;
}

export function tradeOf(p: {
  readonly name?: string | null;
  readonly category?: string | null;
  readonly leaf?: string | null;
}): Trade {
  const name = p.name ?? "";
  const group = p.category ?? "";
  for (const rule of RULES) {
    if (rule.not?.test(name)) continue;
    const byLeaf = !!p.leaf && !!rule.leaf?.test(p.leaf);
    const byName = !!rule.name?.test(name) && (!rule.within || rule.within.includes(group));
    if (byLeaf || byName) return { key: rule.key, label: rule.label, points: rule.points, why: rule.why };
  }
  const broad = BY_GROUP[group];
  return broad ? { key: groupKey(group), ...broad } : OTHER;
}

export const tradeLabel = (key: string | null | undefined): string | undefined =>
  TRADES.find((one) => one.key === key)?.label;
