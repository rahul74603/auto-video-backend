'use strict';

/**
 * seo_metadata.js — Dynamic SEO Metadata Engine (2026-12-02)
 *
 * Eric ki pakki spec (2 Dec 2026): har video ka metadata usi video ke
 * ASLI content se bane — koi fixed title template, fixed hashtag set,
 * fixed tag pool NAHI chalega.
 *
 *  1. Title hamesha MAIN KEYWORD se shuru hota hai.
 *  2. Har video ke main keyword + related keywords + audience search
 *     terms alag se nikale jate hain (extractKeywords).
 *  3. Hashtags sirf usi video ke keywords/facts se bante hain — ek hi
 *     set har video me repeat nahi hota (content alag = set alag).
 *  4. Tags har video ke liye unique, topic + search intent se.
 *  5. Description/caption ki pehli line main keyword se shuru hoti hai.
 *  6. YouTube / Instagram / Facebook — teeno ke alag variants bante
 *     hain; ek hi text copy-paste nahi hota.
 *  7. Koi fixed metadata primary path par nahi hai.
 *  8. AI fail ho jaye to fallback bhi EXTRACTIVE hai — item ke apne
 *     title/org/post/facts se keywords nikal kar metadata banta hai.
 *     Fixed generic pool fallback me bhi kahin nahi hai.
 *  9. Process poori automatic hai — generateDynamicMetadata() ek call.
 * 10. Publish se pehle FINAL CHECK (verifyMetadata): title keyword se
 *     shuru hai? hashtags/tags relevant hain? unrelated kuch nahi?
 *     Fail ho to repairPackage() use theek karke dobara check karta hai.
 *
 * AI path repo ke maujooda ai_provider chain (Gemini/Groq baari-baari)
 * ko reuse karta hai — koi naya provider nahi.
 */

// =========================================================
// 🔤 Text helpers
// =========================================================

const STOPWORDS = new Set([
    'and', 'the', 'for', 'with', 'from', 'this', 'that', 'are', 'was', 'were',
    'has', 'have', 'will', 'can', 'all', 'any', 'per', 'out', 'now', 'new',
    'ka', 'ki', 'ke', 'me', 'mein', 'hai', 'hain', 'aur', 'par', 'se', 'ko',
    'ne', 'bhi', 'hi', 'ek', 'ye', 'is', 'in', 'on', 'of', 'to', 'a', 'an'
]);

function currentYear() {
    return new Date().getFullYear();
}

