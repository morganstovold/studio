/**
 * What the client's content screens share: signing in, the page around every screen, photos and how they are added.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ImagePlus, Loader2, LogOut } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import type { Picture } from "~/db/schema.ts";
import { pictureSet, pictureSrc } from "~/lib/doc.ts";
import { addPicture, askCode, leave, enterCode } from "~/server/content.ts";

import { Button, cx, Field, Input, problemText, Tag, Textarea, toast, useAct } from "./ui.tsx";

/** The server says this when a screen needs a signed-in person. */
export const needsSignIn = (error: unknown) => problemText(error) === "Please sign in to continue.";

/** Pictures are read from Studio's own address on these screens. */
export const MEDIA = "/api/media";

/** Whose page it is and, for someone signed in, who they are and the way out. */
export function Whose({
  token,
  me,
  children,
}: {
  token: string;
  me: { name: string; role: string };
  children: ReactNode;
}) {
  const out = useAct(() => leave(), { after: () => window.location.assign(`/portal/${token}`) });
  if (me.role === "link") return <p className="truncate text-muted">{children}</p>;
  return (
    <p className="flex min-w-0 items-center gap-2 text-muted">
      <span className="truncate">{me.role === "studio" ? "You, from Studio" : me.name}</span>
      <button
        type="button"
        disabled={out.isPending}
        onClick={() => out.mutate(undefined)}
        className="shrink-0 underline decoration-line-2 underline-offset-4 hover:text-ink"
      >
        Sign out
      </button>
    </p>
  );
}

/** Email, then the six-digit code sent to it. There is no password to forget. */
export function SignIn({ token, name, studio }: { token: string; name: string; studio: string }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const queries = useQueryClient();
  const ask = useAct(() => askCode({ data: { token, email } }), { after: () => setSent(true) });
  const enter = useAct(() => enterCode({ data: { token, email, code } }), {
    after: () => void queries.invalidateQueries(),
  });
  return (
    <div className="portal grid min-h-dvh place-items-center bg-sunken px-4 py-10">
      <main className="w-full max-w-sm">
        <p className="text-center font-serif text-lg">{studio}</p>
        <section className="mt-6 rounded-2xl bg-raised p-6 shadow-card">
          <h1 className="text-lg font-semibold">Sign in to {name}</h1>
          {!sent ? (
            <form
              className="mt-4 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                ask.mutate(undefined);
              }}
            >
              <p className="text-sm leading-relaxed text-ink-2">
                Type your email address and we will send you a code. There is no password.
              </p>
              <Field label="Your email">
                <Input
                  type="email"
                  autoComplete="email"
                  required
                  // oxlint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-10!"
                />
              </Field>
              <Button type="submit" look="primary" busy={ask.isPending} className="h-10! w-full">
                Email me a code
              </Button>
            </form>
          ) : (
            <form
              className="mt-4 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                enter.mutate(undefined);
              }}
            >
              <p className="text-sm leading-relaxed text-ink-2">
                If <b className="font-medium text-ink">{email}</b> is on this account, a six-digit code is on its way.
                It can take a minute. Check your spam folder too.
              </p>
              <Field label="Code">
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  maxLength={7}
                  required
                  // oxlint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  className="h-12! text-center text-2xl! tracking-[0.3em]"
                />
              </Field>
              <Button type="submit" look="primary" busy={enter.isPending} className="h-10! w-full">
                Sign in
              </Button>
              <div className="flex justify-between text-sm">
                <button type="button" className="text-muted underline" onClick={() => setSent(false)}>
                  Use another address
                </button>
                <button
                  type="button"
                  className="text-muted underline"
                  disabled={ask.isPending}
                  onClick={() => ask.mutate(undefined, { onSuccess: () => toast("A new code is on its way") })}
                >
                  Send a new code
                </button>
              </div>
            </form>
          )}
        </section>
        <p className="mt-4 text-center text-xs leading-relaxed text-muted">
          Not on this account? Ask an owner at {name} to add you, or reply to any email from {studio}.
        </p>
      </main>
    </div>
  );
}

