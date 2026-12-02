'use strict';

/**
 * platform_packaging.js — Platform-Specific Metadata (Phase 15 & 16)
 *
 * Generates platform-specific title, description, hashtags, CTA, and link strategy.
 * SEO is relevance-first — only keywords relevant to the actual content.
 *
 * 🔄 2026-12-02 — DYNAMIC SEO (Eric ki spec): is file ke purane FIXED
 * hashtag pools (categoryTags map) aur fixed base tags ('StudyGyaan',
 * 'SarkariNaukri', 'sarkari naukri', 'govt jobs' har video me) HATA
 * diye gaye hain. Ab saara metadata seo_metadata.js se banta hai —
 * har video ke apne content (title/org/post/facts) se keywords
 * nikal kar. Koi fixed set kahin nahi bacha.
 * - generatePlatformPackage() — sync, extractive dynamic (AI nahi).
 * - generateDynamicPlatformPackage() — async, AI-first + extractive
 *   fallback + final check (seo_metadata.generateDynamicMetadata).
 * Dono ke exports/signatures pehle jese hi rakhe gaye hain.
 */

const seoMeta = require('./seo_metadata');

// Packaging ki category ('RESULT', 'ADMIT_CARD', ...) ko seo_metadata
// ke intentHint me badlo; baaki categories par title-based detection.
function intentHintForCategory(category) {
    if (category === 'RESULT') return 'RESULT';
    if (category === 'ADMIT_CARD') return 'ADMIT_CARD';
    if (category === 'ANSWER_KEY') return 'ANSWER_KEY';
    if (category === 'SYLLABUS') return 'SYLLABUS';
    return undefined;
}

function enrichContent(content, category) {
    return {
        ...(content || {}),
        category: (content && content.category) || category || '',
        intentHint: intentHintForCategory(category)
    };
}

function generatePlatformPackage(content, opportunity, opts = {}) {
    const category = opportunity?.category || detectSimpleCategory(content);
    const enriched = enrichContent(content, category);
    const kw = seoMeta.extractKeywords(enriched);
    const pkg = seoMeta.buildExtractivePackage(enriched, kw);
    pkg.seo.relevanceScore = computeRelevanceScore(pkg.seo.primaryKeyword, enriched);
    return pkg;
}

// Async dynamic package — AI (Gemini/Groq chain) pehle, fail ho to
// extractive; publish se pehle final check + repair automatic.
async function generateDynamicPlatformPackage(content, opportunity, opts = {}) {
    const category = opportunity?.category || detectSimpleCategory(content || {});
    const enriched = enrichContent(content, category);
    const pkg = await seoMeta.generateDynamicMetadata(enriched, opts);
    pkg.seo.relevanceScore = computeRelevanceScore(pkg.seo.primaryKeyword, enriched);
    return pkg;
}

function packagePart(content, category, part) {
    const enriched = enrichContent(content, category);
    const kw = seoMeta.extractKeywords(enriched);
    return seoMeta.buildExtractivePackage(enriched, kw)[part];
}

function withTitleOrg(content, topic, org) {
    return {
        ...(content || {}),
        title: topic,
        organization: org || (content && content.organization) || ''
    };
}

function generateYouTube(topic, org, category, hook, content) {
    return packagePart(withTitleOrg(content, topic, org), category, 'youtube');
}

function generateInstagram(topic, org, category, hook, content) {
    return packagePart(withTitleOrg(content, topic, org), category, 'instagram');
}

function generateFacebook(topic, org, category, hook, content) {
    return packagePart(withTitleOrg(content, topic, org), category, 'facebook');
}

function generateTelegram(topic, org, category, hook, content) {
    return packagePart(withTitleOrg(content, topic, org), category, 'telegram');
}

function generateSEO(topic, org, category, content) {
    const c = withTitleOrg(content, topic, org);
    const seo = packagePart(c, category, 'seo');
    seo.relevanceScore = computeRelevanceScore(seo.primaryKeyword, c);
    return seo;
}

// Hashtags ab content-derived hain — category sirf intent ka ishara
// hai; purana categoryTags wala fixed map hata diya gaya hai.
function generateHashtags(category, content) {
    const enriched = enrichContent(content, category);
    const kw = seoMeta.extractKeywords(enriched);
    return seoMeta.buildHashtags(kw, 'instagram');
}

// Tags bhi content-derived. Lambi qualification (paragraph) se tag
// NAHI banta — seo_metadata.shortEduLabel wahi cleanEdu niyam
// lagata hai (BSSA Head Coach incident wala suraksha jaal).
function generateRelevantTags(category, content) {
    const enriched = enrichContent(content, category);
    const kw = seoMeta.extractKeywords(enriched);
    return sanitizeYouTubeTags(seoMeta.buildTags(kw));
}

/**
 * YouTube keywords safety net (API limit: combined ~500 chars).
 * - control chars + extra whitespace strip
 * - har tag ≤ maxPerTag (word boundary pe cut)
 * - combined ≤ maxTotal, duplicates drop
 */
function sanitizeYouTubeTags(list, { maxPerTag = 60, maxTotal = 480 } = {}) {
    const out = [];
    let total = 0;
    for (const raw of Array.isArray(list) ? list : []) {
        const clean = String(raw || '')
            .replace(/[\u0000-\u001f]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!clean) continue;
        let tag = clean;
        if (tag.length > maxPerTag) {
            tag = tag.slice(0, maxPerTag).replace(/\s+\S*$/, '').trim();
        }
        if (!tag || out.includes(tag)) continue;
        if (total + tag.length > maxTotal) break;
        out.push(tag);
        total += tag.length + 1;
    }
    return out;
}

function getCurrentYear() {
    return new Date().getFullYear();
}

function detectSimpleCategory(content) {
    const title = String((content && content.title) || '').toLowerCase();
    if (/result/.test(title)) return 'RESULT';
    if (/admit card/.test(title)) return 'ADMIT_CARD';
    if (/ssc/.test(title)) return 'SSC';
    if (/railway|rrb/.test(title)) return 'RAILWAY';
    if (/bank|ibps|sbi/.test(title)) return 'BANKING';
    return 'GENERAL';
}

function computeRelevanceScore(keyword, content) {
    const title = String((content && content.title) || '').toLowerCase();
    const kw = String(keyword || '').toLowerCase();

    let score = 50;
    if (title.includes(kw)) score += 20;
    if (content && content.organization && kw.includes(content.organization.toLowerCase())) score += 15;
    if (content && content.category && kw.includes(String(content.category).toLowerCase())) score += 10;

    return Math.min(100, score);
}

function truncate(str, max) {
    if (!str || str.length <= max) return str || '';
    return str.substring(0, max - 3) + '...';
}

module.exports = {
    generatePlatformPackage,
    generateDynamicPlatformPackage,
    generateYouTube,
    generateInstagram,
    generateFacebook,
    generateTelegram,
    generateSEO,
    generateHashtags,
    generateRelevantTags,
    sanitizeYouTubeTags,
    computeRelevanceScore,
    truncate
};
