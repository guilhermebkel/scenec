import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SITE_PATH = "site/index.html";
const SITEMAP_PATH = "site/sitemap.xml";
const FOOTER = /Version [^,<]*, page updated <time datetime="[^"]*">[^<]*<\/time>/;
const SOFTWARE_VERSION = /("softwareVersion":\s*)"[^"]*"/;
const DATE_MODIFIED = /("dateModified":\s*)"[^"]*"/;
const LAST_MODIFIED = /<lastmod>[^<]*<\/lastmod>/;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const formatLongDate = (isoDate) => {
  const match = ISO_DATE.exec(isoDate);
  if (match === null) {
    throw new Error(`Expected a date as YYYY-MM-DD, got ${isoDate}`);
  }
  const [, year, month, day] = match;
  return `${MONTH_NAMES[Number(month) - 1]} ${Number(day)}, ${year}`;
};

export const applySiteVersion = (html, version, isoDate) => {
  const missing = [FOOTER, SOFTWARE_VERSION, DATE_MODIFIED].filter((pattern) => !pattern.test(html));
  if (missing.length > 0) {
    throw new Error("site/index.html has no version footer, softwareVersion or dateModified to update");
  }
  const footer = `Version ${version}, page updated <time datetime="${isoDate}">${formatLongDate(isoDate)}</time>`;
  return html
    .replace(FOOTER, footer)
    .replace(SOFTWARE_VERSION, `$1"${version}"`)
    .replace(DATE_MODIFIED, `$1"${isoDate}"`);
};

export const applySitemapDate = (sitemap, isoDate) => {
  if (!LAST_MODIFIED.test(sitemap)) {
    throw new Error("site/sitemap.xml has no lastmod to update");
  }
  return sitemap.replace(LAST_MODIFIED, `<lastmod>${isoDate}</lastmod>`);
};

const updateSite = () => {
  const [, , version, isoDate] = process.argv;
  if (!version || !isoDate) {
    throw new Error("Usage: node scripts/site-version.mjs <version> <YYYY-MM-DD>");
  }
  formatLongDate(isoDate);
  const html = readFileSync(SITE_PATH, "utf8");
  const sitemap = readFileSync(SITEMAP_PATH, "utf8");
  const updatedHtml = applySiteVersion(html, version, isoDate);
  const updatedSitemap = applySitemapDate(sitemap, isoDate);
  writeFileSync(SITE_PATH, updatedHtml);
  writeFileSync(SITEMAP_PATH, updatedSitemap);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  updateSite();
}
