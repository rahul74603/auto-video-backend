"use strict";

/**
 * scrape_chunks.js — bade page/PDF text ke liye CHUNKED extraction helpers.
 * ======================================================================
 * Eric ka niyam (2026-12-04): purana scraper page ko 15,000 characters par
 * KAAT deta tha — fee/dates wale table aksar uske baad aate the, isliye
 * form ke box khaali reh jate the. Ab cut nahi hoga: text 15,000-15,000 ke
 * tukdo (chunks) me process hoga — pehle chunk se jo field khaali raha,
 * woh agle chunk se bharega, jab tak saare fields na bhar jayein ya text
 * khatam na ho jaye.
 *
 * Saare functions PURE hain (koi network/DB/AI nahi) — isliye inke unit
 * tests bina Firebase ke chalte hain aur govt_jobs.js ka bhaari module
 * test me load nahi karna padta.
 */

const CHUNK_SIZE = 15000;
const MAX_CHUNKS = 4; // 4 × 15000 = 60,000 chars per job — AI cost/time ki seema
const MAX_CONTENT_CHARS = CHUNK_SIZE * MAX_CHUNKS;

// govt_jobs.js ke AI-extraction JSON schema ke saare fields (sync rakho).
const JOB_FIELDS = Object.freeze([
  "title", "slug", "metaDescription", "category", "organization", "advtNo",
  "startDate", "lastDate", "vacancies", "salary", "qualification", "minAge",
  "ageLimit", "location", "selectionProcess", "eligibility", "feeGen",
  "feeSCST", "feeFemale", "feeOBC", "applicationFee", "notificationLink",
  "applyLink", "officialSiteLink", "description",
]);

function splitScrapeChunks(content, size = CHUNK_SIZE, maxChunks = MAX_CHUNKS) {
  const text = String(content || "");
  if (!text) return [""];
  const chunks = [];
  for (let i = 0; i < text.length && chunks.length < maxChunks; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

function isEmptyField(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return !value.trim();
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function missingJobFields(data, fields = JOB_FIELDS) {
  const d = data || {};
  return fields.filter((f) => isEmptyField(d[f]));
}

/**
 * Agle chunk ka data SIRF khaali fields me bharta hai — pehle chunk ka
 * bhara hua field KABHI overwrite nahi hota (pehla source sabse pehle
 * padha gaya hota hai). isExpired: base (pehle chunk) ka boolean faisla
 * final; base me na ho tabhi extra ka liya jata hai.
 */
function mergeMissingFields(base, extra) {
  const out = { ...(base || {}) };
  const src = extra || {};
  for (const f of JOB_FIELDS) {
    if (isEmptyField(out[f]) && !isEmptyField(src[f])) out[f] = src[f];
  }
  if (typeof (base || {}).isExpired === "boolean") out.isExpired = base.isExpired;
  else if (typeof src.isExpired === "boolean") out.isExpired = src.isExpired;
  return out;
}

// =========================================================
// 📄 PDF candidate scoring — Python sidecar (job_extractor/extract.py)
// ke niyam ka JS roop: official host pehle, notification-hint wala link
// pehle, aggregator host sabse peeche.
// =========================================================
const AGGREGATOR_HOSTS = Object.freeze([
  "freejobalert.com", "sarkariexam.com", "indgovtjobs.in",
  "sarkarijobfind.com", "rojgarresult.com", "govtjobsblog.in",
  "sarkarinaukridaily.in", "recruitmentresult.com", "govtexamupdate.com",
  "sarkariresult.com",
]);
const PDF_HINTS = Object.freeze([
  "notification", "advertisement", "advt", "notice", "vigyapan", "bharti",
]);

function scorePdfCandidate(url, anchorText = "") {
  let u;
  try {
    u = new URL(url);
  } catch {
    return -Infinity;
  }
  if (!/\.pdf($|[?#])/i.test(u.pathname + u.search)) return -Infinity;
  const host = u.hostname.toLowerCase();
  const text = `${url} ${anchorText}`.toLowerCase();
  let score = 0;
  if (/\.(gov\.in|nic\.in|ac\.in|res\.in)$/.test(host)) score += 5;
  if (PDF_HINTS.some((h) => text.includes(h))) score += 3;
  if (AGGREGATOR_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) score -= 5;
  return score;
}

/** links: [{url, text}] → sabse achhe `limit` PDF urls (score ke kram me). */
function rankPdfCandidates(links, limit = 2) {
  return (links || [])
    .map((l) => ({ url: l && l.url, score: scorePdfCandidate(l && l.url, (l && l.text) || "") }))
    .filter((c) => c.url && Number.isFinite(c.score))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((c) => c.url);
}

// =========================================================
// 🏷️ Keywords/Tags — bina AI ke, sirf verified facts se bante hain
// (koi naya failure mode nahi, koi extra API call nahi).
// =========================================================
const CATEGORY_LABELS = Object.freeze({
  ssc: "SSC Jobs",
  banking: "Bank Jobs",
  railway: "Railway Jobs",
  upsc: "UPSC Jobs",
  defense: "Defence Jobs",
  teaching: "Teaching Jobs",
  state: "State Govt Jobs",
  engineering: "Engineering Jobs",
  other: "Govt Jobs",
});

function pickYear(jobData) {
  const text = [jobData && jobData.lastDate, jobData && jobData.startDate]
    .filter(Boolean)
    .join(" ");
  const m = text.match(/\b(20\d{2})\b/);
  if (m) return m[1];
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
  }).format(new Date());
}

function dedupeCap(list, cap) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const v = String(item || "").trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= cap) break;
  }
  return out;
}

function buildJobKeywords(jobData, title) {
  const d = jobData || {};
  const org = String(d.organization || "").trim();
  const year = pickYear(d);
  const catLabel = CATEGORY_LABELS[String(d.category || "other").toLowerCase()] || "Govt Jobs";

  const keywords = dedupeCap([
    title,
    org && `${org} Recruitment ${year}`,
    org && `${org} Vacancy ${year}`,
    org && `${org} Bharti ${year}`,
    org && `${org} Online Form ${year}`,
    `${catLabel} ${year}`,
    `Sarkari Naukri ${year}`,
    "Latest Govt Jobs",
    org && `${org} Notification ${year}`,
    d.vacancies ? `${org || title} ${d.vacancies} Posts` : "",
  ], 10);

  const tags = dedupeCap([
    org,
    catLabel,
    "Sarkari Naukri",
    `Govt Jobs ${year}`,
    "Latest Jobs",
    org && `${org} Recruitment`,
  ], 8);

  return { keywords, tags };
}

module.exports = {
  CHUNK_SIZE,
  MAX_CHUNKS,
  MAX_CONTENT_CHARS,
  JOB_FIELDS,
  splitScrapeChunks,
  isEmptyField,
  missingJobFields,
  mergeMissingFields,
  scorePdfCandidate,
  rankPdfCandidates,
  buildJobKeywords,
};
