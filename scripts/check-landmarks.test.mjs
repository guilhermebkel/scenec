import { describe, expect, it } from "vitest";
import { checkLandmarks, checkSite } from "./check-landmarks.mjs";

const GOOD = [
  "<body>",
  "<a class=\"skip\" href=\"#top\">Skip to content</a>",
  "<header><a href=\"#top\">home</a></header>",
  "<main id=\"top\">",
  "<section id=\"what\" aria-labelledby=\"what-title\"><h2 id=\"what-title\">What</h2><img src=\"a.webp\" alt=\"A kit\"></section>",
  "</main>",
  "<footer>end</footer>",
  "</body>",
].join("\n");

describe("checkLandmarks()", () => {
  it("passes a page with a skip link first, one main, a header, a footer, labelled sections and image alt", () => {
    expect(checkLandmarks(GOOD)).toStrictEqual([]);
  });

  it("fails when the first focusable element of the body is not a link", () => {
    const html = GOOD.replace("<a class=\"skip\" href=\"#top\">Skip to content</a>", "<button type=\"button\">Menu</button>");

    expect(checkLandmarks(html)).toStrictEqual(["skip link: the first focusable element of the body must be a link"]);
  });

  it("fails when the first link is not a skip link", () => {
    const html = GOOD.replace("<a class=\"skip\" href=\"#top\">Skip to content</a>", "<a href=\"#what\">Jump</a>");

    expect(checkLandmarks(html)).toStrictEqual(["skip link: the first link must say skip (it says \"Jump\")"]);
  });

  it("fails a skip link that does not say skip, or that points to no id", () => {
    const html = GOOD.replace("<a class=\"skip\" href=\"#top\">Skip to content</a>", "<a class=\"skip\" href=\"#gone\">Go</a>");

    expect(checkLandmarks(html)).toStrictEqual([
      "skip link: the first link must say skip (it says \"Go\")",
      "skip link: #gone must point to an id of the page",
    ]);
  });

  it("fails a page with two main elements and no footer", () => {
    const html = GOOD.replace("<footer>end</footer>", "").replace("</main>", "</main><main>again</main>");

    expect(checkLandmarks(html)).toStrictEqual(["main: 2 found, expected 1", "footer: 0 found, expected 1"]);
  });

  it("fails a section with no label, and an image with no alt attribute", () => {
    const html = GOOD.replace("aria-labelledby=\"what-title\"", "").replace("alt=\"A kit\"", "");

    expect(checkLandmarks(html)).toStrictEqual([
      "section what: needs an aria-labelledby that names an id of the page",
      "img a.webp: needs an alt attribute (empty for decoration)",
    ]);
  });
});

describe("checkSite()", () => {
  it("passes the landing page of this repository", () => {
    expect(checkSite()).toStrictEqual([]);
  });
});
