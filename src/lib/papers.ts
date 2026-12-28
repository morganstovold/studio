/**
 * The two papers a contracted photographer signs: one agreement that covers every job, signed once, and a release
 * for each shoot that hands the finished photos to the client. The home page promises a client owns their photos,
 * and that promise is only true once the release for their shoot is signed.
 *
 * Both are printed with lines to sign on. The signed paper is kept by you; Studio records the day it was signed.
 *
 * The photos are handed over by assignment, never called "work made for hire": in California that phrase alone can
 * make the person who commissions the work an employer.
 */

export const PAPERS_VERSION = "2026-12 draft 1";

export interface PaperValues {
  readonly studio: string;
  readonly studioAddress: string;
  readonly studioEmail: string;
  readonly photographer: string;
}

export interface ReleaseValues extends PaperValues {
  readonly client: string;
  readonly shoot: string;
  /** The day and place in plain words, or empty when not yet known. */
  readonly when: string;
  readonly place: string;
  readonly photos: number;
  /** The fee as "$350", or empty when none was recorded. */
  readonly fee: string;
}

const fill = (template: string, values: Record<string, string>) =>
  template.replaceAll(/\{\{([a-z ]+)\}\}/g, (_, name: string) => values[name] ?? `[${name}]`);

const AGREEMENT = `PHOTOGRAPHER AGREEMENT

This agreement is between {{studio}} (“Studio”), {{studio address}}, and {{photographer}} (“Photographer”). It starts on the day the Photographer signs it and covers every job the Photographer takes from the Studio.

The short version
The Studio offers you photo jobs for its clients, one at a time, at a flat fee agreed before each job. You shoot, edit and deliver the finished photos. You are paid within 7 days of delivering them and signing the release for that shoot. The client owns the finished photos. You may show them in your own portfolio. You run your own business and are free to work for anyone else. This summary is for convenience. The sections below are the agreement.

1. How jobs work
The Studio builds websites for local businesses and arranges photo shoots for them. When it has a job, it offers it to the Photographer in writing with the client, the place, the day and time, the shot list, the number of finished photos, the delivery date and the fee. A job is booked when the Photographer accepts it in writing. Neither side has to offer or accept any job, and the Studio does not promise any amount of work.

2. The work
The Photographer will arrive on time, bring their own equipment, follow the shot list as far as the day allows, and treat the client, its staff and its customers with courtesy. The Photographer decides how to do the work.
The Photographer will deliver the finished, edited photos as full-size JPEG files within 5 business days of the shoot, unless the job says otherwise, by the upload link or shared folder the Studio gives. The Photographer will keep the original camera files for 90 days after delivery in case a photo needs to be redone.
If the client or the Studio reasonably finds that the photos do not cover the shot list, the Photographer will re-edit them, or reshoot what was missed at a time that suits everyone, without a further fee.

3. Payment
The fee for each job is the flat amount agreed for it. It covers the shoot, travel, editing and delivery. Other costs are paid only if the Studio agreed to them in writing beforehand.
The Studio pays the fee within 7 days after the finished photos are delivered and the release for that shoot is signed, by the method the two sides have agreed.
The Photographer is responsible for their own taxes. The Photographer will give the Studio a completed IRS Form W-9 before the first payment. The Studio reports what it pays as the law requires.

4. Moving or cancelling a job
Either side may move or cancel a booked job without charge by telling the other at least 48 hours before it starts. If the Studio or the client cancels with less notice, the Studio pays half the fee. If the weather or something else outside anyone’s control stops the shoot, it is moved without charge.
If the Photographer cannot attend, they will tell the Studio as soon as they know. The Photographer will not send someone else in their place without the Studio’s written agreement.

5. Who owns the photos
For each job, once the fee is paid, the Photographer assigns to the client named for that job all rights in the finished photos delivered for it, including copyright, everywhere and for good. The client may use, crop, edit and publish them anywhere, without credit and without further payment. The Photographer signs a short release for each shoot that confirms this. If the assignment cannot take effect for any reason, the Photographer instead gives that client an exclusive, lasting, worldwide licence, free of further payment, to do the same.
The Photographer may show the delivered photos in their own portfolio, website and social media as examples of their work, unless the Studio says in writing for a given job that the client has asked otherwise. The Photographer will not sell them, license them to anyone else, or offer them as stock.
The Studio may use the delivered photos to build and look after the client’s website and may show them in its own portfolio.
Photos that were taken but not delivered stay with the Photographer and will not be published or given to anyone without the client’s agreement.
The Photographer confirms that the photos will be their own original work and that nothing in them will be copied from someone else.

6. People and places
The client arranges permission from its staff and from anyone else who will be in the photos. The Photographer will not photograph a person who asks not to be, and will not photograph a child unless the Studio has confirmed that a parent or guardian agreed. The Photographer will follow the client’s safety rules on its premises and on job sites.
The Photographer will keep private what they learn about a client’s business that is not public, and what the Studio charges its clients.

7. Independent business
The Photographer runs their own business. They are not the Studio’s employee, partner or agent, receive no benefits from it, and may not sign anything on its behalf. They are free to work for anyone else, including the Studio’s clients. The Photographer is responsible for their own equipment, insurance, licences and helpers.

8. Responsibility
Each side is responsible for the harm caused by its own carelessness. The Photographer is responsible for damage they cause at a client’s premises. Apart from that, neither side is liable to the other for lost profits or other indirect losses, and the Studio’s total liability for a job is limited to the fee for that job. These limits do not apply where the law does not allow them.

9. Ending this agreement
Either side may end this agreement at any time by telling the other in writing. A job already booked is still done and paid for, or moved or cancelled under section 4. Sections 3, 5, 6 and 8 continue for the jobs already done.

10. General
California law applies. Any court case about this agreement will be brought in Solano County, California, in small claims court where the claim qualifies.
Email and text messages count as writing. Notices go to the Studio at {{studio email}} and to the Photographer at the address or number they last gave the Studio.
This document, the written details of each job and the release for each shoot are the whole agreement. Changes must be in writing and accepted by both sides. If one part cannot be enforced, the rest still applies.
The Studio accepts this agreement by sending it to the Photographer and booking a first job.

Studio contact: {{studio email}}
Version: {{version}}`;