/** The page around a content screen: where you are, the way back, and who is signed in. */
export function Frame({
  token,
  back,
  title,
  me,
  actions,
  wide,
  children,
}: {
  token: string;
  back?: { to: "/portal/$token" | "/portal/$token/content"; label: string };
  title: ReactNode;
  me?: { name: string; role: string } | undefined;
  actions?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const out = useAct(() => leave(), { after: () => window.location.assign(`/portal/${token}`) });
  return (
    <div className="portal min-h-dvh bg-sunken">
      <header className="sticky top-0 z-20 border-b border-line bg-raised/95 backdrop-blur">
        <div
          className={cx(
            "mx-auto flex min-h-14 items-center gap-x-2 px-4 py-2 sm:gap-x-3",
            wide ? "max-w-[92rem]" : "max-w-3xl",
          )}
        >
          {back && (
            <Link
              to={back.to}
              params={{ token }}
              className="-ml-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-ink-2 hover:bg-hover"
            >
              <ArrowLeft className="size-4" />
              {back.label}
            </Link>
          )}
          {/* On a phone the actions need the whole bar: the title is on the page itself, and sign out is one step back. */}
          <div className={cx("min-w-0 flex-1 truncate font-semibold", !!actions && "invisible sm:visible")}>
            {title}
          </div>
          {actions}
          {me && (
            <div className={cx("items-center gap-1 text-sm text-muted", actions ? "hidden sm:flex" : "flex")}>
              <span className="hidden sm:inline">{me.role === "studio" ? "You, from Studio" : me.name}</span>
              <Button
                look="ghost"
                aria-label="Sign out"
                busy={out.isPending}
                icon={<LogOut />}
                onClick={() => out.mutate(undefined)}
              />
            </div>
          )}
        </div>
      </header>
      {children}
    </div>
  );
}

const STATE = {
  draft: ["gray", "Draft"],
  changed: ["amber", "Changes not published"],
  scheduled: ["blue", "Scheduled"],
  live: ["green", "On your site"],
} as const;
export const StateTag = ({ state }: { state: keyof typeof STATE }) => (
  <Tag tone={STATE[state][0]} dot>
    {STATE[state][1]}
  </Tag>
);

/** One uploaded picture, sized for where it sits. */
export function Pic({ picture, sizes, className }: { picture: Picture; sizes: string; className?: string }) {
  return (
    <img
      src={pictureSrc(MEDIA, picture)}
      srcSet={pictureSet(MEDIA, picture)}
      sizes={sizes}
      width={picture.width}
      height={picture.height}
      alt={picture.alt}
      loading="lazy"
      decoding="async"
      className={className}
    />
  );
}

/** Sends photos three at a time and hands each back as it is ready. One that fails is named and skipped. */
export async function sendPhotos(
  token: string,
  files: File[],
  each: (picture: Picture, done: number, total: number) => void,
): Promise<void> {
  let done = 0;
  const queue = [...files];
  const failed: string[] = [];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const form = new FormData();
      form.set("token", token);
      form.set("file", file);
      try {
        const picture = await addPicture({ data: form });
        each(picture, ++done, files.length);
      } catch (error) {
        done++;
        failed.push(problemText(error));
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (failed.length)
    toast(failed.length === 1 ? failed[0]! : `${failed.length} photos could not be added. ${failed[0]}`, true);
}

/** A button and a drop area for adding photos. */
export function AddPhotos({
  token,
  many,
  label,
  onAdd,
  className,
}: {
  token: string;
  many?: boolean;
  label: string;
  onAdd: (picture: Picture) => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const take = async (list: FileList | File[] | null) => {
    const files = [...(list ?? [])].filter(
      (file) => file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name),
    );
    if (!files.length) return;
    const chosen = many ? files : files.slice(0, 1);
    setProgress(chosen.length === 1 ? "Adding the photo…" : `Adding 1 of ${chosen.length}…`);
    await sendPhotos(token, chosen, (picture, done, total) => {
      onAdd(picture);
      if (done < total) setProgress(`Adding ${done + 1} of ${total}…`);
    });
    setProgress(null);
  };
  return (
    // The label is the button: a click anywhere on it opens the file chooser, and a drop is the same act by mouse.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <label
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void take(event.dataTransfer.files);
      }}
      className={cx(
        "flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center text-sm transition-colors",
        over ? "border-accent bg-accent/5" : "border-line-2 hover:bg-hover",
        className,
      )}
    >
      {progress ? <Loader2 className="size-5 animate-spin text-muted" /> : <ImagePlus className="size-5 text-muted" />}
      <span className="font-medium">{progress ?? label}</span>
      {!progress && (
        <span className="text-xs text-muted">
          {many ? "Choose photos, or drop them here" : "Choose a photo, or drop one here"}
        </span>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*,.heic,.heif"
        multiple={!!many}
        disabled={!!progress}
        className="sr-only"
        onChange={(event) => {
          void take(event.target.files).then(() => {
            if (input.current) input.current.value = "";
          });
        }}
      />
    </label>
  );
}

/** The two things written about a photo. The description is required before it can be published. */
export function PhotoWords({ picture, onChange }: { picture: Picture; onChange: (next: Picture) => void }) {
  return (
    <div className="space-y-2">
      <Textarea
        rows={2}
        aria-label="Describe this photo"
        placeholder="What is in this photo? A few words help Google and people who cannot see it"
        value={picture.alt}
        maxLength={250}
        onChange={(event) => onChange({ ...picture, alt: event.target.value })}
        className="text-sm!"
      />
      <Input
        aria-label="Caption"
        placeholder="Caption, shown under the photo (optional)"
        value={picture.caption ?? ""}
        maxLength={200}
        onChange={(event) => {
          const { caption: _old, ...rest } = picture;
          onChange(event.target.value ? { ...rest, caption: event.target.value } : rest);
        }}
        className="text-sm!"
      />
    </div>
  );
}
