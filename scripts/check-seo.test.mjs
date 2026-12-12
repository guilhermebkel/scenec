import { describe, expect, it } from "vitest";
import { checkJsonLd, checkLlms, checkPage, checkRobots, checkSitemap, checkSite, pageUrl, readPngSize } from "./check-seo.mjs";

const ORIGIN = "https://example.test";
const FILLER = "scenec draws a scene from a short YAML file and checks what it drew in plain text. ".repeat(8);
const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${ORIGIN}/#website`, "url": `${ORIGIN}/`, "publisher": { "@id": `${ORIGIN}/#author` } },
    { "@type": "Person", "@id": `${ORIGIN}/#author`, "name": "Author" },
    { "@type": "SoftwareApplication", "@id": `${ORIGIN}/#app`, "name": "app", "author": { "@id": `${ORIGIN}/#author` } },
    { "@type": "FAQPage", "@id": `${ORIGIN}/#faq`, "mainEntity": [{ "@type": "Question", "name": "Does it need a GPU?" }] },
  ],
});
const GOOD_PAGE = [
  "<!doctype html>",
  "<html lang=\"en\">",
  "<head>",
  "<title>scenec: AI illustration from a YAML scene</title>",
  "<meta name=\"description\" content=\"scenec compiles a YAML scene into an SVG and tells your AI, in text, what it drew and what is wrong with it.\">",
  "<meta name=\"robots\" content=\"index, follow, max-image-preview:large\">",
  `<link rel="canonical" href="${ORIGIN}/">`,
  "<meta property=\"og:type\" content=\"website\">",
  "<meta property=\"og:site_name\" content=\"scenec\">",
  "<meta property=\"og:title\" content=\"scenec\">",
  "<meta property=\"og:description\" content=\"scenec compiles a scene.\">",
  `<meta property="og:url" content="${ORIGIN}/">`,
  `<meta property="og:image" content="${ORIGIN}/og.png">`,
  "<meta property=\"og:image:width\" content=\"1200\">",
  "<meta property=\"og:image:height\" content=\"630\">",
  "<meta property=\"og:image:alt\" content=\"A scene.\">",
  "<meta property=\"og:locale\" content=\"en_US\">",
  "<meta name=\"twitter:card\" content=\"summary_large_image\">",
  "<meta name=\"twitter:title\" content=\"scenec\">",
  "<meta name=\"twitter:description\" content=\"scenec compiles a scene.\">",
  `<meta name="twitter:image" content="${ORIGIN}/og.png">`,
  "<link rel=\"manifest\" href=\"manifest.webmanifest\">",
  `<script type="application/ld+json">${JSON_LD}</script>`,
  "</head>",
  "<body>",
  "<main>",
  "<h1>Your AI draws.</h1>",
  `<p>${FILLER}</p>`,
  "<p>Does it need a GPU? <a href=\"https://github.com/example/scenec\" rel=\"noopener\" target=\"_blank\">Read more</a></p>",
  "</main>",
  "</body>",
  "</html>",
].join("\n");
const MANIFEST = "{\"name\":\"scenec\",\"icons\":[{\"src\":\"apple-touch-icon.png\"}]}";
const helpers = (overrides = {}) => ({
  hasFile: () => true,
  readText: () => MANIFEST,
  readSize: () => ({ width: 1200, height: 630 }),
  ...overrides,
});
const problemsOf = (html, overrides) => checkPage({ html, file: "index.html", origin: ORIGIN, helpers: helpers(overrides) });

describe("checkPage()", () => {
  it("passes a page that meets every rule", () => {
    expect(problemsOf(GOOD_PAGE)).toStrictEqual([]);
  });

  it("fails a page with two h1, no lang and a short title", () => {
    const html = GOOD_PAGE.replace("<html lang=\"en\">", "<html>").replace("<main>", "<main><h1>Again</h1>").replace("scenec: AI illustration from a YAML scene", "scenec");

    expect(problemsOf(html)).toStrictEqual([
      "html lang: missing",
      "h1: must be exactly one",
      "title: 6 characters, expected 10-65",
    ]);
  });

  it("fails a noindex page and a canonical that is not the page URL", () => {
    const html = GOOD_PAGE.replace("index, follow, max-image-preview:large", "noindex, follow").replace(`href="${ORIGIN}/">\n<meta property="og:type"`, "href=\"https://other.test/\">\n<meta property=\"og:type\"");

    expect(problemsOf(html)).toStrictEqual([
      "robots meta: noindex and nosnippet are not allowed on this page",
      `canonical: must be ${ORIGIN}/, got https://other.test/`,
      "og:url: must equal the canonical URL",
    ]);
  });

  it("fails a missing Open Graph or Twitter key", () => {
    const html = GOOD_PAGE.replace("<meta property=\"og:locale\" content=\"en_US\">", "").replace("<meta name=\"twitter:title\" content=\"scenec\">", "");

    expect(problemsOf(html)).toStrictEqual(["og:locale: missing", "twitter:title: missing"]);
  });

  it("fails a share image that is not a 1200 by 630 PNG", () => {
    expect(problemsOf(GOOD_PAGE, { readSize: () => ({ width: 1200, height: 600 }) })).toStrictEqual([
      `og:image: ${ORIGIN}/og.png is not a 1200x630 PNG`,
    ]);
  });

  it("fails a link to a file that is not in the site, and a link that opens a tab without noopener", () => {
    const html = GOOD_PAGE.replace("rel=\"noopener\" target=\"_blank\"", "target=\"_blank\"").replace("manifest.webmanifest", "missing.webmanifest");

    expect(problemsOf(html, { hasFile: (path) => path !== "missing.webmanifest" })).toStrictEqual([
      "reference: missing.webmanifest has no file in site/",
      "link: https://github.com/example/scenec opens a new tab without rel=\"noopener\"",
    ]);
  });

  it("fails a page whose static text is too short", () => {
    const html = GOOD_PAGE.replace(FILLER, "Short.");

    expect(problemsOf(html)).toStrictEqual([
      "main: 51 characters of text in the static HTML, expected at least 500",
    ]);
  });
});

