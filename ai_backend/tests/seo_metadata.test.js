'use strict';

/**
 * seo_metadata.test.js — Dynamic SEO spec (2026-12-02) ke offline tests.
 *
 * Chalane ka tareeka (koi network/API key nahi chahiye — AI stub hai):
 *   node --test tests/seo_metadata.test.js        (repo: ai_backend/tests/)
 *   node tests/seo_metadata.test.js               (seedha bhi chalega)
 *
 * Sabit karta hai:
 *  (a) AI path: keyword-first, platform-specific metadata banta hai.
 *  (b) AI fail (fallback): phir bhi item-specific, non-repeating
 *      metadata — koi fixed generic set nahi.
 *  (c) Final check: galat title (keyword-first nahi) aur unrelated
 *      hashtag pakda jata hai; repair use theek kar deta hai.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

function load(relCandidates) {
    for (const rel of relCandidates) {
        try { return require(path.join(__dirname, rel)); } catch { /* next */ }
    }
    throw new Error('module nahi mila: ' + relCandidates.join(', '));
}

const seoMeta = load(['../agents/growth/seo_metadata', '../ai_backend/agents/growth/seo_metadata']);
const packaging = load(['../agents/growth/platform_packaging', '../ai_backend/agents/growth/platform_packaging']);

const YEAR = String(new Date().getFullYear());

// ---------- Sample items: ek JOB, ek FAST_TRACK, ek MOCK_TEST ----------
const JOB = {
    type: 'JOB',
    title: 'SSC CGL 2026 Recruitment Notification',
    organization: 'Staff Selection Commission (SSC)',
    vacancies: '14582',
    lastDate: '15-01-2027',
    qualification: 'Graduate',
    slug: 'ssc-cgl-2026',
    summary: 'Staff Selection Commission ne Combined Graduate Level exam 2026 ke liye notification jari kar diya hai. Graduate ummeedwar online apply kar sakte hain.'
};

const FAST_TRACK = {
    type: 'FAST_TRACK',
    title: 'IBPS Clerk Prelims Result 2026 Declared',
    organization: 'IBPS',
    slug: 'ibps-clerk-prelims-result-2026',
    summary: 'IBPS ne Clerk prelims exam ka result ghoshit kar diya hai. Ummeedwar apna scorecard official website par check kar sakte hain.'
};

const MOCK = {
    type: 'MOCK_TEST',
    title: 'Railway RRB Special Set',
    subject: 'Railway',
    totalQuestions: 100
};

