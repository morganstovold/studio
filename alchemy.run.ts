/**
 * Infrastructure for Studio (Alchemy v2).
 *
 *   bun run dev      # everything runs on this machine: local database, local files
 *   bun run deploy   # checks, then deploys the `prod` stage to studio.morgannstovold.com
 *
 * One app, two addresses. studio.morgannstovold.com is the dashboard, client pages and prototypes.
 * With SITE_DOMAIN=morgannstovold.com in .env the same app also answers there with the public page
 * and its enquiry form. Leave it out until that address has been released by whatever serves it now.
 *
 * Every outside service is optional. Connect them in Settings, which keeps the keys encrypted in the
 * database, or set them here through .env. Without a key, that feature is off.
 */
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as GitHub from "@alchemy.run/github";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

const APP_DOMAIN = "studio.morgannstovold.com";

/**
 * The whole studio address asks for sign-in, except what clients and outside services must reach:
 * client pages, prototype links, contact forms, Stripe's payment updates, and the files those pages
 * load. The app still checks sign-in itself on every private request, so leaving `/_serverFn` open
 * here does not open the CRM. The public address has no sign-in; the app answers only its page there.
 */
const OPEN_PATHS = [
  "/portal/*",
  "/c/*",
  "/api/submissions/*",
  "/api/stripe/*",
  // The site builder's deploy job. Each address checks SITES_KEY itself.
  "/api/sites/*",
  "/_serverFn/*",
  "/assets/*",
  "/favicon.svg",
  "/favicon.png",
  "/favicon.ico",
  "/apple-touch-icon.png",
];

export const DB = Cloudflare.D1.Database("DB", { migrations: "./migrations", primaryLocationHint: "wnam" });

/** Signed agreements and email attachments. */
export const Files = Cloudflare.R2.Bucket("Files");

/** Hands websites out for grading, one message each. See `gradeBatch` in src/server/prospects.server.ts. */
export const Grading = Cloudflare.Queues.Queue("Grading");

/** Encrypts the Gmail token and service keys at rest. Generated once and kept in Alchemy state. */
export const SecretKey = Alchemy.makeRandom("SecretKey");

const text = (name: string, fallback = "") => Config.String(name).pipe(Config.withDefault(fallback));
const secret = (name: string) => Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));