// Emojis/symbols hatao, Devanagari + Latin + digits rakho, spaces saaf.
function normText(s) {
    return String(s || '')
        .replace(/[^\p{L}\p{N}\s\-&.]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function wordTokens(text) {
    return normText(text)
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(w => w.length >= 2 && !STOPWORDS.has(w));
}

function truncate(str, max) {
    if (!str || str.length <= max) return str || '';
    return str.substring(0, max - 3) + '...';
}

// Title ke liye surakshit katai: date (DD/MM/YYYY) kabhi beech me nahi kategi,
// katai hamesha word boundary par hogi aur '...' nahi lagega.
function truncateTitleSafe(str, max) {
    if (!str || str.length <= max) return str || '';
    let t = str.slice(0, max);
    const fullDateEnd = /\d{1,2}\/\d{1,2}\/\d{4}$/.test(t);
    const partialDate = t.match(/\d{1,2}\/\d{1,2}(\/\d{0,4})?$|\d{1,2}\/\d{0,2}$/);
    if (!fullDateEnd && partialDate) {
        t = t.slice(0, t.length - partialDate[0].length).replace(/[\s—\-|]+$/, '');
    } else {
        const ls = t.lastIndexOf(' ');
        if (ls > 0) t = t.slice(0, ls);
    }
    return t.trim();
}

// YouTube title builder: mainKeyword + hook, 100-char cap ke andar.
// Hook ka "Last Date ..." hissa sabse zaroori hai — pehle baaki segments
// girenge, phir keyword word-boundary par chhota hoga; date kabhi nahi kategi.
function smartTitle(mainKeyword, hookLine, max) {
    max = max || 100;
    const kw = String(mainKeyword || '').trim();
    const hook = String(hookLine || '').trim();
    const full = hook ? `${kw} | ${hook}` : kw;
    if (full.length <= max) return full;
    const segs = hook.split(' — ').map(s => s.trim()).filter(Boolean);
    const dateSeg = segs.find(s => /last date/i.test(s));
    if (dateSeg && segs.length > 1) {
        const t = `${kw} | ${dateSeg}`;
        if (t.length <= max) return t;
        const tail = ` | ${dateSeg}`;
        const room = max - tail.length;
        if (room >= 30) {
            let k = kw;
            while (k.length > room && k.includes(' ')) k = k.slice(0, k.lastIndexOf(' '));
            if (k.length <= room && k.length >= 30) return k + tail;
        }
    }
    return truncateTitleSafe(full, max);
}

function capitalizeWords(s) {
    return String(s || '').replace(/(^|\s)(\S)/g, (m, p, c) => p + c.toUpperCase());
}

// "SSC CGL Result 2026" -> "SSCCGLResult2026" (hashtag roop)
function compressHashtag(phrase) {
    return String(phrase || '')
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join('')
        .replace(/[^\p{L}\p{N}]/gu, '');
}

// CamelCase hashtag ko shabdon me todo: "SSCCGLResult2026" -> ["ssc","cgl","result","2026"]
function hashtagWords(tag) {
    const t = String(tag || '').replace(/^#/, '');
    const spaced = t
        .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
        .replace(/(\p{L})(\p{N})/gu, '$1 $2')
        .replace(/(\p{N})(\p{L})/gu, '$1 $2');
    return spaced.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Qualification aksar pura paragraph hota hai — metadata me sirf
// chhota edu label (hook_engine.cleanEdu wala hi niyam).
function shortEduLabel(raw) {
    const t = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!t) return '';
    if (t.length > 32) return '';
    if (/[.!?;:]/.test(t)) return '';
    if (t.split(' ').length > 4) return '';
    return t;
}

// Org ka chhota naam: "(SSC)" jaisa acronym, warna pehle 2 shabd.
function orgShortName(org) {
    const o = String(org || '').trim();
    if (!o) return '';
    const acro = (o.match(/\(([A-Za-z]{2,10})\)/) || [])[1];
    if (acro) return acro.toUpperCase();
    const clean = normText(o);
    if (clean.length <= 22) return clean;
    return clean.split(' ').slice(0, 2).join(' ');
}

// =========================================================
// 🎯 Intent — item ke apne title/type se (koi bahari pool nahi)
// =========================================================

const INTENT_WORD = {
    RESULT: 'Result',
    ADMIT_CARD: 'Admit Card',
    ANSWER_KEY: 'Answer Key',
    SYLLABUS: 'Syllabus',
    MOCK_TEST: 'Mock Test',
    JOB: 'Recruitment'
};

function detectIntent(content) {
    if (content && content.intentHint && INTENT_WORD[content.intentHint]) return content.intentHint;
    const type = String(content.type || '').toUpperCase();
    if (type === 'MOCK_TEST') return 'MOCK_TEST';
    const title = String(content.title || content.topic || '').toLowerCase();
    if (/answer\s*key/.test(title)) return 'ANSWER_KEY';
    if (/admit\s*card|hall\s*ticket|call\s*letter/.test(title)) return 'ADMIT_CARD';
    if (/syllabus|exam\s*pattern/.test(title)) return 'SYLLABUS';
    if (/result|merit|cutoff|scorecard|selection\s*list/.test(title)) return 'RESULT';
    return 'JOB';
}

// =========================================================
// 🔑 Spec 2 — Keyword extraction (main + related + search terms)
// Sab kuch item ke apne fields se: title, org, post, description,
// script/summary, vacancies, dates, qualification, state, subject.
// =========================================================

function extractKeywords(content) {
    content = content || {};
    const year = String(currentYear());
    const intent = detectIntent(content);
    const intentWord = INTENT_WORD[intent];

    const org = String(content.organization || content.org || '').trim();
    const orgShort = orgShortName(org);
    const rawTitle = String(content.title || content.topic || '').trim();
    const titleClean = normText(rawTitle);

    const facts = {
        vacancies: String(content.vacancies || content.totalVacancies || '').trim(),
        lastDate: String(content.lastDate || '').trim(),
        startDate: String(content.startDate || '').trim(),
        qualification: shortEduLabel(content.qualification || content.edu || ''),
        state: String(content.state || content.location || '').trim(),
        subject: String(content.subject || '').trim(),
        totalQuestions: content.totalQuestions || content.questionsCount || ''
    };

    // Qualification paragraph ho (label khaali) to degree token nikalo
    let qualToken = '';
    const rawQual = String(content.qualification || content.edu || '');
    if (!facts.qualification && rawQual) {
        const m = rawQual.match(/\b(diploma|degree|bachelors?|masters?|ph\.?d|graduate|graduation|10th|12th|iti|b\.ed|m\.ed|b\.tech|m\.tech|b\.sc|m\.sc|mba|b\.com|llb)\b/i);
        if (m) qualToken = m[0].toLowerCase().replace(/[^a-z0-9.]/g, '');
    }

    // ---- Main keyword (spec 1: title isi se shuru hoga) ----
    let mainKeyword;
    if (intent === 'MOCK_TEST') {
        // Topic title zyada specific ho to wahi core hai, warna subject
        const topicCore = titleClean.split(' ').slice(0, 4).join(' ');
        const base = (titleClean.length >= 8 ? topicCore : '') || facts.subject || titleClean;
        const core = normText(base).split(' ').slice(0, 4).join(' ');
        mainKeyword = core;
        if (!/mock\s*test/i.test(mainKeyword)) mainKeyword += ' Mock Test';
        if (!mainKeyword.includes(year)) mainKeyword += ' ' + year;
    } else {
        let core = titleClean;
        // Org naam title me pehle se ho to dobara nahi jodenge
        const titleStartsWithOrg = orgShort &&
            core.toLowerCase().startsWith(orgShort.toLowerCase());
        let words = core.split(' ').filter(Boolean);
        if (words.length > 5) words = words.slice(0, 5);
        core = words.join(' ');
        const parts = [];
        if (orgShort && !titleStartsWithOrg && !core.toLowerCase().includes(orgShort.toLowerCase())) {
            parts.push(orgShort);
        }
        if (core) parts.push(core);
        const joined = parts.join(' ');
        const hasIntent = intentWord && joined.toLowerCase().includes(intentWord.toLowerCase());
        let mk = joined;
        if (intent !== 'JOB' && intentWord && !hasIntent) mk += ' ' + intentWord;
        if (intent === 'JOB' && !/recruit|vacancy|bharti|naukri|jobs?\b/i.test(mk)) mk += ' Recruitment';
        if (!mk.includes(year)) mk += ' ' + year;
        mainKeyword = mk.replace(/\s+/g, ' ').trim();
    }
    if (mainKeyword.length > 72) mainKeyword = mainKeyword.split(' ').slice(0, 8).join(' ');

    // Post ka core hissa (org aur saal hata kar) — related ke liye
    let postCore = titleClean;
    if (orgShort) postCore = postCore.replace(new RegExp(orgShort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ');
    postCore = postCore.replace(new RegExp(`\\b${year}\\b`, 'g'), ' ')
        .replace(/\s+/g, ' ').trim()
        .split(' ').slice(0, 4).join(' ');

    // ---- Related keywords (spec 2) — sirf maujood facts se ----
    const related = [];
    const pushRel = (s) => {
        s = String(s || '').replace(/\s+/g, ' ').trim();
        if (s && s.toLowerCase() !== mainKeyword.toLowerCase() && !related.includes(s)) related.push(s);
    };
    if (orgShort && postCore) pushRel(`${orgShort} ${postCore}`);
    if (orgShort) pushRel(`${orgShort} ${intentWord} ${year}`);
    if (postCore && intent !== 'MOCK_TEST' && !postCore.toLowerCase().includes(intentWord.toLowerCase())) {
        pushRel(`${postCore} ${intentWord} ${year}`);
    }
    if (facts.vacancies) pushRel(`${postCore || orgShort} ${facts.vacancies} Posts Vacancy`);
    if (facts.lastDate) pushRel(`${mainKeyword} Last Date`);
    if (facts.qualification) {
        pushRel(`${facts.qualification} Pass Jobs`);
        pushRel(`${facts.qualification} Pass Jobs ${year}`);
    } else if (qualToken) {
        // Lamba qualification paragraph: sirf degree token nikalo
        // (purana BSSA suraksha niyam) — paragraph kabhi tag nahi banta
        pushRel(`${qualToken} Pass Jobs`);
        pushRel('Eligibility Criteria');
    }
    if (facts.state) pushRel(`${facts.state} ${intentWord} ${year}`);
    if (intent === 'MOCK_TEST') {
        if (facts.totalQuestions) pushRel(`${facts.subject || postCore} Top ${facts.totalQuestions} Questions`);
        if (facts.subject) pushRel(`${facts.subject} Practice Set ${year}`);
        if (facts.subject) pushRel(`${facts.subject} Quiz ${year}`);
    }
    if (intent === 'RESULT') pushRel(`${postCore || orgShort} Merit List Cutoff ${year}`);
    if (intent === 'ADMIT_CARD') pushRel(`${postCore || orgShort} Hall Ticket Download ${year}`);
    if (intent === 'ANSWER_KEY') pushRel(`${postCore || orgShort} Answer Key PDF ${year}`);
    if (intent === 'SYLLABUS') pushRel(`${postCore || orgShort} Exam Pattern ${year}`);
    if (intent === 'JOB') pushRel(`${postCore || orgShort} Apply Online ${year}`);
    if (intent === 'JOB' && facts.startDate) pushRel(`${mainKeyword} Form Date`);

    // ---- Audience search terms (spec 2) — sawal wale roop ----
    const searchTerms = [];
    const pushSearch = (s) => {
        s = String(s || '').replace(/\s+/g, ' ').trim();
        if (s && !searchTerms.includes(s)) searchTerms.push(s);
    };
    if (intent === 'RESULT') {
        pushSearch(`${mainKeyword} Kaise Check Kare`);
        pushSearch(`${mainKeyword} Direct Link`);
    } else if (intent === 'ADMIT_CARD') {
        pushSearch(`${mainKeyword} Download Kaise Kare`);
        pushSearch(`${mainKeyword} Direct Link`);
    } else if (intent === 'ANSWER_KEY') {
        pushSearch(`${mainKeyword} PDF Download`);
        pushSearch(`${postCore || orgShort} Expected Cutoff ${year}`);
    } else if (intent === 'SYLLABUS') {
        pushSearch(`${mainKeyword} PDF Download Hindi`);
        pushSearch(`${postCore || orgShort} Exam Pattern ${year}`);
    } else if (intent === 'MOCK_TEST') {
        pushSearch(`${facts.subject || postCore} Mock Test Free Online`);
        pushSearch(`${facts.subject || postCore} Important Questions ${year}`);
    } else {
        pushSearch(`${mainKeyword} Form Kaise Bhare`);
        pushSearch(`${mainKeyword} Notification PDF`);
    }
    pushSearch(`${mainKeyword} Hindi Me Jankari`);

    // ---- Relevance token set (final check isi se hota hai) ----
    const tokens = new Set();
    const feed = (txt) => wordTokens(txt).forEach(t => tokens.add(t));
    feed(rawTitle); feed(org); feed(orgShort); feed(mainKeyword);
    related.forEach(feed); searchTerms.forEach(feed);
    feed(facts.state); feed(facts.qualification); feed(facts.subject);
    feed(content.category || '');
    tokens.add(year);
    const vacDigits = String(facts.vacancies).replace(/[^\d]/g, '');
    if (vacDigits) tokens.add(vacDigits);
    if (facts.totalQuestions) tokens.add(String(facts.totalQuestions));

    // Loose set: item ke apne phrases ke SAARAY shabd (stopwords samet) —
    // hashtag relevance ke liye, kyunki "Hindi Me Jankari" jese search
    // term ka "me" bhi isi video ka hissa hai, unrelated nahi.
    const allTokens = new Set(tokens);
    const feedLoose = (txt) => String(txt || '').toLowerCase()
        .split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2).forEach(w => allTokens.add(w));
    feedLoose(rawTitle); feedLoose(mainKeyword);
    related.forEach(feedLoose); searchTerms.forEach(feedLoose);

    return {
        mainKeyword,
        relatedKeywords: related.slice(0, 8),
        searchTerms: searchTerms.slice(0, 4),
        tokens,
        allTokens,
        org, orgShort, intent, intentWord, year,
        titleClean, postCore, facts
    };
}

// =========================================================
// #️⃣ Hashtags + 🏷️ Tags — sirf is video ke keywords se (spec 3, 4)
// =========================================================

function hashtagCandidates(kw) {
    const list = [kw.mainKeyword, ...kw.relatedKeywords, ...kw.searchTerms];
    if (kw.facts.vacancies) list.push(`${kw.orgShort || kw.postCore} ${kw.facts.vacancies} Posts`);
    if (kw.facts.state) list.push(`${kw.facts.state} Govt Jobs ${kw.year}`);
    const out = [];
    for (const phrase of list) {
        const tag = compressHashtag(phrase);
        if (tag.length >= 3 && !out.includes(tag)) out.push(tag);
    }
    return out;
}

// Platform ke hisaab se alag subset — teeno platforms ka set ek jaisa
// nahi hota: YouTube = main+related, Instagram = sab (search terms
// samet, zyada reach), Facebook = sirf top wale (kam, saaf).
function buildHashtags(kw, platform) {
    const core = [];
    for (const phrase of [kw.mainKeyword, ...kw.relatedKeywords]) {
        const tag = compressHashtag(phrase);
        if (tag.length >= 3 && !core.includes(tag)) core.push(tag);
    }
    const extra = [];
    for (const phrase of [...kw.searchTerms,
        kw.facts.vacancies ? `${kw.orgShort || kw.postCore} ${kw.facts.vacancies} Posts` : '',
        kw.facts.state ? `${kw.facts.state} Govt Jobs ${kw.year}` : '']) {
        const tag = compressHashtag(phrase);
        if (tag.length >= 3 && !core.includes(tag) && !extra.includes(tag)) extra.push(tag);
    }
    if (platform === 'facebook') {
        // Core kam ho tab bhi FB set YT se chhota rakho (spec 6: sets alag)
        return core.slice(0, core.length > 3 ? Math.min(5, core.length - 1) : core.length);
    }
    if (platform === 'instagram') return [...core, ...extra].slice(0, 18);
    return core.slice(0, 12); // youtube
}

function sanitizeTags(list, { maxPerTag = 60, maxTotal = 480 } = {}) {
    const out = [];
    let total = 0;
    for (const raw of Array.isArray(list) ? list : []) {
        const clean = String(raw || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        if (!clean) continue;
        let tag = clean;
        if (tag.length > maxPerTag) tag = tag.slice(0, maxPerTag).replace(/\s+\S*$/, '').trim();
        if (!tag || out.includes(tag)) continue;
        if (total + tag.length > maxTotal) break;
        out.push(tag);
        total += tag.length + 1;
    }
    return out;
}

function buildTags(kw) {
    return sanitizeTags([kw.mainKeyword, ...kw.relatedKeywords, ...kw.searchTerms]);
}

// =========================================================
// 🧱 Extractive package — AI fail ho to bhi yahi sach (spec 8)
// Har platform ka apna variant (spec 6), pehli line main
// keyword se (spec 5), title main keyword se (spec 1).
// =========================================================

function postLinkFor(content) {
    const identifier = content.slug || content.id;
    if (!identifier) return 'https://studygyaan.in';
    if (content.type === 'JOB') return `https://studygyaan.in/job/${identifier}`;
    if (String(content.type || '').toUpperCase() === 'MOCK_TEST') return 'https://studygyaan.in';
    return `https://studygyaan.in/update/${identifier}`;
}

function summaryLine(content, kw) {
    const raw = String(content.summary || content.description || content.desc || '');
    const first = normText(raw).split(/(?<=[.!?])\s+/)[0] || '';
    if (first.length >= 25 && first.length <= 180) return first;
    const f = kw.facts;
    const bits = [];
    if (f.vacancies) bits.push(`${f.vacancies} posts`);
    if (f.qualification) bits.push(`eligibility ${f.qualification}`);
    if (f.lastDate) bits.push(`last date ${f.lastDate}`);
    if (kw.intent === 'MOCK_TEST' && f.totalQuestions) bits.push(`${f.totalQuestions} questions with answers`);
    const tail = bits.length ? ` — ${bits.join(', ')}` : ' ki puri jankari';
    return `${kw.titleClean || kw.mainKeyword}${tail} — is video me saari details di gayi hain.`;
}

function factHookLine(kw) {
    const f = kw.facts;
    if (kw.intent === 'RESULT') return f.vacancies ? `${f.vacancies} Posts ka Result Jari` : 'Result Jari — Merit List & Cutoff';
    if (kw.intent === 'ADMIT_CARD') return 'Admit Card Jari — Exam Center & Timing';
    if (kw.intent === 'ANSWER_KEY') return 'Answer Key Jari — Expected Cutoff Ke Saath';
    if (kw.intent === 'SYLLABUS') return 'Latest Syllabus & Exam Pattern';
    if (kw.intent === 'MOCK_TEST') return f.totalQuestions ? `${f.totalQuestions} Questions — Answers Ke Saath` : 'Free Practice Set — Answers Ke Saath';
    if (f.vacancies && f.lastDate) return `${f.vacancies} Posts — Last Date ${f.lastDate}`;
    if (f.vacancies) return `${f.vacancies} Posts Par Bharti`;
    if (f.lastDate) return `Last Date ${f.lastDate} — Form Miss Mat Karna`;
    return kw.relatedKeywords[0] || 'Puri Jankari Is Video Me';
}

function factLines(kw, style) {
    const f = kw.facts;
    const lines = [];
    if (kw.org) lines.push(style === 'plain' ? `Organization: ${kw.org}` : `📌 Organization: ${kw.org}`);
    if (f.vacancies) lines.push(style === 'plain' ? `Vacancies: ${f.vacancies}` : `📊 Vacancies: ${f.vacancies}`);
    if (f.lastDate) lines.push(style === 'plain' ? `Last Date: ${f.lastDate}` : `📅 Last Date: ${f.lastDate}`);
    if (f.qualification) lines.push(style === 'plain' ? `Eligibility: ${f.qualification}` : `🎓 Eligibility: ${f.qualification}`);
    if (f.subject) lines.push(style === 'plain' ? `Subject: ${f.subject}` : `📚 Subject: ${f.subject}`);
    if (f.totalQuestions) lines.push(style === 'plain' ? `Questions: ${f.totalQuestions}` : `❓ Questions: ${f.totalQuestions}`);
    return lines;
}

function buildExtractivePackage(content, kw) {
    kw = kw || extractKeywords(content);
    const link = postLinkFor(content);
    const ytTags = buildHashtags(kw, 'youtube');
    const igTags = buildHashtags(kw, 'instagram');
    const fbTags = buildHashtags(kw, 'facebook');
    const hookLine = factHookLine(kw);
    const summary = summaryLine(content, kw);

    const ytTitle = smartTitle(kw.mainKeyword, hookLine, 100);
    const ytDescription = [
        `${kw.mainKeyword} — ${summary}`,
        '',
        ...factLines(kw),
        '',
        `🔗 Full Details & Direct Link: ${link}`,
        '',
        `Keywords: ${kw.relatedKeywords.join(', ')}`,
        '',
        ytTags.map(t => '#' + t).join(' ')
    ].filter(x => x !== '').join('\n');

    const igCaption = [
        `${kw.mainKeyword} 🔥`,
        hookLine,
        '',
        ...factLines(kw, 'plain'),
        '',
        '🔗 Link in bio for full details',
        '',
        igTags.map(t => '#' + t).join(' ')
    ].filter(x => x !== '').join('\n');

    const fbCaption = [
        `${kw.mainKeyword} — ${hookLine}`,
        '',
        ...factLines(kw, 'plain'),
        '',
        `✅ Full details yahan dekhein: ${link}`,
        '',
        fbTags.map(t => '#' + t).join(' ')
    ].filter(x => x !== '').join('\n');

    const tgMessage = [
        `📢 *${kw.mainKeyword}*`,
        '',
        ...factLines(kw, 'plain'),
        '',
        `🔗 [Full Details](${link})`
    ].filter(x => x !== '').join('\n');

    return {
        youtube: {
            title: ytTitle,
            description: ytDescription,
            hashtags: ytTags,
            tags: buildTags(kw),
            cta: `Subscribe karein — ${kw.orgShort || 'roz'} ke aise hi updates sabse pehle milenge`,
            privacyStatus: 'public'
        },
        instagram: {
            caption: igCaption,
            hashtags: igTags,
            cta: 'Link in bio 👆'
        },
        facebook: {
            caption: fbCaption,
            hashtags: fbTags,
            cta: 'Visit studygyaan.in for complete details'
        },
        telegram: {
            message: tgMessage,
            parseMode: 'Markdown',
            link,
            cta: 'Join channel for daily updates'
        },
        seo: {
            primaryKeyword: kw.mainKeyword,
            secondaryKeywords: kw.relatedKeywords,
            searchTerms: kw.searchTerms,
            brandKeyword: 'StudyGyaan',
            metaDescription: truncate(`${kw.mainKeyword} — ${summary}`, 160),
            relevanceScore: 90
        }
    };
}

// =========================================================
// ✅ Spec 10 — FINAL CHECK
// =========================================================

function startsWithKeyword(text, kw) {
    const firstLine = String(text || '').split('\n').map(s => s.trim()).find(s => s.length > 0) || '';
    const a = normText(firstLine).toLowerCase();
    const b = normText(kw.mainKeyword).toLowerCase();
    return !!b && a.startsWith(b);
}

// Ek shabd token set ke tukdon se ban sakta hai? ("ssccgl" = "ssc"+"cgl")
function segmentable(word, tokens) {
    if (tokens.has(word)) return true;
    const n = word.length;
    if (n < 4) return false;
    const dp = new Array(n + 1).fill(false);
    dp[0] = true;
    for (let i = 0; i < n; i++) {
        if (!dp[i]) continue;
        for (let j = i + 2; j <= n; j++) {
            if (tokens.has(word.slice(i, j))) dp[j] = true;
        }
    }
    return dp[n];
}

function hashtagRelevant(tag, kw) {
    const words = hashtagWords(tag);
    if (!words.length) return false;
    const set = kw.allTokens || kw.tokens;
    return words.every(w => w === kw.year || segmentable(w, set));
}

function tagRelevant(tag, kw) {
    const words = wordTokens(tag);
    if (!words.length) return false;
    const hits = words.filter(w => kw.tokens.has(w)).length;
    return hits >= 1 && hits / words.length >= 0.5;
}

function setKey(tags) {
    return [...(tags || [])].map(t => String(t).toLowerCase()).sort().join('|');
}

function verifyMetadata(pkg, kw, opts = {}) {
    const issues = [];
    if (!pkg || !pkg.youtube) return { ok: false, issues: ['package missing'] };

    if (!startsWithKeyword(pkg.youtube.title, kw)) {
        issues.push('youtube title main keyword se shuru nahi hota');
    }
    if (!startsWithKeyword(pkg.youtube.description, kw)) {
        issues.push('youtube description main keyword se shuru nahi hoti');
    }
    if (pkg.instagram && !startsWithKeyword(pkg.instagram.caption, kw)) {
        issues.push('instagram caption main keyword se shuru nahi hoti');
    }
    if (pkg.facebook && !startsWithKeyword(pkg.facebook.caption, kw)) {
        issues.push('facebook caption main keyword se shuru nahi hoti');
    }

    // Concrete-figure rule (title-lint se adapted, 2026-12-04): title me
    // saal ke alawa koi ank (vacancy count / last date) na ho, lekin
    // content me woh figure maujud ho — to title kamzor hai. Repair
    // figure jod dega. Jahan fact hi nahi, wahan flag nahi lagta.
    const factsFigure = kw.facts && (kw.facts.vacancies || kw.facts.lastDate);
    if (factsFigure && pkg.youtube.title) {
        const titleNoYear = String(pkg.youtube.title).split(String(kw.year)).join(' ');
        if (!/\d/.test(titleNoYear)) {
            issues.push('youtube title me concrete figure (vacancy/last date) nahi hai');
        }
    }

    const checkTags = (list, label, relevanceFn) => {
        const seen = new Set();
        for (const t of list || []) {
            const key = String(t).toLowerCase();
            if (seen.has(key)) issues.push(`${label}: duplicate "${t}"`);
            seen.add(key);
            if (!relevanceFn(t, kw)) issues.push(`${label}: unrelated "${t}"`);
        }
    };
    checkTags(pkg.youtube.tags, 'youtube tags', tagRelevant);
    checkTags(pkg.youtube.hashtags, 'youtube hashtags', hashtagRelevant);
    if (pkg.instagram) checkTags(pkg.instagram.hashtags, 'instagram hashtags', hashtagRelevant);
    if (pkg.facebook) checkTags(pkg.facebook.hashtags, 'facebook hashtags', hashtagRelevant);

    // Teeno platforms ke hashtag sets ek jese nahi hone chahiye (spec 6)
    const ytSet = setKey(pkg.youtube.hashtags);
    const igSet = pkg.instagram ? setKey(pkg.instagram.hashtags) : '';
    const fbSet = pkg.facebook ? setKey(pkg.facebook.hashtags) : '';
    if (igSet && ytSet === igSet) issues.push('youtube aur instagram hashtag set ek jaisa hai');
    if (fbSet && ytSet === fbSet) issues.push('youtube aur facebook hashtag set ek jaisa hai');

    // Pichhle videos ke set se takkar (spec 3) — caller seen sets de to
    if (Array.isArray(opts.previousHashtagSets)) {
        for (const prev of opts.previousHashtagSets) {
            if (setKey(prev) && setKey(prev) === ytSet) {
                issues.push('youtube hashtag set pichhle video se repeat ho raha hai');
                break;
            }
        }
    }

    if (!pkg.youtube.tags || pkg.youtube.tags.length < 3) issues.push('youtube tags bahut kam hain');
    if (!pkg.youtube.hashtags || pkg.youtube.hashtags.length < 3) issues.push('youtube hashtags bahut kam hain');

    return { ok: issues.length === 0, issues };
}

// =========================================================
// 🔧 Repair — check fail ho to package theek karo (spec 10)
// AI ke sahi hisse bache rehte hain; galat hisse extractive se
// badal jate hain. Unrelated tags/hashtags hamesha kat-te hain.
// =========================================================

function repairPackage(pkg, content, kw) {
    const base = buildExtractivePackage(content, kw);
    const out = JSON.parse(JSON.stringify(pkg || {}));

    out.youtube = out.youtube || {};
    if (!startsWithKeyword(out.youtube.title, kw)) out.youtube.title = base.youtube.title;
    // Concrete figure repair: title me saal ke siva koi ank na ho aur
    // facts me vacancy/last date ho, to figure ant me jodo (100-char cap
    // ke andar); jagah na bache to extractive title lo (usme figure hota hai).
    const factsFigure = kw.facts && (kw.facts.vacancies || kw.facts.lastDate);
    if (factsFigure && out.youtube.title) {
        const titleNoYear = String(out.youtube.title).split(String(kw.year)).join(' ');
        if (!/\d/.test(titleNoYear)) {
            const fig = kw.facts.vacancies ? `${kw.facts.vacancies} Posts` : `Last Date ${kw.facts.lastDate}`;
            const withFig = `${out.youtube.title} | ${fig}`;
            out.youtube.title = withFig.length <= 100 ? withFig : base.youtube.title;
        }
    }
    if (!startsWithKeyword(out.youtube.description, kw)) out.youtube.description = base.youtube.description;
    out.youtube.tags = sanitizeTags((out.youtube.tags || []).filter(t => tagRelevant(t, kw)));
    if (out.youtube.tags.length < 3) out.youtube.tags = base.youtube.tags;
    out.youtube.hashtags = [...new Set((out.youtube.hashtags || []).filter(t => hashtagRelevant(t, kw)))];
    if (out.youtube.hashtags.length < 3) out.youtube.hashtags = base.youtube.hashtags;

    out.instagram = out.instagram || {};
    if (!startsWithKeyword(out.instagram.caption, kw)) out.instagram.caption = base.instagram.caption;
    out.instagram.hashtags = [...new Set((out.instagram.hashtags || []).filter(t => hashtagRelevant(t, kw)))];
    if (out.instagram.hashtags.length < 3) out.instagram.hashtags = base.instagram.hashtags;

    out.facebook = out.facebook || {};
    if (!startsWithKeyword(out.facebook.caption, kw)) out.facebook.caption = base.facebook.caption;
    out.facebook.hashtags = [...new Set((out.facebook.hashtags || []).filter(t => hashtagRelevant(t, kw)))];
    if (out.facebook.hashtags.length < 3) out.facebook.hashtags = base.facebook.hashtags;

    // Platform sets phir bhi ek jese reh jayein to extractive subsets lo
    if (setKey(out.youtube.hashtags) === setKey(out.instagram.hashtags)) out.instagram.hashtags = base.instagram.hashtags;
    if (setKey(out.youtube.hashtags) === setKey(out.facebook.hashtags)) out.facebook.hashtags = base.facebook.hashtags;

    out.telegram = out.telegram && out.telegram.message ? out.telegram : base.telegram;
    out.seo = out.seo && out.seo.primaryKeyword ? out.seo : base.seo;
    return out;
}

// =========================================================
// 🤖 AI path — ai_provider chain (Gemini/Groq) reuse (spec 8, 9)
// =========================================================

function buildAiPrompt(content, kw) {
    const facts = {
        title: content.title || content.topic || '',
        organization: kw.org || '',
        type: content.type || '',
        intent: kw.intent,
        vacancies: kw.facts.vacancies || '',
        lastDate: kw.facts.lastDate || '',
        qualification: kw.facts.qualification || '',
        state: kw.facts.state || '',
        subject: kw.facts.subject || '',
        hookLine: String(content.hookText || '').slice(0, 120),
        description: String(content.summary || content.description || '').slice(0, 600)
    };
    return [
        'Tum StudyGyaan ke liye SEO metadata expert ho. Neeche diye video ke ASLI content se',
        'YouTube, Instagram aur Facebook ke liye ALAG-ALAG dynamic SEO metadata banao.',
        '',
        'SAAKHT NIYAM:',
        '1. Har platform ka title/caption/description MAIN KEYWORD se shuru ho.',
        '2. Hashtags aur tags SIRF diye gaye keywords/facts se banein — koi generic fixed tag',
        '   (jaise sirf "GovtJobs", "SarkariNaukri", "JobAlert") bilkul nahi, jab tak woh is',
        '   video ke keyword ka hissa na ho.',
        '3. Teeno platforms ka text alag ho — copy-paste nahi. YouTube: lamba SEO description +',
        '   tags. Instagram: chhota caption + zyada hashtags. Facebook: madhyam caption + kam hashtags.',
        '4. Title interesting aur searchable ho, lekin main keyword se hi shuru ho.',
        '5. CONTENT FACTS me vacancies ya lastDate di gayi ho, to YouTube title me unme se',
        '   kam se kam ek concrete figure (vacancy count ya last date) lazmi shamil ho —',
        '   sirf saal wala title kamzor mana jayega.',
        '',
        `MAIN KEYWORD: ${kw.mainKeyword}`,
        `RELATED KEYWORDS: ${kw.relatedKeywords.join(' | ')}`,
        `AUDIENCE SEARCH TERMS: ${kw.searchTerms.join(' | ')}`,
        `CONTENT FACTS (JSON): ${JSON.stringify(facts)}`,
        '',
        'Sirf ye JSON do (koi extra text nahi):',
        '{"youtube":{"title":"","description":"","tags":[],"hashtags":[]},',
        '"instagram":{"caption":"","hashtags":[]},',
        '"facebook":{"caption":"","hashtags":[]}}',
        'Hashtags bina # ke do (jaise SSCCGLResult2026). Tags chhote phrases me do.'
    ].join('\n');
}

function parseAiJson(raw) {
    if (!raw) return null;
    let txt = String(raw).trim();
    txt = txt.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const start = txt.indexOf('{');
    const end = txt.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        return JSON.parse(txt.slice(start, end + 1));
    } catch {
        return null;
    }
}

function normalizeAiPackage(parsed, content, kw) {
    if (!parsed || !parsed.youtube) return null;
    const base = buildExtractivePackage(content, kw);
    const cleanTags = (arr) => [...new Set((Array.isArray(arr) ? arr : [])
        .map(t => String(t || '').replace(/^#/, '').trim()).filter(Boolean))];
    const pkg = {
        youtube: {
            title: truncateTitleSafe(String(parsed.youtube.title || ''), 100),
            description: String(parsed.youtube.description || ''),
            hashtags: cleanTags(parsed.youtube.hashtags),
            tags: sanitizeTags(Array.isArray(parsed.youtube.tags) ? parsed.youtube.tags : []),
            cta: base.youtube.cta,
            privacyStatus: 'public'
        },
        instagram: {
            caption: String((parsed.instagram || {}).caption || ''),
            hashtags: cleanTags((parsed.instagram || {}).hashtags),
            cta: base.instagram.cta
        },
        facebook: {
            caption: String((parsed.facebook || {}).caption || ''),
            hashtags: cleanTags((parsed.facebook || {}).hashtags),
            cta: base.facebook.cta
        },
        telegram: base.telegram,
        seo: {
            primaryKeyword: kw.mainKeyword,
            secondaryKeywords: kw.relatedKeywords,
            searchTerms: kw.searchTerms,
            brandKeyword: 'StudyGyaan',
            metaDescription: truncate(`${kw.mainKeyword} — ${summaryLine(content, kw)}`, 160),
            relevanceScore: 95
        }
    };
    if (!pkg.youtube.title || !pkg.youtube.description) return null;
    return pkg;
}

// =========================================================
// 🚀 Main entry — spec 9: ek call, poora process automatic
// opts.generateText: test/offline ke liye AI stub inject karne ko.
// opts.previousHashtagSets: repeat-check ke liye pichhle sets.
// =========================================================

async function generateDynamicMetadata(content, opts = {}) {
    const log = typeof opts.log === 'function' ? opts.log : console.log;
    const kw = extractKeywords(content);
    let pkg = null;
    let source = 'extractive';

    try {
        const gen = opts.generateText ||
            (async (args) => require('../../ai_provider').generateText(args));
        const raw = await gen({ prompt: buildAiPrompt(content, kw), jsonMode: true, maxTokens: 1800 });
        pkg = normalizeAiPackage(parseAiJson(raw), content, kw);
        if (pkg) source = 'ai';
    } catch (e) {
        log(`⚠️ SEO AI fail (${String(e.message || e).slice(0, 100)}) — extractive fallback chalega`);
        pkg = null;
    }

    if (!pkg) {
        pkg = buildExtractivePackage(content, kw);
        source = 'extractive';
    }

    let check = verifyMetadata(pkg, kw, opts);
    if (!check.ok) {
        log(`⚠️ SEO final check fail: ${check.issues.join(' ; ')} — repair ho raha hai`);
        pkg = repairPackage(pkg, content, kw);
        source += '+repair';
        check = verifyMetadata(pkg, kw, opts);
    }

    pkg.keywords = {
        mainKeyword: kw.mainKeyword,
        relatedKeywords: kw.relatedKeywords,
        searchTerms: kw.searchTerms
    };
    pkg.source = source;
    pkg.check = check;
    return pkg;
}

// =========================================================
// 🎬 autoVideo adapter — purani seoData shape barkaraar, taaki
// upload flow (YouTube/Facebook/Instagram/Threads/Telegram)
// bina badle chalti rahe; bas metadata ab dynamic hai aur har
// platform ko uska apna caption milta hai (spec 6).
// =========================================================

async function generateVideoSeo(jobData, opts = {}) {
    const jobCat = opts.jobCat || '';
    const intentHint = {
        'Result': 'RESULT',
        'Admit Card': 'ADMIT_CARD',
        'Answer Key': 'ANSWER_KEY',
        'Syllabus': 'SYLLABUS'
    }[jobCat] || undefined;

    const content = { ...jobData, intentHint, hookText: opts.hookText || jobData.hookText || '' };
    const pkg = await generateDynamicMetadata(content, opts);
    const kw = pkg.keywords;

    const seoData = {
        tags: pkg.youtube.tags,
        description: pkg.youtube.description,
        postLink: postLinkFor(content),
        telegramLink: process.env.TELEGRAM_CHANNEL_LINK || 'https://t.me/studygyaan_official',
        hashtags: pkg.youtube.hashtags.map(h => '#' + h).join(' '),
        typeIntro: pkg.youtube.description.split('\n')[0],
        ctaLine: pkg.youtube.cta || '',
        // Platform-specific captions (spec 6) — FB/IG/Threads ab
        // YouTube wali description copy-paste NAHI karenge.
        fbCaption: pkg.facebook.caption,
        igCaption: pkg.instagram.caption,
        threadsCaption: pkg.instagram.caption,
        keywords: kw,
        seoSource: pkg.source,
        seoCheck: pkg.check
    };

    return { title: pkg.youtube.title, seoData, package: pkg };
}

module.exports = {
    // main entries
    generateDynamicMetadata,
    generateVideoSeo,
    // building blocks
    extractKeywords,
    buildExtractivePackage,
    buildHashtags,
    buildTags,
    hashtagCandidates,
    // final check + repair (spec 10)
    verifyMetadata,
    repairPackage,
    // helpers (tests ke liye)
    startsWithKeyword,
    hashtagRelevant,
    tagRelevant,
    detectIntent,
    sanitizeTags,
    postLinkFor,
    _internals: { normText, wordTokens, compressHashtag, hashtagWords, shortEduLabel, orgShortName }
};
