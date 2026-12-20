#!/usr/bin/env node
/**
 * StudyGyaan STATIC SEO GENERATOR (100% FREE — no Firebase billing needed)
 * ------------------------------------------------------------------------
 * Firestore se saara data padh ke static files banata hai:
 *   sitemap.xml            (sitemap index)
 *   sitemap-main.xml       (static pages)
 *   sitemap-blogs.xml      (with images)
 *   sitemap-jobs.xml       (with images)
 *   sitemap-tests.xml
 *   sitemap-stories.xml    (with images)
 *   sitemap-updates.xml
 *   sitemap-notices.xml    (official board notices: answer key / result / exam dates)
 *   sitemap-courses.xml
 *   sitemap-materials.xml
 *   sitemap-news.xml       (Google News - last 2 days)
 *   sitemap-all.xml        (sab kuch ek file me)
 *   rss.xml + feed.xml     (RSS feed)
 *   recent-urls.txt        (saare public URLs, plain text)
 *   _urls.json             (internal - indexnow.cjs ke liye; FTP pe upload NAHI hota)
 *
 * Auth: env FIREBASE_SERVICE_ACCOUNT me service-account JSON (GitHub secret).
 * Test: node generate.cjs --mock --out ../seo_out   (bina Firestore ke fake data)
 *
 * Logic ai_backend/seo_functions.js se EXACT copy kiya gaya hai.
 */

"use strict";

const fs = require("fs");
const path = require("path");

const WEBSITE_URL = "https://studygyaan.in";

// 🎯 SEO Hub pages (/jobs/10th-pass, /jobs/mp ...) — sitemap me bhi jayenge
let JOB_HUBS = [];
try { JOB_HUBS = require("./hubs.cjs").JOB_HUBS; } catch { /* optional */ }

// ---------- CLI args ----------
const args = process.argv.slice(2);
const MOCK = args.includes("--mock");
const outIdx = args.indexOf("--out");
const OUT_DIR = path.resolve(__dirname, outIdx >= 0 ? args[outIdx + 1] : "../seo_out");

// ---------- Helpers (same as seo_functions.js) ----------
function safeXml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getIsoDate(t, fallback) {
  if (!t) return fallback || new Date().toISOString();
  if (t.toDate) return t.toDate().toISOString();
  return new Date(t).toISOString();
}

function getUtcDate(t, fallback) {
  if (!t) return fallback || new Date().toUTCString();
  if (t.toDate) return t.toDate().toUTCString();
  return new Date(t).toUTCString();
}

function toDateObj(t) {
  if (!t) return null;
  if (t.toDate) return t.toDate();
  const d = new Date(t);
  return isNaN(d) ? null : d;
}

const STATIC_PAGES = [
  { path: "", priority: "1.0", freq: "daily" },
  { path: "/govt-jobs", priority: "0.9", freq: "daily" },
  { path: "/notice-board", priority: "0.9", freq: "daily" },
  { path: "/exam-calendar", priority: "0.9", freq: "daily" },
  { path: "/results", priority: "0.9", freq: "daily" },
  { path: "/answer-key", priority: "0.9", freq: "daily" },
  { path: "/syllabus", priority: "0.9", freq: "daily" },
  { path: "/admit-card", priority: "0.9", freq: "daily" },
  { path: "/tools/", priority: "0.8", freq: "weekly" },
  // 🛠️ Tools sub-pages (20 Dec 2026): ye asal tool routes hain lekin sitemap
  // me kabhi the hi nahi aur bot ko khaali SPA shell milta tha. Ab bot ko
  // tools/.htaccess -> meta.php se asal content milta hai, isliye sitemap me
  // bhi hain taaki Google inhe khoj sake.
  { path: "/tools/photo-resizer", priority: "0.7", freq: "monthly" },
  { path: "/tools/age-calculator", priority: "0.7", freq: "monthly" },
  { path: "/tools/omr-generator", priority: "0.7", freq: "monthly" },
  { path: "/tools/typing-test", priority: "0.7", freq: "monthly" },
  { path: "/tools/resume-maker", priority: "0.7", freq: "monthly" },
  { path: "/tools/pdf-compressor", priority: "0.7", freq: "monthly" },
  { path: "/tools/image-to-pdf", priority: "0.7", freq: "monthly" },
  { path: "/tools/image-converter", priority: "0.7", freq: "monthly" },
  { path: "/tools/font-converter", priority: "0.7", freq: "monthly" },
  { path: "/tools/salary-calculator", priority: "0.7", freq: "monthly" },
  { path: "/tools/score-calculator", priority: "0.7", freq: "monthly" },
  { path: "/tools/physical-calculator", priority: "0.7", freq: "monthly" },
  { path: "/tools/cgpa-calculator", priority: "0.7", freq: "monthly" },
  { path: "/tools/study-timer", priority: "0.7", freq: "monthly" },
  { path: "/tools/note-converter", priority: "0.7", freq: "monthly" },
  { path: "/tools/link-to-pdf", priority: "0.7", freq: "monthly" },
  { path: "/cgpa-to-percentage-calculator/", priority: "0.8", freq: "monthly" },
  { path: "/eligibility-job-finder/", priority: "0.8", freq: "monthly" },
  { path: "/answer-key-calculator/", priority: "0.8", freq: "monthly" },
  { path: "/form-photo-pack/", priority: "0.8", freq: "monthly" },
  { path: "/photo-name-date/", priority: "0.8", freq: "monthly" },
  { path: "/age-relaxation-checker/", priority: "0.8", freq: "monthly" },
  { path: "/normalized-marks-calculator/", priority: "0.8", freq: "monthly" },
  { path: "/document-checklist-generator/", priority: "0.8", freq: "monthly" },
  { path: "/vacancy-competition-calculator/", priority: "0.8", freq: "monthly" },
  { path: "/blog", priority: "0.9", freq: "daily" },
  { path: "/test", priority: "0.9", freq: "daily" },
  { path: "/web-stories", priority: "0.9", freq: "daily" },
  { path: "/free-study-material", priority: "0.8", freq: "weekly" },
  { path: "/e-books", priority: "0.8", freq: "weekly" },
  { path: "/premium-notes", priority: "0.8", freq: "weekly" },
  { path: "/about-us", priority: "0.6", freq: "monthly" },
  { path: "/contact-us", priority: "0.6", freq: "monthly" },
  { path: "/privacy-policy", priority: "0.5", freq: "monthly" },
  { path: "/terms-conditions", priority: "0.5", freq: "monthly" },
  { path: "/courses", priority: "0.8", freq: "weekly" },
  { path: "/update/archive", priority: "0.7", freq: "weekly" },
  { path: "/job/archive", priority: "0.7", freq: "weekly" },
  { path: "/blog/archive", priority: "0.7", freq: "weekly" },
  { path: "/test/archive", priority: "0.7", freq: "weekly" },
  { path: "/web-stories/archive", priority: "0.7", freq: "weekly" },
  { path: "/material/archive", priority: "0.7", freq: "weekly" },
];