describe("checkJsonLd()", () => {
  it("passes one graph with unique @id values, the three types and references that resolve", () => {
    expect(checkJsonLd(GOOD_PAGE)).toStrictEqual([]);
  });

  it("fails a duplicated @id, a missing type and a reference to no node", () => {
    const broken = JSON.stringify({
      "@graph": [
        { "@type": "WebSite", "@id": `${ORIGIN}/#a`, "publisher": { "@id": `${ORIGIN}/#nobody` } },
        { "@type": "Person", "@id": `${ORIGIN}/#a` },
      ],
    });

    expect(checkJsonLd(`<script type="application/ld+json">${broken}</script>`)).toStrictEqual([
      "json-ld: every @id must be unique",
      "json-ld: missing a SoftwareApplication",
      `json-ld: @id ${ORIGIN}/#nobody points to no node`,
    ]);
  });

  it("fails a FAQ question that the visitor cannot read on the page", () => {
    const html = GOOD_PAGE.replace("Does it need a GPU? <a", "Something else <a");

    expect(checkJsonLd(html)).toStrictEqual(["json-ld: FAQ question is not visible on the page: Does it need a GPU?"]);
  });
});

describe("checkRobots()", () => {
  it("passes a robots file that allows every crawler and names the sitemap", () => {
    expect(checkRobots("User-agent: *\nAllow: /\n\nSitemap: https://example.test/sitemap.xml", ORIGIN)).toStrictEqual([]);
  });

  it("fails a Disallow for an AI crawler, and ignores a commented one", () => {
    const blocked = "User-agent: GPTBot\nDisallow: /\n\nSitemap: https://example.test/sitemap.xml";
    const commented = "# User-agent: GPTBot\n# Disallow: /\nUser-agent: *\nAllow: /\nSitemap: https://example.test/sitemap.xml";

    expect(checkRobots(blocked, ORIGIN)).toStrictEqual(["robots: gptbot is disallowed from /"]);
    expect(checkRobots(commented, ORIGIN)).toStrictEqual([]);
  });

  it("fails a robots file with no sitemap line", () => {
    expect(checkRobots("User-agent: *\nAllow: /", ORIGIN)).toStrictEqual([
      "robots: the line Sitemap: https://example.test/sitemap.xml is missing",
    ]);
  });
});

describe("checkSitemap()", () => {
  const SITEMAP = `<urlset><url><loc>${ORIGIN}/</loc></url></urlset>`;

  it("passes a sitemap that lists every page on the site", () => {
    expect(checkSitemap({ sitemapXml: SITEMAP, origin: ORIGIN, pages: ["index.html"] })).toStrictEqual([]);
  });

  it("fails a missing page and a URL that is not on the site", () => {
    const sitemap = "<urlset><url><loc>https://other.test/</loc></url></urlset>";

    expect(checkSitemap({ sitemapXml: sitemap, origin: ORIGIN, pages: ["index.html", "about.html"] })).toStrictEqual([
      `sitemap: ${ORIGIN}/ is missing`,
      `sitemap: ${ORIGIN}/about.html is missing`,
      "sitemap: https://other.test/ is not on the site",
    ]);
  });
});

describe("checkLlms()", () => {
  const LLMS = "# scenec\n\n> A short summary.\n\n- [Home](https://example.test/) and [GitHub](https://github.com/example/scenec)";

  it("passes an llms.txt whose site links exist and whose other links are https", () => {
    expect(checkLlms({ llmsText: LLMS, origin: ORIGIN, hasFile: () => true })).toStrictEqual([]);
  });

  it("fails a site link to no page, an http link and a file with no summary", () => {
    const llms = "# scenec\n\n- [Old](https://example.test/old.html) and [Plain](http://example.test/x)";

    expect(checkLlms({ llmsText: llms, origin: ORIGIN, hasFile: (path) => path !== "old.html" })).toStrictEqual([
      "llms.txt: needs a one-line summary as a blockquote",
      `llms.txt: ${ORIGIN}/old.html has no page in site/`,
      "llms.txt: http://example.test/x must be https",
    ]);
  });
});

describe("readPngSize()", () => {
  it("reads the width and height of a PNG from its header and refuses other files", () => {
    const png = Buffer.alloc(24);
    Buffer.from("89504e470d0a1a0a", "hex").copy(png);
    png.writeUInt32BE(1200, 16);
    png.writeUInt32BE(630, 20);

    expect(readPngSize(png)).toStrictEqual({ width: 1200, height: 630 });
    expect(readPngSize(Buffer.from("RIFF0000WEBP"))).toBeNull();
  });
});

describe("pageUrl()", () => {
  it("is the origin for index.html and the origin with the file name for any other page", () => {
    expect(pageUrl(ORIGIN, "index.html")).toBe(`${ORIGIN}/`);
    expect(pageUrl(ORIGIN, "about.html")).toBe(`${ORIGIN}/about.html`);
  });
});

describe("checkSite()", () => {
  it("passes the landing page of this repository", () => {
    expect(checkSite()).toStrictEqual([]);
  });
});
