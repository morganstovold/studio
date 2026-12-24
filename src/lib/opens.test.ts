import { expect, test } from "bun:test";

import { byAPerson, deviceOf, opensLine } from "./opens.ts";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// What an iPhone sends when Messages draws the card for a link.
const MESSAGES_CARD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0";

const request = (agent: string, more: Record<string, string> = {}) => new Headers({ "user-agent": agent, ...more });

test("a person opening the link is counted", () => {
  expect(byAPerson("GET", request(IPHONE))).toBe(true);
  expect(byAPerson("GET", request(CHROME))).toBe(true);
});

test("preview cards, scanners, crawlers and prefetches are not", () => {
  expect(byAPerson("GET", request(MESSAGES_CARD))).toBe(false);
  expect(byAPerson("GET", request("Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"))).toBe(false);
  expect(byAPerson("GET", request("Mozilla/5.0 (compatible; Googlebot/2.1)"))).toBe(false);
  expect(byAPerson("GET", request("curl/8.7.1"))).toBe(false);
  expect(byAPerson("GET", new Headers())).toBe(false);
  expect(byAPerson("HEAD", request(CHROME))).toBe(false);
  expect(byAPerson("GET", request(CHROME, { "sec-purpose": "prefetch;prerender" }))).toBe(false);
});

test("the device is named in plain words", () => {
  expect(deviceOf(IPHONE)).toBe("On an iPhone");
  expect(deviceOf(CHROME)).toBe("On a Windows computer");
  expect(deviceOf("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36")).toBe("On an Android phone");
});

test("the line for a screen", () => {
  const ago = (time: number) => `at ${time}`;
  expect(opensLine([], ago)).toBeNull();
  expect(opensLine([5], ago)).toBe("Opened once, at 5");
  expect(opensLine([9, 5, 2], ago)).toBe("Opened 3 times, last at 9");
});
