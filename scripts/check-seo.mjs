import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  isExternalUrl,
  readAttribute,
  readIds,
  readJsonLdBlocks,
  readLocalReferences,
  readMetaContent,
  readOpenTags,
  readVisibleText,
  isMainModule,
  reportProblems,
} from "./site-html.mjs";

const SITE_DIR = join(process.cwd(), "site");
const TITLE_PATTERN = /<title>([^<]*)<\/title>/u;
const MAIN_PATTERN = /<main\b[\s\S]*?<\/main>/iu;
const H1_PATTERN = /<h1\b[^>]*>([\s\S]*?)<\/h1>/iu;
const LOC_PATTERN = /<loc>([^<]*)<\/loc>/gu;
const LLMS_LINK_PATTERN = /\]\(([^)]+)\)/gu;
const FIRST_GROUP = 1;
const TITLE_MIN = 10;
const TITLE_MAX = 65;
const DESCRIPTION_MIN = 70;
const DESCRIPTION_MAX = 175;
const MAIN_TEXT_MIN = 500;
const SHARE_IMAGE_WIDTH = 1200;
const SHARE_IMAGE_HEIGHT = 630;
const PNG_SIGNATURE = "89504e470d0a1a0a";
const PNG_SIGNATURE_BYTES = 8;
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const INDEX_FILE = "index.html";
const NOT_FOUND_FILE = "404.html";
const SITEMAP_PATH = "sitemap.xml";
const ROBOTS_PATH = "robots.txt";
const LLMS_PATH = "llms.txt";
const MANIFEST_RELATION = "manifest";
const CANONICAL_RELATION = "canonical";
const OPEN_GRAPH_KEYS = [
  "og:type",
  "og:site_name",
  "og:title",
  "og:description",
  "og:url",
  "og:image",
  "og:image:width",
  "og:image:height",
  "og:image:alt",
  "og:locale",
];
const TWITTER_KEYS = ["twitter:card", "twitter:title", "twitter:description", "twitter:image"];
const TWITTER_CARD = "summary_large_image";
const NEW_TAB_TARGET = "_blank";
const SCHEMA_TYPES = ["WebSite", "Person", "SoftwareApplication"];
// Why: the crawlers of search and of AI assistants are allowed on purpose (ADR 0014); a Disallow for any of them, or for every crawler, fails the check.
const CRAWLERS = [
  "*",
  "googlebot",
  "bingbot",
  "oai-searchbot",
  "chatgpt-user",
  "gptbot",
  "claude-searchbot",
  "claude-user",
  "claudebot",
  "perplexitybot",
  "perplexity-user",
  "google-extended",
  "applebot",
  "applebot-extended",
  "ccbot",
];

export const readPngSize = (buffer) => {
  // Why: the share image is read from its IHDR chunk, so a file that is not a PNG of the right size fails here, not on a social network.
  if (buffer.subarray(0, PNG_SIGNATURE_BYTES).toString("hex") !== PNG_SIGNATURE) {
    return null;
  }
  return { width: buffer.readUInt32BE(PNG_WIDTH_OFFSET), height: buffer.readUInt32BE(PNG_HEIGHT_OFFSET) };
};

export const pageUrl = (origin, file) => (file === INDEX_FILE ? `${origin}/` : `${origin}/${file}`);

const checkTitleAndDescription = (html) => {
  const title = TITLE_PATTERN.exec(html)?.[FIRST_GROUP] ?? "";
  const description = readMetaContent(html, "name", "description") ?? "";
  const problems = [];
  if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
    problems.push(`title: ${title.length} characters, expected ${TITLE_MIN}-${TITLE_MAX}`);
  }
  if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
    problems.push(`description: ${description.length} characters, expected ${DESCRIPTION_MIN}-${DESCRIPTION_MAX}`);
  }
  return problems;
};

const checkStructure = (html) => {
  const problems = [];
  const htmlTag = readOpenTags(html, "html")[0] ?? "";
  if (readAttribute(htmlTag, "lang") === undefined) {
    problems.push("html lang: missing");
  }
  if (readOpenTags(html, "h1").length !== 1) {
    problems.push("h1: must be exactly one");
  }
  const robots = readMetaContent(html, "name", "robots") ?? "";
  if (/noindex|nosnippet/u.test(robots)) {
    problems.push("robots meta: noindex and nosnippet are not allowed on this page");
  }
  return problems;
};

