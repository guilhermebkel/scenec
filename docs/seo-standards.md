# SEO and GEO standards

The landing page is `site/`: one static `index.html` with its `robots.txt`, `sitemap.xml`, `llms.txt`, `manifest.webmanifest`, fonts (`site/fonts/`) and kit images (`site/kits/`). It is published at each release (ADR 0013). `pnpm check:seo`, `pnpm check:landmarks` and `pnpm check:budgets` enforce most of this; the rest is care.

## Every page has

- One `h1`, a `title` of 10 to 65 characters, a `description` of 70 to 175 characters, and `<html lang>`. Neither `noindex` nor `nosnippet`.
- A canonical URL that is absolute, `https`, on the host of `site/CNAME`, equal to `og:url`.
- Open Graph tags (type, site name, title, description, url, image, image width, height and alt, locale) and Twitter card tags (card, title, description, image). `og.png` is a PNG of 1200 by 630.
- One JSON-LD `@graph` with `WebSite`, `Person` and `SoftwareApplication`. Every `@id` is unique and every `{"@id": ...}` reference points to a node of the graph. Each FAQ question is also visible on the page.
- Its main text in the static HTML, at least 500 characters, with the `h1` text among it. Nothing is built or revealed by a script.
- Every file it references exists in `site/`. A link that opens a new tab has `rel="noopener"`, and an external link is `https`.
- A skip link as the first focusable element, one `main`, one `header`, one `footer`, every section labelled by `aria-labelledby`, and an `alt` on every image.

## Crawlers

- `robots.txt` names the sitemap and disallows no search crawler and no AI crawler. The list is in `scripts/check-seo.mjs` (ADR 0014). Blocking one of them needs an ADR first.
- `sitemap.xml` lists each page once, on the host of `site/CNAME`.
- `llms.txt` starts with the name, has a one-line summary in a blockquote, and lists its links. A link to the site must point to a file of `site/`; any other link is `https`.

## Text that AI assistants can quote

- Short sentences that stand alone, with the numbers and names a reader can check (the count of assets, of kits, the Node.js version).
- A visible date of the last update: the footer says `page updated`, and `scripts/site-version.mjs` writes it at each release.
- Nothing hidden only for machines. Every fact in the JSON-LD is on the page.

## Fonts and images

- Fonts are self-hosted: woff2, the latin subset with a `unicode-range`, `font-display: swap`, the body and heading faces preloaded. The licence is `site/fonts/OFL.txt`. The page makes no request to a font host.
- Images are files with `width` and `height`, and the ones below the fold are `loading="lazy"`. An image is never inline as `data:`.
- The weights are checked by `pnpm check:budgets`; the speed by `pnpm perf` in the `perf` job of CI. The numbers are in ADR 0014.

## What is not promised

Markup does not create demand or authority. These rules remove obstacles; the people who find the project are what bring visitors. Measure with Search Console and Bing Webmaster Tools (sitemap submitted) and with the referrals of AI assistants.
