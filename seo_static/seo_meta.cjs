/**
 * seo_meta.cjs — 🤖 BOT-SEO DATA GENERATOR (meta.php ke liye)
 * ============================================================
 * Firestore data se 3 JSON files banata hai jo meta.php (cPanel PHP) use karta hai:
 *
 *   seo-meta-jobs.json     → /job/... pages: FULL article HTML + JobPosting + FAQ schema
 *   seo-meta-updates.json  → /update/... pages: FULL article HTML + NewsArticle + FAQ schema
 *   seo-meta-pages.json    → blog/test/course/material/web-stories: preview meta (title/desc/image)
 *
 * SIRF PUBLISHED content included hota hai (draft/pending kabhi nahi).
 * generate.cjs isko call karta hai — alag workflow step ki zaroorat nahi.
 */

"use strict";

const SITE = "https://studygyaan.in";
const ORG_NAME = "StudyGyaan";
const LOGO = `${SITE}/logo.png`;
const DEFAULT_IMG = `${SITE}/og-image.jpg`;

// ---------- helpers ----------
function stripHtml(s) {
  return String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function truncate(s, n) {
  s = String(s || "").trim();
  return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…";
}
// 🏷️ Title cap (SiteOne audit 2026-11-20: 380 pages ke title 60+ chars the) —
// 58 chars par word-boundary cut, taaki search result me title pura dikhe.
function capTitle(t) {
  t = String(t || "").replace(/\s+/g, " ").trim();
  if (t.length <= 58) return t;
  let cut = t.slice(0, 58);
  const sp = cut.lastIndexOf(" ");
  if (sp > 30) cut = cut.slice(0, sp);
  return cut.replace(/[\s\|\-:–—,;.!?]+$/, "").trim() || t.slice(0, 58).trim();
}

// 🔽 Content ke andar ke <h1> → <h2>: page ka ekmatra H1 meta.php title se
// banata hai; articleHtml/content me ghusa dusra H1 "multiple H1" flaw tha.
function demoteH1(html) {
  return String(html || "").replace(/<h1(?=[\s>])/gi, "<h2").replace(/<\/h1\s*>/gi, "</h2>");
}

// 📝 Description fallback: khaali/chhoti (<40) description content ke pehle
// hisse se bane; content bhi na ho to title-based template (kabhi khaali nahi).
function deriveDesc(e) {
  const text = stripHtml(e.content || "").replace(/\s+/g, " ").trim();
  if (text.length >= 40) {
    let cut = text.slice(0, 157);
    const dot = cut.lastIndexOf(". ");
    if (dot > 60) cut = cut.slice(0, dot + 1);
    else {
      const sp = cut.lastIndexOf(" ");
      if (sp > 60) cut = cut.slice(0, sp);
    }
    return cut.trim();
  }
  return truncate(`${e.t} — StudyGyaan par iski poori jaankari padho: eligibility, important dates, vacancy details, syllabus aur apply karne ka seedha tareeka.`, 160);
}


// P0-3: DB image paths me Windows backslash / relative path — meta.php ke
// og:image + JSON img fields ke liye absolute https banao (generate.cjs twin).
function safeImageUrl(value) {
  if (!value) return "";
  let u = String(value).trim().replace(/\\/g, "/");
  u = u.replace(/([^:])\/{2,}/g, "$1/");
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith("//")) return `https:${u}`;
  if (!u.startsWith("/")) u = `/${u}`;
  return `${SITE}${u}`;
}

/**
 * 🚑 LONE-SURROGATE KILLER (404-massacre fix, 2026-10-07):
 * truncate()/slice() UTF-16 code-units pe emoji pair ko beech me kaat sakta hai
 * → JSON.stringify lone `\ud83d` escape likhta hai → PHP json_decode NULL
 * → meta.php har story URL pe 404 de deta tha. Ye helper lone surrogates
 * hata deta hai (paired emoji safe rehte hain).
 */
function stripLoneSurrogates(s) {
  return String(s == null ? "" : s).replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    ""
  );
}
// JSON.stringify replacer — har string value sanitize hoti hai
function jsonSanitizer(key, value) {
  return typeof value === "string" ? stripLoneSurrogates(value) : value;
}

function toIso(t, fallback) {
  if (!t) return fallback || null;
  try {
    if (t.toDate) return t.toDate().toISOString();
    const d = new Date(t);
    return isNaN(d) ? (fallback || null) : d.toISOString();
  } catch {
    return fallback || null;
  }
}

const HINDI_MONTHS = {
  "जनवरी": 0, "फरवरी": 1, "मार्च": 2, "अप्रैल": 3, "मई": 4, "जून": 5,
  "जुलाई": 6, "अगस्त": 7, "सितंबर": 8, "सितम्बर": 8, "अक्टूबर": 9,
  "नवंबर": 10, "नवम्बर": 10, "दिसंबर": 11, "दिसम्बर": 11,
};

/** lastDate string ("15 July 2026", "15-07-2026", "15/07/2026", Hindi) → ISO ya null */
function parseLastDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  // Try native parse ("15 July 2026", ISO...)
  const d1 = new Date(s);
  if (!isNaN(d1) && d1.getFullYear() > 2000) return d1.toISOString().slice(0, 10);
  // dd-mm-yyyy ya dd/mm/yyyy
  const m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) {
    const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
  }
  // Hindi month: "15 जुलाई 2026"
  const h = s.match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
  if (h && HINDI_MONTHS[h[2]] !== undefined) {
    const d = new Date(Date.UTC(+h[3], HINDI_MONTHS[h[2]], +h[1]));
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
  }
  return null;
}

function isIndexableDocument(data = {}) {
  if (data.noIndex === true || data.deleted === true || data.isDeleted === true) return false;
  const status = String(data.status || "").trim().toLowerCase();
  return !["draft", "pending", "rejected", "private", "archived", "deleted", "trash"].includes(status);
}

// 🧹 Slug clean: Firestore slug me kabhi leading/trailing space ya slash aa jaye to
// sitemap (normalized) aur JSON key (raw) ka MISMATCH ho jata hai → bot-404.
// Dono builders ab IDENTICAL clean slug use karte hain.
function cleanSlug(value, fallback) {
  const s = String(value ?? fallback ?? "").trim().replace(/^\/+|\/+$/g, "");
  return s || String(fallback ?? "").trim();
}

function hasUsefulTitle(data = {}) {
  return String(data.title || data.post_name || "").trim().length >= 5;
}

function faqSchema(faqs) {
  if (!Array.isArray(faqs) || !faqs.length) return null;
  const items = faqs
    .filter((f) => f && f.question && f.answer)
    .slice(0, 20)
    .map((f) => ({
      "@type": "Question",
      name: stripHtml(f.question),
      acceptedAnswer: { "@type": "Answer", text: stripHtml(f.answer) },
    }));
  if (!items.length) return null;
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items };
}

// ---------- main builder ----------
// opts.ogMap: { "/blog/<slug>": "/og/<file>.png" } — generate.cjs dwara banayi
// gayi per-page branded OG images (pages jo khud image ke bina hain).
// ---------- 🎯 FACTUAL JobPosting helpers (GSC improve-appearance, conditional-only) ----------
// Rule: NEVER invent data — region sirf EXACT Indian state match pe, salary sirf
// salary/payScale field ke STRICT parse se. Ambiguous → field OMIT (fake nahi).
const IN_STATES = new Set([
    "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "chattisgarh",
    "goa", "gujarat", "haryana", "himachal pradesh", "jharkhand", "karnataka", "kerala",
    "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland",
    "odisha", "orissa", "punjab", "rajasthan", "sikkim", "tamil nadu", "telangana",
    "tripura", "uttar pradesh", "uttarakhand", "uttaranchal", "west bengal",
    "delhi", "new delhi", "jammu and kashmir", "jammu & kashmir", "ladakh", "chandigarh",
    "puducherry", "pondicherry", "andaman and nicobar islands", "andaman & nicobar islands",
    "dadra and nagar haveli and daman and diu", "dadra & nagar haveli and daman & diu",
    "lakshadweep",
]);
const IN_STATE_CODES = new Set(["up", "mp", "hp"]);

function normStateJs(text) {
    return String(text || "").toLowerCase().replace(/[^a-z&\s]/g, " ").replace(/\s+/g, " ").trim();
}