const checkCanonical = (html, expectedUrl) => {
  const canonicals = readOpenTags(html, "link").filter((tag) => readAttribute(tag, "rel") === CANONICAL_RELATION);
  if (canonicals.length !== 1) {
    return [`canonical: ${canonicals.length} found, expected one`];
  }
  const canonical = readAttribute(canonicals[0], "href");
  const problems = [];
  if (canonical !== expectedUrl) {
    problems.push(`canonical: must be ${expectedUrl}, got ${canonical}`);
  }
  if (readMetaContent(html, "property", "og:url") !== canonical) {
    problems.push("og:url: must equal the canonical URL");
  }
  return problems;
};

const checkShareImage = ({ html, origin, helpers }) => {
  const image = readMetaContent(html, "property", "og:image") ?? "";
  const problems = [];
  if (!image.startsWith(`${origin}/`)) {
    return ["og:image: must be an absolute URL on the site"];
  }
  const size = helpers.readSize(image.slice(origin.length + 1));
  if (size === null || size.width !== SHARE_IMAGE_WIDTH || size.height !== SHARE_IMAGE_HEIGHT) {
    problems.push(`og:image: ${image} is not a ${SHARE_IMAGE_WIDTH}x${SHARE_IMAGE_HEIGHT} PNG`);
  }
  return problems;
};

const expectValue = ({ actual, expected, problem }) => (actual === expected ? [] : [problem]);

const checkSocialTags = ({ html, origin, helpers }) => {
  const problems = [];
  for (const key of OPEN_GRAPH_KEYS) {
    if (readMetaContent(html, "property", key) === undefined) {
      problems.push(`${key}: missing`);
    }
  }
  for (const key of TWITTER_KEYS) {
    if (readMetaContent(html, "name", key) === undefined) {
      problems.push(`${key}: missing`);
    }
  }
  const valueProblems = [
    ...expectValue({ actual: readMetaContent(html, "name", "twitter:card"), expected: TWITTER_CARD, problem: `twitter:card: must be ${TWITTER_CARD}` }),
    ...expectValue({ actual: readMetaContent(html, "property", "og:image:width"), expected: String(SHARE_IMAGE_WIDTH), problem: `og:image:width: must be ${SHARE_IMAGE_WIDTH}` }),
    ...expectValue({ actual: readMetaContent(html, "property", "og:image:height"), expected: String(SHARE_IMAGE_HEIGHT), problem: `og:image:height: must be ${SHARE_IMAGE_HEIGHT}` }),
  ];
  return [...problems, ...valueProblems, ...checkShareImage({ html, origin, helpers })];
};

const parseBlock = (block) => {
  try {
    return { value: JSON.parse(block) };
  } catch {
    return { value: undefined };
  }
};

const flattenNodes = (value) => {
  const items = Array.isArray(value) ? value : [value];
  return items.flatMap((item) => (Array.isArray(item["@graph"]) ? item["@graph"] : [item]));
};

const collectReferences = (node) => {
  if (Array.isArray(node)) {
    return node.flatMap(collectReferences);
  }
  if (node === null || typeof node !== "object") {
    return [];
  }
  const ownId = Object.keys(node).length === 1 && typeof node["@id"] === "string" ? [node["@id"]] : [];
  return [...ownId, ...Object.values(node).flatMap(collectReferences)];
};

const checkFaqAnswers = (nodes, visibleText) => {
  return nodes
    .filter((node) => node["@type"] === "FAQPage")
    .flatMap((page) => (Array.isArray(page.mainEntity) ? page.mainEntity : []))
    .filter((question) => typeof question.name === "string" && !visibleText.includes(question.name))
    .map((question) => `json-ld: FAQ question is not visible on the page: ${question.name}`);
};

export const checkJsonLd = (html) => {
  const blocks = readJsonLdBlocks(html).map(parseBlock);
  if (blocks.length === 0) {
    return ["json-ld: no script of type application/ld+json"];
  }
  if (blocks.some((block) => block.value === undefined)) {
    return ["json-ld: a script is not valid JSON"];
  }
  const nodes = blocks.flatMap((block) => flattenNodes(block.value));
  const ids = nodes.map((node) => node["@id"]).filter((id) => typeof id === "string");
  const problems = [];
  if (new Set(ids).size !== ids.length) {
    problems.push("json-ld: every @id must be unique");
  }
  const types = nodes.flatMap((node) => (Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]]));
  for (const type of SCHEMA_TYPES) {
    if (!types.includes(type)) {
      problems.push(`json-ld: missing a ${type}`);
    }
  }
  const references = blocks.flatMap((block) => collectReferences(block.value));
  for (const reference of references) {
    if (!ids.includes(reference)) {
      problems.push(`json-ld: @id ${reference} points to no node`);
    }
  }
  return [...problems, ...checkFaqAnswers(nodes, readVisibleText(html))];
};

