import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, "data", "asnsearch.db");

export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

// Main pages table: one row per crawled URL.
db.exec(`
  CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url TEXT UNIQUE NOT NULL,
    site TEXT NOT NULL,          -- e.g. 'asndeals', 'billboards'
    title TEXT,
    description TEXT,
    content TEXT,
    crawled_at TEXT DEFAULT (datetime('now'))
  );
`);

// FTS5 virtual table, kept in sync with pages via triggers below.
// bm25-ranked full text search across title, description, content.
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
    title,
    description,
    content,
    content='pages',
    content_rowid='id',
    tokenize='porter unicode61'
  );
`);

// Keep the FTS index in sync automatically on insert/update/delete.
db.exec(`
  CREATE TRIGGER IF NOT EXISTS pages_ai AFTER INSERT ON pages BEGIN
    INSERT INTO pages_fts(rowid, title, description, content)
    VALUES (new.id, new.title, new.description, new.content);
  END;

  CREATE TRIGGER IF NOT EXISTS pages_ad AFTER DELETE ON pages BEGIN
    INSERT INTO pages_fts(pages_fts, rowid, title, description, content)
    VALUES ('delete', old.id, old.title, old.description, old.content);
  END;

  CREATE TRIGGER IF NOT EXISTS pages_au AFTER UPDATE ON pages BEGIN
    INSERT INTO pages_fts(pages_fts, rowid, title, description, content)
    VALUES ('delete', old.id, old.title, old.description, old.content);
    INSERT INTO pages_fts(rowid, title, description, content)
    VALUES (new.id, new.title, new.description, new.content);
  END;
`);

/**
 * Insert a crawled page, or update it if the URL already exists.
 */
export function upsertPage({ url, site, title, description, content }) {
  const existing = db.prepare("SELECT id FROM pages WHERE url = ?").get(url);
  if (existing) {
    db.prepare(
      `UPDATE pages SET site=?, title=?, description=?, content=?, crawled_at=datetime('now') WHERE url=?`
    ).run(site, title, description, content, url);
  } else {
    db.prepare(
      `INSERT INTO pages (url, site, title, description, content) VALUES (?, ?, ?, ?, ?)`
    ).run(url, site, title, description, content);
  }
}

/**
 * Full-text search, ranked by relevance (bm25). Optionally filter by site.
 */
export function search(query, { site = null, limit = 20 } = {}) {
  // Sanitize the raw query into FTS5 MATCH syntax: quote each token and OR/AND them.
  // Simple approach: treat the whole phrase as an AND of tokens (implicit AND in FTS5),
  // wrapping each token to avoid special-character errors.
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => `"${t.replace(/"/g, '""')}"*`); // prefix match per token

  if (tokens.length === 0) return [];

  const matchExpr = tokens.join(" ");

  const siteFilter = site ? "AND p.site = @site" : "";
  const rows = db
    .prepare(
      `
      SELECT p.url, p.site, p.title, p.description,
             snippet(pages_fts, 2, '<mark>', '</mark>', '…', 12) AS snippet,
             bm25(pages_fts) AS rank
      FROM pages_fts
      JOIN pages p ON p.id = pages_fts.rowid
      WHERE pages_fts MATCH @matchExpr ${siteFilter}
      ORDER BY rank
      LIMIT @limit
    `
    )
    .all({ matchExpr, site, limit });

  return rows;
}

export function countPages() {
  return db.prepare("SELECT COUNT(*) AS n FROM pages").get().n;
}