function titleCaseStateJs(s) {
    const map = { up: "Uttar Pradesh", mp: "Madhya Pradesh", hp: "Himachal Pradesh", delhi: "Delhi", "new delhi": "Delhi" };
    if (map[s]) return map[s];
    return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function deriveAddressRegionCjs(location) {
    const raw = String(location || "").trim();
    if (!raw) return null;
    const whole = normStateJs(raw);
    if (IN_STATES.has(whole)) return titleCaseStateJs(whole);
    const parts = raw.split(",").map((p) => normStateJs(p)).filter(Boolean);
    for (const part of parts) {
        if (IN_STATES.has(part)) return titleCaseStateJs(part);
    }
    for (const part of [whole, ...parts]) {
        const words = part.split(" ");
        const code = words.find((w) => IN_STATE_CODES.has(w));
        if (code) return titleCaseStateJs(code);
    }
    return null;
}

// 📍 Job address todna (GSC 2026-12-16: streetAddress/postalCode gayab).
// Rule wahi: NEVER invent — postalCode sirf location me asal 6-digit PIN mile
// tabhi; streetAddress sirf tab jab location me locality se pehle asal
// sanstha/sadak/mohalla wala hissa ho. City+State wale me street NAHI banega.
const GENERIC_LOC_PART = /^(all india.*|pan india|all over india|across india|across the country|anywhere.*|various.*|india|transferable.*|.*transferable.*|.*recruitment.*|.*service liability.*|remote.*|other locations?|ho|regional offices.*|sites?|.*ट्रांसफर.*|.*कहीं भी.*)$/i;
const STREET_HINT = /(road|street|nagar|marg|colony|sector|block|phase|campus|university|college|institute|hospital|department|factory|tribunal|kendra|village|district|school|academy|centre|center|dockyard|section|laboratory|division|office|complex|building|floor|plot|industrial|estate|railway|airport|port|fort|cantonment|bhawan|bhavan|sadan|mandal|parishad|nigam|board|commission|authority|society|trust|faculty|polytechnic|vidyalaya|ashram|math|temple|church|masjid)/i;

function stateInPart(part) {
    const norm = normStateJs(part).replace(/^u t /, "").replace(/^ut /, "").trim();
    if (IN_STATES.has(norm)) return { state: norm, exact: true };
    // Lambe state naam pehle, taaki "new delhi" me "delhi" pehle na pakde.
    const sorted = [...IN_STATES].sort((a, b) => b.length - a.length);
    for (const st of sorted) {
        if (new RegExp(`(^| )${st.replace(/&/g, "&")}($| )`).test(norm)) return { state: st, exact: false };
    }
    return null;
}

function parseJobAddressCjs(location) {
    const raw0 = stripHtml(location);
    if (!raw0) return { "@type": "PostalAddress", addressLocality: "India", addressCountry: "IN" };
    // PIN: sirf location string me asal 6-digit PIN ho tabhi postalCode.
    const pinMatch = raw0.match(/\b([1-9]\d{5})\b/);
    const postalCode = pinMatch ? pinMatch[1] : null;
    let raw = raw0.replace(/\b[1-9]\d{5}\b/g, " ").replace(/[\s\-–—]+$/, "").trim();
    // Bracket wala hissa bhi address ka hissa ho sakta hai (e.g. "(Odisha)").
    raw = raw.replace(/[()]/g, ",");
    let parts = raw.split(",").map((x) => x.replace(/[\s\-–—]+$/, "").replace(/^[\s\-–—]+/, "").trim()).filter(Boolean);
    parts = parts.filter((x, i) => i === 0 || !GENERIC_LOC_PART.test(x));
    if (!parts.length) parts = [raw0];

    let region = null, locality = null, street = null;
    let stateIdx = -1, stateExact = false;
    for (let i = 0; i < parts.length; i++) {
        const hit = stateInPart(parts[i]);
        if (hit) { stateIdx = i; region = titleCaseStateJs(hit.state); stateExact = hit.exact; break; }
    }
    if (stateIdx >= 0) {
        const before = parts.slice(0, stateIdx);
        const after = parts.slice(stateIdx + 1).filter((x) => !GENERIC_LOC_PART.test(x));
        if (!stateExact) {
            // "University of Delhi" / "District Courts of Madhya Pradesh":
            // state wala shabd hata kar bacha hissa street/locality banta hai.
            const rest = parts[stateIdx].replace(new RegExp(region, "i"), "").replace(/\b(of|in|at|u\.?t\.?)\b/gi, " ").replace(/\s+/g, " ").trim();
            const all = [...before, ...(rest ? [rest] : [])];
            if (all.length >= 2 && /^(university|district courts?|high court|government|govt\.?)$/i.test(all[all.length - 1])) {
                street = all.join(", "); locality = region;
            } else if (all.length >= 2) { street = all.slice(0, -1).join(", "); locality = all[all.length - 1]; }
            else if (all.length === 1) locality = all[0];
            else locality = region;
        } else if (before.length >= 2) {
            street = before.slice(0, -1).join(", ");
            locality = before[before.length - 1];
        } else if (before.length === 1) {
            locality = before[0];
        } else {
            locality = after[0] || parts[stateIdx];
        }
    } else if (parts.length >= 2 && parts.some((x) => STREET_HINT.test(x))) {
        street = parts.slice(0, -1).join(", ");
        locality = parts[parts.length - 1];
    } else {
        // Ek sheher, ya shehron ki list — poora location hi locality rahega,
        // jhootha streetAddress nahi banega.
        locality = parts.join(", ");
    }
    const addr = { "@type": "PostalAddress" };
    if (street && street.toLowerCase() !== String(locality).toLowerCase()) addr.streetAddress = street;
    addr.addressLocality = locality || "India";
    if (region) addr.addressRegion = region;
    if (postalCode) addr.postalCode = postalCode;
    addr.addressCountry = "IN";
    return addr;
}

const SALARY_MIN_MONTHLY = 3000;
const SALARY_MAX_MONTHLY = 1000000;

// 7th CPC Pay Matrix (CCS Revised Pay Rules 2016, Level-13 2017 amendment):
// Level likha ho to uski asal basic-pay range yahi hai — andaza nahi, sarkari table.
const PAY_MATRIX_7CPC = {
    1: [18000, 56900], 2: [19900, 63200], 3: [21700, 69100], 4: [25500, 81100],
    5: [29200, 92300], 6: [35400, 112400], 7: [44900, 142400], 8: [47600, 151100],
    9: [53100, 167800], 10: [56100, 177500], 11: [67700, 208700], 12: [78800, 209200],
    13: [123100, 215900], "13A": [131100, 216600], 14: [144200, 218200],
    15: [182200, 224100], 16: [205400, 224400], 17: [225000, 225000], 18: [250000, 250000],
};

function salaryAmount(unitText, min, max) {
    const value = { "@type": "QuantitativeValue", unitText };
    if (max && max > min) { value.minValue = min; value.maxValue = max; }
    else value.value = min;
    return { "@type": "MonetaryAmount", currency: "INR", value };
}

function parseBaseSalaryCjs(raw) {
    const original = String(raw || "").trim();
    if (!original) return null;
    const lower = original.toLowerCase();
    // Per-sitting / per-hour / per-day rakam monthly salary NAHI hai — omit.
    if (/(per sitting|per hour|per day|daily wage|prati din)/.test(lower) &&
        !/(per month|monthly|p\.?\s?m\.?\b|pratimah|प्रतिमाह)/.test(lower)) return null;

    // Lakh / LPA (saalana): "7.5 LPA to 15 LPA", "₹12.0 Lakhs per annum",
    // "CTC ₹5.58 lakh to ₹16.21 lakh p.a.", "₹21.07 Lakhs to ₹55.49 Lakhs per annum"
    const lakhNums = [...original.matchAll(/(\d+(?:\.\d+)?)\s*(?:lakhs?|lpa)\b/gi)]
        .map((m) => Math.round(parseFloat(m[1]) * 100000))
        .filter((n) => n >= 100000 && n <= 10000000);
    if (lakhNums.length) {
        return salaryAmount("YEAR", Math.min(...lakhNums), Math.max(...lakhNums));
    }

    // Ankde saaf karo: Indian comma hatao (1,42,400 → 142400).
    const text = original.replace(/(\d),(?=\d)/g, "$1");

    // Range(s): post-wise kai range hon to kul min–max (sab posts cover).
    const ranges = [...text.matchAll(/(\d{4,7})\s*(?:-|–|—|to|से)\s*(?:₹|rs\.?)?\s*(\d{4,7})/gi)]
        // "17000-750-22250" jaisi increment-scale ko range mat samjho.
        .filter((m) => !/[\d-]/.test(text[m.index - 1] || "") && !/^\s*-\s*\d/.test(text.slice(m.index + m[0].length)))
        .map((m) => [Number(m[1]), Number(m[2])])
        .filter(([a, b]) => a >= SALARY_MIN_MONTHLY && b <= SALARY_MAX_MONTHLY && a < b);
    if (ranges.length) {
        return salaryAmount("MONTH",
            Math.min(...ranges.map((r) => r[0])), Math.max(...ranges.map((r) => r[1])));
    }

    // Akele ankde: sirf currency ke saath wale (₹/Rs) ya "/- per month" wale,
    // ya poora field hi sirf ankda ho. Level/year jaise ankde nahi pakdenge.
    let singles = [...text.matchAll(/(?:₹|rs\.?|inr)\s*(\d{4,7})/gi)].map((m) => Number(m[1]));
    if (!singles.length) {
        singles = [...text.matchAll(/(\d{4,7})\s*(?:\/-|per month|p\.?\s?m\.?\b|प्रतिमाह)/gi)].map((m) => Number(m[1]));
    }
    if (!singles.length && /^\d{4,7}$/.test(text.trim())) singles = [Number(text.trim())];
    singles = singles.filter((n) => n >= SALARY_MIN_MONTHLY && n <= SALARY_MAX_MONTHLY);
    if (singles.length) {
        // "₹67,000 + HRA ₹13,400" — plus ke baad allowance hai, base pehla ankda.
        if (text.includes("+")) return salaryAmount("MONTH", singles[0]);
        return salaryAmount("MONTH", Math.min(...singles), Math.max(...singles));
    }

    // Sirf Level likha hai (ankda nahi) — 7th CPC table se asal range.
    const levels = [...original.matchAll(/level[-\s]?(\d{1,2})(a)?\b/gi)]
        .map((m) => (m[2] && m[1] === "13" ? "13A" : String(Number(m[1]))))
        .filter((k) => PAY_MATRIX_7CPC[k]);
    if (levels.length) {
        const mins = levels.map((k) => PAY_MATRIX_7CPC[k][0]);
        const maxs = levels.map((k) => PAY_MATRIX_7CPC[k][1]);
        return salaryAmount("MONTH", Math.min(...mins), Math.max(...maxs));
    }
    return null;
}

function buildMetaFiles(colls, opts = {}) {
  const ogMap = opts.ogMap || {};
  const jobs = {};
  const updates = {};
  const pages = {};
  const stories = {};

  // 🖼️ Image resolution: per-page OG → doc image → type fallback → default
  const FALLBACK_BY_TYPE = {
    blog: "/fallback/blog.png",
    job: "/fallback/job.png",
    update: "/fallback/update.png",
    test: "/fallback/test.png",
    material: "/fallback/material.png",
    course: "/fallback/course.png",
    story: "/fallback/story.png",
  };
  const resolveImg = (path, data, imgField, type) => {
    if (ogMap[path]) return SITE + ogMap[path];
    if (data[imgField]) return safeImageUrl(data[imgField]); // P0-3 sanitize
    return SITE + (FALLBACK_BY_TYPE[type] || "/og-image.jpg");
  };


  // 🔗 INTERNAL LINKING POOLS — har bot-page ke end me related links jayenge
  // (Googlebot ko crawl-path milta hai → "Discovered/Crawled not indexed" fix)
  const jobPool = (colls.jobs || [])
    .filter(({ data }) => isIndexableDocument(data) && hasUsefulTitle(data) && (data.type || "").toUpperCase() !== "COURSE")
    .map(({ id, data }) => {
      const vt = parseLastDate(data.lastDate);
      return {
        slug: cleanSlug(data.slug, id),
        title: stripHtml(data.title),
        category: String(data.category || "").toLowerCase(),
        lastDate: String(data.lastDate || ""),
        vacancies: String(data.vacancies || ""),
        haystack: `${data.title} ${data.qualification || ""} ${data.location || ""} ${data.category || ""} ${data.organization || ""}`,
        expired: Boolean(vt && Date.parse(`${vt}T23:59:59+05:30`) < Date.now()),
      };
    });
  const activeJobPool = jobPool.filter((j) => !j.expired);

  const updatePool = (colls.fast_track || [])
    .filter(({ data }) => isIndexableDocument(data) && hasUsefulTitle(data))
    .slice(0, 40)
    .map(({ id, data }) => ({
      slug: cleanSlug(data.slug, id),
      title: stripHtml(data.title),
      category: String(data.category || "").toLowerCase(),
    }));

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  function pickRelated(pool, selfSlug, category, n) {
    const others = pool.filter((p) => p.slug !== selfSlug);
    const same = others.filter((p) => category && p.category === category);
    const rest = others.filter((p) => !same.includes(p));
    return [...same, ...rest].slice(0, n);
  }

  function relatedHtml(selfSlug, category) {
    const relJobs = pickRelated(activeJobPool, selfSlug, category, 5);
    const relUpdates = pickRelated(updatePool, selfSlug, category, 3);
    if (!relJobs.length && !relUpdates.length) return "";
    let html = `<h2>ये भी देखें (Related)</h2><ul>`;
    relJobs.forEach((j) => { html += `<li><a href="${SITE}/job/${esc(j.slug)}">${esc(j.title)}</a></li>`; });
    relUpdates.forEach((u) => { html += `<li><a href="${SITE}/update/${esc(u.slug)}">${esc(u.title)}</a></li>`; });
    html += `</ul><p><a href="${SITE}/govt-jobs">सभी Latest Govt Jobs</a> | <a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/blog">Blog</a></p>`;
    return html;
  }

  // ===== JOBS: full content + JobPosting schema =====
  (colls.jobs || []).forEach(({ id, data }) => {
    try { // per-doc guard: ek kharab doc poora JSON kill na kare
    // Doc-level merge redirect: duplicate doc ka bot-path pradhan page par 301.
    // redirectTo sirf local /job/ path ho sakta hai (open-redirect suraksha meta.php me bhi hai).
    if (typeof data.redirectTo === "string" && /^\/job\/[^/?#\s]+$/.test(data.redirectTo)) {
      const rPath = `/job/${cleanSlug(data.slug, id)}`;
      if (!jobs[rPath]) jobs[rPath] = { redirect: data.redirectTo };
      return;
    }
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    if ((data.type || "").toUpperCase() === "COURSE") return;
    const slug = cleanSlug(data.slug, id);
    const path = `/job/${slug}`;
    const title = data.seoTitle || data.title;
    const desc = truncate(data.metaDescription || stripHtml(data.description), 160);
    const img = resolveImg(path, data, "imageUrl", "job");
    const posted = toIso(data.createdAt) || new Date().toISOString();
    const validThrough = parseLastDate(data.lastDate);
    // 🗓️ EXPIRED? — Google guideline: expired bharti pe JobPosting schema NAHI
    // (warna "expired job posting" manual action ka risk). Banner + normal page.
    const isExpired = Boolean(
      validThrough && Date.parse(`${validThrough}T23:59:59+05:30`) < Date.now()
    );

    const jobAddress = parseJobAddressCjs(data.location);
    const jobBaseSalary = parseBaseSalaryCjs(data.salary || data.payScale);
    const jobPosting = {
      "@context": "https://schema.org",
      "@type": "JobPosting",
      title: stripHtml(data.title),
      description: data.description || `<p>${stripHtml(data.title)}</p>`,
      datePosted: posted.slice(0, 10),
      hiringOrganization: {
        "@type": "Organization",
        name: stripHtml(data.organization) || "Government of India",
        sameAs: data.officialSiteLink || undefined,
      },
      jobLocation: {
        "@type": "Place",
        address: jobAddress,
      },
      ...(jobBaseSalary ? { baseSalary: jobBaseSalary } : {}),
      employmentType: "FULL_TIME",
      directApply: false,
      url: `${SITE}${path}`,
    };
    if (validThrough) jobPosting.validThrough = `${validThrough}T23:59:59+05:30`;
    if (data.totalPosts || data.vacancy) {
      jobPosting.totalJobOpenings = String(data.totalPosts || data.vacancy).replace(/[^\d]/g, "") || undefined;
    }
    // Rich-results hardening (Google Rich Results Test requirements)
    jobPosting.identifier = {
      "@type": "PropertyValue",
      name: stripHtml(data.organization) || "StudyGyaan",
      value: slug,
    };
    if (data.qualification) jobPosting.qualifications = stripHtml(data.qualification);
    if (data.experience) jobPosting.experienceRequirements = stripHtml(data.experience);

    const ld = [];
    if (!isExpired) ld.push(jobPosting);
    const faq = faqSchema(data.faqs);
    if (faq) ld.push(faq);

    // Expired pe bots ko bhi clear notice (content ke upar)
    const expiredBanner = isExpired
      ? `<p><strong>⚠️ यह भर्ती बंद हो चुकी है (Last Date: ${data.lastDate || 'N/A'}). नई सरकारी भर्तियों के लिए <a href="${SITE}/govt-jobs">StudyGyaan Govt Jobs</a> देखें।</strong></p>`
      : '';

    jobs[path] = {
      t: truncate(title, 70),
      d: desc,
      img,
      type: "article",
      content: expiredBanner + (data.articleHtml || data.description || "") + relatedHtml(slug, String(data.category || "").toLowerCase()),
      ld,
    };
    } catch (e) { console.error("⚠️ seo_meta jobs doc skip:", id, "-", e.message); }
  });

  // ===== FAST TRACK UPDATES: full content + NewsArticle schema =====
  (colls.fast_track || []).forEach(({ id, data }) => {
    try { // per-doc guard: ek kharab doc poora JSON kill na kare
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = cleanSlug(data.slug, id);
    const path = `/update/${slug}`;
    const title = data.seoTitle || data.title;
    const body = data.articleHtml || data.description || data.content || "";
    const desc = truncate(data.metaDescription || stripHtml(body), 160);
    const img = data.imageUrl || DEFAULT_IMG;
    const posted = toIso(data.publishedAt || data.createdAt) || new Date().toISOString();
    const modified = toIso(data.updatedAt) || posted;

    const article = {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: truncate(stripHtml(data.title), 110),
      image: [img],
      datePublished: posted,
      dateModified: modified,
      author: { "@type": "Organization", name: ORG_NAME, url: SITE },
      publisher: {
        "@type": "Organization",
        name: ORG_NAME,
        logo: { "@type": "ImageObject", url: LOGO },
      },
      mainEntityOfPage: `${SITE}${path}`,
    };

    const ld = [article];
    const faq = faqSchema(data.faqs);
    if (faq) ld.push(faq);

    updates[path] = {
      t: truncate(title, 70),
      d: desc,
      img,
      type: "article",
      content: body + relatedHtml(slug, String(data.category || "").toLowerCase()),
      ld,
    };
    } catch (e) { console.error("⚠️ seo_meta fast_track doc skip:", id, "-", e.message); }
  });

  // ===== NOTICES: full content + NewsArticle schema (2026-12-07) =====
  // Notice Board 4 Dec 2026 ko live hua, lekin bot-meta me notices kabhi
  // jude hi nahi — /notice/* par bots ko meta.php se 404 milta tha (na
  // pages JSON me entry, na meta.php ke detailAlias me 'notice'). Ab
  // updates ki tarah poori entry banegi.
  (colls.notices || []).forEach(({ id, data }) => {
    try { // per-doc guard
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = cleanSlug(data.slug, id);
    const path = `/notice/${slug}`;
    const title = data.title;
    const body = data.articleHtml || data.description || "";
    const desc = truncate(data.metaDescription || stripHtml(body), 160);
    const img = data.imageUrl || DEFAULT_IMG;
    const posted = toIso(data.publishedAt || data.createdAt) || new Date().toISOString();
    const modified = toIso(data.updatedAt) || posted;
    const article = {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: truncate(stripHtml(data.title), 110),
      image: [img],
      datePublished: posted,
      dateModified: modified,
      author: { "@type": "Organization", name: ORG_NAME, url: SITE },
      publisher: {
        "@type": "Organization",
        name: ORG_NAME,
        logo: { "@type": "ImageObject", url: LOGO },
      },
      mainEntityOfPage: `${SITE}${path}`,
    };
    pages[path] = {
      t: truncate(title, 70),
      d: desc,
      img,
      type: "article",
      content: body + relatedHtml(slug, String(data.board || data.category || "").toLowerCase()),
      ld: [article],
    };
    } catch (e) { console.error("⚠️ seo_meta notices doc skip:", id, "-", e.message); }
  });

  // ===== BAAKI PAGES: preview meta + UNIQUE BODY (GSC canonical fix, 13 Nov 2026) =====
  // Pehle addPage sirf title/desc deta tha, content bilkul nahi — isliye /material,
  // /test, /course ke bot-page byte-identical shell the (13 Nov live check: do alag
  // materials 17,367 bytes, text 5,473 — bilkul same) aur Google ek ko dusre ka
  // duplicate-canonical chun raha tha (582 pages). Ab har page ko apna content:
  // description (ho to), questions/topics/pdf-link (hon to — guarded, na hon to
  // kuch nahi judta), same-type ke doosre pages ke links (category-match pehle),
  // aur related jobs/updates — taaki koi do pages ek jaise na rahen.
  const siblingPool = (rows) =>
    (rows || [])
      .filter(({ data }) => isIndexableDocument(data) && hasUsefulTitle(data))
      .map(({ id, data }) => ({
        slug: cleanSlug(data.slug, id),
        title: stripHtml(data.title),
        category: String(data.subject || data.category || "").toLowerCase(),
      }));
  const siblingPools = {
    material: siblingPool([...(colls.study_materials || []), ...(colls.studyMaterials || [])]),
    test: siblingPool(colls.mock_tests || []),
    course: siblingPool(colls.courses || []),
  };
  const siblingBase = { material: "/material", test: "/test", course: "/course" };
  const siblingLabel = { material: "Aur Study Material", test: "Aur Mock Tests", course: "Aur Courses" };
  const siblingHtml = (type, selfSlug, category) => {
    const pool = (siblingPools[type] || []).filter((p) => p.slug !== selfSlug);
    if (!pool.length) return "";
    const same = pool.filter((p) => category && p.category === category);
    const rest = pool.filter((p) => !same.includes(p));
    const picked = [...same, ...rest].slice(0, 5);
    let html = `<h2>${esc(siblingLabel[type] || "Ye bhi dekhein")}</h2><ul>`;
    picked.forEach((p) => { html += `<li><a href="${SITE}${siblingBase[type]}/${esc(p.slug)}">${esc(p.title)}</a></li>`; });
    html += `</ul>`;
    return html;
  };
  // 15 Nov 2026 FIX v3: Firestore ke saare mock_tests ka asal schema
  // {qText, options, correctOption, qLogic} hai — purana code sirf
  // question/q/text dhundhta tha, isliye EK BHI test page par bot ko
  // sawal milte hi nahi the (saare 563 test pages khaali shell jaise
  // the — yahi tests ke duplicate/thin-content ki asal jad hai).
  // Ab: saare sawal + options + sahi jawab + explanation bot ko milega.
  // correctOption ke teen roop mile (14,475 sawalo ka census):
  // 0-based index ("0".."3"), akshar ("b"/"B"), ya seedha jawab-text.
  const questionsHtml = (data, limit = 60) => {
    const qs = Array.isArray(data.questions) ? data.questions : [];
    if (!qs.length) return "";
    let items = "";
    qs.slice(0, limit).forEach((q) => {
      if (typeof q === "string") {
        if (q.trim()) items += `<li><p>${esc(stripHtml(q))}</p></li>`;
        return;
      }
      if (!q || typeof q !== "object") return;
      const text = q.qText || q.question || q.q || q.text || "";
      if (!String(text).trim()) return;
      let html = `<li><p>${esc(stripHtml(String(text)))}</p>`;
      const opts = Array.isArray(q.options) ? q.options.filter((o) => String(o ?? "").trim()) : [];
      if (opts.length) {
        html += `<ul>${opts.map((o, i) => `<li>${String.fromCharCode(65 + i)}. ${esc(stripHtml(String(o)))}</li>`).join("")}</ul>`;
      }
      const rawAns = q.correctOption ?? q.answer ?? q.correctAnswer ?? "";
      let ans = "";
      if (rawAns !== "" && rawAns != null) {
        const s = String(rawAns).trim();
        const idx = /^\d+$/.test(s) ? Number(s) : (/^[a-eA-E]$/.test(s) ? s.toUpperCase().charCodeAt(0) - 65 : -1);
        if (idx >= 0 && opts[idx] != null) ans = `${String.fromCharCode(65 + idx)}. ${stripHtml(String(opts[idx]))}`;
        else ans = stripHtml(s);
      }
      if (ans) html += `<p><strong>Answer: ${esc(ans)}</strong></p>`;
      const logic = q.qLogic || q.explanation || q.solution || "";
      if (String(logic).trim()) html += `<p>${esc(stripHtml(String(logic)))}</p>`;
      html += `</li>`;
      items += html;
    });
    return items ? `<h2>Practice Questions with Answers</h2><ol>${items}</ol>` : "";
  };
  const addPage = (path, data, imgField, type) => {
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = String(path.split("/").pop() || "");
    const title = stripHtml(data.title);
    const descText = stripHtml(data.description || data.content || data.articleHtml || "");
    const category = String(data.category || data.subject || "").toLowerCase();
    // 14 Nov 2026 FIX (bot-view ne pakda): materials ke docs me category
    // SAB ki "ssc" hai, isliye sirf category se siblings/related chunne
    // par do alag materials ko EK JAISA content milta tha (13-14 Nov dono
    // pages 19,650 bytes, text 5,777 — bilkul ek jaise). Isliye:
    // (a) subject ko pehchan banao — Maurya Empire vs Plant Kingdom alag hain;
    // (b) har page par uska apna title/subject/file-link text jodo (sirf
    // doc ke asal fields, kuch banawati nahi); (c) applyLink ko bhi file
    // link mano (docs me pdfUrl/fileUrl nahi, applyLink hota hai).
    const subject = stripHtml(data.subject || "");
    const detailCat = String(data.subject || data.category || "").toLowerCase();
    let body = "";
    if (descText) body += `<p>${esc(descText)}</p>`;
    body += `<p>${esc(title)} — ${esc(subject || category)} study material (${esc(category)}).${data.fileSize ? ` File type: ${esc(String(data.fileSize))}.` : ""}</p>`;
    const topicList = Array.isArray(data.topics) ? data.topics.filter(Boolean).map(String) : [];
    if (topicList.length) body += `<p>Topics: ${topicList.map((t) => esc(t)).join(", ")}</p>`;
    body += questionsHtml(data);
    const fileLink = data.pdfUrl || data.fileUrl || data.applyLink;
    if (fileLink) body += `<p><a href="${esc(fileLink)}">${esc(title)} — PDF Download</a></p>`;
    body += siblingHtml(type, slug, detailCat);
    body += relatedHtml(slug, category);
    // Semrush 11 Dec 2026: og:type=article wale 473 pages par Article
    // schema + machine-readable dates missing the — ye wahi addPage
    // pages hain (material/test/course) jinka ld khaali tha. Ab asal
    // doc dates se Article schema (date na ho to date field hi nahi,
    // banawati taareekh kabhi nahi).
    const posted = toIso(data.publishedAt || data.publishedDate || data.date || data.createdAt);
    const modified = toIso(data.updatedAt) || posted;
    const articleLd = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: truncate(title, 110),
      image: [resolveImg(path, data, imgField, type)],
      ...(posted ? { datePublished: posted, dateModified: modified } : {}),
      author: { "@type": "Organization", name: ORG_NAME, url: SITE },
      publisher: {
        "@type": "Organization",
        name: ORG_NAME,
        logo: { "@type": "ImageObject", url: LOGO },
      },
      mainEntityOfPage: `${SITE}${path}`,
      inLanguage: "hi",
    };
    pages[path] = {
      t: truncate(data.seoTitle || data.title, 70),
      d: truncate(data.metaDescription || descText || `${title} - StudyGyaan`, 160),
      img: resolveImg(path, data, imgField, type),
      type: "article",
      content: body,
      ld: [articleLd],
    };
  };

  // ===== BLOGS: FULL ARTICLE + BlogPosting schema (bots ko poora content!) =====
  // Pehle blogs ko sirf preview meta milta tha — Googlebot ko article dikhta hi
  // nahi tha → thin content → koi ranking nahi. Ab poora article HTML + schema.
  (colls.blogs || []).forEach(({ id, data }) => {
    try { // per-doc guard: ek kharab doc poora JSON kill na kare
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = cleanSlug(data.slug, id);
    const path = `/blog/${slug}`;
    const title = data.seoTitle || data.title;
    const body = data.content || data.description || data.articleHtml || "";
    const desc = truncate(data.metaDescription || stripHtml(body), 160);
    const img = resolveImg(path, data, "imageUrl", "blog");
    // Blogs ke doc me asal taareekh `date`/`publishedDate` me hai —
    // pehle sirf publishedAt/createdAt dekha jata tha, isliye har blog
    // ki datePublished "aaj" ban jati thi (galat + roz badalti hui).
    const posted = toIso(data.publishedAt || data.publishedDate || data.date || data.createdAt) || new Date().toISOString();
    const modified = toIso(data.updatedAt) || posted;

    const blogPosting = {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: truncate(stripHtml(data.title), 110),
      image: [img],
      datePublished: posted,
      dateModified: modified,
      author: { "@type": "Organization", name: stripHtml(data.author) || ORG_NAME, url: SITE },
      publisher: {
        "@type": "Organization",
        name: ORG_NAME,
        logo: { "@type": "ImageObject", url: LOGO },
      },
      mainEntityOfPage: `${SITE}${path}`,
      inLanguage: "hi",
    };

    const ld = [blogPosting];
    const faq = faqSchema(data.faqs);
    if (faq) ld.push(faq);

    pages[path] = {
      t: truncate(title, 70),
      d: desc,
      img,
      type: "article",
      content: body + relatedHtml(slug, String(data.category || "").toLowerCase()),
      ld,
    };
    // Older app/RSS links used the Firestore document ID while the current
    // sitemap/canonical uses data.slug. Keep an explicit bot-side 301 alias.
    if (String(id) !== String(slug)) {
      const idPath = `/blog/${id}`;
      if (!pages[idPath]) pages[idPath] = { redirect: path };
    }
    } catch (e) { console.error("⚠️ seo_meta blogs doc skip:", id, "-", e.message); }
  });

  (colls.mock_tests || []).forEach(({ id, data }) => addPage(`/test/${cleanSlug(data.slug, id)}`, data, "imageUrl", "test"));
  // 📱 Web stories ab NEECHE full-content builder me jaate hain (preview nahi) —
  // Google Discover/Web-Stories surface ke liye poora text + schema + internal links.
  (colls.courses || []).forEach(({ id, data }) => addPage(`/course/${cleanSlug(data.slug, id)}`, data, "imageUrl", "course"));
  [...(colls.study_materials || []), ...(colls.studyMaterials || [])].forEach(({ id, data }) =>
    addPage(`/material/${cleanSlug(data.slug, id)}`, data, "imageUrl", "material")
  );

  // ===== WEB STORIES: FULL CONTENT + Article schema (Google Discover power-up) =====
  // Pehle stories ko sirf preview meta milta tha → thin content → Discover/Web-Stories
  // surface pe koi baat nahi. Ab bots ko cover + saare slides ka text + CTA +
  // doosri stories ke links + Article schema milta hai.
  const testBySlug = {};
  (colls.mock_tests || []).forEach(({ id, data }) => {
    testBySlug[cleanSlug(data.slug, id)] = data;
  });
  const storyPool = (colls.web_stories || [])
    .filter(({ data }) => isIndexableDocument(data) && hasUsefulTitle(data))
    .map(({ id, data }) => ({
      slug: cleanSlug(data.slug, id),
      title: stripHtml(data.title),
      category: String(data.category || "").toLowerCase(),
    }));
  (colls.web_stories || []).forEach(({ id, data }) => {
    try { // per-doc guard: ek kharab doc poora JSON kill na kare
    if (!isIndexableDocument(data) || !hasUsefulTitle(data)) return;
    const slug = cleanSlug(data.slug, id);
    const path = `/web-stories/${slug}`;
    const title = stripHtml(data.title);
    const desc = truncate(data.metaDescription || stripHtml(data.description) || `${title} — StudyGyaan Web Story`, 160);
    const img = resolveImg(path, data, "coverImage", "story");
    const posted = toIso(data.publishedAt || data.createdAt) || new Date().toISOString();

    // slide text nikalo (title/heading/subtitle/lines — jo bhi mile)
    const slideText = (s) => {
      if (!s || typeof s !== "object") return "";
      const parts = [];
      const head = s.title || s.heading;
      if (head) parts.push(String(head));
      if (s.subtitle) parts.push(String(s.subtitle));
      if (s.badge) parts.push(String(s.badge));
      if (Array.isArray(s.lines)) parts.push(s.lines.filter(Boolean).join(" "));
      if (Array.isArray(s.stats)) parts.push(s.stats.map((st) => [st.value, st.label].filter(Boolean).join(" ")).filter(Boolean).join(", "));
      return parts.join(" — ").replace(/\s+/g, " ").trim();
    };

    let body = `<p><img src="${esc(data.coverImage || img)}" alt="${esc(title)}" width="1200" height="630" loading="eager"></p>`;
    const descText = stripHtml(data.description);
    if (descText) body += `<p>${esc(descText)}</p>`;
    const slides = Array.isArray(data.slides) ? data.slides : [];
    slides.forEach((s, idx) => {
      const text = slideText(s);
      if (!text) return;
      const head = (s && (s.title || s.heading)) || `Page ${idx + 1}`;
      body += `<h2>${esc(`${idx + 1}. ${head}`)}</h2><p>${esc(text)}</p>`;
    });
    if (data.applyLink) {
      body += `<p>🔗 <a href="${esc(data.applyLink)}">${esc(title)} — full details yahan padhein</a></p>`;
    }
    // 15 Nov 2026 FIX v3: mock-test wali stories ki slides lagbhag ek
    // jaisi template hoti hain — asal alag content unke linked test ke
    // sawal hain. applyLink / slide ke ctaLink se test slug nikaal kar
    // usi test ke pehle 10 sawal+jawab yahan jodo, taaki har story ka
    // bot-content apna ho.
    try {
      const linkCandidates = [data.applyLink, ...slides.map((s) => s && s.ctaLink)].filter(Boolean).map(String);
      let linkedTest = null;
      for (const l of linkCandidates) {
        const m = l.match(/\/test\/([^/?#]+)/);
        if (m) { linkedTest = testBySlug[decodeURIComponent(m[1])] || null; if (linkedTest) break; }
      }
      if (linkedTest) {
        const qh = questionsHtml(linkedTest, 10);
        if (qh) body += qh;
      }
    } catch (e) { /* story-test link optional */ }
    // internal links: doosri stories + hub + related jobs/updates
    const others = storyPool.filter((p) => p.slug !== slug).slice(0, 5);
    body += `<h2>Aur Web Stories</h2><ul>`;
    others.forEach((p) => { body += `<li><a href="${SITE}/web-stories/${esc(p.slug)}">${esc(p.title)}</a></li>`; });
    body += `<li><a href="${SITE}/web-stories">Saari Web Stories dekhein</a></li>`;
    body += `</ul>`;
    body += relatedHtml(slug, String(data.category || "").toLowerCase());

    const articleLd = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: truncate(title, 110),
      description: desc,
      image: [img],
      datePublished: posted,
      dateModified: posted,
      inLanguage: "hi",
      author: { "@type": "Organization", name: stripHtml(data.author) || "StudyGyaan" },
      publisher: {
        "@type": "Organization",
        name: "StudyGyaan",
        logo: { "@type": "ImageObject", url: `${SITE}/logo.png` },
      },
      mainEntityOfPage: `${SITE}${path}`,
      articleSection: stripHtml(data.category) || "Web Stories",
    };

    stories[path] = {
      t: truncate(title, 70),
      d: desc,
      img,
      type: "article",
      content: body,
      ld: [articleLd],
    };
    // Old links can contain the Firestore document ID; canonical story URLs
    // use the slug. Send crawlers to the canonical URL instead of returning 404.
    if (String(id) !== String(slug)) {
      const idPath = `/web-stories/${id}`;
      if (!stories[idPath]) stories[idPath] = { redirect: path };
    }
    } catch (e) { console.error("⚠️ seo_meta stories doc skip:", id, "-", e.message); }
  });

  // 🎯 HUB PAGES — bots ko real content list (title/desc + matching active jobs)
  try {
    const { JOB_HUBS, hubMatches } = require("./hubs.cjs");
    JOB_HUBS.forEach((hub) => {
      const matched = activeJobPool.filter((j) => hubMatches(hub, j.haystack || j.title)).slice(0, 25);
      let content = `<p>${hub.metaDescription}</p>`;
      if (matched.length) {
        content += `<h2>${hub.label} — Active Bhartiyan (${matched.length})</h2><ul>`;
        matched.forEach((j) => {
          const extra = [j.vacancies ? `${j.vacancies} Posts` : "", j.lastDate ? `Last Date: ${j.lastDate}` : ""].filter(Boolean).join(" · ");
          content += `<li><a href="${SITE}/job/${esc(j.slug)}">${esc(j.title)}</a>${extra ? ` — ${esc(extra)}` : ""}</li>`;
        });
        content += `</ul>`;
      }
      content += `<h2>Dusri Categories</h2><ul>`;
      JOB_HUBS.filter((h) => h.slug !== hub.slug).forEach((h) => {
        content += `<li><a href="${SITE}/jobs/${esc(h.slug)}">${esc(h.label)}</a></li>`;
      });
      content += `</ul><p><a href="${SITE}/govt-jobs">सभी Latest Govt Jobs</a></p>`;
      pages[`/jobs/${hub.slug}`] = {
        t: truncate(hub.seoTitle, 70),
        d: truncate(hub.metaDescription, 160),
        img: DEFAULT_IMG,
        type: "website",
        content,
        ld: [],
      };
    });
  } catch (e) { /* hubs optional */ }

  // 📅 EXAM CALENDAR — bots ko upcoming last-dates list
  try {
    const todayMs = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00+05:30").getTime();
    const weekMs = todayMs + 7 * 86400000;
    const withDates = activeJobPool
      .map((j) => {
        const iso = parseLastDate(j.lastDate);
        return iso ? { ...j, dateMs: Date.parse(`${iso}T00:00:00+05:30`), dateIso: iso } : null;
      })
      .filter((j) => j && j.dateMs >= todayMs)
      .sort((a, b) => a.dateMs - b.dateMs);

    const fmtRow = (j) =>
      `<li><strong>${esc(j.dateIso)}</strong> — <a href="${SITE}/job/${esc(j.slug)}">${esc(j.title)}</a>${j.vacancies ? ` (${esc(j.vacancies)} Posts)` : ""}</li>`;

    const thisWeek = withDates.filter((j) => j.dateMs <= weekMs);
    const upcoming = withDates.filter((j) => j.dateMs > weekMs).slice(0, 25);
    const yearNow = new Date().getFullYear();

    let calContent = `<p>Sarkari exam calendar ${yearNow} — govt job last dates aur exam dates ek jagah, roz auto-update.</p>`;
    if (thisWeek.length) {
      calContent += `<h2>🔥 Is Hafte Ki Last Dates</h2><ul>${thisWeek.map(fmtRow).join("")}</ul>`;
    }
    if (upcoming.length) {
      calContent += `<h2>📅 Aane Wali Last Dates</h2><ul>${upcoming.map(fmtRow).join("")}</ul>`;
    }
    calContent += `<p><a href="${SITE}/govt-jobs">सभी Latest Govt Jobs</a> | <a href="${SITE}/jobs/10th-pass">10th Pass Jobs</a> | <a href="${SITE}/jobs/railway">Railway Jobs</a></p>`;

    pages["/exam-calendar"] = {
      t: truncate(`Sarkari Exam Calendar ${yearNow}: Govt Job Last Dates & Exam Dates`, 70),
      d: truncate(`Sarkari exam calendar ${yearNow} — is hafte ki last dates, upcoming govt job deadlines aur exam dates ek jagah. Roz auto-update hota hai.`, 160),
      img: DEFAULT_IMG,
      type: "website",
      content: calContent,
      ld: [],
    };
  } catch (e) { /* calendar optional */ }

  // 🛠️ TOOLS page — bots ko tools list
  // (20 Dec 2026: hub + saare sub-tools bot ko tools/.htaccess -> meta.php
  // se milte hain; pehle physical directory ki wajah se bot ko sirf 608B
  // khaali SPA shell milta tha. Links ab asal sub-tool URLs par hain,
  // purane #anchor wale nahi.)
  // (20 Dec 2026, Eric ka order: SAARE 16 tools ki alag link, alag page,
  // alag bot content — har tool apni search par index ho. About/FAQ asal
  // tools app ke bundle se liye gaye hain, kuch invent nahi. note-converter
  // aur link-to-pdf pehle sitemap/bot dono se bahar the, ab jud gaye.)
  const TOOL_PAGES = [
    { slug: "photo-resizer", title: "Photo & Signature Resizer — Sarkari Form Photo 20KB/50KB", desc: "Free Photo & Signature Resizer — sarkari form ke liye photo/signature ko 20KB, 50KB jaise exact size me resize karein, browser me hi, bina upload.",
      about: "StudyGyaan Photo Resizer एक एडवांस और यूजर-फ्रेंडली ऑनलाइन टूल है, जिसे विशेष रूप से उन भारतीय छात्रों और नौकरी चाहने वालों के लिए डिज़ाइन किया गया है जो अक्सर सरकारी परीक्षा फॉर्म भरते समय इमेज साइज की समस्याओं का सामना करते हैं। SSC, UPSC, IBPS, रेलवे और विभिन्न राज्य स्तरीय PSC परीक्षाओं के लिए ऑनलाइन आवेदन करते समय फोटो और सिग्नेचर का एक निश्चित साइज (जैसे 20KB से 50KB) और विशिष्ट डाइमेंशन (जैसे 3.5cm x 4.5cm) होना अनिवार्य होता है। यदि आपकी फोटो इन मानकों पर खरी नहीं उतरती, तो आपका आवेदन फॉर्म रिजेक्ट होने का खतरा बना रहता है। हमारा फोटो रिसाइज़र टूल इसी समस्या का एक प्रोफेशनल समाधान है। यह टूल क्लाउड-आधारित एल्गोरिदम का उपयोग करता है जो आपकी इमेज की विजुअल क्वालिटी और स्पष्टता को बनाए रखते हुए उसके फाइल साइज (KB) को स्मार्ट तरीके से कम कर देता है। इसमें आपको 'कस्टम रिसाइज' का विकल्प मिलता है, जहाँ आप अपनी जरूरत के हिसाब से विड्थ और हाइट (Pixels या CM में) सेट कर सकते हैं। यह फीचर दिल्ली पुलिस, यूपी पुलिस और व्यापम जैसे फॉर्म्स के लिए बहुत उपयोगी है जहाँ फोटो पर नाम और तारीख की भी मांग की जाती है। प्राइवेसी के मामले में यह टूल 100% सुरक्षित है; आपकी अपलोड की गई इमेजेस हमारे सर्वर पर स्टोर नहीं की जातीं और डाउनलोड के",
      steps: "Photo ya signature upload karein, form me manga gaya size (jaise 20KB ya 50KB) aur dimension chunein, phir resized file download karke form me upload karein.",
      related: ["image-converter", "image-to-pdf", "pdf-compressor"],
      faq: [["क्या फोटो रिसाइज करने पर वह धुंधली हो जाएगी? (Will photo quality drop?)", "नहीं, हमारा AI टूल क्वालिटी को सुरक्षित रखते हुए केवल फाइल साइज कम करता है।"],["SSC फॉर्म के लिए फोटो का सही साइज क्या है? (Correct size for SSC?)", "आमतौर पर SSC के लिए 20KB से 50KB का साइज अनिवार्य है।"],["क्या मैं सिग्नेचर रिसाइज कर सकता हूँ?", "हाँ, आप फोटो और सिग्नेचर दोनों को रिसाइज कर सकते हैं।"],["क्या मोबाइल से रिसाइज करना संभव है?", "हाँ, यह टूल मोबाइल ब्राउज़र पर 100% सुचारू रूप से चलता है।"]] },
    { slug: "age-calculator", title: "Age Calculator — Sarkari Naukri Age Eligibility Check", desc: "Free Age Calculator — janm tithi se aaj ki umar saal-mahine-din me nikalein aur sarkari naukri ki age eligibility/limit check karein.",
      about: "सरकारी नौकरी की तैयारी करने वाले उम्मीदवारों के लिए उम्र की गणना (Age Calculation) एक अत्यंत महत्वपूर्ण प्रक्रिया है। लगभग हर भर्ती अधिसूचना (Notification) में एक विशिष्ट 'कट-ऑफ डेट' दी जाती है, जिस पर उम्मीदवार की न्यूनतम और अधिकतम आयु की पात्रता जांची जाती है। StudyGyaan Age Calculator इसी जरूरत को पूरा करने के लिए बनाया गया एक सटीक और तेज डिजिटल कैलकुलेटर है। यह टूल आपको न केवल यह बताता है कि आज आपकी उम्र क्या है, बल्कि यह साल, महीने, सप्ताह, दिन, घंटे और सेकंड तक की विस्तृत गणना प्रदान करता है। कई बार मैन्युअल गणना करते समय हम लीप ईयर (Leap Year) या महीनों के दिनों के अंतर को भूल जाते हैं, जिससे पात्रता में गलती होने की संभावना रहती है। हमारा कैलकुलेटर इन सभी गणितीय जटिलताओं को स्वतः संभाल लेता है। अग्निवीर भर्ती, पुलिस भर्ती और बैंकिंग एग्जाम्स में अक्सर 1 जुलाई या 1 जनवरी जैसी तारीखों पर आयु मांगी जाती है। इस टूल की मदद से आप यह जान सकते हैं कि आने वाली किसी भी भर्ती के लिए आप एलिजिबल होंगे या नहीं। इसका उपयोग करना बेहद आसान है; आपको बस अपनी जन्म तिथि और वह तिथि दर्ज करनी है जिस पर आप उम्र जानना चाहते हैं। इसके अलावा, यह टूल आपको यह भी बताता है कि आपके अगले जन्मदिन में अब कितने महीने",
      steps: "Apni janm tithi (date of birth) daalein aur jis date par umar janna hai (cut-off date) chunein — umar saal, mahine aur din me mil jayegi.",
      related: ["physical-calculator", "cgpa-calculator", "salary-calculator"],
      faq: [["सरकारी नौकरी के लिए उम्र कैसे चेक करें?", "विज्ञापन की 'Age as on' तारीख और अपनी जन्मतिथि डालें।"],["क्या यह लीप ईयर को भी गिनता है?", "हाँ, यह लीप ईयर और हर महीने के दिनों का सटीक हिसाब रखता है।"],["क्या मैं अपनी उम्र सेकंड्स में देख सकता हूँ?", "हाँ, यह साल से लेकर सेकंड्स तक का पूरा डेटा दिखाता है।"],["अगले जन्मदिन में कितना समय बचा है?", "गणना के बाद यह आपको आपके अगले जन्मदिन का समय भी बताता है।"]] },
    { slug: "image-to-pdf", title: "Image to PDF Converter — Photo Se PDF Banayein", desc: "Free Image to PDF — JPG/PNG photos ko ek PDF me badlein, sarkari form me document upload ke liye.",
      about: "StudyGyaan Image to PDF Converter एक अत्यंत शक्तिशाली और सुरक्षित ऑनलाइन टूल है, जिसे विशेष रूप से उन भारतीय छात्रों की जरूरतों को ध्यान में रखकर बनाया गया है जो विभिन्न प्रतियोगी परीक्षाओं (Competitive Exams) जैसे SSC, Railway, UPSC, और State PSC के लिए आवेदन करते हैं। अक्सर सरकारी फॉर्म भरते समय उम्मीदवारों को अपनी मार्कशीट, जाति प्रमाण पत्र, मूल निवासी प्रमाण पत्र और अन्य दस्तावेजों की कई इमेजेस को एक ही PDF फाइल में मर्ज करके अपलोड करना होता है। साधारण कैमरों से खींची गई फोटो का साइज बहुत बड़ा होता है, जिससे अपलोडिंग एरर आने की संभावना रहती है। हमारा टूल आपकी इमेजेस (JPG, PNG, WebP) को न केवल PDF में बदलता है, बल्कि उन्हें स्मार्ट तरीके से ऑप्टिमाइज भी करता है ताकि फाइल साइज कम रहे और क्वालिटी एकदम स्पष्ट बनी रहे। इसमें आपको 'ड्रैग एंड ड्रॉप' की सुविधा मिलती है, जिससे आप इमेजेस के क्रम (Sequence) को आसानी से बदल सकते हैं। यह फीचर तब बहुत काम आता है जब आपको एक से अधिक पन्नों वाले शपथ पत्र (Affidavit) या कॉलेज असाइनमेंट को एक व्यवस्थित PDF फाइल बनाना हो। यह टूल पूरी तरह से वॉटरमार्क फ्री है, यानी आपकी बनाई गई PDF प्रोफेशनल दिखती है और किसी भी सरकारी विभाग में मान्य होती है।",
      steps: "Ek ya zyada photos chunein, unka order set karein aur ek hi PDF file download karein.",
      related: ["pdf-compressor", "image-converter", "photo-resizer"],
      faq: [["क्या मैं इमेजेस का क्रम बदल सकता हूँ?", "हाँ, आप इमेजेस को ड्रैग करके अपनी पसंद के क्रम में लगा सकते हैं।"],["क्या PDF पर वॉटरमार्क आएगा?", "नहीं, यह टूल पूरी तरह से वॉटरमार्क फ्री PDF बनाता है।"],["कितनी इमेजेस एक साथ जोड़ सकते हैं?", "आप एक बार में 50 से अधिक इमेजेस को मर्ज कर सकते हैं।"],["क्या PDF का साइज ज्यादा होगा?", "नहीं, टूल इमेज को ऑप्टिमाइज करता है ताकि PDF साइज कम रहे।"]] },
    { slug: "resume-maker", title: "Resume Maker — Free Resume PDF Banayein", desc: "Free Resume Maker — bina sign-up ke professional resume banayein aur high-quality PDF download karein, sarkari/private job ke liye.",
      about: "एक प्रभावशाली रिज्यूमे (Resume) या बायोडाटा किसी भी नौकरी की तलाश का पहला और सबसे महत्वपूर्ण कदम होता है। StudyGyaan 1-Click Resume Maker को इसी उद्देश्य से विकसित किया गया है कि हर छात्र, चाहे वह फ्रेशर हो या अनुभवी, बिना डिजाइनिंग स्किल के एक वर्ल्ड-क्लास रिज्यूमे तैयार कर सके। आज के दौर में कंपनियाँ ATS (Applicant Tracking System) का उपयोग करती हैं, जो साधारण रिज्यूमे को रिजेक्ट कर देता है। हमारे टेम्पलेट्स पूरी तरह से ATS-फ्रेंडली हैं, जो यह सुनिश्चित करते हैं कि आपका रिज्यूमे रिक्रूटर की नजरों में आए। इसमें आपको अपनी व्यक्तिगत जानकारी, शैक्षणिक योग्यता (Education), कौशल (Skills), और कार्य अनुभव (Experience) भरने के लिए एक सरल फॉर्म दिया गया है। आप मात्र कुछ ही मिनटों में अपनी डिटेल्स भरकर एक प्रोफेशनल PDF डाउनलोड कर सकते हैं। यह टूल सरकारी नौकरियों (जैसे बैंक, रेलवे, या टीचिंग) और प्राइवेट सेक्टर दोनों के लिए समान रूप से उपयोगी है। हमने जटिलता को कम करने के लिए 'रियल-टाइम प्रीव्यू' का विकल्प दिया है।",
      steps: "Apni personal jaankari, education, skills aur experience bharein, template chunein aur resume ki PDF download karein.",
      related: ["image-to-pdf", "pdf-compressor", "photo-resizer"],
      faq: [["क्या यह रिज्यूमे ATS फ्रेंडली है?", "हाँ, हमारे टेम्पलेट्स को रिक्रूटर्स और ATS सिस्टम के हिसाब से बनाया गया है।"],["क्या मैं फोटो लगा सकता हूँ?", "हाँ, हमारे रिज्यूमे मेकर में फोटो अपलोड करने का विकल्प है।"],["क्या मैं बाद में एडिट कर सकता हूँ?", "हाँ, आप कभी भी अपनी डिटेल्स बदलकर नया PDF जनरेट कर सकते हैं।"],["क्या इसके लिए रजिस्ट्रेशन जरूरी है?", "नहीं, आप बिना किसी लॉगिन के सीधे अपना रिज्यूमे बना सकते हैं।"]] },
    { slug: "pdf-compressor", title: "PDF Compressor — PDF Size KB Me Kam Karein", desc: "Free PDF Compressor — form upload ke liye PDF ka size 100KB/200KB jaise target tak kam karein, browser me hi.",
      about: "StudyGyaan PDF Compressor एक अत्यंत आवश्यक डिजिटल टूल है, जिसे विशेष रूप से उन भारतीय छात्रों और नौकरी चाहने वालों के लिए डिज़ाइन किया गया है जो सरकारी पोर्टलों पर दस्तावेज़ अपलोड करने की जटिलताओं से जूझते हैं। अक्सर SSC, UPSC, और बैंकिंग परीक्षाओं के ऑनलाइन फॉर्म भरते समय, सिस्टम केवल 100KB या 200KB से कम की PDF फाइलें ही स्वीकार करता है। साधारण स्कैन की गई फाइलें अक्सर कई MB की होती हैं, जिससे 'File Size Too Large' की एरर आती है। हमारा PDF कंप्रेसर टूल इसी समस्या का एक स्मार्ट समाधान है। यह टूल एडवांस कंप्रेशन एल्गोरिदम का उपयोग करता है जो आपकी फाइल के भीतर छिपे अनावश्यक डेटा और इमेज रेजोल्यूशन को इस तरह ऑप्टिमाइज करता है कि फाइल का साइज काफी कम हो जाता है, लेकिन टेक्स्ट की स्पष्टता और पढ़ने की क्षमता (Readability) बिल्कुल वैसी ही बनी रहती है। इसमें आप खुद चुन सकते हैं कि आपको फाइल कितनी छोटी करनी है।",
      steps: "PDF upload karein, target size (jaise 100KB) chunein aur compressed PDF download karke form me lagayein.",
      related: ["image-to-pdf", "link-to-pdf", "photo-resizer"],
      faq: [["क्या मैं 100KB से कम कर सकता हूँ?", "हाँ, आप अपनी जरूरत के हिसाब से कंप्रेशन लेवल चुन सकते हैं।"],["क्या टेक्स्ट पढ़ने में दिक्कत होगी?", "नहीं, टूल टेक्स्ट की स्पष्टता को बनाए रखता है।"],["क्या पासवर्ड वाली फाइल कंप्रेस होगी?", "नहीं, पहले आपको पासवर्ड हटाना होगा।"],["क्या मेरी फाइल सुरक्षित है?", "हाँ, हम फाइलों को सर्वर पर स्टोर नहीं करते हैं।"]] },
    { slug: "cgpa-calculator", title: "CGPA Calculator — CGPA Se Percentage Nikalein", desc: "Free CGPA Calculator — CBSE formula Percentage = CGPA × 9.5 se CGPA ko percentage me badlein.",
      about: "StudyGyaan CGPA Calculator भारतीय शिक्षा प्रणाली, विशेष रूप से CBSE, इंजीनियरिंग कॉलेजों और विभिन्न विश्वविद्यालयों के छात्रों के लिए एक अनिवार्य उपकरण है। अक्सर नौकरियों के आवेदन और उच्च शिक्षा के एडमिशन के समय छात्रों से उनके CGPA को प्रतिशत (%) में बदलने के लिए कहा जाता है। अलग-अलग विश्वविद्यालयों के अपने विशिष्ट फार्मूले होते हैं, जिससे छात्रों में अक्सर भ्रम की स्थिति पैदा हो जाती है। हमारा कैलकुलेटर इस जटिल गणना को मात्र एक सेकंड में हल कर देता है। उदाहरण के लिए, CBSE के लिए मानक 9.5 का मल्टीप्लायर उपयोग किया जाता है, जबकि कई तकनीकी विश्वविद्यालयों में यह फार्मूला अलग हो सकता है। हमारा टूल आपको न केवल फाइनल CGPA से प्रतिशत निकालने की सुविधा देता है, बल्कि आप सेमेस्टर-वार (Semester-wise) अपने क्रेडिट और ग्रेड पॉइंट्स डालकर भी अपने औसत की गणना कर सकते हैं। यह उन छात्रों के लिए बहुत उपयोगी है जो अपनी शैक्षणिक प्रगति का ट्रैक रखना चाहते हैं।",
      steps: "Apna CGPA daalein — CBSE formula (CGPA × 9.5) se percentage turant mil jayega.",
      related: ["score-calculator", "age-calculator", "salary-calculator"],
      faq: [["CBSE का मल्टीप्लायर क्या है?", "CBSE नियमों के अनुसार यह मानक 9.5 है।"],["क्या मैं कस्टम फॉर्मूला डाल सकता हूँ?", "हाँ, आप अपनी यूनिवर्सिटी के हिसाब से मल्टीप्लायर बदल सकते हैं।"],["क्या यह सेमेस्टर-वाइज काम करता है?", "हाँ, आप सेमेस्टर ग्रेड्स जोड़कर ओवरऑल CGPA निकाल सकते हैं।"],["क्या यह प्रतिशत भी दिखाता है?", "हाँ, यह एक ही क्लिक में CGPA और प्रतिशत दोनों दिखाता है।"]] },
    { slug: "image-converter", title: "Image Converter — JPG PNG WebP Convert Karein", desc: "Free Image Converter — JPG, PNG aur WebP format aapas me badlein, browser me hi, bina upload.",
      about: "StudyGyaan Image Converter एक अत्याधुनिक और बहुमुखी ऑनलाइन टूल है, जिसे डिजिटल युग की विभिन्न इमेज फॉर्मेट संबंधी जरूरतों को पूरा करने के लिए बनाया गया है। अक्सर जब छात्र ऑनलाइन फॉर्म भरते हैं, तो उन्हें निर्देश दिया जाता है कि फोटो केवल JPG या JPEG फॉर्मेट में ही होनी चाहिए। लेकिन आधुनिक स्मार्टफोन्स, विशेषकर iPhone, फोटो को HEIC या WebP फॉर्मेट में सेव करते हैं, जो कई सरकारी वेबसाइटों पर सपोर्टेड नहीं होते। हमारा इमेज कन्वर्टर आपको किसी भी फॉर्मेट (PNG, WebP, HEIC, BMP, GIF) की इमेज को तुरंत मानक JPG या PNG में बदलने की सुविधा देता है। इस टूल की सबसे बड़ी शक्ति इसकी 'बल्क कन्वर्जन' (Bulk Conversion) क्षमता है। यह टूल विशेष रूप से उन लोगों के लिए उपयोगी है जो अपनी प्राइवेसी को लेकर चिंतित रहते हैं; हमारे सिस्टम में किसी भी इमेज को स्टोर नहीं किया जाता है।",
      steps: "Image upload karein, chahiye wala format (JPG/PNG/WebP) chunein aur converted file download karein.",
      related: ["photo-resizer", "image-to-pdf", "pdf-compressor"],
      faq: [["क्या WebP को JPG में बदल सकते हैं?", "हाँ, आप किसी भी इमेज फॉर्मेट को तुरंत JPG में बदल सकते हैं।"],["क्या फोटो की क्वालिटी गिरेगी?", "नहीं, टूल ओरिजिनल रेजोल्यूशन को बनाए रखता है।"],["बल्क कन्वर्जन संभव है?", "हाँ, आप एक साथ कई इमेजेस को कन्वर्ट कर सकते हैं।"],["क्या यह HEIC सपोर्ट करता है?", "हाँ, iPhone की HEIC फोटोज को यहाँ बदला जा सकता है।"]] },
    { slug: "salary-calculator", title: "Salary Calculator — Sarkari Naukri Salary/DA Calculator", desc: "Free Salary Calculator — basic pay par DA, HRA aur allowances jodkar sarkari naukri ki gross salary ka andaza nikalein.",
      about: "StudyGyaan Salary Calculator 2026 एक अत्यंत परिष्कृत और सटीक डिजिटल टूल है, जिसे विशेष रूप से भारत सरकार के कर्मचारियों और सरकारी नौकरी की तैयारी करने वाले उम्मीदवारों के लिए बनाया गया है। 7वें वेतन आयोग (7th Pay Commission) के लागू होने के बाद, वेतन संरचना काफी जटिल हो गई है, जिसमें बेसिक पे (Basic Pay), महंगाई भत्ता (DA), हाउस रेंट अलाउंस (HRA), और विभिन्न शहर श्रेणियों (X, Y, Z) के आधार पर गणना की जाती है। हमारा यह सैलरी कैलकुलेटर इन सभी जटिल नियमों को स्वतः ही संभाल लेता है। हमारा कैलकुलेटर आपको विस्तार से बताता है कि एनपीएस (NPS), आयकर (Income Tax), और अन्य वैधानिक कटौतियाँ (Deductions) कितनी और क्यों हो रही हैं। मार्च 2024 के बाद महंगाई भत्ते (DA) में हुई वृद्धि को भी इस टूल में शामिल किया गया है।",
      steps: "Basic pay aur city category (X/Y/Z) chunein — DA, HRA jodkar gross aur in-hand salary ka andaza mil jayega.",
      related: ["age-calculator", "cgpa-calculator", "score-calculator"],
      faq: [["क्या इसमें DA के लेटेस्ट रेट्स हैं?", "हाँ, इसे 2026 के नवीनतम भत्तों के साथ अपडेट किया गया है।"],["शहर की कैटेगरी का क्या मतलब है?", "X, Y, Z कैटेगरी आपके HRA और भत्तों को तय करती हैं।"],["क्या यह NPS कटौती दिखाता है?", "हाँ, यह आपकी ग्रॉस और नेट इन-हैंड सैलरी दिखाता है।"],["क्या यह प्राइवेट जॉब्स के लिए है?", "यह मुख्य रूप से 7वें वेतन आयोग (Govt) के लिए है।"]] },
    { slug: "typing-test", title: "Typing Test — Hindi & English Typing Speed Test", desc: "Free Typing Test — Hindi aur English typing speed (WPM) aur accuracy check karein, SSC/railway typing exam ki practice ke liye.",
      about: "डिजिटल इंडिया के इस युग में, टाइपिंग स्किल्स केवल एक अतिरिक्त योग्यता नहीं बल्कि लगभग हर सरकारी और निजी क्षेत्र की नौकरी के लिए एक अनिवार्य आवश्यकता बन गई है। StudyGyaan Typing Test टूल को विशेष रूप से उन गंभीर छात्रों के लिए डिजाइन किया गया है जो SSC CHSL, CGL, High Court Exams, और व्यापम जैसी परीक्षाओं की तैयारी कर रहे हैं। हमारा टाइपिंग टेस्ट टूल आपको रीयल-टाइम में आपकी शब्द प्रति मिनट (WPM) गति और त्रुटि दर (Error Rate) का विश्लेषण प्रदान करता है। StudyGyaan आपको हिंदी टाइपिंग के सबसे लोकप्रिय लेआउट्स जैसे रेमिंगटन गेल (Remington Gail) और मंगल (Inscript) पर अभ्यास करने की सुविधा देता है। हमने इसमें 'हाइलाइट एरर' (Highlight Error) फीचर जोड़ा है, जो टाइपिंग के दौरान ही आपको आपकी गलतियों के प्रति सचेत करता है।",
      steps: "Hindi ya English chunein, diya gaya paragraph type karein — speed (WPM) aur accuracy turant dikh jayegi.",
      related: ["font-converter", "omr-generator", "study-timer"],
      faq: [["क्या इसमें हिंदी टाइपिंग उपलब्ध है?", "हाँ, रेमिंगटन गेल और मंगल दोनों लेआउट उपलब्ध हैं।"],["WPM कैसे बढ़ायें?", "नियमित अभ्यास करें; यह टूल गलतियों को हाइलाइट करता है।"],["क्या यह बैकस्पेस सपोर्ट करता है?", "हाँ, लेकिन आप सेटिंग्स में इसे बंद भी कर सकते हैं।"],["टेस्ट का समय कितना है?", "आप अपनी सुविधा के अनुसार 1, 2 या 5 मिनट चुन सकते हैं।"]] },
    { slug: "score-calculator", title: "Score Calculator — Negative Marking Ke Saath Marks", desc: "Free Score Calculator — sahi/galat jawab aur negative marking ke saath exam ke kul marks nikalein.",
      about: "प्रतियोगी परीक्षाओं की तैयारी में परीक्षा देना केवल आधा काम है; असली चुनौती अपनी परफॉरमेंस का सही विश्लेषण करना है। StudyGyaan Score Calculator एक अत्यंत उपयोगी टूल है जो आंसर की (Answer Key) आने के बाद आपके तनाव को कम करने के लिए बनाया गया है। SSC, Railway, UPSC और व्यापम जैसे एग्जाम्स में अब नेगेटिव मार्किंग (Negative Marking) का बोलबाला है। अक्सर छात्र सही और गलत उत्तरों की संख्या तो जानते हैं, लेकिन 0.25 या 0.33 की कटौती के साथ सटीक स्कोर निकालने में वे गणितीय गलती कर बैठते हैं। हमारा स्कोर कैलकुलेटर इसी दुविधा को दूर करता है। यह टूल पूरी तरह से कस्टमाइजेबल है। आप हर सही उत्तर के लिए मिलने वाले अंक और हर गलत उत्तर के लिए कटने वाले 'पेनल्टी मार्क्स' को खुद सेट कर सकते हैं।",
      steps: "Kul questions, sahi aur galat jawab aur negative marking daalein — kul marks turant nikal aayenge.",
      related: ["omr-generator", "cgpa-calculator", "typing-test"],
      faq: [["नेगेटिव मार्किंग कैसे जोड़ें?", "अपनी परीक्षा के अनुसार 0.25 या 0.33 की वैल्यू चुनें।"],["क्या यह SSC के लिए सही है?", "हाँ, इसे SSC के लेटेस्ट एग्जाम पैटर्न पर बनाया गया है।"],["रॉ स्कोर क्या होता है?", "आपके वास्तविक सही और गलत उत्तरों के आधार पर मिला स्कोर।"],["क्या यह एक्यूरेसी दिखाता है?", "हाँ, यह आपके प्रदर्शन का प्रतिशत विश्लेषण भी देता है।"]] },
    { slug: "physical-calculator", title: "Physical / BMI Calculator — Army Bharti BMI Check", desc: "Free Physical/BMI Calculator — height-weight se BMI nikalein, army/police bharti ke physical standards check karne ke liye.",
      about: "StudyGyaan Physical Eligibility और BMI कैलकुलेटर एक अनिवार्य डिजिटल टूल है, जिसे विशेष रूप से उन युवाओं के लिए बनाया गया है जो भारतीय सेना (Indian Army), राज्य पुलिस (Police Bharti), और अर्धसैनिक बलों (SSC GD, BSF, CRPF) में करियर बनाना चाहते हैं। रक्षा सेवाओं में भर्ती की प्रक्रिया में शारीरिक मानक (Physical Standards) सबसे महत्वपूर्ण भूमिका निभाते हैं। अक्सर उम्मीदवारों को यह स्पष्ट नहीं होता कि उनकी वर्तमान लंबाई (Height) के हिसाब से उनका सही वजन (Weight) कितना होना चाहिए। हमारा यह स्मार्ट टूल इसी समस्या का समाधान करता है। यह कैलकुलेटर रक्षा मंत्रालय और विभिन्न भर्ती बोर्डों द्वारा निर्धारित चिकित्सा मानकों (Medical Standards) को ध्यान में रखकर तैयार किया गया है। सेना और पुलिस भर्ती में 'ओवरवेट' या 'अंडरवेट' होना मेडिकल अनफिट होने का एक बड़ा कारण बनता है।",
      steps: "Height aur weight daalein — BMI aur bharti ke physical standards ke hisaab se sthiti pata chal jayegi.",
      related: ["age-calculator", "study-timer", "score-calculator"],
      faq: [["आर्मी भर्ती में BMI क्यों जरूरी है?", "यह आपकी फिटनेस और वजन के मानकों की जांच के लिए अनिवार्य है।"],["पुलिस के लिए न्यूनतम लंबाई क्या है?", "सामान्यतः पुरुषों के लिए 168 सेमी और महिलाओं के लिए 155 सेमी।"],["क्या अंडरवेट होने पर रिजेक्शन मिलता है?", "हाँ, आपको एक निश्चित वेट कैटेगरी में होना अनिवार्य है।"],["क्या यह मेडिकल सलाह है?", "नहीं, यह सिर्फ एक एजुकेशनल फिटनेस टूल है।"]] },
    { slug: "study-timer", title: "Study Timer — Pomodoro Focus Timer", desc: "Free Study Timer — Pomodoro technique se focus study sessions aur break ka time manage karein.",
      about: "प्रतियोगी परीक्षाओं की तैयारी के दौरान सबसे बड़ी चुनौती समय का प्रबंधन नहीं, बल्कि एकाग्रता बनाए रखना है। StudyGyaan Focus Study Timer एक वैज्ञानिक रूप से प्रमाणित टूल है जो पोमोडोरो तकनीक (Pomodoro Technique) पर आधारित है। SSC, UPSC, और JEE जैसे कठिन एग्जाम्स की तैयारी करने वाले छात्र अक्सर घंटों तक बैठने की कोशिश करते हैं, जिससे मानसिक थकान होने लगती है और प्रोडक्टिविटी कम हो जाती है। हमारा स्टडी टाइमर आपको छोटे-छोटे फोकस सेशन्स (25 मिनट) में पढ़ने और उसके बाद एक छोटा ब्रेक (5 मिनट) लेने के लिए प्रोत्साहित करता है। यह तकनीक आपके मस्तिष्क को तरोताजा रखती है और जानकारी को लंबे समय तक याद रखने में मदद करती है। हमारा टाइमर पूरी तरह से कस्टमाइजेबल है।",
      steps: "Focus session ka time set karke timer shuru karein, beech me chhote break lete hue padhai jaari rakhein.",
      related: ["typing-test", "omr-generator", "note-converter"],
      faq: [["पोमोडोरो तकनीक क्या है?", "यह 25 मिनट पढ़ाई और 5 मिनट ब्रेक का सिस्टम है।"],["क्या इसमें अलार्म है?", "हाँ, समय पूरा होने पर आपको सचेत किया जाएगा।"],["क्या मैं अपना समय सेट कर सकता हूँ?", "हाँ, आप स्टडी और ब्रेक का समय कस्टमाइज कर सकते हैं।"],["क्या यह फोकस बढ़ाता है?", "हाँ, ब्रेक सिस्टम दिमाग को तरोताजा रखता है।"]] },
    { slug: "omr-generator", title: "OMR Sheet Generator — Printable OMR Answer Sheet", desc: "Free OMR Sheet Generator — practice ke liye printable OMR answer sheet banayein, questions ki sankhya khud chunein aur PDF/print nikalein.",
      about: "आज के डिजिटल युग में भी, अधिकांश प्रतियोगी परीक्षाएं अभी भी पेन-पेपर मोड और OMR (Optical Mark Recognition) शीट पर आधारित होती हैं। StudyGyaan OMR Generator एक क्रांतिकारी टूल है जो छात्रों को घर बैठे वास्तविक परीक्षा जैसा अनुभव प्रदान करता है। अक्सर छात्र ऑनलाइन मॉक टेस्ट तो देते हैं, लेकिन परीक्षा हॉल में गोले भरने (Bubbling) की गति धीमी होने के कारण उनके कई प्रश्न छूट जाते हैं। हमारा OMR जनरेटर आपको अपनी जरूरत के अनुसार 50, 100, 150 या 200 प्रश्नों की कस्टम OMR शीट तैयार करने और उसे PDF फॉर्मेट में डाउनलोड करने की सुविधा देता है। आप अपनी कोचिंग का नाम या अपना रोल नंबर भी इसमें जोड़ सकते हैं।",
      steps: "Questions ki sankhya aur options chunein, OMR sheet generate karein aur print karke mock test practice me bharein.",
      related: ["score-calculator", "typing-test", "study-timer"],
      faq: [["कितने प्रश्नों की OMR बना सकते हैं?", "आप 50, 100, 150 या 200 प्रश्नों की शीट बना सकते हैं।"],["क्या इसे प्रिंट कर सकते हैं?", "हाँ, यह आपको प्रिंटेबल हाई-क्वालिटी PDF देता है।"],["क्या मैं नाम जोड़ सकता हूँ?", "हाँ, रोल नंबर और नाम का विकल्प मौजूद है।"],["क्या यह कोचिंग के लिए फ्री है?", "हाँ, कोई भी इसे प्रैक्टिस के लिए मुफ्त उपयोग कर सकता है।"]] },
    { slug: "font-converter", title: "Font Converter — KrutiDev to Unicode Hindi Converter", desc: "Free Hindi Font Converter — KrutiDev se Unicode (Mangal) aur Unicode se KrutiDev me text badlein.",
      about: "हिंदी टाइपिंग और फोंट का सही ज्ञान होना सरकारी सेवा में प्रवेश के लिए अनिवार्य हो गया है। StudyGyaan Font Converter (Kruti Dev to Mangal Unicode) एक अत्यंत उपयोगी टूल है जो पुरानी और नई टाइपिंग तकनीकों के बीच के अंतर को खत्म करता है। पहले के समय में अधिकांश सरकारी कार्यालयों में 'कुर्ती देव' (Kruti Dev) फॉन्ट का उपयोग होता था, लेकिन अब इंटरनेट, वेबसाइट्स, और आधुनिक सरकारी पोर्टलों पर 'यूनिकोड मंगल' (Unicode Mangal) फॉन्ट अनिवार्य है। हमारा कन्वर्टर 100% सटीक मैपिंग का उपयोग करता है ताकि मात्राओं और जटिल अक्षरों में कोई गलती न हो। आप अपने कुर्ती देव में टाइप किए गए नोट्स को यहाँ पेस्ट करें और तुरंत मंगल फॉन्ट प्राप्त करें।",
      steps: "KrutiDev ya Unicode text paste karein aur dusre format me badla hua text copy kar lein.",
      related: ["typing-test", "note-converter", "study-timer"],
      faq: [["कुर्तीदेव से मंगल कैसे बदलें?", "अपना टेक्स्ट बॉक्स में पेस्ट करें, यह तुरंत बदल जाएगा।"],["क्या मोबाइल पर काम करेगा?", "हाँ, आप सीधे फोन से फॉन्ट कन्वर्ट कर सकते हैं।"],["क्या टेक्स्ट का अर्थ बदलेगा?", "नहीं, केवल फॉन्ट की एनकोडिंग बदलती है।"],["क्या यह यूनिकोड सपोर्ट करता है?", "हाँ, यह कुर्तीदेव को स्टैंडर्ड यूनिकोड में बदलता है।"]] },
    { slug: "note-converter", title: "AI Note Digitizer — Handwritten Notes Ko Text Me Badlein", desc: "Free AI Note Digitizer — handwritten notes ki photo ko editable digital text me badlein, revision aur notes save karne ke liye.",
      about: "StudyGyaan AI Note Digitizer भारत का सबसे उन्नत OCR टूल है। यह टूल विशेष रूप से छात्रों के लिए बनाया गया है जो अपने हाथ से लिखे हुए नोट्स को डिजिटल फॉर्मेट में सुरक्षित रखना चाहते हैं। बस फोटो खींचें और हमारा AI उसे एडिट करने योग्य टेक्स्ट में बदल देगा। SSC, UPSC, banking, railway aur state PSC ki taiyaari me aksar class notes, coaching ke handwritten pages aur khud ke banaye hue short notes itne ho jate hain ki revision ke samay sahi page dhoondhna mushkil ho jata hai. Note Digitizer isi dikkat ko kam karta hai — notes ki saaf photo upload kijiye, tool use editable digital text me badal deta hai, jise aap copy karke apne notes app ya document me surakshit rakh sakte hain. Digital text ka fayda ye hai ki aap usme search kar sakte hain, important lines ko alag se highlight kar sakte hain aur exam se pehle tezi se revision kar sakte hain. Behtar result ke liye photo achhi roshni me, seedhi aur saaf handwriting wali lein; bahut zyada ghaseet wali handwriting me kuch shabd galat padhe ja sakte hain, isliye final text ko ek baar khud padh kar sudhaar lena chahiye. Ye tool khaas taur par un students ke kaam ka hai jo phone par padhte hain aur apne saare notes ek",
      steps: "Handwritten notes ki saaf photo upload karein — editable digital text taiyaar ho jayega, use copy karke save kar lein.",
      related: ["link-to-pdf", "font-converter", "study-timer"],
      faq: [["Note Digitizer kya karta hai?", "Ye handwritten notes ki photo ko editable digital text me badalta hai, taaki aap use copy, search aur save kar sakein."],["Behtar result ke liye photo kaisi honi chahiye?", "Achhi roshni me li gayi, seedhi aur saaf handwriting wali photo sabse achha result deti hai."],["Kya ye Hindi notes par bhi kaam karta hai?", "Haan, saaf likhe hue Hindi aur English dono notes par try kiya ja sakta hai; final text ek baar khud check kar lena chahiye."],["Kya ye tool free hai?", "Haan, StudyGyaan par ye tool bilkul free hai aur bina sign-up ke use ho sakta hai."]] },
    { slug: "link-to-pdf", title: "Link to PDF — Web Article Ko PDF Me Save Karein", desc: "Free Link to PDF — kisi bhi web article ya news link ko PDF me badal kar offline padhne ke liye save karein.",
      about: "Link to PDF टूल की मदद से आप किसी भी वेबसाइट के आर्टिकल या महत्वपूर्ण समाचार को तुरंत PDF में बदल सकते हैं। यह ऑनलाइन पढ़ाई करने वाले छात्रों के लिए एक बेहतरीन टूल है जो वेब कंटेंट को ऑफलाइन पढ़ना चाहते हैं। Sarkari naukri ki taiyaari me aksar notification, syllabus, answer key ki khabar ya koi important article baad me padhne ke liye save karna padta hai, lekin link kho jata hai ya page badal jata hai. Link to PDF tool se aap kisi bhi web article ya news link ko PDF file me badal kar apne phone ya computer me rakh sakte hain, taaki bina internet ke bhi use padha ja sake. Ye khaas taur par current affairs, exam pattern, syllabus aur important notices ko offline revision ke liye save karne me kaam aata hai. Bas article ka link paste kijiye aur PDF download kar lijiye. Dhyan rahe ki kuch websites apna content PDF me badalne se rokti hain ya login mangti hain, wahan result adhoora aa sakta hai. Apni padhai ki samagri ko vyavasthit rakhne ke liye PDF ko exam ke naam wale folder me save karna achhi aadat hai, taaki revision ke samay sab kuch ek jagah mil jaye.",
      steps: "Article ya news ka link paste karein aur PDF download karke offline padhne ke liye save kar lein.",
      related: ["note-converter", "image-to-pdf", "pdf-compressor"],
      faq: [["Link to PDF tool kya karta hai?", "Ye kisi web article ya news link ko PDF file me badal deta hai, taaki aap use offline padh sakein."],["PDF kaise banayein?", "Article ka link paste kijiye aur download button dabaiye — PDF taiyaar ho jayegi."],["Kya har website ka PDF ban jayega?", "Zyadatar article pages ka ban jata hai, lekin login mangne wali ya roki gayi websites par result adhoora aa sakta hai."],["Kya ye tool free hai?", "Haan, StudyGyaan par ye tool bilkul free hai aur bina sign-up ke use ho sakta hai."]] },
  ];
  const toolName = Object.fromEntries(TOOL_PAGES.map((t) => [t.slug, t.title.split(" — ")[0]]));
  const toolLinks = TOOL_PAGES.map((t) =>
    `<li><a href="${SITE}/tools/${t.slug}">${toolName[t.slug]}</a></li>`).join("");
  pages["/tools"] = {
    t: "Sarkari Tools: Free Photo Resizer, Age Calculator & More",
    d: "Free sarkari form tools — photo/signature resizer (20KB/50KB), age calculator, OMR generator, typing test, resume maker aur 24 free tools. 100% free.",
    img: DEFAULT_IMG,
    type: "website",
    content: `<p>StudyGyaan ke 24 free Sarkari Tools — form bharne, exam practice aur padhai ke saare kaam browser me hi, bina sign-up. Har tool ka apna alag page hai, neeche se apni zaroorat wala tool chunein.</p><h2>Available Tools</h2><ul>${toolLinks}<li><a href="${SITE}/cgpa-to-percentage-calculator/">CGPA to Percentage Calculator</a></li><li><a href="${SITE}/eligibility-job-finder/">Eligibility Job Finder — Mere Liye Kaunsi Bharti</a></li><li><a href="${SITE}/answer-key-calculator/">Answer Key Marks Calculator — SSC RRB IBPS</a></li><li><a href="${SITE}/form-photo-pack/">Form Photo Pack — Photo Signature Thumb Ek Saath</a></li><li><a href="${SITE}/photo-name-date/">Photo Par Naam Date — Sarkari Form Photo</a></li><li><a href="${SITE}/age-relaxation-checker/">Age Relaxation Checker — Category Chhoot</a></li><li><a href="${SITE}/normalized-marks-calculator/">Normalized Marks Calculator — SSC RRB Andaaz</a></li><li><a href="${SITE}/document-checklist-generator/">Document Checklist Generator — Form Ke Kagaz</a></li><li><a href="${SITE}/vacancy-competition-calculator/">Vacancy Competition Calculator — Ek Seat Par Kitne</a></li></ul><p><a href="${SITE}/govt-jobs">Latest Govt Jobs</a> | <a href="${SITE}/exam-calendar">Exam Calendar</a> | <a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/">StudyGyaan Home</a></p>`,
    ld: [],
  };
  for (const t of TOOL_PAGES) {
    const relLinks = t.related.map((s) =>
      `<li><a href="${SITE}/tools/${s}">${toolName[s]}</a></li>`).join("");
    const faqHtml = t.faq.map(([q, a]) => `<h3>${q}</h3><p>${a}</p>`).join("");
    pages[`/tools/${t.slug}`] = {
      t: t.title,
      d: t.desc,
      img: DEFAULT_IMG,
      type: "website",
      content: `<p>${t.desc}</p><p>${t.about}</p><h2>Kaise Use Karein</h2><p>${t.steps}</p><p>Ye tool bilkul free hai aur aapke browser me hi chalta hai — koi sign-up nahi, koi charge nahi.</p><h2>Aksar Poochhe Jaane Wale Sawaal</h2>${faqHtml}<h2>Sambandhit Free Tools</h2><ul>${relLinks}</ul><p><a href="${SITE}/tools/">Saare Free Sarkari Tools</a> | <a href="${SITE}/govt-jobs">Latest Govt Jobs</a> | <a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/">StudyGyaan Home</a></p>`,
      ld: [faqSchema(t.faq.map(([question, answer]) => ({ question, answer })))],
    };
  }

  // 🧮 CGPA CALCULATOR page (19 Dec 2026, GSC question-query data par) —
  // asal page static HTML hai (generate.cjs deploy karta hai); ye entry
  // bot-JSON me bhi pura content rakhti hai taaki dono raaste sahi rahein.
  pages["/cgpa-to-percentage-calculator"] = {
    t: "CGPA to Percentage Calculator — CGPA se Percentage Nikale",
    d: "Free CGPA to Percentage Calculator — CBSE formula Percentage = CGPA × 9.5. 10 CGPA = 95%, 8.5 CGPA = 80.75%. Percentage se CGPA bhi nikalein.",
    img: DEFAULT_IMG,
    type: "website",
    content: `<p>CGPA se percentage kaise nikale — CBSE formula: <strong>Percentage = CGPA × 9.5</strong>. 10 CGPA = 95%, 9.0 CGPA = 85.5%, 8.5 CGPA = 80.75%, 7.5 CGPA = 71.25%.</p><h2>Formula</h2><p>10 point scale (CBSE): Percentage = CGPA × 9.5. Percentage se CGPA: CGPA = Percentage ÷ 9.5. 4 point scale: (CGPA ÷ 4) × 100. 5 point scale: (CGPA ÷ 5) × 100.</p><p>Note: kuch university CGPA × 10 ya (CGPA − 0.5) × 10 wala formula use karti hain — sarkari form me apni university/board ka niyam hi likhein.</p><p><a href="${"${SITE}"}/tools/">Saare Free Tools</a> | <a href="${"${SITE}"}/govt-jobs">Latest Govt Jobs</a> | <a href="${"${SITE}"}/test">Free Mock Tests</a> | <a href="${"${SITE}"}/blog">Blog</a></p>`,
    ld: [faqSchema([
      { question: "CGPA se percentage kaise nikale?", answer: "CBSE ke formula se Percentage = CGPA × 9.5. Example: 8.5 CGPA × 9.5 = 80.75%." },
      { question: "10 CGPA kitne percent hota hai?", answer: "CBSE formula (CGPA × 9.5) se 10 CGPA = 95%. Kuch university CGPA × 10 use karti hain, wahan 100% mana jata hai." },
      { question: "Percentage se CGPA kaise nikale?", answer: "Percentage ko 9.5 se divide kar dijiye. Example: 80.75% ÷ 9.5 = 8.5 CGPA." },
    ])],
  };

  // 🔗 Trailing-slash aliases (19 Dec 2026 internal-linking experiment):
  // /tools asal me directory hai, request /tools/ par 301 hoti hai; bot
  // lookup slash wale path se aaye to bhi wahi content mile.

  // 🧰 8 naye static tools (20 Dec 2026) — asal page static HTML hai
  // (generate.cjs deploy karta hai); bot-JSON entry bhi rakhi hai taaki
  // meta.php raaste se aane par bhi pura content + link mile.
  const NEW_TOOLS = [["eligibility-job-finder", "Eligibility Job Finder — Mere Liye Kaunsi Bharti"], ["answer-key-calculator", "Answer Key Marks Calculator — SSC RRB IBPS"], ["form-photo-pack", "Form Photo Pack — Photo Signature Thumb Ek Saath"], ["photo-name-date", "Photo Par Naam Date — Sarkari Form Photo"], ["age-relaxation-checker", "Age Relaxation Checker — Category Chhoot"], ["normalized-marks-calculator", "Normalized Marks Calculator — SSC RRB Andaaz"], ["document-checklist-generator", "Document Checklist Generator — Form Ke Kagaz"], ["vacancy-competition-calculator", "Vacancy Competition Calculator — Ek Seat Par Kitne"]];
  for (const [slug, name] of NEW_TOOLS) {
    pages["/" + slug] = {
      t: name,
      d: name + " — StudyGyaan par bilkul free, bina sign-up, browser me hi chalta hai.",
      img: DEFAULT_IMG,
      type: "website",
      content: `<p>${name} — ye free tool StudyGyaan par hai. Page kholte hi tool upar milega, saath me Hindi me samjhaya gaya hai ki kaise use karein, aam sawaal-jawaab aur sambandhit free tools ke link bhi hain.</p><p><a href="${"${SITE}"}/${slug}/">${name} kholein</a> | <a href="${"${SITE}"}/tools/">Saare Free Sarkari Tools</a> | <a href="${"${SITE}"}/govt-jobs">Latest Govt Jobs</a> | <a href="${"${SITE}"}/test">Free Mock Tests</a> | <a href="${"${SITE}"}/">StudyGyaan Home</a></p>`,
      ld: [],
    };
    pages["/" + slug + "/"] = pages["/" + slug];
  }

  pages["/tools/"] = pages["/tools"];
  pages["/cgpa-to-percentage-calculator/"] = pages["/cgpa-to-percentage-calculator"];

  // ============================================================
  // 🏠 HOMEPAGE + LISTING PAGES — har bot-URL pe proper title/desc/
  // canonical + internal links (Ahrefs missing-description fix)
  // ============================================================
  const jobLinks = (n) => activeJobPool.slice(0, n).map((j) => {
    const extra = [j.vacancies ? `${j.vacancies} Posts` : "", j.lastDate ? `Last Date: ${j.lastDate}` : ""].filter(Boolean).join(" · ");
    return `<li><a href="${SITE}/job/${esc(j.slug)}">${esc(j.title)}</a>${extra ? ` — ${esc(extra)}` : ""}</li>`;
  }).join("");

  // Archive ke liye: saari indexable jobs (expired bhi — result/syllabus khoj par wohi kaam ke hain)
  const jobLinksAll = () => jobPool.map((j) => {
    const extra = [j.vacancies ? `${j.vacancies} Posts` : "", j.lastDate ? `Last Date: ${j.lastDate}` : ""].filter(Boolean).join(" · ");
    return `<li><a href="${SITE}/job/${esc(j.slug)}">${esc(j.title)}</a>${extra ? ` — ${esc(extra)}` : ""}</li>`;
  }).join("");

  const updatesByCategory = (kw, n) => (colls.fast_track || [])
    .filter(({ data }) => isIndexableDocument(data) && hasUsefulTitle(data))
    .filter(({ data }) => String(data.category || "").toLowerCase().includes(kw))
    .slice(0, n)
    .map(({ id, data }) => `<li><a href="${SITE}/update/${esc(cleanSlug(data.slug, id))}">${esc(stripHtml(data.title))}</a></li>`)
    .join("");

  const collectionLinks = (rows, base, n) => rows
    .filter(({ data }) => isIndexableDocument(data) && hasUsefulTitle(data))
    .slice(0, n)
    .map(({ id, data }) => `<li><a href="${SITE}${base}/${esc(cleanSlug(data.slug, id))}">${esc(stripHtml(data.title))}</a></li>`)
    .join("");

  // Archive nav block (14 Dec 2026 audit): archive pages kabhi crawl hi nahi
  // hue the (Discovered/Unknown, lastCrawl null) — homepage aur category
  // listings se seedha link mile to Googlebot 1-2 click me har detail page
  // tak pahunchega. Sirf bot-view content hai, SPA par asar nahi.
  const archiveNav = `<h2>Saare Pages — Complete Archive</h2><p><a href="${SITE}/job/archive">All Govt Jobs</a> | <a href="${SITE}/update/archive">All Updates</a> | <a href="${SITE}/blog/archive">All Blog Posts</a> | <a href="${SITE}/test/archive">All Mock Tests</a> | <a href="${SITE}/web-stories/archive">All Web Stories</a> | <a href="${SITE}/material/archive">All Study Material</a> | <a href="${SITE}/courses">All Courses</a></p>`;

  // P1-5: listing titles me dynamic year (Jan-2027 staleness fix)
  const YEAR_NOW = new Date().getFullYear();
  const addListing = (pathKey, meta) => {
    if (!pages[pathKey]) {
      pages[pathKey] = { t: truncate(meta.t, 70), d: truncate(meta.d, 160), img: DEFAULT_IMG, type: "website", content: meta.content || "", ld: [] };
    }
  };

  addListing("/", {
    t: "StudyGyaan - Free Study Material, Govt Jobs & Mock Tests",
    d: "StudyGyaan par payein Latest Sarkari Naukri, Free PDF Notes, Online Mock Tests, Admit Card, Result aur Premium Study Material. SSC, Railway, Bank, Police Exam ki best taiyari.",
    content: `<h2>Latest Govt Jobs</h2><ul>${jobLinks(15)}</ul><h2>Fast Track Updates</h2><ul>${collectionLinks(colls.fast_track || [], "/update", 10)}</ul><h2>Notice Board — Latest Official Notices</h2><p>SSC, IBPS, UPSC aur dusre boards ke official notices — answer key, result, admit card aur exam date ki taaza jankari. <a href="${SITE}/notice-board">Saare Latest Official Notices — Notice Board</a></p><ul>${collectionLinks(colls.notices || [], "/notice", 10)}</ul><h2>Category Wise Sarkari Naukri</h2><p><a href="${SITE}/jobs/ssc">SSC Jobs</a> | <a href="${SITE}/jobs/railway">Railway Jobs</a> | <a href="${SITE}/jobs/banking">Banking Jobs</a> | <a href="${SITE}/jobs/police">Police Jobs</a> | <a href="${SITE}/jobs/defence">Defence Jobs</a> | <a href="${SITE}/jobs/teaching">Teaching Jobs</a> | <a href="${SITE}/jobs/upsc">UPSC Jobs</a> | <a href="${SITE}/jobs/engineering">Engineering Jobs</a> | <a href="${SITE}/jobs/diploma">Diploma Jobs</a> | <a href="${SITE}/jobs/iti">ITI Jobs</a> | <a href="${SITE}/jobs/graduate">Graduate Jobs</a> | <a href="${SITE}/jobs/12th-pass">12th Pass Jobs</a> | <a href="${SITE}/jobs/10th-pass">10th Pass Jobs</a> | <a href="${SITE}/jobs/up">UP Govt Jobs</a> | <a href="${SITE}/jobs/bihar">Bihar Govt Jobs</a> | <a href="${SITE}/jobs/mp">MP Govt Jobs</a> | <a href="${SITE}/jobs/rajasthan">Rajasthan Govt Jobs</a> | <a href="${SITE}/jobs/maharashtra">Maharashtra Govt Jobs</a></p><h2>Free Sarkari Tools</h2><ul><li><a href="${SITE}/cgpa-to-percentage-calculator/">CGPA to Percentage Calculator — CGPA se Percentage Nikale</a></li><li><a href="${SITE}/tools/">Saare Free Sarkari Tools</a></li><li><a href="${SITE}/tools/photo-resizer">Photo & Signature Resizer — Sarkari Form Photo 20KB/50KB</a></li><li><a href="${SITE}/tools/age-calculator">Age Calculator — Sarkari Naukri Age Eligibility</a></li><li><a href="${SITE}/tools/omr-generator">OMR Sheet Generator</a></li><li><a href="${SITE}/tools/typing-test">Hindi & English Typing Test</a></li><li><a href="${SITE}/tools/score-calculator">Score Calculator — Negative Marking Marks</a></li><li><a href="${SITE}/tools/font-converter">Font Converter — KrutiDev to Unicode</a></li><li><a href="${SITE}/tools/image-to-pdf">Image to PDF Converter</a></li><li><a href="${SITE}/tools/resume-maker">Resume Maker</a></li><li><a href="${SITE}/tools/pdf-compressor">PDF Compressor</a></li><li><a href="${SITE}/tools/cgpa-calculator">CGPA Calculator</a></li><li><a href="${SITE}/tools/image-converter">Image Converter</a></li><li><a href="${SITE}/tools/salary-calculator">Salary Calculator</a></li><li><a href="${SITE}/tools/physical-calculator">Physical / BMI Calculator</a></li><li><a href="${SITE}/tools/study-timer">Study Timer</a></li><li><a href="${SITE}/tools/note-converter">AI Note Digitizer</a></li><li><a href="${SITE}/tools/link-to-pdf">Link to PDF</a></li><li><a href="${SITE}/eligibility-job-finder/">Eligibility Job Finder — Mere Liye Kaunsi Bharti</a></li><li><a href="${SITE}/answer-key-calculator/">Answer Key Marks Calculator — SSC RRB IBPS</a></li><li><a href="${SITE}/form-photo-pack/">Form Photo Pack — Photo Signature Thumb Ek Saath</a></li><li><a href="${SITE}/photo-name-date/">Photo Par Naam Date — Sarkari Form Photo</a></li><li><a href="${SITE}/age-relaxation-checker/">Age Relaxation Checker — Category Chhoot</a></li><li><a href="${SITE}/normalized-marks-calculator/">Normalized Marks Calculator — SSC RRB Andaaz</a></li><li><a href="${SITE}/document-checklist-generator/">Document Checklist Generator — Form Ke Kagaz</a></li><li><a href="${SITE}/vacancy-competition-calculator/">Vacancy Competition Calculator — Ek Seat Par Kitne</a></li></ul><p><a href="${SITE}/govt-jobs">सभी Latest Govt Jobs</a> | <a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/blog">Blog</a> | <a href="${SITE}/exam-calendar">Exam Calendar</a> | <a href="${SITE}/update/archive">All Updates</a></p>${archiveNav}`,
  });

  addListing("/notice-board", {
    t: `Notice Board ${YEAR_NOW} - Answer Key, Result, Exam Date Notices | StudyGyaan`,
    d: "SSC, UPSC, IBPS aur dusre boards ke official notices — Answer Key, Result, Admit Card, Corrigendum aur Exam Date ki taaza jankari ek jagah.",
    content: `<h2>Latest Official Notices</h2><ul>${collectionLinks(colls.notices || [], "/notice", 20)}</ul><p><a href="${SITE}/results">Results</a> | <a href="${SITE}/answer-key">Answer Keys</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/govt-jobs", {
    t: `Latest Govt Jobs ${YEAR_NOW} - सरकारी नौकरी | StudyGyaan`,
    d: `Sabhi Latest Government Jobs ${YEAR_NOW} ki jankari. SSC, Railway, Bank, Police, UPSC aur State PSC ki Vacancy, Syllabus aur Preparation Tips.`,
    content: `<h2>Kaunsi Sarkari Naukri Main Bhar Sakta Hoon?</h2><p>Apni umar, qualification, category aur state daaliye — <a href="${SITE}/eligibility-job-finder/">Eligibility Job Finder</a> batayega kaunsi chal rahi bharti ke liye aap eligible hain, category age relaxation ke saath. Free tool, bina sign-up.</p><h2>Active Bhartiyan</h2><ul>${jobLinks(30)}</ul><p><a href="${SITE}/exam-calendar">Exam Calendar</a> | <a href="${SITE}/results">Results</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/job/archive">All Govt Jobs</a></p>${archiveNav}`,
  });

  addListing("/results", {
    t: `Latest Results ${YEAR_NOW} - Sarkari Exam Results | StudyGyaan`,
    d: "Sabhi Sarkari Exam Results, Merit List, Cut Off — university results, board results aur government exam results sabse pehle StudyGyaan par.",
    content: `<h2>Latest Results</h2><ul>${updatesByCategory("result", 25)}</ul><p><a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/answer-key">Answer Keys</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>${archiveNav}`,
  });

  addListing("/admit-card", {
    t: `Admit Card ${YEAR_NOW} - Download Hall Ticket | StudyGyaan`,
    d: "Sabhi Sarkari Exam ke Admit Card, Hall Ticket, Call Letter — direct download link ke saath sabse fast update StudyGyaan par.",
    content: `<h2>Latest Admit Cards</h2><ul>${updatesByCategory("admit", 25)}</ul><p><a href="${SITE}/results">Results</a> | <a href="${SITE}/answer-key">Answer Keys</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>${archiveNav}`,
  });

  addListing("/answer-key", {
    t: `Answer Key ${YEAR_NOW} - Sarkari Exam Answer Keys | StudyGyaan`,
    d: "Sabhi Government Exam ki Official Answer Key, Model Answer Key aur Response Sheet — direct PDF link ke saath.",
    content: `<h2>Answer Key Se Marks Kaise Nikalein</h2><p>Official answer key aa gayi hai to apne sahi-galat jawab gin kar <a href="${SITE}/answer-key-calculator/">Answer Key Marks Calculator</a> se negative marking ke baad ke marks, percentage aur accuracy turant nikalein.</p><h2>Latest Answer Keys</h2><ul>${updatesByCategory("answer", 25)}</ul><p><a href="${SITE}/results">Results</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>${archiveNav}`,
  });

  addListing("/syllabus", {
    t: `Exam Syllabus & Pattern ${YEAR_NOW} | StudyGyaan`,
    d: "SSC, Railway, Bank, Police, UPSC aur sabhi Sarkari Exam ka latest Syllabus aur Exam Pattern Hindi me.",
    content: `<h2>Latest Syllabus</h2><ul>${updatesByCategory("syllabus", 25)}</ul><p><a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>${archiveNav}`,
  });

  addListing("/update", {
    t: `Latest Updates ${YEAR_NOW} - Admit Card, Result, Syllabus | StudyGyaan`,
    d: "Sabhi Sarkari Exam Updates — Admit Card, Result, Answer Key, Syllabus aur Exam Dates sabse pehle StudyGyaan par.",
    content: `<h2>Latest Updates</h2><ul>${collectionLinks(colls.fast_track || [], "/update", 25)}</ul><p><a href="${SITE}/govt-jobs">Govt Jobs</a> | <a href="${SITE}/results">Results</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/update/archive">All Updates</a></p>`,
  });

  addListing("/blog", {
    t: "Education Blog - Exam Tips & Updates | StudyGyaan",
    d: "Latest Education News, Exam Analysis, Study Tips aur Competitive Exam Updates — Hindi me.",
    content: `<h2>Latest Blog Posts</h2><ul>${collectionLinks(colls.blogs || [], "/blog", 25)}</ul><p><a href="${SITE}/govt-jobs">Govt Jobs</a> | <a href="${SITE}/test">Mock Tests</a> | <a href="${SITE}/web-stories">Web Stories</a> | <a href="${SITE}/blog/archive">All Blog Posts</a></p>`,
  });

  addListing("/test", {
    t: "Free Online Mock Tests - Practice Sets | StudyGyaan",
    d: "SSC, Railway, Bank, Police ke Free Online Mock Tests. Bilingual Hindi+English Practice Sets with Timer.",
    content: `<h2>Answer Key Se Apne Marks Nikalein</h2><p>Exam ke baad answer key se apne marks khud nikalein — <a href="${SITE}/answer-key-calculator/">Answer Key Marks Calculator</a> me SSC CGL, CHSL, GD, RRB NTPC aur IBPS Clerk ke preset hain, negative marking, percentage aur accuracy turant milti hai. Free tool.</p><h2>Mock Tests</h2><ul>${collectionLinks(colls.mock_tests || [], "/test", 25)}</ul><p><a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a> | <a href="${SITE}/test/archive">All Mock Tests</a></p>`,
  });

  addListing("/web-stories", {
    t: "Web Stories - Quick Updates & News | StudyGyaan",
    d: "Latest Sarkari Naukri aur Exam Updates Web Stories format me — quick, visual aur easy to read.",
    content: `<h2>Latest Web Stories</h2><ul>${collectionLinks(colls.web_stories || [], "/web-stories", 25)}</ul><p><a href="${SITE}/govt-jobs">Govt Jobs</a> | <a href="${SITE}/blog">Blog</a> | <a href="${SITE}/web-stories/archive">All Web Stories</a></p>`,
  });

  addListing("/free-study-material", {
    t: "Free Study Material PDF Download | StudyGyaan",
    d: "SSC, Railway, Bank, Police, UPSC ke liye Free PDF Notes, Previous Year Papers aur Topic-wise Study Material download karein.",
    content: `<h2>Study Material</h2><ul>${[...(colls.study_materials || []), ...(colls.studyMaterials || [])].length ? collectionLinks([...(colls.study_materials || []), ...(colls.studyMaterials || [])], "/material", 25) : "<li>Free PDF notes jaldi hi add ho rahe hain.</li>"}</ul><p><a href="${SITE}/e-books">E-Books</a> | <a href="${SITE}/premium-notes">Premium Notes</a> | <a href="${SITE}/test">Mock Tests</a> | <a href="${SITE}/material/archive">All Study Material</a></p>`,
  });

  // ===== ARCHIVE LISTINGS: har hisse ke saare pages ka crawl-raasta =====
  // Mukhya listings sirf 25 naye pages dikhati thi; baaki hazaro pages sirf
  // sitemap me the, isiliye Google unhe crawl me sabse peeche rakhta tha.
  // Archive har indexable page ko listing se 1 click par rakhta hai.
  // Ye pages sirf bots ko dikhte hain (meta.php) — website (SPA) par asar nahi.
  addListing("/job/archive", {
    t: "All Govt Jobs — Complete List | StudyGyaan",
    d: "StudyGyaan par maujud saari Sarkari Naukri bhartiyon ki puri list — SSC, Railway, Bank, Police, UPSC, State PSC sab.",
    content: `<h2>All Govt Jobs</h2><ul>${jobLinksAll()}</ul><p><a href="${SITE}/govt-jobs">Latest Govt Jobs</a> | <a href="${SITE}/exam-calendar">Exam Calendar</a></p>`,
  });

  addListing("/blog/archive", {
    t: "All Blog Posts — Complete List | StudyGyaan",
    d: "StudyGyaan ke saare blog posts ki puri list — Exam Tips, Analysis, Study Guides aur Education News.",
    content: `<h2>All Blog Posts</h2><ul>${collectionLinks(colls.blogs || [], "/blog", 100000)}</ul><p><a href="${SITE}/blog">Latest Blog Posts</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/update/archive", {
    t: "All Exam Updates — Complete List | StudyGyaan",
    d: "StudyGyaan ke saare Fast Track Updates ki puri list — Admit Card, Result, Answer Key, Syllabus aur Exam Dates.",
    content: `<h2>All Updates</h2><ul>${collectionLinks(colls.fast_track || [], "/update", 100000)}</ul><p><a href="${SITE}/update">Latest Updates</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/test/archive", {
    t: "All Mock Tests — Complete List | StudyGyaan",
    d: "StudyGyaan ke saare Free Mock Tests aur Practice Sets ki puri list — SSC, Railway, Bank, Police sab ke liye.",
    content: `<h2>All Mock Tests</h2><ul>${collectionLinks(colls.mock_tests || [], "/test", 100000)}</ul><p><a href="${SITE}/test">Latest Mock Tests</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/web-stories/archive", {
    t: "All Web Stories — Complete List | StudyGyaan",
    d: "StudyGyaan ki saari Web Stories ki puri list — Sarkari Naukri aur Exam Updates quick visual format me.",
    content: `<h2>All Web Stories</h2><ul>${collectionLinks(colls.web_stories || [], "/web-stories", 100000)}</ul><p><a href="${SITE}/web-stories">Latest Web Stories</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/material/archive", {
    t: "All Study Material — Complete List | StudyGyaan",
    d: "StudyGyaan ke saare Free Study Material, PDF Notes aur Practice Sets ki puri list.",
    content: `<h2>All Study Material</h2><ul>${collectionLinks([...(colls.study_materials || []), ...(colls.studyMaterials || [])], "/material", 100000)}</ul><p><a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/test">Mock Tests</a></p>`,
  });

  // /courses listing (14 Dec audit: sitemap me tha par bot-page hi nahi tha,
  // Google ke liye Discovered-not-indexed, kabhi crawl nahi hua)
  addListing("/courses", {
    t: "All Courses — Complete List | StudyGyaan",
    d: "StudyGyaan ke saare courses ki puri list — SSC, Railway, Bank, Police aur dusre exams ke liye.",
    content: `<h2>All Courses</h2><ul>${collectionLinks(colls.courses || [], "/course", 100000)}</ul><p><a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>${archiveNav}`,
  });

  // meta.php 2-hisso wale (detail-jaise) raasto ko unke section JSON me
  // dhundhta hai (job->jobs, update->updates, web-stories->stories), jabki
  // addListing saari listings pages JSON me dalta hai. Isiliye in teen
  // archive listings ko unke section maps me bhi rakhna zaroori hai —
  // warna /job/archive, /update/archive, /web-stories/archive 404 rahenge
  // (4 Nov live jaanch me yahi hua; blog/test/material wale chal gaye the
  // kyunki woh pages JSON se hi padhe jate hain).
  if (pages["/job/archive"]) jobs["/job/archive"] = pages["/job/archive"];
  if (pages["/update/archive"]) updates["/update/archive"] = pages["/update/archive"];
  if (pages["/web-stories/archive"]) stories["/web-stories/archive"] = pages["/web-stories/archive"];

  addListing("/e-books", {
    t: "Free E-Books & Handwritten Notes | StudyGyaan",
    d: "All Competitive Exams ke liye Free E-Books. GK, Math, Reasoning, English, Hindi aur Science ki complete books.",
    content: `<p>All Competitive Exams ke liye E-Books aur Handwritten Notes.</p><p><a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/premium-notes">Premium Notes</a> | <a href="${SITE}/test">Mock Tests</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/premium-notes", {
    t: "Premium Notes - Complete Exam Notes | StudyGyaan",
    d: "Expert-prepared Premium Notes jo aapki Exam Preparation ko next level lenge. Topic-wise Complete Notes with Practice Questions.",
    content: `<p>Expert-prepared Premium Notes — topic-wise complete notes with practice questions.</p><p><a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/e-books">E-Books</a> | <a href="${SITE}/test">Mock Tests</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/about-us", {
    t: "About Us - StudyGyaan",
    d: "StudyGyaan ke bare me janein. Hamara Mission, Team aur Education ke prati Commitment.",
  });
  addListing("/contact-us", {
    t: "Contact Us - StudyGyaan",
    d: "StudyGyaan se contact karein. Kisi bhi help, feedback ya query ke liye humse baat karein.",
  });
  addListing("/privacy-policy", {
    t: "Privacy Policy - StudyGyaan",
    d: "StudyGyaan Privacy Policy - hum aapki personal information kaise protect karte hain.",
  });
  addListing("/terms-conditions", {
    t: "Terms & Conditions - StudyGyaan",
    d: "StudyGyaan Terms and Conditions - website use ke rules and regulations.",
  });
  addListing("/refund-cancellation-policy", {
    t: "Refund & Cancellation Policy - StudyGyaan",
    d: "StudyGyaan Refund and Cancellation Policy — payments, refunds aur cancellations ke rules.",
  });
  addListing("/shipping-policy", {
    t: "Shipping Policy - StudyGyaan",
    d: "StudyGyaan Shipping Policy — digital products aur physical items ke delivery terms.",
  });
  addListing("/disclaimer", {
    t: "Disclaimer - StudyGyaan",
    d: "StudyGyaan Disclaimer — content ki accuracy aur external links ke regarding information.",
  });

  // 🏷️ TITLE-DEDUPE GUARD (SE Ranking audit: 278 "duplicate page titles"):
  // same-title pages (e.g. repeated story titles) ko unique suffix milta hai —
  // Google duplicate-title signal na de. 404 titles audit se sitemap-regen ke
  // baad khud hatenge.
  {
    const seen = new Map();
    for (const map of [jobs, updates, pages, stories]) {
      for (const [path, e] of Object.entries(map)) {
        const key = String(e.t || "").toLowerCase().trim();
        if (!key) continue;
        const n = seen.get(key) || 0;
        seen.set(key, n + 1);
        if (n > 0) {
          const suffix = ` (${path.split("/").pop().slice(0, 18)}…)`;
          e.t = truncate(String(e.t) + suffix, 58);
        }
      }
    }
  }

  // 🏷️ TITLE/DESC/H1 FINALIZE (2026-11-20, SiteOne audit): har entry par —
  // (1) title cap 58, (2) content ke <h1> demote, (3) khaali/chhoti description
  // content/template se bhari jaye. Redirect entries skip.
  for (const map of [jobs, updates, pages, stories]) {
    for (const e of Object.values(map)) {
      if (!e || e.redirect) continue;
      if (e.t) e.t = capTitle(e.t);
      if (e.content) e.content = demoteH1(e.content);
      if (String(e.d || "").trim().length < 40) e.d = deriveDesc(e);
    }
  }

  // 🕸️ SEO-NAV (2026-10-07, SE Ranking audit: 730 pages "no inbound links"):
  // har shell page ke footer me latest detail-links ka static block — bots ko
  // test/material/course/story pages tak inbound links milte hain.
  const pick = (map, prefix, cap) =>
    Object.entries(map)
      .filter(([p]) => p.startsWith(prefix))
      .slice(0, cap)
      .map(([p, e]) => ({ u: p, t: e.t }));
  const nav = {
    jobs: pick(jobs, "/job/", 20),
    updates: pick(updates, "/update/", 12),
    tests: pick(pages, "/test/", 20),
    materials: pick(pages, "/free-study-material/", 12),
    courses: pick(pages, "/course/", 12),
    stories: pick(stories, "/web-stories/", 12),
  };

  return {
    "seo-meta-jobs.json": JSON.stringify(jobs, jsonSanitizer),
    "seo-meta-updates.json": JSON.stringify(updates, jsonSanitizer),
    "seo-meta-pages.json": JSON.stringify(pages, jsonSanitizer),
    "seo-meta-stories.json": JSON.stringify(stories, jsonSanitizer),
    "seo-nav.json": JSON.stringify(nav, jsonSanitizer),
  };
}

module.exports = { buildMetaFiles, parseLastDate, parseJobAddressCjs, parseBaseSalaryCjs };