const checkStaticText = (html) => {
  const main = MAIN_PATTERN.exec(html)?.[0] ?? "";
  const mainText = readVisibleText(main);
  const heading = readVisibleText(H1_PATTERN.exec(html)?.[FIRST_GROUP] ?? "");
  const problems = [];
  if (mainText.length < MAIN_TEXT_MIN) {
    problems.push(`main: ${mainText.length} characters of text in the static HTML, expected at least ${MAIN_TEXT_MIN}`);
  }
  if (heading === "" || !mainText.includes(heading)) {
    problems.push("h1: its text must be in the static HTML of main");
  }
  return problems;
};

const checkLocalAndAnchors = ({ html, helpers }) => {
  const problems = [];
  const ids = readIds(html);
  for (const reference of readLocalReferences(html)) {
    if (!reference.startsWith("#") && !isExternalUrl(reference) && !helpers.hasFile(reference)) {
      problems.push(`reference: ${reference} has no file in site/`);
    }
  }
  for (const tag of readOpenTags(html, "a")) {
    const href = readAttribute(tag, "href") ?? "";
    if (href.startsWith("#") && href.length > 1 && !ids.has(href.slice(1))) {
      problems.push(`anchor: ${href} points to no id`);
    }
    if (href.startsWith("https://") || href.startsWith("http://")) {
      problems.push(...checkExternalAnchor(tag, href));
    }
  }
  return problems;
};

const checkExternalAnchor = (tag, href) => {
  const problems = [];
  if (href.startsWith("http://")) {
    problems.push(`link: ${href} must be https`);
  }
  const relation = readAttribute(tag, "rel") ?? "";
  const opensTab = readAttribute(tag, "target") === NEW_TAB_TARGET;
  if (opensTab && !relation.split(" ").includes("noopener")) {
    problems.push(`link: ${href} opens a new tab without rel="noopener"`);
  }
  return problems;
};

const checkManifest = ({ html, helpers }) => {
  const links = readOpenTags(html, "link").filter((tag) => readAttribute(tag, "rel") === MANIFEST_RELATION);
  if (links.length !== 1) {
    return ["manifest: the page must link one manifest"];
  }
  const path = readAttribute(links[0], "href") ?? "";
  const { value } = parseBlock(helpers.readText(path));
  if (value === undefined || typeof value.name !== "string" || !Array.isArray(value.icons)) {
    return [`manifest: ${path} is not a manifest with a name and icons`];
  }
  return value.icons.filter((icon) => !helpers.hasFile(icon.src)).map((icon) => `manifest: icon ${icon.src} is missing`);
};

export const checkPage = ({ html, file, origin, helpers }) => {
  const expectedUrl = pageUrl(origin, file);
  return [
    ...checkStructure(html),
    ...checkTitleAndDescription(html),
    ...checkCanonical(html, expectedUrl),
    ...checkSocialTags({ html, origin, helpers }),
    ...checkJsonLd(html),
    ...checkStaticText(html),
    ...checkLocalAndAnchors({ html, helpers }),
    ...checkManifest({ html, helpers }),
  ];
};

const ROBOTS_START = { agents: [], readingRules: false, hasSitemap: false, problems: [] };
const KIND_OF_FIELD = { "user-agent": "agent", "disallow": "disallow", "sitemap": "sitemap" };

const disallowProblems = (agents, path) => {
  if (path === "") {
    return [];
  }
  return agents.filter((agent) => CRAWLERS.includes(agent)).map((agent) => `robots: ${agent} is disallowed from ${path}`);
};

const robotsSteps = (sitemapUrl) => ({
  agent: (state, value) => ({
    ...state,
    agents: state.readingRules ? [value.toLowerCase()] : [...state.agents, value.toLowerCase()],
    readingRules: false,
  }),
  disallow: (state, value) => ({
    ...state,
    readingRules: true,
    problems: [...state.problems, ...disallowProblems(state.agents, value)],
  }),
  sitemap: (state, value) => ({ ...state, readingRules: true, hasSitemap: state.hasSitemap || value === sitemapUrl }),
  other: (state) => ({ ...state, readingRules: true }),
});

const parseRobotsLine = (line) => {
  const separator = line.indexOf(":");
  if (separator === -1) {
    return undefined;
  }
  return { field: line.slice(0, separator).trim().toLowerCase(), value: line.slice(separator + 1).trim() };
};

