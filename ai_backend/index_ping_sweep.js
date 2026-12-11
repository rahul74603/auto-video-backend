"use strict";

/**
 * ==========================================================
 *  INDEX PING SWEEP — naya page publish hote hi Google/Bing ping
 * ==========================================================
 *  Wajah (11 Dec 2026 jaanch): publish-time ping Firebase ke
 *  onDocumentCreated trigger par bandha tha jo Spark plan par
 *  chalta hi nahi — 2,418 published pages ka ping kabhi gaya
 *  hi nahi, naye pages Google ko pata hi nahi chalte the.
 *  Eric ko manual "Request Indexing" karna padta tha.
 *
 *  Ye sweep har 4 ghante auto-publish run ke saath chalta hai:
 *  pichhle 72 ghante me publish hue pages (SAARE types — jobs,
 *  fast_track updates, blogs, notices, mock tests, stories,
 *  materials, courses) jinka seoIndexNotifiedAt marker khaali
 *  hai, unko Google Indexing API + IndexNow ping karke marker
 *  lagata hai. Manual publish bhi isse cover ho jata hai.
 *
 *  Quota suraksha: ek run me zyada se zyada MAX_PER_RUN Google
 *  ping. Marker hi shared budget hai — backfill wala roz ka
 *  kaam bhi yahi marker gin kar apna hissa ghata leta hai,
 *  kul 200/day ki Google limit ke andar rehta hai.
 *
 *  Kabhi throw nahi karta — ping fail hone se publish kabhi
 *  nahi rukta. Marker sirf Google ping safal hone par lagta
 *  hai, taaki fail wala page agli run me dobara try ho.
 */

const { notifyIndexNow, buildGoogleJwt, SITE_URL } = require("./auto_indexer");

const MAX_PER_RUN = 15;
const WINDOW_MS = 72 * 60 * 60 * 1000;

// statusField = sirf memory-filter hai, query me where NAHI lagta
// (composite index missing par Firestore 400 deta tha — 11 Dec verify:
// jobs/blogs/notices scan fail, 10 naye pages chhoot gaye).
// Asal schema: jobs me status/publishedAt hai hi nahi (isLive/createdAt),
// blogs me publishedDate hai.
const COLLECTIONS = [
  { name: "jobs", prefix: "/job/", statusField: null, dateField: "createdAt" },
  { name: "fast_track", prefix: "/update/", statusField: "published", dateField: "publishedAt" },
  { name: "blogs", prefix: "/blog/", statusField: "published", dateField: "publishedDate" },
  { name: "notices", prefix: "/notice/", statusField: "published", dateField: "publishedAt" },
  { name: "mock_tests", prefix: "/test/", statusField: null, dateField: "createdAt" },
  { name: "web_stories", prefix: "/web-stories/", statusField: null, dateField: "createdAt" },
  { name: "study_materials", prefix: "/material/", statusField: null, dateField: "createdAt" },
  { name: "courses", prefix: "/course/", statusField: null, dateField: "createdAt" },
];

const SKIP_STATUSES = new Set(["draft", "archived", "deleted", "pending"]);

function toMillis(v) {
  if (!v) return 0;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (v instanceof Date) return v.getTime();
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
}

/** Pure selection: kaunse docs ping ke layak hain (tests ke liye alag). */
function selectPingTargets(rows, nowMs) {
  const cutoff = nowMs - WINDOW_MS;
  return rows
    .filter((r) => {
      if (r.data.seoIndexNotifiedAt) return false;
      const status = String(r.data.status || "").toLowerCase();
      if (SKIP_STATUSES.has(status)) return false;
      if (r.cfg.statusField && status !== r.cfg.statusField) return false;
      if (r.data.isLive === false) return false;
      return toMillis(r.data[r.cfg.dateField] || r.data.createdAt) >= cutoff;
    })
    .sort((a, b) =>
      toMillis(b.data[b.cfg.dateField] || b.data.createdAt) -
      toMillis(a.data[a.cfg.dateField] || a.data.createdAt))
    .slice(0, MAX_PER_RUN)
    .map((r) => ({
      collection: r.cfg.name,
      docId: r.id,
      ref: r.ref,
      url: `${SITE_URL}${r.cfg.prefix}${r.data.slug || r.id}`,
    }));
}

async function googlePing(url, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const saRaw = deps.saJson !== undefined
    ? deps.saJson
    : process.env.GOOGLE_INDEXING_SA_JSON || process.env.SERVICE_ACCOUNT_JSON;
  if (!saRaw || !fetchImpl) return { skipped: "no-sa-or-fetch" };
  const jwt = buildGoogleJwt(saRaw, deps);
  const { access_token: token } = await jwt.authorize();
  const res = await fetchImpl("https://indexing.googleapis.com/v3/urlNotifications:publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ url, type: "URL_UPDATED" }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Indexing HTTP ${res.status}: ${body.slice(0, 160)}`);
  }
  return { notified: url };
}

/**
 * Sweep chalao. db = Firestore, FieldValue = admin.firestore.FieldValue.
 * deps injectable (tests): { fetch, saJson, now }
 * Return: { scanned, pinged, failed, targets }
 */
async function sweepIndexPings(db, FieldValue, deps = {}) {
  const nowMs = deps.now || Date.now();
  const rows = [];
  for (const cfg of COLLECTIONS) {
    try {
      const snap = await db.collection(cfg.name)
        .orderBy(cfg.dateField, "desc").limit(80).get();
      snap.docs.forEach((doc) => rows.push({ cfg, id: doc.id, ref: doc.ref, data: doc.data() }));
    } catch (e) {
      console.warn(`index-sweep: ${cfg.name} scan fail: ${e.message}`);
    }
  }

  const targets = selectPingTargets(rows, nowMs);
  let pinged = 0, failed = 0;
  for (const t of targets) {
    try {
      await googlePing(t.url, deps);
      await notifyIndexNow([t.url], deps).catch((e) =>
        console.warn(`index-sweep: IndexNow fail ${t.url}: ${e.message}`));
      if (FieldValue && t.ref && typeof t.ref.set === "function") {
        await t.ref.set(
          { seoIndexNotifiedAt: new Date(nowMs).toISOString(), seoIndexedUrl: t.url },
          { merge: true }
        );
      }
      console.log(`🔔 INDEX PING: ${t.collection} ${t.url}`);
      pinged++;
    } catch (e) {
      console.warn(`index-sweep: ping fail ${t.url}: ${e.message}`);
      failed++;
    }
  }
  if (targets.length) {
    console.log(`🔔 Index sweep: ${pinged} ping gaye, ${failed} fail (scan ${rows.length} docs).`);
  }
  return { scanned: rows.length, pinged, failed, targets };
}

module.exports = { sweepIndexPings, selectPingTargets, googlePing, COLLECTIONS, MAX_PER_RUN, WINDOW_MS };
