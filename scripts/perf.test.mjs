import { describe, expect, it } from "vitest";
import { PERF_PORT, findBudgetFailures, findChromePath, findMedian, readMedianResult, resolveSiteFile } from "./perf.mjs";

const PASSING_SCORES = { "performance": 0.95, "accessibility": 1, "best-practices": 1, "seo": 1 };
const PASSING_TIMINGS = { "largest-contentful-paint": 1500, "cumulative-layout-shift": 0, "total-blocking-time": 100 };

describe("findBudgetFailures()", () => {
  it("passes a page inside every budget", () => {
    expect(findBudgetFailures({ route: "/", profile: "mobile", scores: PASSING_SCORES, timings: PASSING_TIMINGS })).toStrictEqual([]);
  });

  it("names the score that is below its budget", () => {
    const scores = { ...PASSING_SCORES, accessibility: 0.95 };

    expect(findBudgetFailures({ route: "/", profile: "desktop", scores, timings: PASSING_TIMINGS })).toStrictEqual([
      "/ (desktop) accessibility 0.95 < 1",
    ]);
  });

  it("checks the timings on the mobile profile only", () => {
    const timings = { ...PASSING_TIMINGS, "largest-contentful-paint": 2500 };

    expect(findBudgetFailures({ route: "/", profile: "mobile", scores: PASSING_SCORES, timings })).toStrictEqual([
      "/ (mobile) largest-contentful-paint 2500 > 2000",
    ]);
    expect(findBudgetFailures({ route: "/", profile: "desktop", scores: PASSING_SCORES, timings })).toStrictEqual([]);
  });
});

describe("findMedian()", () => {
  it("takes the middle value of an odd list and the mean of the two middle values of an even one", () => {
    expect(findMedian([3, 1, 2])).toBe(2);
    expect(findMedian([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("readMedianResult()", () => {
  it("takes the median of each score and each timing over the runs", () => {
    const results = [
      { scores: { "performance": 0.9, "accessibility": 1, "best-practices": 1, "seo": 1 }, timings: { "largest-contentful-paint": 1000, "cumulative-layout-shift": 0, "total-blocking-time": 50 } },
      { scores: { "performance": 1, "accessibility": 1, "best-practices": 1, "seo": 1 }, timings: { "largest-contentful-paint": 3000, "cumulative-layout-shift": 0.01, "total-blocking-time": 10 } },
      { scores: { "performance": 0.95, "accessibility": 1, "best-practices": 1, "seo": 1 }, timings: { "largest-contentful-paint": 2000, "cumulative-layout-shift": 0.02, "total-blocking-time": 30 } },
    ];

    expect(readMedianResult(results).scores.performance).toBe(0.95);
    expect(readMedianResult(results).timings).toStrictEqual({ "largest-contentful-paint": 2000, "cumulative-layout-shift": 0.01, "total-blocking-time": 30 });
  });
});

describe("findChromePath()", () => {
  it("uses CHROME_PATH when the runner sets it", () => {
    expect(findChromePath({ CHROME_PATH: "/usr/bin/chromium" })).toBe("/usr/bin/chromium");
  });
});

describe("resolveSiteFile()", () => {
  it("maps the root to index.html and refuses a path that leaves the site folder", () => {
    const siteDir = `${process.cwd()}/site`;

    expect(resolveSiteFile(siteDir, "/")).toBe(`${siteDir}/index.html`);
    expect(resolveSiteFile(siteDir, "/../package.json")).toBeUndefined();
    expect(resolveSiteFile(siteDir, "/missing.html")).toBeUndefined();
  });
});

describe("the perf port", () => {
  it("is the port this repository owns", () => {
    expect(PERF_PORT).toBe(3113);
  });
});
