/**
 * The window a sponsor is added and changed in. A sponsor is a name, a logo and a few words, so there is no page to
 * write: one window holds all of it, and its buttons save and put it on the site in one step.
 */
import { Trash2, X } from "lucide-react";
import { useState } from "react";

import type { Picture } from "~/db/schema.ts";
import { EMPTY } from "~/lib/doc.ts";
import { newEntry, publishEntry, removeEntry, saveEntry, unpublishEntry } from "~/server/content.ts";

import { AddPhotos, Pic, StateTag } from "./content.tsx";
import { Button, Confirm, Field, Input, Modal, useAct } from "./ui.tsx";

export interface Sponsor {
  id: string;
  title: string;
  cover: Picture | null;
  link: string | null;
  tier: string | null;
  note: string | null;
  state: "draft" | "changed" | "scheduled" | "live";
}

/** `sponsor` is the one being changed, or nothing for a new one. */
export function SponsorEditor({
  token,
  sponsor,
  onClose,
}: {
  token: string;
  sponsor: Sponsor | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(sponsor?.title ?? "");
  const [logo, setLogo] = useState(sponsor?.cover ?? null);
  const [link, setLink] = useState(sponsor?.link ?? "");
  const [tier, setTier] = useState(sponsor?.tier ?? "");
  const [note, setNote] = useState(sponsor?.note ?? "");
  // A new one is made the first time it is saved, and kept from then on: a second try must not make a second one.
  const [id, setId] = useState(sponsor?.id ?? null);
  const [asking, setAsking] = useState(false);
  const onSite = !!sponsor && sponsor.state !== "draft";

  const save = useAct(
    async (publish: boolean) => {
      const mine = id ?? (await newEntry({ data: { token, kind: "sponsor" } })).id;
      setId(mine);
      await saveEntry({
        data: {
          token,
          kind: "sponsor",
          id: mine,
          draft: { title: name, summary: "", doc: EMPTY, cover: logo, link, tier, note },
        },
      });
      if (publish) await publishEntry({ data: { token, kind: "sponsor", id: mine } });
      return publish;
    },
    {
      done: (publish) =>
        !publish ? "Saved as a draft" : onSite ? "Your changes are on your site now." : "It is on your site now.",
      after: onClose,
    },
  );
  const takeOff = useAct(() => unpublishEntry({ data: { token, kind: "sponsor", id: id! } }), {
    done: "It is off your site. It is still here as a draft.",
    after: onClose,
  });
  const remove = useAct(() => removeEntry({ data: { token, kind: "sponsor", id: id! } }), {
    done: "Deleted",
    after: onClose,
  });
  const busy = save.isPending || takeOff.isPending || remove.isPending;
  const named = name.trim().length > 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={sponsor ? sponsor.title || "Sponsor" : "New sponsor"}
      footer={
        <>
          {id && (
            <Button
              look="ghost"
              aria-label="Delete this sponsor"
              icon={<Trash2 />}
              className="mr-auto"
              disabled={busy}
              onClick={() => setAsking(true)}
            />
          )}
          {onSite ? (
            <Button busy={takeOff.isPending} disabled={busy} onClick={() => takeOff.mutate(undefined)}>
              Take off the site
            </Button>
          ) : (
            <Button
              busy={save.isPending && save.variables === false}
              disabled={busy || !named}
              onClick={() => save.mutate(false)}
            >
              Save as a draft
            </Button>
          )}
          <Button
            look="primary"
            busy={save.isPending && save.variables === true}
            disabled={busy || !named}
            onClick={() => save.mutate(true)}
          >
            {onSite ? "Save changes" : "Put on your site"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {sponsor && <StateTag state={sponsor.state} />}
        <Field label="Name" error={save.problem("title")}>
          <Input value={name} maxLength={140} autoComplete="off" onChange={(event) => setName(event.target.value)} />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink-2">Logo</p>
          {logo ? (
            <div className="relative w-fit rounded-lg border border-line bg-white p-3">
              {/* Shown whole, on white, as a logo is on most sites: never cut to fit a shape. */}
              <Pic picture={logo} sizes="14rem" className="h-24 w-auto max-w-56 object-contain" />
              <Button
                aria-label="Remove the logo"
                icon={<X />}
                className="absolute top-1.5 right-1.5"
                onClick={() => setLogo(null)}
              />
            </div>
          ) : (
            <AddPhotos token={token} label="Add their logo" onAdd={setLogo} />
          )}
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            A PNG or JPEG file. It is shown whole, never cut to fit.
          </p>
        </div>
        <Field label="Website" hint="Their own website. Leave empty if they have none." error={save.problem("link")}>
          <Input
            value={link}
            maxLength={500}
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="https://"
            onChange={(event) => setLink(event.target.value)}
          />
        </Field>
        <Field label="Group" hint="Such as Business, Family or Gold" error={save.problem("tier")}>
          <Input value={tier} maxLength={80} onChange={(event) => setTier(event.target.value)} />
        </Field>
        <Field label="Note" hint="A few words shown with them, if you want any." error={save.problem("note")}>
          <Input value={note} maxLength={140} onChange={(event) => setNote(event.target.value)} />
        </Field>
      </div>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title="Delete this sponsor?"
        text={`It is removed from here${onSite ? " and from your site" : ""}. This cannot be undone.`}
        action="Delete"
        onConfirm={() => {
          remove.mutate(undefined);
          setAsking(false);
        }}
      />
    </Modal>
  );
}
