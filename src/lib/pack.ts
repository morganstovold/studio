import type { Brief } from "./design.ts";
import { KIT, withoutKit } from "./kit.ts";
import type { PictureInfo } from "./prototype.ts";

/**
 * Everything the real site is built from, taken apart from one prototype: the theme, the shared layouts,
 * each section on its own, the pictures with where they came from, and the plan for the other pages.
 * A page made of the shared layouts comes apart cleanly, which is why prototypes are built that way.
 */
export interface Pack {
  readonly format: 1;
  readonly name: string;
  readonly version: number;
  readonly direction: string | null;
  readonly idea: string;
  readonly voice: string;
  /** The one thing a visitor should do, on every page. */
  readonly action: string;
  /** The pages the finished site will have. The prototype is the first. */
  readonly pages: readonly { readonly name: string; readonly purpose: string }[];
  readonly theme: {
    /** The address of the Google Fonts stylesheet, or nothing. */
    readonly fonts: string | null;
    /** Colors, type and shape, by name. Every page of the real site reads these. */
    readonly variables: Readonly<Record<string, string>>;
    /** The switches on <body> that set the look of every layout. */
    readonly look: Readonly<Record<string, string>>;
    /** The few rules this design adds to the layouts. */
    readonly css: string;
  };
  /** The shared layouts, the same for every site. */
  readonly layouts: string;
  /** What every page has around its sections. */
  readonly frame: {
    readonly strip: string;
    readonly header: string;
    readonly footer: string;
    readonly callbar: string;
  };
  readonly sections: readonly {
    readonly name: string;
    /** The layout it uses, which is the component it becomes. */
    readonly pattern: string;
    readonly html: string;
  }[];
  readonly pictures: readonly (PictureInfo & {
    readonly usedIn: readonly string[];
    /** Stock photos stand in for ones to take or ask for before the site goes live. */
    readonly replace: boolean;
  })[];
  /** Set when the page has a message form. The real site sends it to Studio, which keeps and forwards it. */
  readonly form?: {
    /** Where the form posts, with the site's own key from Studio in place of SITE_KEY. */
    readonly action: string;
    readonly fields: readonly string[];
    /** A hidden field people never see. Studio drops any message that fills it in. */
    readonly trap: string;
  };
  /** Facts and photos still to ask the organization for. */
  readonly missing: readonly string[];
}

const first = (html: string, pattern: RegExp) => pattern.exec(html)?.[0] ?? "";
const value = (tag: string, name: string) => new RegExp(`\\s${name}=["']([^"']*)`, "i").exec(tag)?.[1] ?? "";

export function packOf(input: {
  html: string;
  name: string;
  version: number;
  brief?: Brief | undefined;
  pictures: readonly PictureInfo[];
  missing: readonly string[];
}): Pack {
  const html = withoutKit(input.html);
  const style = /<style\b[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? "";
  const root = /:root\s*\{([^}]*)\}/.exec(style);
  const variables = Object.fromEntries(
    [...(root?.[1] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map(([, name, to]) => [name!, to!.trim()]),
  );
  const body = first(html, /<body\b[^>]*>/i);
  const look = Object.fromEntries([...body.matchAll(/\sdata-([\w-]+)=["']([^"']*)/g)].map(([, k, v]) => [k!, v!]));
  const sections = [...html.matchAll(/<(section)\b[^>]*\bdata-section=[^>]*>[\s\S]*?<\/\1>/gi)].map(([part]) => {
    const tag = first(part, /<section\b[^>]*>/i);
    return { name: value(tag, "data-section"), pattern: value(tag, "data-pattern"), html: part };
  });
  const usedIn = (n: number) => [
    ...sections.filter((s) => new RegExp(`\\bimage-${n}\\b`).test(s.html)).map((s) => s.name),
    ...(new RegExp(`\\bimage-${n}\\b`).test(first(html, /<header\b[\s\S]*?<\/header>/i)) ? ["header"] : []),
  ];
  return {
    format: 1,
    name: input.name,
    version: input.version,
    direction: input.brief?.direction ?? null,
    idea: input.brief?.idea ?? "",
    voice: input.brief?.voice ?? "",
    action: input.brief?.action ?? "",
    pages: input.brief?.pages ?? [],
    theme: {
      fonts:
        /<link\b[^>]*href=["'](https:\/\/fonts\.googleapis\.com[^"']+)/i.exec(html)?.[1]?.replaceAll("&amp;", "&") ??
        null,
      variables,
      look,
      css: (root ? style.replace(root[0], "") : style).trim(),
    },
    layouts: /<style\b[^>]*>([\s\S]*)<\/style>/i.exec(KIT)?.[1] ?? "",
    frame: {
      strip: first(html, /<div\b[^>]*class=["']strip["'][^>]*>[\s\S]*?<\/div>\s*<\/div>/i),
      header: first(html, /<header\b[\s\S]*?<\/header>/i),
      footer: first(html, /<footer\b[\s\S]*?<\/footer>/i),
      callbar: first(html, /<div\b[^>]*class=["']callbar["'][^>]*>[\s\S]*?<\/div>/i),
    },
    sections,
    pictures: input.pictures
      .map((p) => ({ ...p, usedIn: usedIn(p.n), replace: p.kind === "stock" }))
      .filter((p) => p.usedIn.length > 0),
    ...(/<form\b/i.test(html)
      ? { form: { action: "/api/submissions/SITE_KEY", fields: ["name", "email", "message"], trap: "company_url" } }
      : {}),
    missing: input.missing,
  };
}
