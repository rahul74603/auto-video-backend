"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  CHUNK_SIZE,
  MAX_CONTENT_CHARS,
  splitScrapeChunks,
  missingJobFields,
  mergeMissingFields,
  rankPdfCandidates,
  buildJobKeywords,
} = require("../scrape_chunks");

test("splitScrapeChunks: chhota text ek hi chunk", () => {
  assert.deepEqual(splitScrapeChunks("hello"), ["hello"]);
  assert.deepEqual(splitScrapeChunks(""), [""]);
});

test("splitScrapeChunks: 15000 ke tukde, kuch bhi cut nahi hota (ceiling tak)", () => {
  const text = "a".repeat(40000);
  const chunks = splitScrapeChunks(text);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, CHUNK_SIZE);
  assert.equal(chunks.join(""), text);
});

test("splitScrapeChunks: ceiling 60000 par rukta hai", () => {
  const chunks = splitScrapeChunks("b".repeat(200000));
  assert.equal(chunks.join("").length, MAX_CONTENT_CHARS);
});

test("missingJobFields: khaali/whitespace fields pakadta hai", () => {
  const missing = missingJobFields({ title: "X", feeGen: "", salary: "  ", vacancies: "10" });
  assert.ok(missing.includes("feeGen"));
  assert.ok(missing.includes("salary"));
  assert.ok(!missing.includes("title"));
  assert.ok(!missing.includes("vacancies"));
});

test("mergeMissingFields: sirf khaali bharta hai, bhara hua kabhi overwrite nahi", () => {
  const base = { title: "Base Title", feeGen: "", lastDate: "01-01-2027" };
  const extra = { title: "Extra Title", feeGen: "500", lastDate: "02-02-2027", salary: "₹40,000" };
  const merged = mergeMissingFields(base, extra);
  assert.equal(merged.title, "Base Title");
  assert.equal(merged.lastDate, "01-01-2027");
  assert.equal(merged.feeGen, "500");
  assert.equal(merged.salary, "₹40,000");
});

test("mergeMissingFields: isExpired base ka faisla final", () => {
  assert.equal(mergeMissingFields({ isExpired: false }, { isExpired: true }).isExpired, false);
  assert.equal(mergeMissingFields({}, { isExpired: true }).isExpired, true);
});

test("rankPdfCandidates: official PDF pehle, aggregator baad me, non-PDF bahar", () => {
  const ranked = rankPdfCandidates([
    { url: "https://www.freejobalert.com/files/notice.pdf", text: "Notification" },
    { url: "https://ssc.gov.in/api/attachment/notice.pdf", text: "Advertisement" },
    { url: "https://example.com/page.html", text: "Notification" },
    { url: "https://upsc.gov.in/sites/default/files/Advt.pdf", text: "Advt" },
  ], 2);
  assert.equal(ranked.length, 2);
  assert.ok(ranked[0].includes("ssc.gov.in"));
  assert.ok(ranked[1].includes("upsc.gov.in"));
});

test("buildJobKeywords: org + saal ke keywords, dedupe aur cap", () => {
  const { keywords, tags } = buildJobKeywords(
    { organization: "SSC", category: "ssc", lastDate: "15-01-2027", vacancies: "14582" },
    "SSC CGL Recruitment 2026"
  );
  assert.ok(keywords.includes("SSC Recruitment 2027"));
  assert.ok(keywords.includes("SSC Jobs 2027"));
  assert.ok(keywords.length <= 10);
  assert.ok(tags.includes("SSC"));
  assert.ok(tags.length <= 8);
});

test("buildJobKeywords: org khaali ho to bhi crash nahi, title-based banta hai", () => {
  const { keywords, tags } = buildJobKeywords({ category: "banking" }, "IBPS PO Recruitment");
  assert.ok(keywords.includes("IBPS PO Recruitment"));
  assert.ok(keywords.some((k) => k.startsWith("Bank Jobs")));
  assert.ok(Array.isArray(tags));
});