function isIndexableDocument(data = {}) {
  if (data.noIndex === true || data.deleted === true || data.isDeleted === true) return false;
  const status = String(data.status || "").trim().toLowerCase();
  return !["draft", "pending", "rejected", "private", "archived", "deleted", "trash"].includes(status);
}

function hasUsefulTitle(data = {}) {
  return String(data.title || data.post_name || "").trim().length >= 5;
}

// Doc timestamp (Timestamp/Date/number/string) → ms. Missing/invalid → 0 (last me, exclude NAHI).
function toMillis(data = {}) {
  const t = data.createdAt || data.updatedAt || data.publishedAt || data.publishedDate;
  if (!t) return 0;
  try {
    if (typeof t === "number") return t;
    if (t.toMillis) return t.toMillis();
    if (t.toDate) return t.toDate().getTime();
    const parsed = Date.parse(t);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

// ---------- Firestore fetch ----------
async function fetchCollections() {
  if (MOCK) {
    console.log("🧪 MOCK MODE — fake data use ho raha hai (Firestore nahi)");
    const now = new Date();
    const old = new Date(Date.now() - 40 * 24 * 3600 * 1000);
    const mk = (n, extra = {}) =>
      Array.from({ length: n }, (_, i) => ({
        id: `doc${i}`,
        data: {
          title: `Mock Title Number ${i} — <test> & "quotes"`,
          slug: `mock-slug-${i}`,
          status: i % 7 === 0 ? "draft" : "published",
          createdAt: i < 2 ? now : old,
          updatedAt: i < 2 ? now : old,
          imageUrl: `https://cdn.example.com/img${i}.jpg`,
          category: "Education",
          description: `<h2>Overview</h2><p>Mock description ${i} for testing the RSS <b>feed</b> &amp; schema</p>`,
          author: "Rahul Sir",
          seoTitle: `Mock SEO Title ${i} 2026 - Apply Online`,
          metaDescription: `Mock meta description number ${i} for SEO testing with enough length here.`,
          organization: "Staff Selection Commission",
          lastDate: i % 2 === 0 ? "15 July 2026" : "15-09-2026",
          totalPosts: `${100 + i} Posts`,
          faqs: [
            { question: `Question ${i}?`, answer: `Answer ${i} with <b>html</b>.` },
            { question: `Dusra sawal ${i}?`, answer: `Dusra jawab ${i}.` },
          ],
          ...extra,
        },
      }));
    return {
      blogs: mk(10),
      jobs: mk(8, {}).concat(mk(2, { type: "COURSE" })),
      mock_tests: mk(5),
      web_stories: mk(5, { coverImage: "https://cdn.example.com/cover.jpg" }),
      fast_track: mk(6),
      notices: mk(3),
      courses: mk(4),
      study_materials: mk(4),
      studyMaterials: [],
    };
  }

  const admin = require("firebase-admin");
  if (!admin.apps.length) {
    const saJson = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!saJson) {
      console.error("❌ FIREBASE_SERVICE_ACCOUNT env/secret missing! GitHub secret set karo.");
      process.exit(1);
    }
    const sa = JSON.parse(saJson);
    admin.initializeApp({
      credential: admin.credential.cert(sa),
      projectId: sa.project_id || "studymaterial-406ad",
    });
  }
  const db = admin.firestore();

  async function grab(coll, limit) {
    try {
      // ⚠️ orderBy("createdAt") NAHI — Firestore orderBy un docs ko RESULT SE
      // BAHAR rakhta hai jinme wo field nahi hai (769 blogs isi se gayab the).
      // Sab lao, memory me newest-first sort karo (bina-date wale last me).
      const snap = await db.collection(coll).limit(limit).get();
      const rows = [];
      snap.forEach((doc) => rows.push({ id: doc.id, data: doc.data() }));
      rows.sort((a, b) => toMillis(b.data) - toMillis(a.data));
      console.log(`   📥 ${coll}: ${rows.length} docs`);
      return rows;
    } catch (e) {
      console.error(`   ⚠️ ${coll} fetch error (skip):`, e.message);
      return [];
    }
  }

  console.log("📡 Firestore se data fetch ho raha hai...");
  return {
    blogs: await grab("blogs", 5000),
    jobs: await grab("jobs", 5000),
    mock_tests: await grab("mock_tests", 2000),
    web_stories: await grab("web_stories", 2000),
    fast_track: await grab("fast_track", 5000),
    notices: await grab("notices", 5000),
    courses: await grab("courses", 5000),
    study_materials: await grab("study_materials", 5000),
    studyMaterials: await grab("studyMaterials", 5000),
  };
}

// ---------- XML builders (logic = seo_functions.js) ----------
const XML_HEAD = `<?xml version="1.0" encoding="UTF-8"?>\n`;
const URLSET_OPEN = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
const URLSET_OPEN_IMG =
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n` +
  `        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n`;

// 🧹 Duplicate <url> entries ek hi urlset me drop karta hai
// (study_materials + studyMaterials ka same slug, duplicate slugs etc.)
function dedupeUrlset(xml) {
  const seen = new Set();
  return xml.replace(/  <url>\n[\s\S]*?  <\/url>\n/g, (block) => {
    const loc = (block.match(/<loc>(.*?)<\/loc>/) || [])[1];
    if (!loc || seen.has(loc)) return "";
    seen.add(loc);
    return block;
  });
}

// ✅ URL normalization — canonical format match (no trailing slash, no www, https)
// (sitemap URL ≠ page canonical URL ho to "non-canonical in sitemap" warning aati hai)
function normalizeSitemapUrl(url) {
  if (!url) return url;
  url = String(url).trim().replace(/\\/g, "/");   // trim + Windows backslash → slash (P0-3)
  url = url.replace(/\/+$/, "");                // trailing slash(es)
  url = url.replace("://www.", "://");          // www → apex
  url = url.replace("http://", "https://");     // https force
  return url;
}

// P0-3: DB me kabhi-kabhi Windows-style relative image paths hote hain
// ("uploads\\repaired\\blogs\\_x.jpg") — image:loc me RAW jaane se Google
// image index toot-ta tha (live sitemap-blogs bug). Absolute https banao.
function safeImageUrl(value) {
  if (!value) return "";
  let u = String(value).trim().replace(/\\/g, "/");
  u = u.replace(/([^:])\/{2,}/g, "$1/");        // dup slashes (:// bachao)
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith("//")) return `https:${u}`;
  if (!u.startsWith("/")) u = `/${u}`;
  return `${WEBSITE_URL}${u}`;
}

function sitemapIndex() {
  const sitemaps = [
    `${WEBSITE_URL}/sitemap-main.xml`,
    `${WEBSITE_URL}/sitemap-blogs.xml`,
    `${WEBSITE_URL}/sitemap-jobs.xml`,
    `${WEBSITE_URL}/sitemap-tests.xml`,
    `${WEBSITE_URL}/sitemap-stories.xml`,
    `${WEBSITE_URL}/sitemap-updates.xml`,
    `${WEBSITE_URL}/sitemap-notices.xml`,
    `${WEBSITE_URL}/sitemap-courses.xml`,
    `${WEBSITE_URL}/sitemap-materials.xml`,
    // NOTE: sitemap-news.xml index me NAHI — news URLs pehle se hi content
    // sitemaps me hain ("multiple sitemaps" overlap warning se bachne ke liye).
    // File abhi bhi banti hai — Google News ke liye manually submit kar sakte ho.
  ];
  let xml = XML_HEAD + `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
  const lastmod = new Date().toISOString();
  sitemaps.forEach((url) => {
    xml += `  <sitemap>\n    <loc>${url}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </sitemap>\n`;
  });
  xml += `</sitemapindex>`;
  return xml;
}

