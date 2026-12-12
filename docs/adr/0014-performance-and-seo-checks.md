# 0014. Performance and SEO checks gate the landing page

Status: accepted.

The landing page in `site/` is static HTML, published at each release (ADR 0013). It had no check of its speed, its metadata or its structured data, and it loaded its fonts from a third-party host.

The landing page is checked in CI and in `pnpm check`:

- `pnpm perf` runs Lighthouse on `/` for the mobile and the desktop profile, three times each, and checks the median. The thresholds fail the build: performance at least 0.9, accessibility 1, best practices at least 0.95, SEO at least 0.95; on mobile, largest contentful paint at most 2000 ms, cumulative layout shift at most 0.02 and total blocking time at most 300 ms. The owner's tag loader is blocked in the run, as in the other sites.
- `pnpm check:budgets` limits the gzip size of the HTML (15 KiB), of the inline CSS (6 KiB) and of the inline JavaScript (1.5 KiB), and the size of the images (220 KiB) and of the fonts (72 KiB) the page loads. Each limit is the measured size on 2026-12-12 with a short margin.
- `pnpm check:seo` and `pnpm check:landmarks` check the rules in `docs/seo-standards.md`.
- The fonts are self-hosted from the OFL packages of Fontsource. The six kit images are files, not inline data.

A limit is raised only with a line in this ADR that says why. A Lighthouse threshold is never lowered, and a failing page is fixed in its markup, images, styles or scripts. The perf job runs Chromium from Playwright, the only browser dependency; the runtime of the package keeps no dependency added for this.
