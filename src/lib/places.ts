/** Turns the open Overture Maps list of places into leads, leaving out the ones that would never be clients. */

/** The kinds of business we sell to, and how much a better website usually brings each one, out of 15. */
export const BUSINESS: Record<string, number> = {
  "Home and trades": 15,
  "Health and care": 14,
  "Legal and finance": 13,
  "Industry and supply": 13,
  "Places to stay": 13,
  "Property and building": 12,
  "Cars and repair": 11,
  "Events and arts": 11,
  "Classes and fitness": 11,
  "Pets and animals": 11,
  "Food and drink": 10,
  "Business services": 10,
  "Faith and community": 10,
  "Beauty and wellness": 9,
  Shops: 9,
};
export const BUSINESS_CATEGORIES = Object.keys(BUSINESS);

/** Public bodies, national services, places with nobody to sell to, and other web studios. */
const NOT_CLIENTS =
  /^(atm|bank.*|credit_union|fueling_station|gas_station|convenience_store|money_transfer.*|post_office|package_locker|rental_kiosk|elementary_school|middle_school|high_school|school|college_university|education_office|library|web_designer|marketing_agency|advertising_agency|software_development|information_technology_company|telecommunications_service|apartment|military_site|government_office|town_hall|police.*|fire_department|public_utility|electric_utility_provider|train_station|bus_station|park|playground|beach|hiking_trail|memorial_site|mobile_home_park|shopping_mall|fast_food_restaurant|vending_machine|parking|ev_charging_station|labor_union|political_organization|public_health_clinic)$/;
const NOT_CLIENT_GROUPS =
  /^(geographic_entities|park|historic_site|public_utility|government_office|public_safety_service|military_site|fueling_station|convenience_store|warehouse_club_store|discount_store|shopping_mall|telecommunications_service|recreational_trail_or_path|memorial_site|education_office|library|stadium_arena)$/;

/** Work that is most often one person. They stay only when their website shows there is more to them. */
export const OFTEN_ONE_PERSON =
  /^(nail_salon|barber|hair_salon|beauty_salon|skin_care_and_makeup|massage_therapy|life_coach|handyman|session_photography_service|photography_service|event_photography_service|spiritual_advising|food_truck|personal_trainer|tattoo_and_piercing|acupuncture|notary_public|art_gallery|music_production|home_service|lifestyle_services|mortgage_broker|business_consulting|psychotherapy|counseling)$/;

const BY_LEAF: readonly [RegExp, string][] = [
  [/veterinar|^pet_|animal|kennel|groomer/, "Pets and animals"],
  [
    /retirement_home|senior|assisted|day_care|preschool|child_care|funeral|home_health|counsel|pharmacy|optic/,
    "Health and care",
  ],
  [/attorney|_law$|law_|legal|account|tax_|insurance|financ|mortgage|trusts|loans|bookkeep/, "Legal and finance"],
  [
    /manufactur|wholesal|distribut|freight|truck|machine_shop|metal_|industrial|warehouse|laborator|chemical|crane|supplier|b2b|packag/,
    "Industry and supply",
  ],
  [
    /plumb|electrician|hvac|roof|contractor|landscap|painting|carpent|floor|garage_door|pest|locksmith|clean|janitor|window|glass|carpet|cabinet|tree_|fenc|pool|excavat|mover|garbage|junk|building_supply|hardware|nursery_and_garden|appliance_repair|handyman|propane|solar|septic/,
    "Home and trades",
  ],
  [
    /architect|engineer|interior_design|property_management|real_estate|apprais|construction|self_storage|storage/,
    "Property and building",
  ],
  [/event|wedding|party|venue|music_|theat|gallery|museum|winery|brewery|art_/, "Events and arts"],
];
const BY_GROUP: Record<string, string> = {
  home_service: "Home and trades",
  building_or_construction_service: "Property and building",
  real_estate_service: "Property and building",
  housing_or_property_service: "Property and building",
  storage_facility: "Property and building",
  design_service: "Property and building",
  legal_service: "Legal and finance",
  financial_service: "Legal and finance",
  b2b_service: "Industry and supply",
  agricultural_service: "Industry and supply",
  environmental_or_ecological_service: "Industry and supply",
  shipping_or_delivery_service: "Industry and supply",
  vehicle_service: "Cars and repair",
  vehicle_dealer: "Cars and repair",
  personal_or_beauty_service: "Beauty and wellness",
  wellness_service: "Beauty and wellness",
  animal_or_pet_service: "Pets and animals",
  sport_or_fitness_facility: "Classes and fitness",
  sport_or_recreation_club: "Classes and fitness",
  place_of_worship: "Faith and community",
  religious_organization: "Faith and community",
  social_or_community_service: "Faith and community",
  civic_organization: "Faith and community",
  alcoholic_beverage_venue: "Food and drink",
  food_service: "Food and drink",
};
const BY_TOP: Record<string, string> = {
  food_and_drink: "Food and drink",
  shopping: "Shops",
  health_care: "Health and care",
  lodging: "Places to stay",
  arts_and_entertainment: "Events and arts",
  sports_and_recreation: "Classes and fitness",
  education: "Classes and fitness",
  lifestyle_services: "Beauty and wellness",
  cultural_and_historic: "Faith and community",
  community_and_government: "Faith and community",
};

