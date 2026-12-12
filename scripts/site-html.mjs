import { pathToFileURL } from "node:url";

const FIRST_GROUP = 1;
const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?<\/script>/giu;
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style>/giu;
const SVG_BLOCK = /<svg\b[^>]*>[\s\S]*?<\/svg>/giu;
const ANY_TAG = /<[^<>]*>/gu;
const WHITESPACE_RUN = /\s+/gu;
const ENTITY_MAP = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&nbsp;": " " };
const ENTITY_PATTERN = /&(?:amp|lt|gt|quot|#39|nbsp);/gu;
const CSS_URL = /url\(["']?([^"')]+)/gu;
const JSON_LD_BLOCK = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gu;

export const stripScripts = (html) => html.replace(SCRIPT_BLOCK, " ");

export const readVisibleText = (html) => {
  // Why: the text a visitor or a crawler reads without running any script: scripts, styles and inline SVG are dropped first.
  const withoutCode = html.replace(SCRIPT_BLOCK, " ").replace(STYLE_BLOCK, " ").replace(SVG_BLOCK, " ");
  const text = withoutCode.replace(ANY_TAG, " ").replace(ENTITY_PATTERN, (entity) => ENTITY_MAP[entity]);
  return text.replace(WHITESPACE_RUN, " ").trim();
};

export const readOpenTags = (html, tagName) => {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, "giu");
  return [...html.matchAll(pattern)].map((match) => match[0]);
};

export const readAttribute = (tag, name) => {
  const pattern = new RegExp(`\\s${name}="([^"]*)"`, "u");
  return pattern.exec(tag)?.[FIRST_GROUP];
};

export const readIds = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/gu)].map((match) => match[FIRST_GROUP]));

export const readMetaContent = (html, attributeName, attributeValue) => {
  const tags = readOpenTags(html, "meta");
  const tag = tags.find((candidate) => readAttribute(candidate, attributeName) === attributeValue);
  return tag === undefined ? undefined : readAttribute(tag, "content");
};

export const readJsonLdBlocks = (html) => [...html.matchAll(JSON_LD_BLOCK)].map((match) => match[FIRST_GROUP]);

const readStyleUrls = (html) => {
  const styles = [...html.matchAll(STYLE_BLOCK)].map((match) => match[FIRST_GROUP] ?? match[0]);
  return styles.flatMap((style) => [...style.matchAll(CSS_URL)].map((match) => match[FIRST_GROUP]));
};

export const readLocalReferences = (html) => {
  const withoutCode = stripScripts(html).replace(STYLE_BLOCK, " ");
  const sources = [...readOpenTags(withoutCode, "img"), ...readOpenTags(withoutCode, "script")];
  const links = readOpenTags(withoutCode, "link");
  const values = [
    ...sources.map((tag) => readAttribute(tag, "src")),
    ...links.map((tag) => readAttribute(tag, "href")),
    ...readStyleUrls(html),
  ];
  return values.filter((value) => value !== undefined && value !== "");
};

export const isExternalUrl = (value) => /^(https?:)?\/\//u.test(value) || /^(mailto|tel|data):/u.test(value);

export const isMainModule = (moduleUrl) =>
  process.argv[FIRST_GROUP] !== undefined && moduleUrl === pathToFileURL(process.argv[FIRST_GROUP]).href;

export const reportProblems = (problems, passMessage) => {
  if (problems.length > 0) {
    process.stdout.write(`${problems.join("\n")}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`${passMessage}\n`);
};
