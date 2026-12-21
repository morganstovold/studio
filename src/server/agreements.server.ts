import { PDFDocument, StandardFonts } from "pdf-lib";

import { agreementLines } from "../lib/agreement.ts";

/** Standard PDF fonts only know the Western character set. Swap what they cannot draw. */
const drawable = (text: string) =>
  text
    .normalize("NFC")
    // oxlint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7e\xa0-\xff“”‘’–—•…€™]/g, "?");

/**
 * The agreement as a PDF: the exact text, then who accepted it and when. Before anyone has signed, it ends with
 * lines to sign on instead, so it can be printed, read with a lawyer and sent back.
 */
export async function signedPdf(
  body: string,
  record: readonly [string, string][],
  blankFor?: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const size = 10;
  const line = 14;
  const margin = 60;
  let page = pdf.addPage([612, 792]);
  let y = 792 - margin;

  const write = (text: string, face = font) => {
    const words = drawable(text).split(" ");
    let row = "";
    const put = () => {
      if (y < margin) {
        page = pdf.addPage([612, 792]);
        y = 792 - margin;
      }
      page.drawText(row, { x: margin, y, size, font: face });
      y -= line;
      row = "";
    };
    for (const word of words) {
      const next = row ? `${row} ${word}` : word;
      if (face.widthOfTextAtSize(next, size) > 612 - margin * 2 && row) put();
      row = row ? `${row} ${word}` : word;
    }
    put();
  };

  for (const [at, l] of agreementLines(body).entries())
    write(l.text, at === 0 || l.strong || /^\d+\. .{2,50}$/.test(l.text) ? bold : font);
  y -= line;
  if (blankFor !== undefined) {
    write("Signature", bold);
    write(`Signed for: ${blankFor}`);
    for (const label of ["Full name", "Signature", "Date"]) {
      y -= line;
      write(`${label}: ${"_".repeat(48)}`);
    }
    return pdf.save();
  }
  write("Signature record", bold);
  for (const [label, value] of record) write(`${label}: ${value}`);
  return pdf.save();
}

/** What a stored signed copy is called when it is downloaded. */
const ENDING: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/**
 * One agreement as a file to download. A signed one is the copy that was kept; one still waiting is made on the
 * spot with lines to sign on.
 */
export async function agreementFile(
  agreement: { body: string; fileKey: string | null; status: string },
  company: string,
  files: R2Bucket,
): Promise<Response | null> {
  const stored = agreement.fileKey ? await files.get(agreement.fileKey) : null;
  if (agreement.status === "signed" && !stored) return null;
  const type = stored?.httpMetadata?.contentType ?? "application/pdf";
  const name = `${stored ? "signed-agreement" : "agreement"}.${ENDING[type] ?? "pdf"}`;
  const body = stored ? stored.body : await signedPdf(agreement.body, [], company);
  return new Response(body as BodyInit, {
    headers: {
      "content-type": ENDING[type] ? type : "application/octet-stream",
      "content-disposition": `attachment; filename="${name}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
