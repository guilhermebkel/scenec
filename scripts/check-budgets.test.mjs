import { describe, expect, it } from "vitest";
import { BUDGETS_KIB, checkFontRules, checkImageSources, findOverBudget, measureSite, toBytes } from "./check-budgets.mjs";

const WOFF2_FIRST = "@font-face { font-family: X; font-display: swap; src: url(fonts/x.woff2) format(\"woff2\"); unicode-range: U+0000-00FF; }";
const PRELOAD = "<link rel=\"preload\" href=\"fonts/x.woff2\" as=\"font\" type=\"font/woff2\" crossorigin>";

describe("findOverBudget()", () => {
  it("names each category that is over its budget, and nothing else", () => {
    const sizes = { html: toBytes(BUDGETS_KIB.html) + 1, css: 1, js: 1, images: 1, fonts: 1 };

    expect(findOverBudget(sizes)).toStrictEqual([`html: ${toBytes(BUDGETS_KIB.html) + 1} bytes over the budget of ${toBytes(BUDGETS_KIB.html)}`]);
  });

  it("passes sizes at the budget", () => {
    const sizes = { html: toBytes(BUDGETS_KIB.html), css: 1, js: 1, images: 1, fonts: 1 };

    expect(findOverBudget(sizes)).toStrictEqual([]);
  });
});

describe("checkFontRules()", () => {
  it("passes a woff2 subset with unicode-range, font-display and a preload", () => {
    expect(checkFontRules(WOFF2_FIRST, PRELOAD)).toStrictEqual([]);
  });

  it("fails a font that is not woff2 first, has no subset or no swap", () => {
    const css = "@font-face { src: url(fonts/x.woff) format(\"woff\"); }";

    expect(checkFontRules(css, PRELOAD)).toStrictEqual([
      "first format is not woff2: fonts/x.woff",
      "no unicode-range (not a subset): fonts/x.woff",
      "no font-display: fonts/x.woff",
    ]);
  });

  it("fails a font loaded from Google Fonts and a page with no preload", () => {
    const html = "<link href=\"https://fonts.googleapis.com/css2?family=Poppins\" rel=\"stylesheet\">";

    expect(checkFontRules(WOFF2_FIRST, html)).toStrictEqual([
      "font: fonts.googleapis.com is an external request",
      "font: the critical font is not preloaded",
    ]);
  });
});

describe("checkImageSources()", () => {
  it("fails an image written inline as data:, and passes an image file", () => {
    expect(checkImageSources("<img src=\"kits/flat.webp\" alt=\"\">")).toStrictEqual([]);
    expect(checkImageSources("<img src=\"data:image/webp;base64,AAAA\" alt=\"\">")).toStrictEqual([
      "image: an image is inline (data:) in the HTML; put it in a file so the browser can cache it",
    ]);
  });
});

describe("measureSite()", () => {
  it("measures the landing page within every budget, with its fonts and images in files", () => {
    const site = measureSite();

    expect(findOverBudget(site.sizes)).toStrictEqual([]);
    expect(checkFontRules(site.css, site.html)).toStrictEqual([]);
    expect(checkImageSources(site.html)).toStrictEqual([]);
  });
});