// ---------- AI stub: prompt se main keyword padh kar sahi JSON deta hai ----------
function compress(phrase) {
    return String(phrase).split(/[^A-Za-z0-9]+/).filter(Boolean)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

async function stubAiOk({ prompt }) {
    const mk = /MAIN KEYWORD: (.+)/.exec(prompt)[1].trim();
    const related = (/RELATED KEYWORDS: (.+)/.exec(prompt)[1] || '')
        .split(' | ').map(s => s.trim()).filter(Boolean);
    const tags = [mk, ...related].map(s => s.toLowerCase());
    const vac = (/"vacancies":"(\d+)"/.exec(prompt) || [])[1];
    return JSON.stringify({
        youtube: {
            title: vac ? `${mk} | ${vac} Posts — Poori Jankari` : `${mk} | Poori Jankari Aur Direct Link`,
            description: `${mk} — is video me is update ki saari jankari di gayi hai.\n\n${mk} se jude har sawaal ka jawab video me milega.`,
            tags,
            hashtags: [mk, related[0], related[1]].filter(Boolean).map(compress)
        },
        instagram: {
            caption: `${mk} — abhi check karein, poori detail video me hai.`,
            hashtags: [mk, ...related].map(compress)
        },
        facebook: {
            caption: `${mk} — saari details aur direct link yahan dekhein.`,
            hashtags: [mk, related[0]].filter(Boolean).map(compress)
        }
    });
}

async function stubAiFail() {
    throw new Error('stub: AI quota khatam (429)');
}

const quiet = { log: () => {} };

// =========================================================
test('(a) AI path: keyword-first + platform-specific metadata', async () => {
    const pkg = await seoMeta.generateDynamicMetadata(JOB, { generateText: stubAiOk, ...quiet });

    assert.equal(pkg.source, 'ai');
    assert.equal(pkg.check.ok, true, 'final check pass hona chahiye: ' + pkg.check.issues.join(' ; '));

    const kw = seoMeta.extractKeywords(JOB);
    assert.ok(pkg.youtube.title.startsWith(kw.mainKeyword), 'title main keyword se shuru');
    assert.ok(pkg.youtube.description.startsWith(kw.mainKeyword), 'YT description keyword-first');
    assert.ok(pkg.instagram.caption.startsWith(kw.mainKeyword), 'IG caption keyword-first');
    assert.ok(pkg.facebook.caption.startsWith(kw.mainKeyword), 'FB caption keyword-first');

    // Platform variants alag hain — copy-paste nahi
    assert.notEqual(pkg.youtube.description, pkg.instagram.caption);
    assert.notEqual(pkg.youtube.description, pkg.facebook.caption);
    assert.notEqual(pkg.instagram.caption, pkg.facebook.caption);
    const ytSet = [...pkg.youtube.hashtags].sort().join('|');
    const igSet = [...pkg.instagram.hashtags].sort().join('|');
    const fbSet = [...pkg.facebook.hashtags].sort().join('|');
    assert.notEqual(ytSet, igSet, 'YT/IG hashtag set alag');
    assert.notEqual(ytSet, fbSet, 'YT/FB hashtag set alag');

    console.log('   AI title:', pkg.youtube.title);
    console.log('   AI main keyword:', kw.mainKeyword);
});

// =========================================================
test('(b) AI fail -> fallback bhi item-specific, non-repeating, no fixed set', async () => {
    const jobPkg = await seoMeta.generateDynamicMetadata(JOB, { generateText: stubAiFail, ...quiet });
    const ftPkg = await seoMeta.generateDynamicMetadata(FAST_TRACK, { generateText: stubAiFail, ...quiet });
    const mockPkg = await seoMeta.generateDynamicMetadata(MOCK, { generateText: stubAiFail, ...quiet });

    for (const [name, pkg] of [['JOB', jobPkg], ['FAST_TRACK', ftPkg], ['MOCK', mockPkg]]) {
        assert.equal(pkg.source.startsWith('extractive'), true, `${name}: source extractive (${pkg.source})`);
        assert.equal(pkg.check.ok, true, `${name}: final check pass: ` + pkg.check.issues.join(' ; '));
    }

    // Har item ka main keyword + title alag
    assert.notEqual(jobPkg.keywords.mainKeyword, ftPkg.keywords.mainKeyword);
    assert.notEqual(jobPkg.keywords.mainKeyword, mockPkg.keywords.mainKeyword);
    assert.notEqual(jobPkg.youtube.title, ftPkg.youtube.title);
    assert.notEqual(jobPkg.youtube.title, mockPkg.youtube.title);
    assert.ok(jobPkg.youtube.title.includes('SSC'), 'job title me SSC');
    assert.ok(ftPkg.youtube.title.includes('IBPS'), 'ft title me IBPS');
    assert.ok(mockPkg.youtube.title.includes('Railway'), 'mock title me Railway');
    assert.ok(mockPkg.keywords.mainKeyword.includes('Mock Test'), 'mock main keyword me Mock Test');
    assert.ok(ftPkg.keywords.mainKeyword.includes('Result'), 'ft main keyword me Result');

    // Hashtag sets teeno items ke alag — koi repeat set nahi
    const s1 = [...jobPkg.youtube.hashtags].sort().join('|');
    const s2 = [...ftPkg.youtube.hashtags].sort().join('|');
    const s3 = [...mockPkg.youtube.hashtags].sort().join('|');
    assert.notEqual(s1, s2);
    assert.notEqual(s1, s3);
    assert.notEqual(s2, s3);

    // Fixed generic metadata bilkul nahi (purane pools ke nishan)
    const BANNED_TAGS = ['sarkari naukri', 'govt jobs', 'studygyaan', 'sarkari job', 'government job'];
    const BANNED_HASHTAGS = ['SarkariNaukri', 'GovtJobs', 'StudyGyaan', 'JobAlert', 'SarkariJob'];
    for (const pkg of [jobPkg, ftPkg, mockPkg]) {
        for (const t of pkg.youtube.tags) {
            assert.equal(BANNED_TAGS.includes(t), false, `fixed tag mila: ${t}`);
        }
        for (const h of [...pkg.youtube.hashtags, ...pkg.instagram.hashtags, ...pkg.facebook.hashtags]) {
            assert.equal(BANNED_HASHTAGS.includes(h), false, `fixed hashtag mila: #${h}`);
        }
    }

    // Cross-video repeat check: pichhle set ke saath takkar pakda jata hai
    const kwJob = seoMeta.extractKeywords(JOB);
    const repeatCheck = seoMeta.verifyMetadata(jobPkg, kwJob, { previousHashtagSets: [jobPkg.youtube.hashtags] });
    assert.equal(repeatCheck.ok, false, 'repeat set par check fail hona chahiye');
    assert.ok(repeatCheck.issues.some(i => /repeat/.test(i)), 'repeat wala issue aana chahiye');

    console.log('   JOB  title:', jobPkg.youtube.title);
    console.log('   FT   title:', ftPkg.youtube.title);
    console.log('   MOCK title:', mockPkg.youtube.title);
    console.log('   JOB  hashtags:', jobPkg.youtube.hashtags.join(' '));
    console.log('   FT   hashtags:', ftPkg.youtube.hashtags.join(' '));
    console.log('   MOCK hashtags:', mockPkg.youtube.hashtags.join(' '));
});

// =========================================================
test('(c) Final check: bad title + unrelated hashtag pakda jata hai, repair theek karta hai', async () => {
    const kw = seoMeta.extractKeywords(JOB);
    const good = seoMeta.buildExtractivePackage(JOB, kw);

    const bad = JSON.parse(JSON.stringify(good));
    bad.youtube.title = '😱 Bumper Bharti! Ye Video Miss Mat Karna | StudyGyaan #Shorts';
    bad.youtube.hashtags = [...bad.youtube.hashtags, 'CryptoTrading'];
    bad.youtube.tags = [...bad.youtube.tags, 'bitcoin price today'];
    bad.facebook.caption = 'Doston, ek nayi bharti aayi hai — details video me!';

    const check = seoMeta.verifyMetadata(bad, kw);
    assert.equal(check.ok, false, 'bad package par check fail hona chahiye');
    assert.ok(check.issues.some(i => /title/.test(i)), 'title wala issue: ' + check.issues.join(' ; '));
    assert.ok(check.issues.some(i => /CryptoTrading/.test(i)), 'unrelated hashtag pakda jaye');
    assert.ok(check.issues.some(i => /bitcoin/.test(i)), 'unrelated tag pakda jaye');
    assert.ok(check.issues.some(i => /facebook caption/.test(i)), 'FB caption keyword-first issue');

    const repaired = seoMeta.repairPackage(bad, JOB, kw);
    const recheck = seoMeta.verifyMetadata(repaired, kw);
    assert.equal(recheck.ok, true, 'repair ke baad check pass: ' + recheck.issues.join(' ; '));
    assert.ok(repaired.youtube.title.startsWith(kw.mainKeyword), 'repaired title keyword-first');
    assert.equal(repaired.youtube.hashtags.includes('CryptoTrading'), false, 'unrelated hashtag hata');
    assert.equal(repaired.youtube.tags.includes('bitcoin price today'), false, 'unrelated tag hata');

    console.log('   pakde gaye issues:', check.issues.join(' ; '));
    console.log('   repaired title:', repaired.youtube.title);
});

// =========================================================
test('(e) Concrete figure: figure-less title pakda jata hai, repair figure jodta hai', async () => {
    const kw = seoMeta.extractKeywords(JOB);
    const good = seoMeta.buildExtractivePackage(JOB, kw);
    assert.ok(/\d/.test(good.youtube.title.split(String(kw.year)).join(' ')), 'extractive title me figure hai');

    // AI-style title: keyword-first hai, saal bhi hai, lekin koi figure nahi
    const noFig = JSON.parse(JSON.stringify(good));
    noFig.youtube.title = `${kw.mainKeyword} | Poori Jankari Aur Direct Link`;
    const check = seoMeta.verifyMetadata(noFig, kw);
    assert.equal(check.ok, false, 'figure-less title par check fail hona chahiye');
    assert.ok(check.issues.some(i => /concrete figure/.test(i)), 'figure wala issue: ' + check.issues.join(' ; '));

    const repaired = seoMeta.repairPackage(noFig, JOB, kw);
    const recheck = seoMeta.verifyMetadata(repaired, kw);
    assert.equal(recheck.ok, true, 'repair ke baad check pass: ' + recheck.issues.join(' ; '));
    assert.ok(repaired.youtube.title.startsWith(kw.mainKeyword), 'repaired title keyword-first');
    assert.ok(repaired.youtube.title.includes('14582'), 'repaired title me vacancy figure');

    // Jahan content me hi figure nahi (FAST_TRACK), wahan flag nahi lagna chahiye
    const kwFt = seoMeta.extractKeywords(FAST_TRACK);
    const ftPkg = seoMeta.buildExtractivePackage(FAST_TRACK, kwFt);
    ftPkg.youtube.title = `${kwFt.mainKeyword} | Poori Jankari`;
    const ftCheck = seoMeta.verifyMetadata(ftPkg, kwFt);
    assert.equal(ftCheck.issues.some(i => /concrete figure/.test(i)), false, 'bina-fact wale item par figure flag nahi');

    console.log('   repaired title (figure ke saath):', repaired.youtube.title);
});

// =========================================================
test('(d) platform_packaging sync path bhi dynamic hai (fixed pools nahi)', () => {
    const pkg = packaging.generatePlatformPackage(JOB, { category: 'SSC' }, {});
    assert.ok(pkg.youtube.title.startsWith(pkg.seo.primaryKeyword), 'packaging title keyword-first');
    const tags = packaging.generateHashtags('SSC', JOB);
    assert.equal(tags.includes('SarkariNaukri'), false, 'fixed hashtag SarkariNaukri nahi');
    assert.equal(tags.includes('StudyGyaan'), false, 'fixed hashtag StudyGyaan nahi');
    const relTags = packaging.generateRelevantTags('SSC', JOB);
    assert.equal(relTags.includes('sarkari naukri'), false, 'fixed tag nahi');
    assert.equal(relTags.includes('govt jobs'), false, 'fixed tag nahi');
    assert.ok(relTags.some(t => t.includes('ssc')), 'content-derived tag hai');
    console.log('   packaging title:', pkg.youtube.title);
});

// =========================================================
test('(e) generateVideoSeo adapter: FB/IG ko apne captions milte hain', async () => {
    const { title, seoData } = await seoMeta.generateVideoSeo(FAST_TRACK, {
        jobCat: 'Result', generateText: stubAiFail, ...quiet
    });
    assert.ok(title.startsWith(seoData.keywords.mainKeyword), 'adapter title keyword-first');
    assert.ok(seoData.fbCaption && seoData.igCaption, 'platform captions maujud');
    assert.notEqual(seoData.fbCaption, seoData.description, 'FB caption YT description se alag');
    assert.notEqual(seoData.igCaption, seoData.description, 'IG caption YT description se alag');
    assert.equal(seoData.postLink, 'https://studygyaan.in/update/ibps-clerk-prelims-result-2026');
    assert.equal(seoData.seoCheck.ok, true, 'adapter check pass');
    console.log('   adapter title:', title);
    console.log('   adapter source:', seoData.seoSource, '| year:', YEAR);
});