/** The kind of business, or nothing when it is not one we would sell to. */
export function categoryFor(hierarchy: readonly string[] | null | undefined): string | undefined {
  const leaf = hierarchy?.at(-1);
  if (!hierarchy || !leaf || hierarchy.some((h) => NOT_CLIENT_GROUPS.test(h)) || NOT_CLIENTS.test(leaf))
    return undefined;
  if (
    hierarchy[0] === "services_and_business" ||
    hierarchy[0] === "shopping" ||
    hierarchy[0] === "lifestyle_services"
  ) {
    const named = BY_LEAF.find(([pattern]) => pattern.test(leaf));
    if (named) return named[1];
  }
  if (/retirement_home|preschool|day_care/.test(leaf)) return "Health and care";
  return BY_GROUP[hierarchy[1] ?? ""] ?? BY_TOP[hierarchy[0]!] ?? "Business services";
}

/** Pages on someone else's service. A business that only has one of these has no website of its own. */
const BORROWED =
  /(^|\.)(facebook|fb|instagram|twitter|x|tiktok|youtube|youtu|linkedin|pinterest|yelp|google|goo|g|apple|yahoo|linktr|booksy|vagaro|styleseat|schedulicity|glossgenius|fresha|mindbodyonline|doordash|ubereats|grubhub|toasttab|opentable|clover|order|menufy|square|squareup|etsy|ebay|amazon|shopify|airbnb|vrbo|tripadvisor|booking|expedia|hotels|thumbtack|angi|angieslist|homeadvisor|houzz|nextdoor|bbb|yellowpages|mapquest|foursquare|healthgrades|zocdoc|psychologytoday|findlaw|avvo|justia|zillow|realtor|redfin|eventbrite|meetup|patreon|gofundme|paypal|bit|beacons|carrd|chamberofcommerce|patch|groupon|buildzoom|manta|loopnet|apartments|care|indeed|signupgenius|teamunify|swimtopia)\.(com|me|co|ee|ly|net|org|be|gl|gle|page|us|link|tv)$|(^|\.)(canva\.link|square\.site|business\.site|wixsite\.com|weebly\.com|godaddysites\.com|myshopify\.com|blogspot\.com|wordpress\.com|sites\.google\.com|webnode\.page|site123\.me|negocio\.site|tinyurl\.com|t\.co|rb\.gy|is\.gd|cutt\.ly|ow\.ly|lnkd\.in|calendly\.com|beacons\.ai|msha\.ke|campsite\.bio|linkin\.bio|hopp\.bio|tr\.ee|wa\.me|cccv\.me|yelp\.to|giv\.li|band\.us|hub\.biz|qmenu\.us|myyp\.com|wix\.com)$/;
