# asnsearch

A self-hosted search engine for your own sites (asndeals, the billboard
marketplace, and any others you add) — built on Node.js, Express, and
SQLite FTS5 (full-text search with relevance ranking).

## How it works

1. **Crawler** (`crawler.js`) — visits your sites, follows internal links,
   extracts each page's title/description/text, and stores it in a local
   SQLite database.
2. **Database** (`db.js`) — uses SQLite's FTS5 full-text search engine, so
   queries are ranked by relevance (BM25) and return highlighted snippets —
   no external search service required.
3. **Server** (`server.js`) — a small Express API (`/api/search?q=...`) plus
   a static search UI (`public/index.html`).

## Setup

```bash
npm install
```

## 1. Configure which sites to crawl

Open `crawler.js` and edit the `SITES` array — add your real domains:

```js
const SITES = [
  {
    name: "asndeals",
    seeds: ["https://asndeals.com/"],
    allowedHost: "asndeals.com",
    maxPages: 200,
  },
  // add more of your sites here
];
```

- `seeds`: starting URL(s) to crawl (usually the homepage)
- `allowedHost`: the crawler will only follow links on this exact host,
  so it won't wander off to other domains
- `maxPages`: safety cap per site

The crawler respects `robots.txt` (skips a site entirely if it disallows
all crawling) and waits 500ms between requests so it doesn't hammer your
own servers.

## 2. Run the crawler to build the index

```bash
npm run crawl
```

This populates `data/asnsearch.db`. Re-run it any time to refresh the index
(e.g. on a daily cron job) — it updates existing pages rather than
duplicating them.

## 3. Start the search server

```bash
npm start
```

Visit `http://localhost:3000` — search box, site filter buttons (All /
per-site), relevance-ranked results with highlighted matching text.

## API

`GET /api/search?q=dubai+spa&site=asndeals` returns JSON with the query,
a result count, and an array of results — each with `url`, `site`, `title`,
`description`, a highlighted `snippet`, and a relevance `rank`.

`GET /api/stats` returns `{ "indexedPages": <number> }`.

## Deploying to asnsearch.com

This is a plain Node.js app, so it runs on any Node host (Render, Railway,
a VPS, etc.). Point your `asnsearch.com` DNS at wherever you deploy it, and
set up the crawler to run on a schedule (cron, GitHub Actions, or a
platform's scheduled jobs) to keep the index fresh.

If you'd rather run this on Cloudflare alongside your other projects, the
FTS5/better-sqlite3 approach here needs a small adaptation for Cloudflare
D1 (D1 supports FTS5 too, but via Cloudflare's Workers runtime rather than
Node's `better-sqlite3`) — let me know if you want that version instead.

## Scaling up later

If your catalog grows large or you want typo-tolerant, instant-as-you-type
search, the natural upgrade is a dedicated engine like Meilisearch or
Typesense in front of the same crawled data — this project's crawler and
page storage would carry over, only the search layer would change.