const RELEASE = `PHOTO RELEASE

Photographer: {{photographer}}
Studio: {{studio}}, {{studio address}}
Client: {{client}}
Shoot: {{shoot}}{{when}}{{place}}
Photos: the {{photos}} delivered to the Studio for this shoot, as listed by file name in the Studio’s records.

1. The photos go to the Client
In exchange for {{fee}}, the Photographer assigns to the Client all rights in the Photos, including copyright, everywhere and for good. The assignment takes effect when the fee is paid. The Client may use, crop, edit and publish the Photos anywhere, without credit and without further payment.
If this assignment cannot take effect for any reason, the Photographer instead gives the Client an exclusive, lasting, worldwide licence, free of further payment, to do the same.

2. What the Studio and the Photographer may still do
The Studio may use the Photos to build and look after the Client’s website and may show them in its own portfolio.
The Photographer may show the Photos in their own portfolio, website and social media as examples of their work, unless the Studio has said in writing that the Client asked otherwise. The Photographer will not sell them, license them to anyone else, or offer them as stock.

3. The Photographer’s word
The Photographer confirms that they took the Photos, that the Photos are their own original work, that nobody else has been given rights in them, and that they have the right to sign this release.

4. General
California law applies. This release is part of the Photographer’s agreement with the Studio. Signing by typing a name, or on paper, counts the same.

Studio contact: {{studio email}}
Version: {{version}}`;

/** The agreement a photographer signs once, with their name and the studio's details written in. */
export const photographerAgreement = (v: PaperValues): string =>
  fill(AGREEMENT, {
    studio: v.studio,
    "studio address": v.studioAddress || "[Studio address]",
    "studio email": v.studioEmail || "[Studio email]",
    photographer: v.photographer,
    version: PAPERS_VERSION,
  });

/** The release for one shoot. What is not yet known is left out rather than written as a blank. */
export const photoRelease = (v: ReleaseValues): string =>
  fill(RELEASE, {
    studio: v.studio,
    "studio address": v.studioAddress || "[Studio address]",
    "studio email": v.studioEmail || "[Studio email]",
    photographer: v.photographer,
    client: v.client,
    shoot: v.shoot,
    when: v.when ? `, ${v.when}` : "",
    place: v.place ? `, at ${v.place}` : "",
    photos: v.photos === 1 ? "one finished photo" : v.photos > 0 ? `${v.photos} finished photos` : "finished photos",
    fee: v.fee ? `the fee of ${v.fee} for this shoot` : "the fee agreed for this shoot",
    version: PAPERS_VERSION,
  });