/** Branches and agents of national companies, whose website is decided somewhere else. */
const CORPORATE =
  /^(agents?|locations?|local|stores?|branches|usbranches|restaurants?|find|offices|shop|order|www2|dealers?)\.|(^|\.)(remax|kw|coldwellbanker.*|century21.*|compass|bhhs.*|exprealty|sothebysrealty|allstate|statefarm|farmers|nationwide|geico|progressive|libertymutual|edwardjones|hrblock|jacksonhewitt|libertytax|wellsfargo|chase|bankofamerica|usbank|bmo|valero|chevron.*|shell|arco|76|exxon|starbucks|mcdonalds|subway|burgerking|tacobell|wendys|dominos|pizzahut|papamurphys|jiffylube|valvoline|midas|autozone|napaonline|oreillyauto|firestone.*|goodyear|walmart|target|costco|safeway|cvs|walgreens|riteaid|raleys|homedepot|lowes|acehardware|marriott|hilton|bestwestern|choicehotels|wyndhamhotels|ihg|motel6|super8|uhaul|publicstorage|extraspace|cubesmart|ups|fedex|usps|westernunion|coinstar|libertyx|bluerhino|redbox|enterprise|hertz|avis|budget|kaiserpermanente|sutterhealth|davita|questdiagnostics|labcorp|planetfitness|anytimefitness|orangetheory|greatclips|supercuts|sportclips|kindercare|brighthorizons|gnc|7-eleven|verizon.*|t-mobile|att|xfinity|comcast|goarmy|marines|navy|kfc|ihop|bk|cpk|tcby|gap|jcp|rh|zara|lush|lids|tumi|kay|saje|aaa|adt|bcbs|ubs|dish|bjs|aus|sgs|bdo|nfp)\.com$/;

const FRANCHISE =
  /\b(state farm|farmers insurance|allstate|re\/?max|keller williams|coldwell banker|century 21|berkshire hathaway|edward jones|h&r block|farm bureau|servpro|molly maid|mr\.? rooter|roto-?rooter)\b/i;

export function hostName(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const { hostname } = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return hostname.includes(".") ? hostname.toLowerCase().replace(/^www\./, "") : undefined;
  } catch {
    return undefined;
  }
}

export interface Place {
  readonly id: string;
  readonly names?: { readonly primary?: string | null } | null;
  readonly taxonomy?: { readonly hierarchy?: readonly string[] | null } | null;
  readonly confidence?: number | null;
  readonly operating_status?: string | null;
  readonly websites?: readonly string[] | null;
  readonly emails?: readonly string[] | null;
  readonly phones?: readonly string[] | null;
  readonly brand?: {
    readonly names?: { readonly primary?: string | null } | null;
    readonly wikidata?: string | null;
  } | null;
  readonly addresses?:
    | readonly {
        readonly freeform?: string | null;
        readonly locality?: string | null;
        readonly postcode?: string | null;
        readonly region?: string | null;
      }[]
    | null;
}

export interface FoundPlace {
  readonly placeId: string;
  readonly name: string;
  readonly kind: "charity" | "business";
  readonly category: string;
  /** The list's own, finer label for what the business does. */
  readonly leaf: string;
  readonly solo: boolean;
  readonly website: string | null;
  readonly host: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly city: string;
  readonly confidence: number;
  /** How many addresses share this website. */
  readonly places: number;
}
export interface Sifted {
  readonly keep: readonly FoundPlace[];
  readonly skipped: { readonly chains: number; readonly noWebsite: number; readonly notClients: number };
}

