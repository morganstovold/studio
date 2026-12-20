import { PDFDocument, StandardFonts } from "pdf-lib";

import { agreementLines } from "../lib/agreement.ts";

/** Standard PDF fonts only know the Western character set. Swap what they cannot draw. */
const drawable = (text: string) =>
  text
    .normalize("NFC")
    // oxlint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7e\xa0-\xff“”‘’–—•…€™]/g, "?");

/** The signed agreement as a PDF: the exact text, then who accepted it and when. */
export async function signedPdf(body: string, record: readonly [string, string][]): Promise<Uint8Array> {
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
  write("Signature record", bold);
  for (const [label, value] of record) write(`${label}: ${value}`);
  return pdf.save();
}
