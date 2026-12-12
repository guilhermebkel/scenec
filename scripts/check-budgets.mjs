import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { readAttribute, readOpenTags } from "./site-html.mjs";

const SITE_DIR = join(process.cwd(), "site");
const BYTES_PER_KIB = 1024;
const FIRST_GROUP = 1;
const INDEX_FILE = "index.html";
const WOFF2_SUFFIX = ".woff2";
const FONT_FACE_PATTERN = /@font-face\s*\{([^}]*)\}/gu;
const STYLE_PATTERN = /<style\b[^>]*>([\s\S]*?)<\/style>/giu;
const INLINE_SCRIPT_PATTERN = /<script\b(?![^>]*\ssrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/giu;
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
const FIRST_URL_PATTERN = /url\(["']?([^"')]+)/u;
const PRELOAD_FONT_PATTERN = /rel="preload"/u;
// Why: each budget is the size the page has when it was set, plus a short margin (6 to 12 percent); a raise needs a line in docs/adr/0014-performance-and-seo-checks.md.
export const BUDGETS_KIB = {
  html: 15,
  css: 6,
  js: 1.5,
  images: 220,
  fonts: 72,
};

export const toBytes = (kib) => Math.round(kib * BYTES_PER_KIB);

export const gzipLength = (text) => gzipSync(Buffer.from(text)).length;

export const findOverBudget = (sizes) =>
  Object.entries(sizes)
    .filter(([category, size]) => size > toBytes(BUDGETS_KIB[category]))
    .map(([category, size]) => `${category}: ${size} bytes over the budget of ${toBytes(BUDGETS_KIB[category])}`);

export const checkFontRules = (css, html) => {
  // Why: every @font-face loads woff2 first (the smallest format a browser reads), names a unicode-range (a subset of one script) and says how it swaps in (font-display).
  const faces = [...css.matchAll(FONT_FACE_PATTERN)].map((match) => match[FIRST_GROUP]);
  const problems = faces.flatMap((block) => {
    const firstUrl = FIRST_URL_PATTERN.exec(block)?.[FIRST_GROUP] ?? "(no url)";
    const found = [];
    if (!firstUrl.endsWith(WOFF2_SUFFIX)) {
      found.push(`first format is not woff2: ${firstUrl}`);
    }
    if (!block.includes("unicode-range")) {
      found.push(`no unicode-range (not a subset): ${firstUrl}`);
    }
    if (!block.includes("font-display")) {
      found.push(`no font-display: ${firstUrl}`);
    }
    return found;
  });
  const externalFonts = FONT_HOSTS.filter((host) => html.includes(host)).map((host) => `font: ${host} is an external request`);
  const hasPreload = readOpenTags(html, "link").some((tag) => PRELOAD_FONT_PATTERN.test(tag) && readAttribute(tag, "as") === "font");
  return [...problems, ...externalFonts, ...(hasPreload ? [] : ["font: the critical font is not preloaded"])];
};

export const checkImageSources = (html) =>
  readOpenTags(html, "img")
    .map((tag) => readAttribute(tag, "src") ?? "")
    .filter((src) => src.startsWith("data:"))
    .map(() => "image: an image is inline (data:) in the HTML; put it in a file so the browser can cache it");

const fileSize = (file) => statSync(file).size;

const sumSizes = (files) => files.reduce((sum, file) => sum + fileSize(file), 0);

const readSiteFiles = (siteDir, names) => names.filter((name) => existsSync(join(siteDir, name)));

export const measureSite = (siteDir = SITE_DIR) => {
  const html = readFileSync(join(siteDir, INDEX_FILE), "utf8");
  const css = [...html.matchAll(STYLE_PATTERN)].map((match) => match[FIRST_GROUP]).join("\n");
  const js = [...html.matchAll(INLINE_SCRIPT_PATTERN)].map((match) => match[FIRST_GROUP]).join("\n");
  const imageFiles = readOpenTags(html, "img")
    .map((tag) => readAttribute(tag, "src") ?? "")
    .filter((src) => !src.startsWith("data:"));
  const fontFiles = readdirSync(join(siteDir, "fonts")).filter((name) => name.endsWith(WOFF2_SUFFIX));
  const fontPaths = fontFiles.map((name) => join(siteDir, "fonts", name));
  const fontBytes = sumSizes(fontPaths);
  const imagePaths = readSiteFiles(siteDir, imageFiles).map((name) => join(siteDir, name));
  const imageBytes = sumSizes(imagePaths);
  return {
    sizes: { html: gzipLength(html), css: gzipLength(css), js: gzipLength(js), images: imageBytes, fonts: fontBytes },
    html,
    css,
  };
};

const isMain = () =>
  process.argv[FIRST_GROUP] !== undefined && import.meta.url === pathToFileURL(process.argv[FIRST_GROUP]).href;

if (isMain()) {
  const { sizes, html, css } = measureSite();
  const problems = [...findOverBudget(sizes), ...checkFontRules(css, html), ...checkImageSources(html)];
  process.stdout.write(`check-budgets: ${JSON.stringify(sizes)} (bytes; html, css, js gzip; images, fonts raw)\n`);
  if (problems.length > 0) {
    process.stderr.write(`${problems.join("\n")}\n`);
    process.exitCode = 1;
  }
}
