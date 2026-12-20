import { type FormEvent, useEffect, useRef, useState } from "react";

import { INTAKE_LIMITS } from "~/lib/intake.ts";

const NEEDS = ["A website", "An app or tool", "Fixes or updates", "Something else"];

const MB = 1_000_000;

/** The enquiry form. It sends to /api/intake, which turns it into a company and a task in Studio. */
interface Turnstile {
  render(
    into: HTMLElement,
    options: { sitekey: string; appearance: "interaction-only"; "error-callback"?: () => boolean },
  ): string;
  reset(widget: string): void;
  remove(widget: string): void;
}
const TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * Cloudflare's check that a person is sending the form. It works out of sight and adds its answer to
 * the form as a hidden field; a box only appears if Cloudflare decides it has to ask.
 */
function useHumanCheck(siteKey: string) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string>(undefined);
  useEffect(() => {
    if (!siteKey || !box.current) return;
    const into = box.current;
    let gone = false;
    const show = () => {
      const turnstile = (window as { turnstile?: Turnstile }).turnstile;
      if (gone || !turnstile || widget.current) return;
      widget.current = turnstile.render(into, {
        sitekey: siteKey,
        appearance: "interaction-only",
        "error-callback": () => true,
      });
    };
    let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = TURNSTILE;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", show);
    show();
    return () => {
      gone = true;
      script.removeEventListener("load", show);
      if (widget.current) (window as { turnstile?: Turnstile }).turnstile?.remove(widget.current);
      widget.current = undefined;
    };
  }, [siteKey]);
  /** An answer is good for one try, so a refused form needs a new one. */
  const again = () => {
    if (widget.current) (window as { turnstile?: Turnstile }).turnstile?.reset(widget.current);
  };
  return { box, again };
}

export function IntakeForm({ siteKey }: { siteKey: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [problem, setProblem] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const check = useHumanCheck(siteKey);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const photos = data.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    setProblem("");
    if (photos.length > INTAKE_LIMITS.photos) return setProblem(`Send up to ${INTAKE_LIMITS.photos} photos.`);
    if (photos.some((f) => f.size > INTAKE_LIMITS.photoBytes)) return setProblem("Each photo needs to be under 8 MB.");
    setState("sending");
    try {
      const response = await fetch("/api/intake", { method: "POST", body: data });
      if (response.ok) {
        setState("sent");
        // The form is far taller than the thank-you that replaces it, so bring that back into view.
        requestAnimationFrame(() => document.getElementById("form")?.scrollIntoView({ block: "start" }));
        return;
      }
      const answer = (await response.json().catch(() => null)) as { message?: string } | null;
      setProblem(answer?.message ?? "That did not send. Please try again, or email me.");
      check.again();
    } catch {
      setProblem("That did not send. Check your connection and try again.");
    }
    setState("idle");
  }

  if (state === "sent")
    return (
      <output className="sent">
        <h3 className="serif">Thank you. I have it now.</h3>
        <p>You will hear back by email within two working days. There is nothing else you need to do.</p>
      </output>
    );

  return (
    <form className="intake" onSubmit={(event) => void send(event)}>
      <fieldset>
        <legend>Your business</legend>
        <div className="pair">
          <label>
            <span>Business or organization name</span>
            <input name="business" required maxLength={120} autoComplete="organization" />
          </label>
          <label>
            <span>
              Town or city <i>optional</i>
            </span>
            <input name="city" maxLength={80} autoComplete="address-level2" />
          </label>
        </div>
        <div className="ask">
          <span id="ask-need">What can I help with?</span>
          <div className="choice" role="radiogroup" aria-labelledby="ask-need">
            {NEEDS.map((need, at) => (
              <label key={need}>
                <input type="radio" name="need" value={need} defaultChecked={at === 0} /> <span>{need}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="ask">
          <span id="ask-kind">Is it a business or a nonprofit?</span>
          <div className="choice" role="radiogroup" aria-labelledby="ask-kind">
            <label>
              <input type="radio" name="kind" value="business" defaultChecked /> <span>A business</span>
            </label>
            <label>
              <input type="radio" name="kind" value="charity" /> <span>A nonprofit</span>
            </label>
          </div>
        </div>
        <label>
          <span>
            Your current website <i>optional, leave empty if you have none</i>
          </span>
          <input name="website" maxLength={300} inputMode="url" autoComplete="url" placeholder="yourbusiness.com" />
        </label>
      </fieldset>

      <fieldset>
        <legend>What you want built</legend>
        <label>
          <span>What should it do for you?</span>
          <textarea
            name="wants"
            required
            rows={4}
            maxLength={4000}
            placeholder="For example: show our services and prices, let people book or call, look good on a phone"
          />
        </label>
        <label>
          <span>
            What do you not like about your current site? <i>optional</i>
          </span>
          <textarea name="dislikes" rows={3} maxLength={4000} />
        </label>
        <label>
          <span>
            Photos or a logo{" "}
            <i>
              optional, up to {INTAKE_LIMITS.photos}, JPEG, PNG or WebP, {INTAKE_LIMITS.photoBytes / MB} MB each
            </i>
          </span>
          <input
            type="file"
            name="photos"
            multiple
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => setChosen([...(event.currentTarget.files ?? [])].map((f) => f.name))}
          />
        </label>
        {chosen.length > 0 && (
          <p className="chosen">
            {chosen.length} chosen: {chosen.slice(0, INTAKE_LIMITS.photos).join(", ")}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>How to reach you</legend>
        <div className="pair">
          <label>
            <span>Your name</span>
            <input name="contact" required maxLength={120} autoComplete="name" />
          </label>
          <label>
            <span>Email</span>
            <input name="email" type="email" required maxLength={200} autoComplete="email" />
          </label>
        </div>
        <label>
          <span>
            Phone <i>optional</i>
          </span>
          <input name="phone" type="tel" maxLength={40} autoComplete="tel" />
        </label>
      </fieldset>

      {/* People never see this field. Only bots fill it in. */}
      <div className="trap" aria-hidden="true">
        <label>
          Leave this empty
          <input name="company_url" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {siteKey && <div ref={check.box} className="check" />}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="send">
        <button className="button" type="submit" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send it to me"}
        </button>
        <p>Used only to reply to you. Never shared or added to a mailing list.</p>
      </div>
    </form>
  );
}