export const App = Cloudflare.Website.Vite(
  "App",
  Effect.gen(function* () {
    const { dev } = yield* Alchemy.AlchemyContext;
    const isProd = (yield* Alchemy.Stage) === "prod" && !dev;
    // Sign-in for the deployed CRM is Cloudflare Access. With ACCESS_TEAM and OWNER_EMAIL in .env, the
    // deploy makes both Access applications and tells the app how to check their tokens.
    const team = yield* text("ACCESS_TEAM");
    const ownerEmail = yield* text("OWNER_EMAIL");
    const gate =
      isProd && team && ownerEmail
        ? yield* Cloudflare.Access.Application("Gate", {
            type: "self_hosted",
            name: "Studio",
            domain: APP_DOMAIN,
            // A month, so a phone stays signed in.
            sessionDuration: "720h",
            policies: [{ decision: "allow", name: "Owner", include: [{ email: ownerEmail }] }],
          })
        : undefined;
    if (gate)
      yield* Cloudflare.Access.Application("Open", {
        type: "self_hosted",
        name: "Studio, open to clients",
        domain: `${APP_DOMAIN}${OPEN_PATHS[0]}`,
        destinations: OPEN_PATHS.map((path) => ({ type: "public" as const, uri: `${APP_DOMAIN}${path}` })),
        policies: [{ decision: "bypass", name: "Everyone", include: ["everyone"] }],
      });
    // The public address, once it is ours to serve. It gets Cloudflare's invisible check for its form.
    const siteDomain = isProd ? yield* text("SITE_DOMAIN") : "";
    const check = siteDomain
      ? yield* Cloudflare.Turnstile.Widget("EnquiryCheck", { domains: [siteDomain], mode: "invisible" })
      : undefined;
    // What lets the site pages start a deploy of a client site on GitHub. GitHub has no way to make a token for
    // us, so the deploy keeps the one this machine is already signed in with (`gh auth login`), checks it still
    // works on every deploy, and takes a fresh one if it was revoked. To hold a narrower token instead, one that can
    // only run Actions on the sites repository, put it in .env as SITES_GITHUB_TOKEN.
    const narrow = yield* secret("SITES_GITHUB_TOKEN");
    const github = isProd
      ? yield* GitHub.PersonalAccessToken("SitesDeploy", Redacted.value(narrow) ? { token: narrow } : {})
      : undefined;
    // Lets the site pages read, and only read, two things from Cloudflare: visitor counts, and whether a client's
    // www address is registered and has its certificate. Made by the deploy, like the GitHub token above.
    const reader = isProd
      ? yield* Effect.gen(function* () {
          const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;
          const token = yield* Cloudflare.ApiToken.AccountApiToken("ReadToken", {
            name: "studio reads analytics and hostnames",
            accountId,
            policies: [
              {
                effect: "allow",
                permissionGroups: ["Account Analytics Read"],
                resources: { [`com.cloudflare.api.account.${accountId}`]: "*" },
              },
              {
                effect: "allow",
                permissionGroups: ["Zone Read", "SSL and Certificates Read", "Analytics Read"],
                resources: {
                  [`com.cloudflare.api.account.${accountId}`]: { "com.cloudflare.api.account.zone.*": "*" },
                },
              },
            ],
          });
          return { accountId, token: token.value };
        })
      : undefined;
    return {
      main: "src/server.ts",
      // Always the same local address, so the Gmail redirect keeps working.
      dev: { port: 1440, strictPort: true },
      ...(isProd
        ? { domain: siteDomain ? { name: APP_DOMAIN, aliases: [siteDomain, `www.${siteDomain}`] } : APP_DOMAIN }
        : {}),
      compatibility: { flags: ["nodejs_compat"] },
      // Reads new mail. See `scheduled` in src/server.ts.
      crons: ["*/2 * * * *"],
      env: {
        DB,
        FILES: Files,
        GRADING: Grading,
        // Makes a prototype from start to finish, whether or not a window is open. See `PrototypeBuild`.
        BUILDS: Cloudflare.Workflow("PrototypeBuild", { className: "PrototypeBuild" }),
        // Draws a prototype so Claude can look at it. A real browser, also when running on this machine.
        BROWSER: Cloudflare.Browser("BROWSER"),
        SECRET_KEY: SecretKey,
        // Who may use the CRM: the developer locally, Cloudflare Access when deployed, otherwise nobody.
        AUTH: dev
          ? "dev:developer@localhost"
          : gate
            ? Output.interpolate`access:${team}:${gate.aud}`
            : text("AUTH", "off"),
        APP_URL: isProd ? `https://${APP_DOMAIN}` : text("APP_URL", "http://localhost:1440"),
        // While developing, site.localhost:1440 stands in for the public address.
        SITE_URL: siteDomain ? `https://${siteDomain}` : "http://site.localhost:1440",
        TURNSTILE_SITE_KEY: check ? check.sitekey : "",
        TURNSTILE_SECRET_KEY: check ? check.secret : Redacted.make(""),
        ANTHROPIC_API_KEY: secret("ANTHROPIC_API_KEY"),
        GOOGLE_CLIENT_ID: text("GOOGLE_CLIENT_ID"),
        GOOGLE_CLIENT_SECRET: secret("GOOGLE_CLIENT_SECRET"),
        STRIPE_SECRET_KEY: secret("STRIPE_SECRET_KEY"),
        STRIPE_WEBHOOK_SECRET: secret("STRIPE_WEBHOOK_SECRET"),
        // Shared with the site builder's repository and nowhere else. Empty means its addresses answer "not found".
        SITES_KEY: secret("SITES_KEY"),
        // Starts deploys in the sites repository. Empty while developing: the buttons then say so.
        SITES_GITHUB_TOKEN: github ? github.value : Redacted.make(""),
        SITES_REPO: text("SITES_REPO", "morganstovold/studio-sites"),
        CF_READ_TOKEN: reader ? reader.token : Redacted.make(""),
        CF_ACCOUNT_ID: reader ? reader.accountId : "",
      },
    };
  }).pipe(Effect.orDie),
);

export type WorkerEnv = Cloudflare.InferEnv<typeof App>;

export default Alchemy.Stack(
  "studio",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), GitHub.providers()),
    // Local work keeps its records in .alchemy, so running the app never touches the Cloudflare account.
    state: process.argv.includes("dev") ? Alchemy.localState() : Cloudflare.state(),
    secrets: Alchemy.Secrets.DotEnv(),
  },
  Effect.gen(function* () {
    const app = yield* App;
    const grading = yield* Grading;
    // Ten sites a batch, a few batches at once. A site that fails is marked by the app, so retries are rare.
    yield* Cloudflare.Queues.Consumer("GradingConsumer", {
      queueId: grading.queueId,
      scriptName: app.workerName,
      settings: { batchSize: 10, maxConcurrency: 5, maxRetries: 2, maxWaitTimeMs: 2000 },
    });
    return { urls: app.urls };
  }),
);