function sitemapMain() {
  let xml = XML_HEAD + URLSET_OPEN;
  STATIC_PAGES.forEach((p) => {
    xml += `  <url>\n    <loc>${WEBSITE_URL}${p.path}</loc>\n    <changefreq>${p.freq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>\n`;
  });
  // 🎯 Hub pages — high-intent search landing pages
  JOB_HUBS.forEach((h) => {
    xml += `  <url>\n    <loc>${WEBSITE_URL}/jobs/${h.slug}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;
  });
  return xml + `</urlset>`;
}

function urlEntry({ loc, lastmod, freq, priority, image, imageTitle, imageCaption }) {
  let x = `  <url>\n    <loc>${normalizeSitemapUrl(loc)}</loc>\n`;
  if (lastmod) x += `    <lastmod>${lastmod}</lastmod>\n`;
  x += `    <changefreq>${freq}</changefreq>\n    <priority>${priority}</priority>\n`;
  if (image) {
    x += `    <image:image>\n      <image:loc>${image}</image:loc>\n`;
    if (imageTitle) x += `      <image:title>${imageTitle}</image:title>\n`;
    if (imageCaption) x += `      <image:caption>${imageCaption}</image:caption>\n`;
    x += `    </image:image>\n`;
  }
  return x + `  </url>\n`;
}

function buildAll(colls, ogMap = {}) {
  const now = new Date().toISOString();
  const nowUtc = new Date().toUTCString();
  const allUrls = []; // {url, lastmod}

  const push = (url, lastmod) => allUrls.push({ url: normalizeSitemapUrl(url), lastmod });

  // 🖼️ Sitemap/RSS image: doc image → generated OG → type fallback
  const imgOr = (pathKey, data, field, fbType) => {
    if (data[field]) return safeXml(safeImageUrl(data[field])); // P0-3 sanitize
    if (ogMap[pathKey]) return `${WEBSITE_URL}${ogMap[pathKey]}`;
    return `${WEBSITE_URL}/fallback/${fbType}.png`;
  };

  // --- blogs ---
  let blogsXml = XML_HEAD + URLSET_OPEN_IMG;
  let allXml = XML_HEAD + URLSET_OPEN_IMG;
  STATIC_PAGES.forEach((p) => {
    allXml += `  <url>\n    <loc>${WEBSITE_URL}${p.path}</loc>\n    <changefreq>${p.freq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>\n`;
    push(`${WEBSITE_URL}${p.path}`, now);
  });

  // 🎯 Hub pages in sitemap-all + recent-urls
  JOB_HUBS.forEach((h) => {
    allXml += `  <url>\n    <loc>${WEBSITE_URL}/jobs/${h.slug}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;
    push(`${WEBSITE_URL}/jobs/${h.slug}`, now);
  });

  colls.blogs.forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.createdAt, now);
    const img = safeXml(safeImageUrl(data.imageUrl) || `${WEBSITE_URL}/og-image.jpg`); // P0-3
    const entry = urlEntry({
      loc: `${WEBSITE_URL}/blog/${slug}`,
      lastmod,
      freq: "weekly",
      priority: "0.9",
      image: img,
      imageTitle: safeXml(data.title || "StudyGyaan Blog"),
      imageCaption: safeXml(data.category || "Education"),
    });
    blogsXml += entry;
    allXml += urlEntry({
      loc: `${WEBSITE_URL}/blog/${slug}`,
      lastmod,
      freq: "weekly",
      priority: "0.9",
      image: img,
      imageTitle: safeXml(data.title || "StudyGyaan Blog"),
    });
    push(`${WEBSITE_URL}/blog/${data.slug || id}`, lastmod);
  });
  blogsXml += `</urlset>`;

  // --- jobs ---
  let jobsXml = XML_HEAD + URLSET_OPEN_IMG;
  let expiredJobsCount = 0;
  // 🗓️ Expired jobs (lastDate beet chuki): 2026-12-07 se sitemap se PURI TARAH
  // BAHAR (pehle sirf priority 0.4 demote hote the). Expired job pages
  // crawled-not-indexed ka sabse bada hissa the — crawl budget fresh jobs par
  // lage. Page khud live rehta hai (/job/archive se linked), sirf sitemap
  // submission band hai.
  let parseLastDateFn = null;
  try { parseLastDateFn = require("./seo_meta.cjs").parseLastDate; } catch { /* optional */ }
  colls.jobs.forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    if ((data.type || "").toUpperCase() === "COURSE") return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.createdAt, now);
    const img = imgOr(`/job/${data.slug || id}`, data, "imageUrl", "job");
    let expired = false;
    if (parseLastDateFn) {
      const vt = parseLastDateFn(data.lastDate);
      expired = Boolean(vt && Date.parse(`${vt}T23:59:59+05:30`) < Date.now());
      if (expired) expiredJobsCount++;
    }
    if (expired) return; // ⛔ expired job sitemap me nahi jayega (2026-12-07)
    const e = urlEntry({
      loc: `${WEBSITE_URL}/job/${slug}`,
      lastmod,
      freq: "daily",
      priority: "1.0",
      image: img,
      imageTitle: safeXml(data.title || "StudyGyaan Job Update"),
    });
    jobsXml += e;
    allXml += e;
    push(`${WEBSITE_URL}/job/${data.slug || id}`, lastmod);
  });
  jobsXml += `</urlset>`;
  if (expiredJobsCount) console.log(`   🗓️ Expired jobs (sitemap se bahar): ${expiredJobsCount}`);

  // --- tests ---
  let testsXml = XML_HEAD + URLSET_OPEN;
  colls.mock_tests.forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.createdAt, now);
    const e = urlEntry({ loc: `${WEBSITE_URL}/test/${slug}`, lastmod, freq: "weekly", priority: "0.7" });
    testsXml += e;
    allXml += e;
    push(`${WEBSITE_URL}/test/${data.slug || id}`, lastmod);
  });
  testsXml += `</urlset>`;

  // --- stories ---
  let storiesXml = XML_HEAD + URLSET_OPEN_IMG;
  colls.web_stories.forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.createdAt, now);
    const e = urlEntry({
      loc: `${WEBSITE_URL}/web-stories/${slug}`,
      lastmod,
      freq: "weekly",
      priority: "0.9",
      image: safeXml(safeImageUrl(data.coverImage) || `${WEBSITE_URL}/og-image.jpg`), // P0-3
      imageTitle: safeXml(data.title || "StudyGyaan Web Story"),
    });
    storiesXml += e;
    allXml += e;
    push(`${WEBSITE_URL}/web-stories/${data.slug || id}`, lastmod);
  });
  storiesXml += `</urlset>`;

  // 🗓️ Stale-update check (2026-12-07): fast_track docs me koi deadline/expiry
  // field NAHI hai (updateDate sirf posting ka mahina/saal hai) — slug ka
  // aakhri month-token (-sept-2026 type) hi us update ka event month hai.
  // Event month khatm hue 60+ din ho gaye hon to update STALE hai → sitemap
  // se bahar. (Firestore scan 7 Dec 2026: 913 published updates me 471 stale.)
  const MONTH_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const isStaleUpdateSlug = (slug) => {
    const ms = [...String(slug || "").matchAll(/-(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)-(\d{4})/gi)];
    if (!ms.length) return false;
    const m = ms[ms.length - 1];
    const endOfMonth = Date.UTC(+m[2], MONTH_IDX[m[1].toLowerCase()] + 1, 0, 23, 59, 59);
    return endOfMonth < Date.now() - 60 * 24 * 3600 * 1000;
  };
  let staleUpdatesCount = 0;

  // --- fast_track updates ---
  let updatesXml = XML_HEAD + URLSET_OPEN;
  colls.fast_track.forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    if (isStaleUpdateSlug(data.slug || id)) { staleUpdatesCount++; return; } // ⛔ stale update sitemap se bahar (2026-12-07)
    // 📋 THIN-UPDATE GUARD HATAYA GAYA (2026-12-05): 2026-11-20 wala guard
    // (articleHtml khaali + description <300 chars → sitemap se bahar) asal
    // published updates ko bhi rok raha tha — Semrush audit (4 Dec 2026) me
    // 566 published /update/ pages sitemap se gayab mile. Ab har published
    // update sitemap me jayega; quality ka faisla page/indexing par hoga,
    // sitemap exclusion par nahi.
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.publishedAt || data.createdAt, now);
    const e = urlEntry({ loc: `${WEBSITE_URL}/update/${slug}`, lastmod, freq: "daily", priority: "0.8" });
    updatesXml += e;
    allXml += urlEntry({ loc: `${WEBSITE_URL}/update/${slug}`, lastmod, freq: "weekly", priority: "0.7" });
    push(`${WEBSITE_URL}/update/${data.slug || id}`, lastmod);
  });
  updatesXml += `</urlset>`;
  if (staleUpdatesCount) console.log(`   🗓️ Stale updates (sitemap se bahar): ${staleUpdatesCount}`);

  // --- notices (official board notices: answer key / result / exam dates) ---
  let noticesXml = XML_HEAD + URLSET_OPEN;
  (colls.notices || []).forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.publishedAt || data.createdAt, now);
    const e = urlEntry({ loc: `${WEBSITE_URL}/notice/${slug}`, lastmod, freq: "daily", priority: "0.8" });
    noticesXml += e;
    allXml += urlEntry({ loc: `${WEBSITE_URL}/notice/${slug}`, lastmod, freq: "weekly", priority: "0.7" });
    push(`${WEBSITE_URL}/notice/${data.slug || id}`, lastmod);
  });
  noticesXml += `</urlset>`;

  // --- courses ---
  let coursesXml = XML_HEAD + URLSET_OPEN;
  colls.courses.forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.createdAt, now);
    const e = urlEntry({ loc: `${WEBSITE_URL}/course/${slug}`, lastmod, freq: "weekly", priority: "0.8" });
    coursesXml += e;
    allXml += e;
    push(`${WEBSITE_URL}/course/${data.slug || id}`, lastmod);
  });
  coursesXml += `</urlset>`;

  // --- materials (dono collections) ---
  let matsXml = XML_HEAD + URLSET_OPEN;
  [...colls.study_materials, ...colls.studyMaterials].forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = safeXml(data.slug || id);
    const lastmod = getIsoDate(data.updatedAt || data.createdAt, now);
    const e = urlEntry({ loc: `${WEBSITE_URL}/material/${slug}`, lastmod, freq: "weekly", priority: "0.7" });
    matsXml += e;
    allXml += e;
    push(`${WEBSITE_URL}/material/${data.slug || id}`, lastmod);
  });
  matsXml += `</urlset>`;

  allXml += `</urlset>`;

  // --- news sitemap (last 2 days: blogs + JOBS + FAST TRACK — sab news hai!) ---
  const twoDaysAgo = new Date();
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
  let newsXml =
    XML_HEAD +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n` +
    `        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n`;

  const newsEntry = (urlPath, data, id) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data) || !data.createdAt) return "";
    const pubDate = toDateObj(data.createdAt);
    if (!pubDate || pubDate < twoDaysAgo) return "";
    const slug = safeXml(data.slug || id);
    let x = `  <url>\n`;
    x += `    <loc>${WEBSITE_URL}/${urlPath}/${slug}</loc>\n`;
    x += `    <news:news>\n`;
    x += `      <news:publication>\n`;
    x += `        <news:name>StudyGyaan</news:name>\n`;
    x += `        <news:language>hi</news:language>\n`;
    x += `      </news:publication>\n`;
    x += `      <news:publication_date>${pubDate.toISOString()}</news:publication_date>\n`;
    x += `      <news:title>${safeXml(data.title || "StudyGyaan Update")}</news:title>\n`;
    x += `      <news:keywords>${safeXml(data.category || "Education")}, StudyGyaan, Sarkari Naukri, Exam Preparation</news:keywords>\n`;
    x += `    </news:news>\n`;
    x += `  </url>\n`;
    return x;
  };

  // Jobs = bharti news (sabse important!) — expired jobs news me bhi nahi
  colls.jobs.slice(0, 50).forEach(({ id, data }) => {
    if ((data.type || "").toUpperCase() === "COURSE") return;
    if (parseLastDateFn) {
      const vt = parseLastDateFn(data.lastDate);
      if (vt && Date.parse(`${vt}T23:59:59+05:30`) < Date.now()) return;
    }
    newsXml += newsEntry("job", data, id);
  });
  // Fast track = result/admit card news — stale (purane event month) wale nahi
  colls.fast_track.slice(0, 50).forEach(({ id, data }) => {
    if (isStaleUpdateSlug(data.slug || id)) return;
    newsXml += newsEntry("update", data, id);
  });
  // Notices = exam news (answer key / result / exam dates — sabse time-sensitive!)
  (colls.notices || []).slice(0, 50).forEach(({ id, data }) => {
    newsXml += newsEntry("notice", data, id);
  });
  // Blogs
  colls.blogs.slice(0, 100).forEach(({ id, data }) => {
    newsXml += newsEntry("blog", data, id);
  });
  newsXml += `</urlset>`;

  // --- RSS ---
  let rss = XML_HEAD;
  rss += `<rss version="2.0"\n`;
  rss += `  xmlns:dc="http://purl.org/dc/elements/1.1/"\n`;
  rss += `  xmlns:atom="http://www.w3.org/2005/Atom"\n`;
  rss += `  xmlns:media="http://search.yahoo.com/mrss/">\n`;
  rss += `<channel>\n`;
  rss += `  <title>StudyGyaan - Sarkari Naukri &amp; Exam Preparation</title>\n`;
  rss += `  <link>${WEBSITE_URL}</link>\n`;
  rss += `  <description>Latest Govt Jobs, Mock Tests, Free Study Material &amp; Exam Updates</description>\n`;
  rss += `  <language>hi</language>\n`;
  rss += `  <lastBuildDate>${nowUtc}</lastBuildDate>\n`;
  rss += `  <managingEditor>admin@studygyaan.in (StudyGyaan)</managingEditor>\n`;
  rss += `  <webMaster>admin@studygyaan.in (StudyGyaan)</webMaster>\n`;
  rss += `  <copyright>2025 StudyGyaan.in All Rights Reserved</copyright>\n`;
  rss += `  <ttl>60</ttl>\n`;
  rss += `  <atom:link href="${WEBSITE_URL}/rss.xml" rel="self" type="application/rss+xml"/>\n`;
  rss += `  <image>\n    <url>${WEBSITE_URL}/logo.png</url>\n    <title>StudyGyaan</title>\n    <link>${WEBSITE_URL}</link>\n    <width>144</width>\n    <height>144</height>\n  </image>\n`;
  colls.blogs.slice(0, 50).forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slugOrId = data.slug || id;
    const itemUrl = `${WEBSITE_URL}/blog/${slugOrId}`;
    const imageUrl = imgOr(`/blog/${slugOrId}`, data, "imageUrl", "blog");
    rss += `  <item>\n`;
    rss += `    <title><![CDATA[${data.title || "StudyGyaan Update"}]]></title>\n`;
    rss += `    <link>${itemUrl}</link>\n`;
    rss += `    <guid isPermaLink="true">${itemUrl}</guid>\n`;
    rss += `    <pubDate>${getUtcDate(data.createdAt, nowUtc)}</pubDate>\n`;
    rss += `    <description><![CDATA[${data.description ? String(data.description).substring(0, 500) : "Read more on StudyGyaan.in"}]]></description>\n`;
    rss += `    <category><![CDATA[${data.category || "Education"}]]></category>\n`;
    rss += `    <dc:creator><![CDATA[${data.author || "Rahul Sir"}]]></dc:creator>\n`;
    rss += `    <dc:date>${getIsoDate(data.createdAt, now)}</dc:date>\n`;
    rss += `    <media:content\n      url="${safeXml(imageUrl)}"\n      medium="image"\n      type="image/jpeg"\n      width="1200"\n      height="630"/>\n`;
    rss += `    <media:thumbnail url="${safeXml(imageUrl)}" width="300" height="200"/>\n`;
    rss += `  </item>\n`;
  });
  // 📱 Web Stories bhi feed me — subscribers/Readers apps ko turant milegi
  (colls.web_stories || []).slice(0, 20).forEach(({ id, data }) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slugOrId = data.slug || id;
    const itemUrl = `${WEBSITE_URL}/web-stories/${slugOrId}`;
    const imageUrl = imgOr(`/web-stories/${slugOrId}`, data, "coverImage", "story");
    rss += `  <item>\n`;
    rss += `    <title><![CDATA[${data.title || "StudyGyaan Web Story"}]]></title>\n`;
    rss += `    <link>${itemUrl}</link>\n`;
    rss += `    <guid isPermaLink="true">${itemUrl}</guid>\n`;
    rss += `    <pubDate>${getUtcDate(data.createdAt, nowUtc)}</pubDate>\n`;
    rss += `    <description><![CDATA[${data.description ? String(data.description).substring(0, 300) : "Tap karke story padhein — StudyGyaan.in"}]]></description>\n`;
    rss += `    <category><![CDATA[${data.category || "Web Story"}]]></category>\n`;
    rss += `    <media:content\n      url="${safeXml(imageUrl)}"\n      medium="image"\n      type="image/jpeg"\n      width="1200"\n      height="630"/>\n`;
    rss += `    <media:thumbnail url="${safeXml(imageUrl)}" width="300" height="200"/>\n`;
    rss += `  </item>\n`;
  });
  rss += `</channel>\n</rss>`;

  return {
    "sitemap.xml": sitemapIndex(),
    "sitemap-main.xml": dedupeUrlset(sitemapMain()),
    "sitemap-blogs.xml": dedupeUrlset(blogsXml),
    "sitemap-jobs.xml": dedupeUrlset(jobsXml),
    "sitemap-tests.xml": dedupeUrlset(testsXml),
    "sitemap-stories.xml": dedupeUrlset(storiesXml),
    "sitemap-updates.xml": dedupeUrlset(updatesXml),
    "sitemap-notices.xml": dedupeUrlset(noticesXml),
    "sitemap-courses.xml": dedupeUrlset(coursesXml),
    "sitemap-materials.xml": dedupeUrlset(matsXml),
    "sitemap-news.xml": dedupeUrlset(newsXml),
    // ❌ sitemap-all.xml BAND — har URL 2-3 sitemaps me duplicate tha
    //    (Ahrefs "Page in multiple sitemaps" 2,147 pages ka cause).
    //    Purana URL .htaccess se 301 → /sitemap.xml
    "rss.xml": rss,
    "feed.xml": rss,
    "recent-urls.txt": Array.from(new Set(allUrls.map((u) => normalizeSitemapUrl(u.url)))).join("\n"),
    "_urls.json": JSON.stringify(allUrls.filter((u, i, arr) => arr.findIndex((x) => x.url === u.url) === i).map((u) => ({ ...u, url: normalizeSitemapUrl(u.url) })), null, 0),
  };
}

// ---------- OG image generation (pages without image) ----------
const MAX_OG_PER_RUN = 400;

function collectOgTasks(colls) {
  const tasks = [];
  const add = (pathKey, type, data, imgFields) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    if (imgFields.some((f) => data[f])) return; // image already hai
    tasks.push({
      path: pathKey,
      type,
      slug: String(data.slug || ""),
      title: String(data.title || ""),
      subtitle: String(data.category || data.organization || data.author || ""),
    });
  };
  (colls.blogs || []).forEach(({ id, data }) => add(`/blog/${data.slug || id}`, "blog", data, ["imageUrl", "image"]));
  (colls.jobs || []).forEach(({ id, data }) => {
    if ((data.type || "").toUpperCase() === "COURSE") return;
    add(`/job/${data.slug || id}`, "job", data, ["imageUrl", "image"]);
  });
  (colls.fast_track || []).forEach(({ id, data }) => add(`/update/${data.slug || id}`, "update", data, ["imageUrl", "image"]));
  (colls.mock_tests || []).forEach(({ id, data }) => add(`/test/${data.slug || id}`, "test", data, ["imageUrl", "image"]));
  (colls.courses || []).forEach(({ id, data }) => add(`/course/${data.slug || id}`, "course", data, ["imageUrl", "image"]));
  [...(colls.study_materials || []), ...(colls.studyMaterials || [])].forEach(({ id, data }) =>
    add(`/material/${data.slug || id}`, "material", data, ["imageUrl", "image"])
  );
  (colls.web_stories || []).forEach(({ id, data }) => add(`/web-stories/${data.slug || id}`, "story", data, ["coverImage", "imageUrl"]));
  return tasks;
}

async function generateOgImages(colls) {
  const og = require("./og_svg.cjs");
  const ogDir = path.join(OUT_DIR, "og");
  fs.mkdirSync(ogDir, { recursive: true });
  const tasks = collectOgTasks(colls);
  if (!tasks.length) {
    console.log("   🖼️ OG images: sab pages ke paas image hai — kuch nahi banana");
    return {};
  }
  console.log(`   🖼️ OG images needed: ${tasks.length} (cap ${MAX_OG_PER_RUN}/run)`);
  const ogMap = {};
  let done = 0;
  let failed = 0;
  for (const t of tasks.slice(0, MAX_OG_PER_RUN)) {
    const key = og.ogFileKey(t.type, t.slug || t.path, t.title);
    const pngPath = path.join(ogDir, `${key}.png`);
    try {
      if (!fs.existsSync(pngPath) || fs.statSync(pngPath).size < 1000) {
        const svg = og.buildOgSvg({ canonicalType: t.type, title: t.title, subtitle: t.subtitle });
        const ok = await og.renderSvgToPng(svg, pngPath);
        if (!ok) { failed++; continue; }
      }
      ogMap[t.path] = `/og/${key}.png`;
      done++;
    } catch {
      failed++;
    }
  }
  console.log(`   🖼️ OG images ready: ${done}${failed ? ` (failed: ${failed} — fallback use hoga)` : ""}`);
  return ogMap;
}

// Type-wise generic fallback thumbs (/fallback/*.png) — ogMap miss hone par kaam aate hain
async function generateFallbackImages() {
  const og = require("./og_svg.cjs");
  const fbDir = path.join(OUT_DIR, "fallback");
  fs.mkdirSync(fbDir, { recursive: true });
  const GENERIC = {
    blog: ["StudyGyaan Study Blog", "Free Notes + Preparation Guide"],
    job: ["Sarkari Naukri Update", "Latest Govt Job Notification"],
    update: ["Fast Track Update", "Result / Admit Card / Answer Key"],
    test: ["Free Mock Test", "Online Practice Set"],
    material: ["Study Material", "Free PDF Notes Download"],
    course: ["Preparation Course", "Complete Exam Course"],
    story: ["Web Story", "Visual Update"],
    default: ["StudyGyaan", "Sarkari Naukri + Free Study Material"],
  };
  let made = 0;
  for (const [type, [title, sub]] of Object.entries(GENERIC)) {
    const pngPath = path.join(fbDir, `${type}.png`);
    try {
      if (fs.existsSync(pngPath) && fs.statSync(pngPath).size > 1000) { made++; continue; }
      const svg = og.buildOgSvg({ canonicalType: type, title, subtitle: sub });
      if (await og.renderSvgToPng(svg, pngPath)) made++;
    } catch { /* skip */ }
  }
  console.log(`   🖼️ Fallback thumbs: ${made}/${Object.keys(GENERIC).length}`);
}

// ---------- 🔎 Site Search Index ----------
// Frontend ka search box Firestore par query NAHI karta (purana collectionGroup
// wala tareeka fail/slow tha — live par har khoj 0 results deti thi). Ab roz ke
// seo run me ek halka search-index.json banta hai (sirf title + path + type +
// org/category/subject) jo FTP se site root par jata hai; browser use ek baar
// load karke apne andar hi khojta hai — turant aur hamesha kaam karta hai.
function buildSearchIndex(colls) {
  const entries = [];
  const seen = new Set();
  const seenDup = new Set();
  const clean = (v, max = 140) =>
    String(v || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  function add(kind, path, data, extraParts) {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    if (seen.has(path)) return;
    const title = clean(data.title || data.post_name, 160);
    if (title.length < 3) return;
    const extra = clean((extraParts || []).filter(Boolean).join(" · "));
    seen.add(path);
    const item = { t: title, u: path, k: kind };
    if (extra) item.s = extra;
    entries.push({ item, d: toMillis(data) });
  }
  (colls.jobs || []).forEach(({ id, data }) => {
    if ((data.type || "").toUpperCase() === "COURSE") return;
    add("job", `/job/${data.slug || id}`, data, [
      data.organization,
      data.category,
      data.location,
      data.lastDate ? `Last Date: ${data.lastDate}` : "",
    ]);
  });
  (colls.fast_track || []).forEach(({ id, data }) =>
    add("update", `/update/${data.slug || id}`, data, [data.category])
  );
  (colls.blogs || []).forEach(({ id, data }) =>
    add("blog", `/blog/${data.slug || id}`, data, [data.category])
  );
  (colls.mock_tests || []).forEach(({ id, data }) =>
    add("test", `/test/${data.slug || id}`, data, [data.subject, data.category])
  );
  [...(colls.study_materials || []), ...(colls.studyMaterials || [])].forEach(({ id, data }) =>
    add("material", `/material/${data.slug || id}`, data, [data.subject, data.category])
  );
  (colls.web_stories || []).forEach(({ id, data }) =>
    add("story", `/web-stories/${data.slug || id}`, data, [data.category])
  );
  (colls.courses || []).forEach(({ id, data }) =>
    add("course", `/course/${data.slug || id}`, data, [data.category])
  );
  entries.sort((a, b) => b.d - a.d); // naye pehle — same score par frontend inhi ko upar rakhega
  // Firestore me kuch cheezein do baar (alag slug/id se) padi hain — search me
  // ek hi title+extra wala duplicate dikhe to kharab lagta hai, isliye sabse
  // naya wala rakh kar baaki hata do. Dhyaan: sirf title same hona kaafi nahi —
  // extra (org/category) bhi same hona chahiye, warna alag-alag asal posts
  // (jaise do university ki "Assistant Professor" bharti) galti se chhup jayengi.
  const items = [];
  for (const e of entries) {
    const dupKey = `${e.item.k}|${e.item.t.toLowerCase()}|${(e.item.s || "").toLowerCase()}`;
    if (seenDup.has(dupKey)) continue;
    seenDup.add(dupKey);
    items.push(e.item);
  }
  console.log(`   🔎 search-index.json: ${items.length} items`);
  return JSON.stringify({ v: 1, generated: new Date().toISOString(), count: items.length, items });
}

// ---------- Main ----------
async function main() {
  const colls = await fetchCollections();

  // 🖼️ Pehle OG images banao (jin pages ko image nahi hai) — sitemap/meta dono use karenge
  const ogMap = await generateOgImages(colls);
  await generateFallbackImages();

  const files = buildAll(colls, ogMap);

  // 🤖 Bot-SEO meta files (meta.php ke liye) — jobs/updates full schema, baaki preview
  try {
    const { buildMetaFiles } = require("./seo_meta.cjs");
    Object.assign(files, buildMetaFiles(colls, { ogMap }));
  } catch (e) {
    console.error("⚠️ seo_meta build error (skip):", e.message);
  }

  // 🔎 Search index (site ke search box ke liye) — fail ho to baaki files par asar nahi
  try {
    files["search-index.json"] = buildSearchIndex(colls);
  } catch (e) {
    console.error("⚠️ search-index build error (skip):", e.message);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  let totalUrls = 0;
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(OUT_DIR, name), content, "utf8");
    const kb = (Buffer.byteLength(content) / 1024).toFixed(1);
    console.log(`   ✅ ${name} (${kb} KB)`);
  }

  // meta.php ko bhi upload folder me copy karo
  // 🧮 CGPA calculator static page (19 Dec 2026) — visitor + bot dono ko
  // yahi pura HTML milta hai; directory hai isliye URL trailing slash par
  // 301 hota hai, canonical/sitemap bhi slash wala rakha hai.
  try {
    const cgpaDir = path.join(OUT_DIR, "cgpa-to-percentage-calculator");
    fs.mkdirSync(cgpaDir, { recursive: true });
    fs.copyFileSync(path.join(__dirname, "cgpa-to-percentage-calculator.html"), path.join(cgpaDir, "index.html"));
    console.log("   ✅ cgpa-to-percentage-calculator/index.html (copied)");
  } catch (e) {
    console.error("⚠️ cgpa page copy error:", e.message);
  }


  // 🧰 8 naye static tools (20 Dec 2026, Eric order) — CGPA pattern:
  // seo_static/<slug>.html -> seo_out/<slug>/index.html (visitor+bot dono).
  const NEW_TOOL_SLUGS = ["eligibility-job-finder", "answer-key-calculator", "form-photo-pack", "photo-name-date", "age-relaxation-checker", "normalized-marks-calculator", "document-checklist-generator", "vacancy-competition-calculator"];
  for (const slug of NEW_TOOL_SLUGS) {
    try {
      const dir = path.join(OUT_DIR, slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(__dirname, slug + ".html"), path.join(dir, "index.html"));
      console.log("   ✅ " + slug + "/index.html (copied)");
    } catch (e) { console.error("⚠️ " + slug + " copy error:", e.message); }
  }
  // 🎯 Eligibility Job Finder ka data — asal jobs se roz Daily SEO ke saath
  // refresh. Qualification text se level andaaz; pakka na ho to null
  // (page use "notification me pakka karein" section me rakhta hai).
  try {
    const qualLevel = (q) => {
      // Post-wise bhartiyon me kai level ek saath likhe hote hain
      // ("10th / ITI / B.Tech") — sabse kam level required mano, taaki
      // kam padha student galat tareeke se bahar na ho; page par
      // "notification me pakka karein" disclaimer hai hi.
      const t = String(q || "").toLowerCase();
      if (!t) return null;
      const found = [];
      if (/8th|class viii|middle school/.test(t)) found.push("8th");
      if (/10th|matric|sslc|high school/.test(t)) found.push("10th");
      if (/12th|intermediate|10\+2|higher secondary|\bhsc\b/.test(t)) found.push("12th");
      if (/\biti\b|industrial training/.test(t)) found.push("ITI");
      if (/diploma|polytechnic/.test(t)) found.push("Diploma");
      if (/graduat|bachelor|b\.?tech|b\.?sc|b\.?a\b|b\.?com|mbbs|degree/.test(t)) found.push("Graduate");
      if (/ph\.?d|post.?graduat|\bp\.?g\b|master|m\.?tech|m\.?sc|mba|\bmd\b|\bms\b/.test(t)) found.push("Post Graduate");
      return found.length ? found[0] : null;
    };
    const numOrNull = (v) => { const n = parseInt(String(v == null ? "" : v).replace(/[^0-9]/g, ""), 10); return Number.isFinite(n) && n > 0 ? n : null; };
    const stateOf = (loc) => {
      const t = String(loc || "");
      if (/all india/i.test(t)) return "All India";
      const states = ["Uttar Pradesh","Bihar","Madhya Pradesh","Rajasthan","Maharashtra","West Bengal","Gujarat","Karnataka","Tamil Nadu","Andhra Pradesh","Telangana","Kerala","Punjab","Haryana","Delhi","Jharkhand","Odisha","Assam","Chhattisgarh","Uttarakhand","Himachal Pradesh","Jammu","Kashmir","Goa","Tripura","Manipur","Meghalaya","Nagaland","Arunachal","Mizoram","Sikkim","Puducherry","Chandigarh"];
      const hit = states.find((s) => t.toLowerCase().includes(s.toLowerCase()));
      return hit || "All India";
    };
    let parseLD = null;
    try { parseLD = require("./seo_meta.cjs").parseLastDate; } catch {}
    const today = new Date().toISOString().slice(0, 10);
    const eligJobs = [];
    for (const { id, data } of colls.jobs || []) {
      if (!isIndexableDocument(data) || !hasUsefulTitle(data)) continue;
      if ((data.type || "").toUpperCase() === "COURSE") continue;
      const ld = parseLD ? parseLD(data.lastDate) : null;
      if (ld && ld < today) continue;
      const ql = qualLevel(data.qualification || data.eligibility);
      eligJobs.push({
        title: String(data.title || "").trim(),
        url: `${WEBSITE_URL}/job/${data.slug || id}`,
        qualification: ql ? [ql] : null,
        minAge: numOrNull(data.minAge),
        maxAge: numOrNull(data.ageLimit),
        categoryRelaxation: { OBC: 3, SC: 5, ST: 5 },
        state: stateOf(data.location),
        lastDate: ld || null,
        vacancies: numOrNull(data.vacancies),
      });
      if (eligJobs.length >= 300) break;
    }
    const eligDir = path.join(OUT_DIR, "eligibility-job-finder");
    fs.mkdirSync(eligDir, { recursive: true });
    fs.writeFileSync(path.join(eligDir, "jobs-data.json"), JSON.stringify({ generatedAt: new Date().toISOString(), source: "studygyaan-daily-seo", jobs: eligJobs }), "utf8");
    console.log(`   ✅ eligibility-job-finder/jobs-data.json (${eligJobs.length} jobs)`);
  } catch (e) { console.error("⚠️ jobs-data.json error:", e.message); }

  // 🛠️ /tools/ bot routing (20 Dec 2026): tools physical directory hai,
  // parent .htaccess ka bot rule wahan nahi pahunchta — bot ko 608B khaali
  // shell milta tha. tools/.htaccess sirf crawlers ko /meta.php bhejta hai;
  // visitor ko wahi tools app milti hai. Visitor files (index.html/assets)
  // yahan se kabhi overwrite nahi hoti.
  try {
    const toolsDir = path.join(OUT_DIR, "tools");
    fs.mkdirSync(toolsDir, { recursive: true });
    fs.copyFileSync(path.join(__dirname, "tools.htaccess"), path.join(toolsDir, ".htaccess"));
    console.log("   ✅ tools/.htaccess (copied)");
  } catch (e) {
    console.error("⚠️ tools .htaccess copy error:", e.message);
  }

  try {
    fs.copyFileSync(path.join(__dirname, "meta.php"), path.join(OUT_DIR, "meta.php"));
    console.log("   ✅ meta.php (copied)");
  } catch (e) {
    console.error("⚠️ meta.php copy error:", e.message);
  }

  try {
    totalUrls = JSON.parse(files["_urls.json"]).length;
  } catch {}
  console.log(`\n🎉 DONE! ${Object.keys(files).length + 1} files → ${OUT_DIR}`);
  console.log(`   Total URLs in sitemaps: ${totalUrls}`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error("❌ FATAL:", e);
    process.exit(1);
  });
}

module.exports = { toMillis, safeImageUrl, normalizeSitemapUrl, buildAll, buildSearchIndex };