const applyRobotsLine = (state, line, steps) => {
  const rule = parseRobotsLine(line);
  if (rule === undefined) {
    return state;
  }
  return steps[KIND_OF_FIELD[rule.field] ?? "other"](state, rule.value);
};

export const checkRobots = (robotsText, origin) => {
  // Why: a robots.txt group is its User-agent lines and the rules after them; a User-agent line after a rule starts the next group.
  const sitemapUrl = `${origin}/${SITEMAP_PATH}`;
  const steps = robotsSteps(sitemapUrl);
  const lines = robotsText.split("\n").map((line) => line.split("#")[0].trim()).filter((line) => line.length > 0);
  const state = lines.reduce((current, line) => applyRobotsLine(current, line, steps), ROBOTS_START);
  return state.hasSitemap ? state.problems : [...state.problems, `robots: the line Sitemap: ${sitemapUrl} is missing`];
};

export const checkSitemap = ({ sitemapXml, origin, pages }) => {
  const locations = [...sitemapXml.matchAll(LOC_PATTERN)].map((match) => match[FIRST_GROUP]);
  const expected = pages.map((file) => pageUrl(origin, file));
  const problems = [];
  if (new Set(locations).size !== locations.length) {
    problems.push("sitemap: a page is listed more than once");
  }
  for (const url of expected.filter((candidate) => !locations.includes(candidate))) {
    problems.push(`sitemap: ${url} is missing`);
  }
  for (const url of locations.filter((candidate) => !candidate.startsWith(`${origin}/`))) {
    problems.push(`sitemap: ${url} is not on the site`);
  }
  return problems;
};

export const checkLlms = ({ llmsText, origin, hasFile }) => {
  const problems = [];
  if (!llmsText.startsWith("# ")) {
    problems.push("llms.txt: must start with the name as a level-one heading");
  }
  if (!llmsText.split("\n").some((line) => line.startsWith("> "))) {
    problems.push("llms.txt: needs a one-line summary as a blockquote");
  }
  for (const match of llmsText.matchAll(LLMS_LINK_PATTERN)) {
    const url = match[FIRST_GROUP];
    if (url.startsWith(`${origin}/`)) {
      const path = url.slice(origin.length + 1).split(/[?#]/u)[0] || INDEX_FILE;
      if (!hasFile(path)) {
        problems.push(`llms.txt: ${url} has no page in site/`);
      }
    } else if (!url.startsWith("https://")) {
      problems.push(`llms.txt: ${url} must be https`);
    }
  }
  return problems;
};

const readCname = (siteDir) => readFileSync(join(siteDir, "CNAME"), "utf8").trim();

const buildHelpers = (siteDir) => {
  const fileOf = (path) => join(siteDir, path.split(/[?#]/u)[0]);
  return {
    hasFile: (path) => existsSync(fileOf(path)),
    readText: (path) => {
      const file = join(siteDir, path);
      return existsSync(file) ? readFileSync(file, "utf8") : "";
    },
    readSize: (path) => {
      const file = join(siteDir, path);
      if (!existsSync(file)) {
        return null;
      }
      const bytes = readFileSync(file);
      return readPngSize(bytes);
    },
  };
};

export const checkSite = (siteDir = SITE_DIR) => {
  const origin = `https://${readCname(siteDir)}`;
  const helpers = buildHelpers(siteDir);
  const pages = readdirSync(siteDir).filter((file) => file.endsWith(".html") && file !== NOT_FOUND_FILE);
  const pageProblems = pages.flatMap((file) => {
    const html = readFileSync(join(siteDir, file), "utf8");
    return checkPage({ html, file, origin, helpers }).map((problem) => `${file}: ${problem}`);
  });
  const notFound = helpers.hasFile(NOT_FOUND_FILE) && !helpers.readText(NOT_FOUND_FILE).includes("noindex")
    ? [`${NOT_FOUND_FILE}: must be noindex`]
    : [];
  return [
    ...pageProblems,
    ...notFound,
    ...checkRobots(helpers.readText(ROBOTS_PATH), origin).map((problem) => `${ROBOTS_PATH}: ${problem}`),
    ...checkSitemap({ sitemapXml: helpers.readText(SITEMAP_PATH), origin, pages }),
    ...checkLlms({ llmsText: helpers.readText(LLMS_PATH), origin, hasFile: helpers.hasFile }),
  ];
};

if (isMainModule(import.meta.url)) {
  reportProblems(checkSite(), "check-seo: the landing page passes docs/seo-standards.md.");
}
