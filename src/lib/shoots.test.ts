import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { photographerAgreement, photoRelease } from "./papers.ts";
import {
  crc32,
  formState,
  formThreshold,
  photoName,
  uniqueNames,
  type ZipEntry,
  zipLength,
  zipStream,
} from "./shoots.ts";

const bytesOf = (text: string) => new TextEncoder().encode(text);
const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      // In two pieces, as a bucket would send a large file.
      controller.enqueue(bytes.subarray(0, 3));
      controller.enqueue(bytes.subarray(3));
      controller.close();
    },
  });

test("crc32 matches the published check value, whole or in pieces", () => {
  expect(crc32(bytesOf("123456789"))).toBe(0xcbf43926);
  expect(crc32(bytesOf("6789"), crc32(bytesOf("12345")))).toBe(0xcbf43926);
  expect(crc32(new Uint8Array())).toBe(0);
});

test("only finished photos are taken from a delivery", () => {
  expect(photoName("Shoot/Final/IMG_0012.JPG")).toBe("IMG_0012.JPG");
  expect(photoName("__MACOSX/Shoot/._IMG_0012.JPG")).toBeUndefined();
  expect(photoName("Shoot/.DS_Store")).toBeUndefined();
  expect(photoName("Shoot/IMG_0012.CR3")).toBeUndefined();
  expect(photoName("Shoot/clip.mov")).toBeUndefined();
});

test("two files with one name are told apart", () => {
  expect(uniqueNames(["a.jpg", "A.jpg", "b.jpg", "a.jpg"])).toEqual(["a.jpg", "A (2).jpg", "b.jpg", "a (3).jpg"]);
});

test("the 1099 threshold follows the year", () => {
  expect(formThreshold(2025)).toBe(600_00);
  expect(formThreshold(2026)).toBe(2000_00);
  expect(formState(1400_00, 2026)).toBe("clear");
  expect(formState(1500_00, 2026)).toBe("near");
  expect(formState(2000_00, 2026)).toBe("due");
});

test("a streamed zip opens with the system's own unzip and holds the same bytes", async () => {
  const files = [
    { name: "IMG_0001.jpg", data: bytesOf("the first photo, pretend") },
    { name: "IMG_0001.jpg", data: bytesOf("a second file with the same name") },
    { name: "café front.jpg", data: bytesOf("x".repeat(70_000)) },
  ];
  const entries: ZipEntry[] = files.map((file) => ({
    name: file.name,
    bytes: file.data.length,
    crc: crc32(file.data),
    at: Date.UTC(2027, 0, 14, 10, 30),
    body: async () => streamOf(file.data),
  }));
  const made = new Uint8Array(await new Response(zipStream(entries)).arrayBuffer());
  expect(made.length).toBe(zipLength(entries));

  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  writeFileSync(join(dir, "album.zip"), made);
  const tested = Bun.spawnSync(["unzip", "-t", join(dir, "album.zip")]);
  expect(tested.exitCode).toBe(0);
  // The Mac's own unzip command cannot write a name with an accent; Finder's opener, which clients use, can.
  if (process.platform !== "darwin") return;
  expect(Bun.spawnSync(["ditto", "-x", "-k", join(dir, "album.zip"), join(dir, "out")]).exitCode).toBe(0);
  expect(readFileSync(join(dir, "out", "IMG_0001.jpg"))).toEqual(Buffer.from(files[0]!.data));
  expect(readFileSync(join(dir, "out", "IMG_0001 (2).jpg"))).toEqual(Buffer.from(files[1]!.data));
  expect(readFileSync(join(dir, "out", "café front.jpg")).length).toBe(70_000);
});

test("an empty album is still a zip", async () => {
  const made = new Uint8Array(await new Response(zipStream([])).arrayBuffer());
  expect(made.length).toBe(22);
  expect(zipLength([])).toBe(22);
});

describe("the photographer's papers", () => {
  const who = { studio: "Stovold Studio", studioAddress: "1 Main St", studioEmail: "a@b.c", photographer: "Sam Lee" };
  test("the agreement fills every field and never calls the work made for hire", () => {
    const text = photographerAgreement(who);
    expect(text).not.toMatch(/\{\{|\[\w/);
    expect(text).toContain("Sam Lee");
    expect(text.toLowerCase()).not.toContain("for hire");
  });
  test("the release names the client and leaves out what is not known", () => {
    const base = { ...who, client: "Harbor Cafe", shoot: "Spring menu", when: "", place: "", photos: 0, fee: "" };
    const bare = photoRelease(base);
    expect(bare).toContain("Shoot: Spring menu\n");
    expect(bare).toContain("the fee agreed for this shoot");
    const full = photoRelease({ ...base, when: "January 14, 2027", place: "the cafe", photos: 25, fee: "$350" });
    expect(full).toContain("Shoot: Spring menu, January 14, 2027, at the cafe");
    expect(full).toContain("the 25 finished photos delivered");
    expect(full).toContain("the fee of $350 for this shoot");
    expect(full).not.toMatch(/\{\{|\[\w/);
  });
});
