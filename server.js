import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { search, countPages } from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

// GET /api/search?q=billboard+dubai&site=billboards
app.get("/api/search", (req, res) => {
  const q = (req.query.q || "").toString();
  const site = req.query.site ? req.query.site.toString() : null;

  if (!q.trim()) {
    return res.json({ query: q, count: 0, results: [] });
  }

  try {
    const results = search(q, { site, limit: 20 });
    res.json({ query: q, count: results.length, results });
  } catch (err) {
    console.error("Search error:", err);
    res.status(500).json({ error: "Search failed", detail: err.message });
  }
});

app.get("/api/stats", (_req, res) => {
  res.json({ indexedPages: countPages() });
});

app.listen(PORT, () => {
  console.log(`asnsearch running at http://localhost:${PORT}`);
});