const phoneOf = (raw: string | undefined) => {
  const us = /^\+?1?(\d{3})(\d{3})(\d{4})$/.exec((raw ?? "").replace(/[^\d+]/g, ""));
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : (raw?.slice(0, 40) ?? null);
};

/** Keeps open, independent organizations of one city, one lead for each website. */
export function sift(rows: readonly Place[], city: string, state: string, withoutWebsite: boolean): Sifted {
  const skipped = { chains: 0, noWebsite: 0, notClients: 0 };
  const byHost = new Map<string, { best: FoundPlace; spots: Set<string> }>();
  const bare: FoundPlace[] = [];
  for (const row of rows) {
    const address = row.addresses?.[0];
    const name = row.names?.primary?.trim();
    if (!name || address?.locality?.trim().toUpperCase() !== city.trim().toUpperCase()) continue;
    if (address.region && address.region !== `US-${state.toUpperCase()}`) continue;
    const hierarchy = row.taxonomy?.hierarchy;
    const category = categoryFor(hierarchy);
    const closed = row.operating_status && row.operating_status !== "open";
    if (!category || closed || (row.confidence ?? 0) < 0.6) {
      skipped.notClients++;
      continue;
    }
    const site = row.websites?.find((w) => {
      const host = hostName(w);
      return host && !BORROWED.test(host);
    });
    const host = hostName(site) ?? null;
    if (
      /^(retired|closed|moved|vacant|for (sale|lease|rent))$|\((permanently )?(closed|retired|moved)\)/i.test(
        name.trim(),
      )
    ) {
      skipped.notClients++;
      continue;
    }
    if (FRANCHISE.test(name) || row.brand?.wikidata || row.brand?.names?.primary || (host && CORPORATE.test(host))) {
      skipped.chains++;
      continue;
    }
    if (host && /\.(gov|mil|edu)$|\.[a-z]{2}\.us$/.test(host)) {
      skipped.notClients++;
      continue;
    }
    if (!host && !withoutWebsite) {
      skipped.noWebsite++;
      continue;
    }
    const leaf = hierarchy!.at(-1)!;
    const place: FoundPlace = {
      placeId: row.id,
      name: name.slice(0, 200),
      kind: /place_of_worship|religious|charity|social_or_community|civic_org|museum|youth_org|conservation_org/.test(
        hierarchy!.join(" "),
      )
        ? "charity"
        : "business",
      category,
      leaf,
      solo: OFTEN_ONE_PERSON.test(leaf),
      // The front page, whatever page the list happens to point at.
      website: host ? new URL(/^https?:/i.test(site!) ? site! : `https://${site}`).origin : null,
      host,
      phone: phoneOf(row.phones?.[0]),
      email: row.emails?.[0]?.toLowerCase().slice(0, 200) ?? null,
      address:
        [address.freeform, city, `${state.toUpperCase()} ${(address.postcode ?? "").slice(0, 5)}`.trim()]
          .filter(Boolean)
          .join(", ") || null,
      city,
      confidence: row.confidence ?? 0,
      places: 1,
    };
    if (!host) {
      bare.push(place);
      continue;
    }
    const spot = (address.freeform ?? "").toLowerCase();
    const same = byHost.get(host);
    if (!same) byHost.set(host, { best: place, spots: new Set([spot]) });
    else {
      same.spots.add(spot);
      if (place.confidence > same.best.confidence) same.best = place;
    }
  }
  const keep: FoundPlace[] = [];
  for (const { best, spots } of byHost.values()) {
    // Four or more addresses in one town is a directory, a broker or a chain, not one local client.
    if (spots.size >= 4) skipped.chains++;
    else keep.push({ ...best, places: spots.size });
  }
  return { keep: [...keep, ...bare], skipped };
}

/** A name without the parts that differ between lists, to match the same organization in both. */
export const plainName = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\b(the|inc|incorporated|llc|corp|corporation|co|company|foundation|of|and|for|a)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
