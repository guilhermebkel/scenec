import { describe, expect, it } from "vitest";
import { isExternalUrl, readAttribute, readIds, readLocalReferences, readVisibleText } from "./site-html.mjs";

describe("readVisibleText()", () => {
  it("drops scripts, styles and inline SVG, and decodes the entities that matter", () => {
    const html = "<style>p{}</style><p>Tom &amp; Jerry &lt;3</p><script>var x = 1;</script><svg><path/></svg>";

    expect(readVisibleText(html)).toBe("Tom & Jerry <3");
  });
});

describe("readAttribute()", () => {
  it("reads one attribute of an open tag and returns undefined when it is missing", () => {
    const tag = "<a class=\"skip\" href=\"#top\">";

    expect(readAttribute(tag, "href")).toBe("#top");
    expect(readAttribute(tag, "rel")).toBeUndefined();
  });
});

describe("readIds()", () => {
  it("collects every id of the page", () => {
    expect([...readIds("<main id=\"top\"><h2 id=\"report-title\">x</h2></main>")]).toStrictEqual(["top", "report-title"]);
  });
});

describe("readLocalReferences()", () => {
  it("lists images, scripts, links and the url() of the styles, but not the code of the scripts", () => {
    const html = [
      "<style>@font-face{src:url(fonts/a.woff2)}</style>",
      "<img src=\"showcase.webp\" alt=\"\">",
      "<link rel=\"manifest\" href=\"manifest.webmanifest\">",
      "<script>const text = \"url(not-a-file.png)\";</script>",
    ].join("\n");

    expect(readLocalReferences(html)).toStrictEqual(["showcase.webp", "manifest.webmanifest", "fonts/a.woff2"]);
  });
});

describe("isExternalUrl()", () => {
  it("tells a URL of another host from a path of the site", () => {
    expect(isExternalUrl("https://example.test/a.png")).toBe(true);
    expect(isExternalUrl("//cdn.test/a.js")).toBe(true);
    expect(isExternalUrl("a.png")).toBe(false);
  });
});
