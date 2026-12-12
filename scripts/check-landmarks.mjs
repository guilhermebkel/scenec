import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  isMainModule,
  readAttribute,
  readIds,
  readOpenTags,
  readVisibleText,
  reportProblems,
} from "./site-html.mjs";

const SITE_DIR = join(process.cwd(), "site");
const FIRST_GROUP = 1;
const ONE = 1;
const BODY_PATTERN = /<body\b[^>]*>([\s\S]*)<\/body>/iu;
// Why: the elements a keyboard user can reach with Tab, in the order they appear; the skip link must be the first of them.
const FOCUSABLE_PATTERN = /<(a|button|input|select|textarea|summary)\b[^>]*>/giu;
const SKIP_TEXT = /skip/iu;
const SKIP_LINK_TEXT_PATTERN = /<a\b[^>]*>([\s\S]*?)<\/a>/iu;
const INDEX_FILE_PATTERN = /\.html$/u;

const readFocusable = (body) => {
  const tags = [...body.matchAll(FOCUSABLE_PATTERN)];
  return tags.length === 0 ? undefined : tags[0][0];
};

const checkSkipLink = (html) => {
  const body = BODY_PATTERN.exec(html)?.[FIRST_GROUP] ?? "";
  const first = readFocusable(body);
  if (first === undefined || !first.startsWith("<a")) {
    return ["skip link: the first focusable element of the body must be a link"];
  }
  const href = readAttribute(first, "href") ?? "";
  const label = readVisibleText(SKIP_LINK_TEXT_PATTERN.exec(body)?.[FIRST_GROUP] ?? "");
  const problems = [];
  if (!SKIP_TEXT.test(label)) {
    problems.push(`skip link: the first link must say skip (it says "${label}")`);
  }
  if (!href.startsWith("#") || !readIds(html).has(href.slice(1))) {
    problems.push(`skip link: ${href} must point to an id of the page`);
  }
  return problems;
};

const checkCount = (html, tagName, expected, rule) => {
  const count = readOpenTags(html, tagName).length;
  return count === expected ? [] : [`${rule}: ${count} found, expected ${expected}`];
};

const checkSectionLabels = (html) => {
  const ids = readIds(html);
  return readOpenTags(html, "section").flatMap((tag) => {
    const labelledBy = readAttribute(tag, "aria-labelledby");
    if (labelledBy === undefined || !ids.has(labelledBy)) {
      return [`section ${readAttribute(tag, "id") ?? "(no id)"}: needs an aria-labelledby that names an id of the page`];
    }
    return [];
  });
};

const checkImages = (html) => {
  return readOpenTags(html, "img")
    .filter((tag) => readAttribute(tag, "alt") === undefined)
    .map((tag) => `img ${readAttribute(tag, "src") ?? "(no src)"}: needs an alt attribute (empty for decoration)`);
};

export const checkLandmarks = (html) => [
  ...checkSkipLink(html),
  ...checkCount(html, "main", ONE, "main"),
  ...checkCount(html, "header", ONE, "header"),
  ...checkCount(html, "footer", ONE, "footer"),
  ...checkSectionLabels(html),
  ...checkImages(html),
];

export const checkSite = (siteDir = SITE_DIR) => {
  const pages = readdirSync(siteDir).filter((file) => INDEX_FILE_PATTERN.test(file));
  return pages.flatMap((file) => {
    const html = readFileSync(join(siteDir, file), "utf8");
    return checkLandmarks(html).map((problem) => `${file}: ${problem}`);
  });
};

if (isMainModule(import.meta.url)) {
  reportProblems(checkSite(), "check-landmarks: the landing page has its skip link, landmarks and labels.");
}
