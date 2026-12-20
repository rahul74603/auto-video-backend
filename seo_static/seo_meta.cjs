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
  const TOOL_PAGES = [
    ["photo-resizer", "Photo & Signature Resizer — Sarkari Form Photo 20KB/50KB", "Free Photo & Signature Resizer — sarkari form ke liye photo/signature ko 20KB, 50KB jaise exact size me resize karein, browser me hi, bina upload."],
    ["age-calculator", "Age Calculator — Sarkari Naukri Age Eligibility Check", "Free Age Calculator — janm tithi se aaj ki umar saal-mahine-din me nikalein aur sarkari naukri ki age eligibility/limit check karein."],
    ["omr-generator", "OMR Sheet Generator — Printable OMR Answer Sheet", "Free OMR Sheet Generator — practice ke liye printable OMR answer sheet banayein, questions ki sankhya khud chunein aur PDF/print nikalein."],
    ["typing-test", "Typing Test — Hindi & English Typing Speed Test", "Free Typing Test — Hindi aur English typing speed (WPM) aur accuracy check karein, SSC/railway typing exam ki practice ke liye."],
    ["resume-maker", "Resume Maker — Free Resume PDF Banayein", "Free Resume Maker — bina sign-up ke professional resume banayein aur high-quality PDF download karein, sarkari/private job ke liye."],
    ["pdf-compressor", "PDF Compressor — PDF Size KB Me Kam Karein", "Free PDF Compressor — form upload ke liye PDF ka size 100KB/200KB jaise target tak kam karein, browser me hi."],
    ["image-to-pdf", "Image to PDF Converter — Photo Se PDF Banayein", "Free Image to PDF — JPG/PNG photos ko ek PDF me badlein, sarkari form me document upload ke liye."],
    ["image-converter", "Image Converter — JPG PNG WebP Convert Karein", "Free Image Converter — JPG, PNG aur WebP format aapas me badlein, browser me hi, bina upload."],
    ["font-converter", "Font Converter — KrutiDev to Unicode Hindi Converter", "Free Hindi Font Converter — KrutiDev se Unicode (Mangal) aur Unicode se KrutiDev me text badlein."],
    ["salary-calculator", "Salary Calculator — Sarkari Naukri Salary/DA Calculator", "Free Salary Calculator — basic pay par DA, HRA aur allowances jodkar sarkari naukri ki gross salary ka andaza nikalein."],
    ["score-calculator", "Score Calculator — Negative Marking Ke Saath Marks", "Free Score Calculator — sahi/galat jawab aur negative marking ke saath exam ke kul marks nikalein."],
    ["physical-calculator", "Physical / BMI Calculator — Army Bharti BMI Check", "Free Physical/BMI Calculator — height-weight se BMI nikalein, army/police bharti ke physical standards check karne ke liye."],
    ["cgpa-calculator", "CGPA Calculator — CGPA Se Percentage Nikalein", "Free CGPA Calculator — CBSE formula Percentage = CGPA × 9.5 se CGPA ko percentage me badlein."],
    ["study-timer", "Study Timer — Pomodoro Focus Timer", "Free Study Timer — Pomodoro technique se focus study sessions aur break ka time manage karein."],
  ];
  const toolLinks = TOOL_PAGES.map(([slug, name]) =>
    `<li><a href="${SITE}/tools/${slug}">${name.split(" — ")[0]}</a></li>`).join("");
  pages["/tools"] = {
    t: "Sarkari Tools: Free Photo Resizer, Age Calculator & More",
    d: "Free sarkari form tools — photo/signature resizer (20KB/50KB), image compressor, age eligibility calculator, percentage calculator. 100% free.",
    img: DEFAULT_IMG,
    type: "website",
    content: `<p>StudyGyaan ke free Sarkari Tools — form bharne ke saare kaam browser me hi, bina sign-up.</p><h2>Available Tools</h2><ul>${toolLinks}<li><a href="${SITE}/cgpa-to-percentage-calculator/">CGPA to Percentage Calculator</a></li></ul><p><a href="${SITE}/govt-jobs">Latest Govt Jobs</a> | <a href="${SITE}/exam-calendar">Exam Calendar</a> | <a href="${SITE}/test">Free Mock Tests</a></p>`,
    ld: [],
  };
  for (const [slug, title, desc] of TOOL_PAGES) {
    pages[`/tools/${slug}`] = {
      t: title,
      d: desc,
      img: DEFAULT_IMG,
      type: "website",
      content: `<p>${desc}</p><p>Ye tool bilkul free hai aur aapke browser me hi chalta hai — koi sign-up nahi.</p><h2>Baaki Free Tools</h2><ul>${toolLinks}</ul><p><a href="${SITE}/tools/">Saare Free Sarkari Tools</a> | <a href="${SITE}/govt-jobs">Latest Govt Jobs</a> | <a href="${SITE}/test">Free Mock Tests</a></p>`,
      ld: [],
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
    content: `<h2>Latest Govt Jobs</h2><ul>${jobLinks(15)}</ul><h2>Fast Track Updates</h2><ul>${collectionLinks(colls.fast_track || [], "/update", 10)}</ul><h2>Free Sarkari Tools</h2><ul><li><a href="${SITE}/cgpa-to-percentage-calculator/">CGPA to Percentage Calculator — CGPA se Percentage Nikale</a></li><li><a href="${SITE}/tools/">Photo & Signature Resizer, Age Calculator, Percentage Calculator — Saare Free Tools</a></li></ul><p><a href="${SITE}/govt-jobs">सभी Latest Govt Jobs</a> | <a href="${SITE}/test">Free Mock Tests</a> | <a href="${SITE}/blog">Blog</a> | <a href="${SITE}/exam-calendar">Exam Calendar</a> | <a href="${SITE}/update/archive">All Updates</a></p>${archiveNav}`,
  });

  addListing("/notice-board", {
    t: `Notice Board ${YEAR_NOW} - Answer Key, Result, Exam Date Notices | StudyGyaan`,
    d: "SSC, UPSC, IBPS aur dusre boards ke official notices — Answer Key, Result, Admit Card, Corrigendum aur Exam Date ki taaza jankari ek jagah.",
    content: `<h2>Latest Official Notices</h2><ul>${collectionLinks(colls.notices || [], "/notice", 20)}</ul><p><a href="${SITE}/results">Results</a> | <a href="${SITE}/answer-key">Answer Keys</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>`,
  });

  addListing("/govt-jobs", {
    t: `Latest Govt Jobs ${YEAR_NOW} - सरकारी नौकरी | StudyGyaan`,
    d: `Sabhi Latest Government Jobs ${YEAR_NOW} ki jankari. SSC, Railway, Bank, Police, UPSC aur State PSC ki Vacancy, Syllabus aur Preparation Tips.`,
    content: `<h2>Active Bhartiyan</h2><ul>${jobLinks(30)}</ul><p><a href="${SITE}/exam-calendar">Exam Calendar</a> | <a href="${SITE}/results">Results</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/job/archive">All Govt Jobs</a></p>${archiveNav}`,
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
    content: `<h2>Latest Answer Keys</h2><ul>${updatesByCategory("answer", 25)}</ul><p><a href="${SITE}/results">Results</a> | <a href="${SITE}/admit-card">Admit Cards</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a></p>${archiveNav}`,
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
    content: `<h2>Mock Tests</h2><ul>${collectionLinks(colls.mock_tests || [], "/test", 25)}</ul><p><a href="${SITE}/free-study-material">Free Study Material</a> | <a href="${SITE}/govt-jobs">Govt Jobs</a> | <a href="${SITE}/test/archive">All Mock Tests</a></p>`,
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
