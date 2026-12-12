import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import * as chromeLauncher from "chrome-launcher";
import lighthouse from "lighthouse";
import desktopConfig from "lighthouse/core/config/desktop-config.js";

const SITE_DIR = join(process.cwd(), "site");
const FIRST_GROUP = 1;
const SORT_PAIR = 2;
const SERVER_ATTEMPTS = 100;
const SERVER_RETRY_MS = 100;
const INDEX_FILE = "index.html";
const NOT_FOUND_STATUS = 404;
const LEADING_SLASHES = /^\/+/u;
export const PERF_PORT = 3113;
export const PERF_ROUTES = ["/"];
// Why: the scores are Lighthouse's 0 to 1 category scores; accessibility is 1 because a lower score is a finding, not a budget.
export const SCORE_BUDGETS = { "performance": 0.9, "accessibility": 1, "best-practices": 0.95, "seo": 0.95 };
// Why: the timings are read on the phone profile only, where the page is slowest; they are in the units Lighthouse reports (ms, unitless CLS).
export const MOBILE_TIMING_BUDGETS = {
  "largest-contentful-paint": 2000,
  "cumulative-layout-shift": 0.02,
  "total-blocking-time": 300,
};
// Why: one Lighthouse run can spike on the CI runner, so each profile runs this many times and the median of each number is the one checked.
export const RUNS_PER_PROFILE = 3;
// Why: the owner's tag loader is outside this repository; it is blocked as in the other sites, so its third-party chain does not move the timings.
export const BLOCKED_URL_PATTERNS = ["*static.guilherr.me*"];
// Why: the phone profile is Lighthouse's default; the desktop profile is its desktop config.
const PROFILE_CONFIG = { mobile: undefined, desktop: desktopConfig };
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

export const findBudgetFailures = ({ route, profile, scores, timings }) => {
  const label = `${route} (${profile})`;
  const scoreFailures = Object.entries(SCORE_BUDGETS)
    .filter(([category, budget]) => scores[category] < budget)
    .map(([category, budget]) => `${label} ${category} ${scores[category]} < ${budget}`);
  const timingFailures = Object.entries(MOBILE_TIMING_BUDGETS)
    .filter(([audit, budget]) => profile === "mobile" && timings[audit] > budget)
    .map(([audit, budget]) => `${label} ${audit} ${timings[audit]} > ${budget}`);
  return [...scoreFailures, ...timingFailures];
};

export const findMedian = (values) => {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / SORT_PAIR);
  if (sorted.length % SORT_PAIR === 0) {
    return (sorted[middle - 1] + sorted[middle]) / SORT_PAIR;
  }
  return sorted[middle];
};

export const readMedianResult = (results) => {
  const scores = Object.fromEntries(
    Object.keys(SCORE_BUDGETS).map((category) => [
      category,
      findMedian(results.map((result) => result.scores[category])),
    ]),
  );
  const timings = Object.fromEntries(
    Object.keys(MOBILE_TIMING_BUDGETS).map((audit) => [
      audit,
      findMedian(results.map((result) => result.timings[audit])),
    ]),
  );
  return { scores, timings };
};

const readResult = (lhr) => {
  const scores = Object.fromEntries(Object.entries(lhr.categories).map(([name, category]) => [name, category.score]));
  const timings = Object.fromEntries(
    Object.keys(MOBILE_TIMING_BUDGETS).map((audit) => [audit, lhr.audits[audit].numericValue]),
  );
  return { scores, timings };
};

export const resolveSiteFile = (siteDir, urlPath) => {
  // Why: the path comes from the URL, so it is resolved inside the site folder and anything outside it is refused.
  const pathInSite = decodeURIComponent(urlPath).replace(LEADING_SLASHES, "");
  const relativePath = pathInSite.length > 0 ? normalize(pathInSite) : INDEX_FILE;
  const file = resolve(siteDir, relativePath);
  if (!file.startsWith(`${resolve(siteDir)}/`) || !existsSync(file) || statSync(file).isDirectory()) {
    return undefined;
  }
  return file;
};

const startSiteServer = (siteDir) =>
  new Promise((resolvePromise, rejectPromise) => {
    const server = createServer((request, response) => {
      const file = resolveSiteFile(siteDir, new URL(request.url, "http://localhost").pathname);
      if (file === undefined) {
        response.writeHead(NOT_FOUND_STATUS).end();
        return;
      }
      response.writeHead(200, { "content-type": MIME_TYPES[extname(file)] ?? "application/octet-stream" });
      createReadStream(file).pipe(response);
    });
    server.once("error", (error) => rejectPromise(new Error(`perf: port ${PERF_PORT} cannot be used (${error.message}).`)));
    server.listen(PERF_PORT, () => resolvePromise(server));
  });

const waitForServer = async (url) => {
  // Why: the server starts in the background; the loop retries the connection, it does not sleep for a fixed time.
  for (let attempt = 0; attempt < SERVER_ATTEMPTS; attempt += 1) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((resolveWait) => setTimeout(resolveWait, SERVER_RETRY_MS));
    }
  }
  throw new Error(`perf: the server at ${url} did not start.`);
};

export const findChromePath = (env) => {
  // Why: CHROME_PATH lets a runner use its own Chromium; without it, the Chromium of this project's Playwright version is used (pnpm exec playwright install chromium).
  return env.CHROME_PATH || chromium.executablePath();
};

const startChrome = async () => {
  try {
    return await chromeLauncher.launch({
      chromePath: findChromePath(process.env),
      chromeFlags: ["--headless=new", "--no-sandbox"],
    });
  } catch (error) {
    throw new Error(`perf: Chromium cannot start (${error.message}). Run pnpm exec playwright install chromium.`, {
      cause: error,
    });
  }
};

const runProfiles = async ({ chrome, route }) => {
  const failures = [];
  for (const profile of Object.keys(PROFILE_CONFIG)) {
    const flags = { port: chrome.port, output: "json", logLevel: "error", blockedUrlPatterns: BLOCKED_URL_PATTERNS };
    const results = [];
    for (let run = 0; run < RUNS_PER_PROFILE; run += 1) {
      const runnerResult = await lighthouse(`http://localhost:${PERF_PORT}${route}`, flags, PROFILE_CONFIG[profile]);
      results.push(readResult(runnerResult.lhr));
    }
    const { scores, timings } = readMedianResult(results);
    process.stdout.write(
      `${route} ${profile} (median of ${RUNS_PER_PROFILE}): ${JSON.stringify(scores)} ${JSON.stringify(timings)}\n`,
    );
    failures.push(...findBudgetFailures({ route, profile, scores, timings }));
  }
  return failures;
};

const isMain = () =>
  process.argv[FIRST_GROUP] !== undefined && import.meta.url === pathToFileURL(process.argv[FIRST_GROUP]).href;

if (isMain()) {
  // Why: the site is served as the static files GitHub Pages serves, so the timings are of the files a visitor gets.
  const server = await startSiteServer(SITE_DIR);
  const failures = [];
  let chrome;
  try {
    chrome = await startChrome();
    await waitForServer(`http://localhost:${PERF_PORT}/`);
    for (const route of PERF_ROUTES) {
      failures.push(...(await runProfiles({ chrome, route })));
    }
  } finally {
    await chrome?.kill();
    server.close();
  }
  for (const failure of failures) {
    process.stderr.write(`over budget: ${failure}\n`);
  }
  if (failures.length > 0) {
    process.exit(1);
  }
}
