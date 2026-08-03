import * as cheerio from "cheerio";
import { upsertPage } from "./db.js";

/**
 * SITES TO CRAWL
 * ----------------------------------------------------------------
 * Add your own sites here. Each entry needs:
 *  - name: a short label used to filter search results by site
 *  - seeds: starting URLs to crawl (usually the homepage + sitemap pages)
 *  - allowedHost: only follow links on this hostname (keeps the crawl
 *    from wandering off to other domains)
 *  - maxPages: safety cap so a crawl can't run forever
 */
const SITES = [
  {
    name: "asndeals",
    seeds: ["https://asndeals.com/"],
    allowedHost: "asndeals.com",
    maxPages: 200,
  },
  {
    name: "billboards",
    seeds: ["https://advista-uae-billboards.joshyfranc.chatgpt.site/"],
    allowedHost: "joshyfranc.chatgpt.site",
    maxPages: 200,
  },
  // Add more of your own sites here as needed.
];

const USER_AGENT = "AsnSearchBot/1.0 (+https://asnsearch.com/bot)";
const REQUEST_DELAY_MS = 500; // be polite — don't hammer your own servers

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Very small robots.txt check: respects a blanket "Disallow: /" for our UA or *. */
async function isCrawlAllowed(origin) {
  try {
    const res = await fetch(new URL("/robots.txt", origin), {
      headers: { "User-Agent": USER_AGENT },
    });
    if (!res.ok) return true; // no robots.txt => assume allowed
    const text = await res.text();
    const blocksAll = /User-agent:\s*\*[\s\S]*?Disallow:\s*\/\s*(\n|$)/i.test(text);
    return !blocksAll;
  } catch {
    return true;
  }
}

async function fetchPage(url) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) throw new Error(`Skipping non-HTML: ${contentType}`);
  return await res.text();
}

function extractContent(html) {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg").remove();

  const title = $("title").first().text().trim() || null;
  const description =
    $('meta[name="description"]').attr("content")?.trim() ||
    $('meta[property="og:description"]').attr("content")?.trim() ||
    null;

  // Grab visible text, collapse whitespace.
  const content = $("body").text().replace(/\s+/g, " ").trim();

  // Collect same-host links for further crawling.
  const links = [];
  $("a[href]").each((_, el) => {
    links.push($(el).attr("href"));
  });

  return { title, description, content, links };
}

async function crawlSite(site) {
  const visited = new Set();
  const queue = [...site.seeds];
  let crawledCount = 0;

  const firstOrigin = new URL(site.seeds[0]).origin;
  const allowed = await isCrawlAllowed(firstOrigin);
  if (!allowed) {
    console.log(`Skipping ${site.name}: disallowed by robots.txt`);
    return;
  }

  while (queue.length > 0 && crawledCount < site.maxPages) {
    const url = queue.shift();
    if (visited.has(url)) continue;
    visited.add(url);

    let host;
    try {
      host = new URL(url).host;
    } catch {
      continue;
    }
    if (host !== site.allowedHost) continue;

    try {
      const html = await fetchPage(url);
      const { title, description, content, links } = extractContent(html);

      upsertPage({ url, site: site.name, title, description, content });
      crawledCount++;
      console.log(`[${site.name}] indexed (${crawledCount}/${site.maxPages}): ${url}`);

      for (const href of links) {
        try {
          const abs = new URL(href, url).toString().split("#")[0];
          const absHost = new URL(abs).host;
          if (absHost === site.allowedHost && !visited.has(abs)) {
            queue.push(abs);
          }
        } catch {
          // ignore malformed hrefs
        }
      }
    } catch (err) {
      console.warn(`[${site.name}] failed: ${url} — ${err.message}`);
    }

    await sleep(REQUEST_DELAY_MS);
  }

  console.log(`Done with ${site.name}: ${crawledCount} pages indexed.`);
}

async function main() {
  for (const site of SITES) {
    console.log(`\n=== Crawling ${site.name} ===`);
    await crawlSite(site);
  }
  console.log("\nCrawl complete.");
}

main().catch((err) => {
  console.error("Crawler failed:", err);
  process.exit(1);
});
