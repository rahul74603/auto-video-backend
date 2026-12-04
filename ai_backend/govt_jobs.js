const functions = require("firebase-functions/v1");
// v1 Firestore triggers work on Spark plan (125K reads / 50K writes per month free).
// Replaced the v2 noop with a real v1 trigger so JOB publish instantly
// dispatches to GitHub Actions without requiring Blaze billing.
const onDocumentCreated = (documentPath) => (handler) => functions.firestore.document(documentPath).onCreate(handler);
const admin = require("firebase-admin");
const axios = require("axios");
const { google } = require("googleapis");
const cheerio = require("cheerio");
const Parser = require('rss-parser');
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { parsePublishedAt, isRecentPublication } = require("./source_freshness");
const { isInterviewNotice } = require("./scraper_policy");
const { researchMissingJobFields, parseFullYearDate } = require("./job_research_agent");
const { splitScrapeChunks, missingJobFields, mergeMissingFields, rankPdfCandidates, buildJobKeywords, MAX_CONTENT_CHARS } = require("./scrape_chunks");
const MAX_SCRAPE_AGE_DAYS = 10; // sirf pichhle 10 din ke jobs — isse purana kabhi nahi

// =========================================================
// 📱 WHATSAPP CHANNEL PROMO (2026-12-02, Eric ka order)
// Har outgoing Telegram message ke END me channel join line —
// sirf ek baar (URL pehle se maujood ho to dobara nahi judti).
// =========================================================
const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029VbC4vo12ZjCuRpjPrt3b';
const WHATSAPP_CHANNEL_LINE = `📱 Daily Job Alerts ke liye WhatsApp Channel join karo: ${WHATSAPP_CHANNEL_URL}`;
function withWhatsAppChannelLine(text) {
    const body = String(text || '');
    if (body.includes(WHATSAPP_CHANNEL_URL)) return body;
    return `${body}\n\n${WHATSAPP_CHANNEL_LINE}`;
}

// =========================================================
// 🔐 FIREBASE INIT
// =========================================================
if (!admin.apps.length) {
    const serviceAccountVar = process.env.SERVICE_ACCOUNT_JSON;
    if (serviceAccountVar) {
        const serviceAccount = JSON.parse(serviceAccountVar);
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
            projectId: "studymaterial-406ad"
        });
        console.log("✅ Firebase initialized");
    } else {
        admin.initializeApp();
    }
}

const db     = admin.firestore();
// 🌐 Browser UA: rss-parser ka default 'rss-parser' UA kai WAF ko bot lagta hai
// (SarkariExam 403). Public RSS feed hai — reader jaisa UA legitimate hai.
const parser = new Parser({ headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" } });

// =========================================================
// 🛠️ HELPERS
// =========================================================
function createSlug(title) {
    if (!title) return "govt-job";
    return title
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .substring(0, 80);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

const SKIP_KEYWORDS = [
    'admit card', 'result', 'answer key', 'cut off', 'cutoff',
    'merit list', 'interview schedule', 'exam date', 'syllabus',
    'hall ticket', 'call letter'
];

function shouldSkipTitle(title) {
    if (!title) return true;
    const lower = title.toLowerCase();
    return SKIP_KEYWORDS.some(kw => lower.includes(kw));
}

// =========================================================
// 🚫 BLOCKED DOMAINS
// Sirf applyLink, notificationLink, officialSiteLink
// mein ye domains nahi aane chahiye
// RSS fetch aur scraping pe koi asar nahi
// =========================================================
const BLOCKED_DOMAINS = [
    'freejobalert.com',
    'sarkariresult.com',
    'rojgarresult.com',
    'naukri.com',
    'shine.com',
    'monster.com'
];

function isBlockedLink(url) {
    const raw = String(url || '').trim();
    if (!raw || raw === '#') return false;

    // The AI/feed may return a bare, encoded, or redirect URL rather than a
    // canonical URL. Reject FreeJobAlert anywhere in the value, not just when
    // URL() can parse the hostname; a source article must never become an
    // official apply/notification/site link by fallback.
    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* keep raw */ }
    const values = `${raw} ${decoded}`.toLowerCase();
    if (values.includes('freejobalert')) return true;

    try {
        const hostname = new URL(raw).hostname.toLowerCase();
        return BLOCKED_DOMAINS.some(domain => hostname === domain || hostname.endsWith(`.${domain}`));
    } catch {
        return BLOCKED_DOMAINS.some(domain => values.includes(domain));
    }
}

function sanitizeOfficialLink(url) {
    const raw = String(url || '').trim();
    if (!raw || isBlockedLink(raw)) return '';
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
        return parsed.href;
    } catch {
        return '';
    }
}

function hasExplicitYear(value) {
    if (value instanceof Date) return Number.isFinite(value.getTime());
    if (typeof value === 'number') return Number.isFinite(value) && value > Date.UTC(2000, 0, 1);
    return /\b(?:19|20)\d{2}\b/.test(String(value || ''));
}

// 2026-11-10: dates ko hamesha ek hi format DD/MM/YYYY me rakho.
// AI/source kabhi "11 November 2026", kabhi "07.11.2026", kabhi
// "16th November, 2026" deta hai — panel ka date-input aisi mixed
// shaklon ko new Date() se padhkar ek din peeche kar deta tha
// (IST aadhi-raat -> UTC pichhla din), aur description (jo source
// se banti hai) sahi tareekh dikhati thi — ek din ka gap yahi tha.
// Parse UTC par hota hai, isiliye yahan koi shift nahi hota.
function normalizeDateStr(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    const parsed = parseFullYearDate(text);
    if (!parsed) return text;
    const d = new Date(parsed.dayStart);
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function verifiedDate(value) {
    const text = String(value || '').trim();
    const parsed = parseFullYearDate(text);
    // Keep the source's date wording, but reject omitted, impossible, or old
    // years; a previous recruitment cycle must never become a current date.
    return parsed && parsed.year >= new Date().getFullYear() ? text : '';
}

const LABELED_START_DATE_PATTERN = /(?:application\s*(?:start|begin|opening)\s*date|start\s*date|registration\s*(?:start|from)\s*date|आवेदन\s*(?:प्रारंभ|शुरू|आरंभ).*?तिथि)[^.]{0,80}?((?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+(?:19|20)\d{2}|[A-Za-z]{3,9}\s+\d{1,2},?\s+(?:19|20)\d{2}))/i;
const LABELED_LAST_DATE_PATTERN = /(?:last\s*date(?:\s*(?:to\s*apply|for\s*(?:apply|application|submission)))?|closing\s*date|application\s*deadline|end\s*date|अंतिम\s*तिथि|आखिरी\s*तारीख)[^.]{0,80}?((?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+(?:19|20)\d{2}|[A-Za-z]{3,9}\s+\d{1,2},?\s+(?:19|20)\d{2}))/i;

function extractLabeledDate(content, field) {
    const text = String(content || '').replace(/\s+/g, ' ');
    const pattern = field === 'startDate' ? LABELED_START_DATE_PATTERN : LABELED_LAST_DATE_PATTERN;
    const match = text.match(pattern);
    return match ? verifiedDate(match[1]) : '';
}

// =========================================================
// 🛡️ FACT GATE WIRING (2026-11-05) — upar wala job_fact_gate
// sirf tab chalta hai jab Firestore system_configs/scraper_flags
// me factGate === true ho. Switch OFF (ya doc na ho, ya koi bhi
// galti ho) to purana vyavhaar bilkul same — ye Eric ki "kuch
// bigadna mat" wali shart ka seedha ilaaj hai: sudhaar ek switch
// ke peeche hai, band karna = purana system turant wapas.
// =========================================================
let _factGateCache = null; // null = abhi padha nahi
async function applyFactGate(db, jobData, scrapedContent) {
    try {
        if (_factGateCache === null) {
            const snap = await db.collection('system_configs').doc('scraper_flags').get();
            _factGateCache = !!(snap.exists && snap.data().factGate === true);
            console.log(`🛡️ fact-gate switch: ${_factGateCache ? 'ON' : 'OFF'}`);
        }
        if (!_factGateCache) return jobData;
        const gate = require('./job_fact_gate');
        const labeled = {
            startDate: extractLabeledDate(scrapedContent, 'startDate'),
            lastDate: extractLabeledDate(scrapedContent, 'lastDate')
        };
        const out = gate.verifyJobFacts(jobData, scrapedContent, labeled);
        if (out.notes.length) console.log('🛡️ fact-gate:', out.notes.join(' | '));
        return out.data;
    } catch (e) {
        console.warn('🛡️ fact-gate fail (original data hi chalega):', e.message);
        return jobData;
    }
}

function buildJobDescription(title, jobData) {
    const parts = [];
    const organization = String(jobData.organization || '').trim();
    const vacancies = String(jobData.vacancies || '').trim();
    const qualification = String(jobData.qualification || '').trim();
    const lastDate = verifiedDate(jobData.lastDate);
    const selectionProcess = String(jobData.selectionProcess || '').trim();

    parts.push(`${organization ? `${organization} की ` : ''}${title} भर्ती की जानकारी।`);
    if (vacancies) parts.push(`कुल रिक्तियां: ${vacancies}।`);
    if (qualification) parts.push(`योग्यता: ${qualification}।`);
    if (lastDate) parts.push(`आवेदन की अंतिम तारीख: ${lastDate}।`);
    if (selectionProcess) parts.push(`चयन प्रक्रिया: ${selectionProcess}।`);
    return parts.slice(0, 4).join(' ');
}

// =========================================================
// 🔔 GOOGLE INDEXING API
// =========================================================
async function notifyGoogle(url) {
    try {
        const serviceAccountVar = process.env.SERVICE_ACCOUNT_JSON;
        if (!serviceAccountVar) return;

        const key = JSON.parse(serviceAccountVar);
        const jwtClient = new google.auth.JWT({
            email: key.client_email,
            key: key.private_key.replace(/\\n/g, '\n'),
            scopes: ["https://www.googleapis.com/auth/indexing"]
        });

        await jwtClient.authorize();
        await axios.post(
            "https://indexing.googleapis.com/v3/urlNotifications:publish",
            { url, type: "URL_UPDATED" },
            {
                headers: {
                    Authorization: `Bearer ${jwtClient.credentials.access_token}`
                }
            }
        );
        console.log("🚀 Google Indexing:", url);
    } catch (err) {
        console.error("❌ Indexing Error:", err.message);
    }
}

// =========================================================
// 🚀 GITHUB ACTIONS TRIGGER
// =========================================================
async function triggerGitHubVideoAction(jobData) {
    const GITHUB_TOKEN = process.env.GH_TOKEN;
    const REPO_OWNER   = process.env.GITHUB_OWNER;
    const REPO_NAME    = process.env.GITHUB_REPO;

    if (!GITHUB_TOKEN) {
        console.error("❌ GH_TOKEN missing!");
        return false;
    }
    if (!REPO_OWNER || !REPO_NAME) {
        console.error("❌ GITHUB_OWNER या GITHUB_REPO missing!");
        return false;
    }

    const cleanJobData = {
        id:           String(jobData.id || ''),
        slug:         String(jobData.slug || jobData.id || ''),
        title:        String(jobData.title || 'Latest Govt Job'),
        category:     String(jobData.category || 'Default'),
        type:         'JOB',
        startDate:    String(jobData.startDate || ''),
        lastDate:     String(jobData.lastDate || ''),
        updateDate:   String(jobData.updateDate || ''),
        organization: String(jobData.organization || ''),
        vacancies:    String(jobData.vacancies || '')
    };

    const payload = {
        event_type: "generate_job_video",
        client_payload: {
            jobData: cleanJobData
        }
    };

    console.log("📤 GitHub Trigger:", JSON.stringify(cleanJobData));

    try {
        const response = await axios.post(
            `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/dispatches`,
            payload,
            {
                headers: {
                    Authorization:          `Bearer ${GITHUB_TOKEN}`,
                    Accept:                 "application/vnd.github.v3+json",
                    "Content-Type":         "application/json",
                    "X-GitHub-Api-Version": "2022-11-28"
                },
                timeout: 15000
            }
        );

        if (response.status === 204) {
            console.log("✅ GitHub Actions triggered!");
            return true;
        }

        console.warn("⚠️ Unexpected status:", response.status);
        return false;

    } catch (err) {
        if (err.response) {
            console.error("❌ GitHub API Error:", {
                status: err.response.status,
                data:   JSON.stringify(err.response.data)
            });
            if (err.response.status === 401) console.error("🔑 GH_TOKEN expired!");
            if (err.response.status === 404) console.error("🔍 Repo not found!");
            if (err.response.status === 422) console.error("⚙️ yml में repository_dispatch नहीं!");
        } else {
            console.error("❌ Network Error:", err.message);
        }
        return false;
    }
}

// =========================================================
// 🤖 AI JOB DATA EXTRACTOR
// =========================================================
async function extractJobDataFromChunk(scrapedContent, jobLink) {
    // 🔀 Provider chain (ai_provider.js): Gemini/Groq baari-baari
    // primary — dono ka quota banta hai, ek fail to dusra sambhale.
    // Switch: scraper_flags.groqChain; OFF par sirf Gemini (same purana).
    const { generateText } = require('./ai_provider');

    const todayDate = new Date().toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        year:     'numeric',
        month:    'long',
        day:      'numeric'
    });

    const prompt = `Act as a Precise Job Data Specialist. Extract details ONLY from the scraped data.
Follow these mapping rules to fill EVERY field:

1. title: "Job Title", "Post Name", "Name of Post", "पद का नाम"
2. startDate: "Start Date", "Application Start Date", "Opening Date"
3. lastDate: "Last Date", "Closing Date", "अंतिम तिथि"
4. vacancies: "Vacancies", "Total Posts", "कुल पद"
5. organization: "Organization", "Department", "Board"
6. salary: "Salary", "Pay Scale", "Pay Matrix"
7. minAge/ageLimit: "Age Limit"
8. advtNo: "Advt. No.", "Advertisement No"
9. qualification: "Qualification", "Educational Qualification"
10. location: "Job Location", "State", "Place of Posting"
11. selectionProcess: "Selection Process"
12. eligibility: "Physical Standards", "PST", "PET"
13. feeGen: General/UR fee amount
14. feeSCST: SC/ST/PH fee amount
15. feeFemale: Female fee amount
16. feeOBC: OBC/EWS fee amount
17. applicationFee: Payment mode description
18. notificationLink: URL from scraped data only - ONLY official govt/org URLs; never use FreeJobAlert or any job-portal/source URL
19. applyLink: Official apply URL only, from scraped data; if not verified, return an empty string (never default to the source URL)
20. officialSiteLink: Official organization website URL only; if unverified, return an empty string
21. isExpired: Compare lastDate with today (${todayDate}), true if expired
22. category: ssc/banking/railway/upsc/defense/teaching/state/engineering/other
23. Dates: copy only dates explicitly present in source, include the full 4-digit year; never guess a year. Unknown date = empty string.
24. description: ALWAYS provide a concise 3-4 sentence Hinglish summary using only extracted facts. If facts are sparse, say only what is known; do not leave it blank and do not invent details.

SCRAPED DATA:
${scrapedContent}

Return ONLY this JSON (no markdown):
{
  "title": "",
  "slug": "seo-friendly-slug",
  "metaDescription": "160 char SEO description",
  "category": "ssc",
  "organization": "",
  "advtNo": "",
  "startDate": "",
  "lastDate": "",
  "vacancies": "",
  "salary": "",
  "qualification": "",
  "minAge": "",
  "ageLimit": "",
  "location": "",
  "selectionProcess": "",
  "eligibility": "",
  "feeGen": "",
  "feeSCST": "",
  "feeFemale": "",
  "feeOBC": "",
  "applicationFee": "",
  "notificationLink": "",
  "applyLink": "",
  "officialSiteLink": "",
  "description": "3-4 line Hinglish summary",
  "isExpired": false
}`;

    let text = await generateText({ prompt, jsonMode: true, maxTokens: 4000 });
    text = text
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();

    let data = JSON.parse(text);
    if (Array.isArray(data)) data = data[0];
    return data;
}

// =========================================================
// 🔁 CHUNKED EXTRACTION (Eric ka niyam, 2026-12-04)
// Pehle scraped text 15,000 chars par KAT jata tha — fee/dates wale
// hisse aksar uske baad hote the, isliye form ke box khaali rehte the.
// Ab: pehla chunk → jo fields khaali rahe, woh agle chunk se bharo →
// jab tak sab bhar na jayein ya chunks khatam na ho jayein (max 4).
// Bhara hua field kabhi overwrite nahi hota (mergeMissingFields).
// =========================================================
async function extractJobDataWithAI(scrapedContent, jobLink) {
    const chunks = splitScrapeChunks(scrapedContent);
    let data = await extractJobDataFromChunk(chunks[0], jobLink);
    for (let i = 1; i < chunks.length; i++) {
        const missing = missingJobFields(data);
        if (!missing.length) break;
        console.log(`   🔁 Chunk ${i + 1}/${chunks.length} — khaali fields: ${missing.join(', ')}`);
        try {
            const more = await extractJobDataFromChunk(chunks[i], jobLink);
            const beforeCount = missingJobFields(data).length;
            data = mergeMissingFields(data, more);
            console.log(`   🔁 Chunk ${i + 1} se ${beforeCount - missingJobFields(data).length} field bhare`);
        } catch (e) {
            console.warn(`   ⚠️ Chunk ${i + 1} extraction fail (chunk 1 ke data se aage badhenge): ${String(e.message || e).slice(0, 120)}`);
            break;
        }
    }
    return data;
}

// =========================================================
// ✍️ FULL ARTICLE GENERATOR (scraper ke saath hi — alag step nahi)
// Draft me hi poora SEO article (articleHtml) bhar deta hai taaki admin
// ko Review Draft me sab READYMADE mile — bas check karke publish.
// =========================================================
async function generateFullJobArticle(jobData, scrapedContent) {
    // 🔀 Provider chain — upar extraction wala hi (ai_provider.js)
    const { generateText } = require('./ai_provider');

    const facts = JSON.stringify({
        title: jobData.title, organization: jobData.organization, advtNo: jobData.advtNo,
        startDate: jobData.startDate, lastDate: jobData.lastDate, vacancies: jobData.vacancies,
        salary: jobData.salary, qualification: jobData.qualification, minAge: jobData.minAge,
        ageLimit: jobData.ageLimit, location: jobData.location,
        selectionProcess: jobData.selectionProcess, eligibility: jobData.eligibility,
        feeGen: jobData.feeGen, feeOBC: jobData.feeOBC, feeSCST: jobData.feeSCST,
        feeFemale: jobData.feeFemale, applicationFee: jobData.applicationFee,
        applyLink: jobData.applyLink, notificationLink: jobData.notificationLink,
        officialSiteLink: jobData.officialSiteLink
    });

    const prompt = `Act as StudyGyaan's senior editorial writer for Indian government-job aspirants.
Write a COMPLETE, ORIGINAL, source-grounded job article in easy Hinglish (Hindi-English mix, Devanagari for Hindi words).

=== VERIFIED FACTS (in JSON — inhi facts ko use karo) ===
${facts}

=== OFFICIAL SOURCE TEXT (ground truth) ===
${String(scrapedContent).slice(0, 15000)}

=== STRICT RULES ===
1. Facts (dates/fees/vacancies/qualification/links) SIRF upar se lo. Koi fact INVENT mat karo.
2. Agar koi fact missing hai to us section me likho: "अधिक जानकारी के लिए आधिकारिक नोटिफिकेशन देखें।" — guess kabhi nahi.
3. Source ke sentences WORD-BY-WORD copy MAT karo — apni original editorial wording likho (facts same rahenge).
4. Koi keyword stuffing nahi, koi filler repetition nahi, koi generic AI padding nahi. Har paragraph useful ho.
5. Sirf OFFICIAL links use karo (jo facts me diye hain). Koi third-party job portal nahi.

=== OUTPUT FORMAT ===
- Return ONLY clean HTML (no markdown, no \`\`\`, no <html>/<head>/<body> tags).
- NO <h1> (page title already H1 hai). Structure:
  1. 2-3 intro <p> (kya bharti hai, kaun apply kar sakta hai, deadline)
  2. <h2>संक्षिप्त जानकारी (Overview)</h2> + <table> (Organization | Post | Advt No | Vacancies | Mode | Last Date | Official Website)
  3. <h2>महत्वपूर्ण तिथियाँ (Important Dates)</h2> + <table> (sirf available dates)
  4. <h2>पद एवं रिक्तियों का विवरण (Vacancy Details)</h2>
  5. <h2>शैक्षणिक योग्यता (Educational Qualification)</h2>
  6. <h2>आयु सीमा (Age Limit)</h2>
  7. <h2>वेतन (Salary / Pay Scale)</h2>
  8. <h2>आवेदन शुल्क (Application Fee)</h2> + <table> (sirf available categories)
  9. <h2>चयन प्रक्रिया (Selection Process)</h2>
  10. <h2>आवेदन कैसे करें (How to Apply)</h2> + <ol> numbered steps
  11. <h2>महत्वपूर्ण निर्देश (Important Instructions)</h2> + <ul>
  12. <h2>महत्वपूर्ण लिंक (Important Links)</h2> + <table> (Apply Online / Notification PDF / Official Website — sirf diye hue official links, <a href> ke saath)
  13. <h2>अक्सर पूछे जाने वाले प्रश्न (FAQs)</h2> + 5-7 <h3>Question</h3><p>Answer</p> pairs (source-grounded answers)
  14. Chhota useful conclusion <p> (official notification check karke deadline se pehle apply karne ki salah)
- Target: 1500-2500 meaningful words. Agar source me kam jankari hai to chhota likho — filler add MAT karo.`;

    let html = await generateText({ prompt, jsonMode: false, maxTokens: 12000 });
    html = html
        .replace(/```html/gi, '')
        .replace(/```/g, '')
        .trim();
    // Safety: h1 aa gaya ho to h2 bana do (page pe single H1 rahe)
    html = html.replace(/<h1(\s[^>]*)?>/gi, '<h2>').replace(/<\/h1>/gi, '</h2>');
    return html;
}

// =========================================================
// 🌐 WEB SCRAPER (429 rate-limit pe smart retry + polite delay)
// =========================================================
// pdf-parse lazy-load (source_fetcher.js wala hi pattern) — library na
// mile to scraper kabhi fail nahi hota, sirf PDF wala hissa skip hota hai.
let _pdfParseLib;
function getPdfParseLib() {
    if (_pdfParseLib === undefined) {
        try { _pdfParseLib = require("pdf-parse"); } catch { _pdfParseLib = null; }
    }
    return _pdfParseLib;
}

// Official PDF ka text nikalo. Khaali string = PDF nahi mila / scanned
// hai / padha nahi gaya — caller page text se aage badhta hai.
async function fetchPdfText(url) {
    const lib = getPdfParseLib();
    if (!lib || !lib.PDFParse) {
        console.log('   📄 pdf-parse library nahi mili — PDF skip');
        return '';
    }
    const { data } = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 25000,
        maxContentLength: 20 * 1024 * 1024,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    const buffer = Buffer.from(data);
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
        console.log('   📄 Link se asal PDF nahi mila (HTML/redirect aaya) — skip');
        return '';
    }
    const pdf = new lib.PDFParse({ data: buffer });
    try {
        const result = await pdf.getText();
        const text = String(result.text || '').replace(/\s+/g, ' ').trim();
        if (text.length < 200) {
            // Scanned image PDF — text layer hi nahi hai; bina OCR ke koi
            // free tool use padh nahi sakta. Page text se kaam chalega.
            console.log(`   📄 PDF scanned lagta hai (sirf ${text.length} chars mile) — page text use hoga`);
            return '';
        }
        console.log(`   📄 Official PDF padha: ${text.length} chars`);
        return text;
    } finally {
        if (typeof pdf.destroy === 'function') await pdf.destroy().catch(() => {});
    }
}

async function scrapeJobPage(url) {
    const RETRY_WAITS = [15000, 35000, 60000]; // 429/5xx pe: 15s → 35s → 60s
    let lastErr;
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
        try {
            return await scrapeJobPageOnce(url);
        } catch (err) {
            lastErr = err;
            const status = err.response && err.response.status;
            const retryable = status === 429 || status === 503 || status === 502;
            if (!retryable || attempt === RETRY_WAITS.length) throw err;
            console.log(`   ⏳ HTTP ${status} — ${RETRY_WAITS[attempt] / 1000}s ruk ke retry (${attempt + 1}/${RETRY_WAITS.length})...`);
            await sleep(RETRY_WAITS[attempt]);
        }
    }
    throw lastErr;
}

async function scrapeJobPageOnce(url) {
    const { data: html } = await axios.get(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept':     'text/html,application/xhtml+xml'
        },
        timeout: 25000
    });

    const $ = cheerio.load(html);
    $('script, style, nav, footer, header, .sidebar, #sidebar').remove();

    // 📄 Official PDF ke links PEHLE utha lo — neeche wala replaceWith
    // hrefs ko text me badal dega, uske baad PDF dhoondhna mushkil hoga.
    const pdfLinks = [];
    $('a[href]').each((i, el) => {
        const href = $(el).attr('href');
        if (href && /^https?:\/\//i.test(href) && /\.pdf($|[?#])/i.test(href)) {
            pdfLinks.push({ url: href, text: $(el).text().trim() });
        }
    });

    $("table a, .post-body a, article a").each((i, el) => {
        const text = $(el).text().trim();
        const href = $(el).attr("href");
        if (href && href.startsWith("http")) {
            $(el).replaceWith(`${text} (URL: ${href})`);
        }
    });

    let tableContent = "";
    $('table').each((i, el) => {
        tableContent += "\n--- TABLE ---\n";
        tableContent += $(el).text().replace(/\s\s+/g, ' ').trim();
        tableContent += "\n";
    });

    const mainBody = ($('.post-body, article, .entry-content, main').first().text()
        || $('body').text())
        .replace(/\s\s+/g, ' ')
        .trim();

    // 📄 Official notification PDF — mile to uska text bhi jodo (facts ka
    // sabse pakka source; aggregator page par kai baar fee/dates sirf PDF
    // me hote hain). PDF fail/scanned ho to SIRF log — job kabhi nahi
    // rukta, page text se kaam chalega.
    let pdfSection = "";
    for (const pdfUrl of rankPdfCandidates(pdfLinks, 2)) {
        try {
            const pdfText = await fetchPdfText(pdfUrl);
            if (pdfText) {
                pdfSection = `\n\n--- OFFICIAL PDF (${pdfUrl}) ---\n${pdfText}`;
                break;
            }
        } catch (e) {
            console.log(`   📄 PDF skip (${pdfUrl.slice(0, 80)}): ${String(e.message || e).slice(0, 120)}`);
        }
    }

    // ✂️ Pehle yahan 15,000 chars par CUT lagta tha — ab poora text jata
    // hai (60,000 ceiling), extraction use 15,000 ke chunks me padhegi.
    return `TABLES:\n${tableContent}${pdfSection}\n\nCONTENT:\n${mainBody}`.substring(0, MAX_CONTENT_CHARS);
}

// =========================================================
// 🔥 CORE SCRAPING LOGIC
// =========================================================
// =========================================================
// 🌐 MULTI-SOURCE JOB FEEDS (ek site down/429 ho to baaki chalte rahen)
// Round-robin merge — koi ek site dominate nahi karti.
// =========================================================
// PHASE-2: sources ab source_registry me (Firestore `sources` collection override +
// health tracking). Ye list fallback hai — registry khali ho to yahi chalti hai.
const { DEFAULT_SOURCES, getEnabledSources, recordSourceCheck } = require("./source_registry");
const JOB_SOURCES = DEFAULT_SOURCES;

// Per-feed transform (map+filter): testable pure fn — behavior bilkul same,
// crash-site (parsePublishedAt/isRecentPublication/MAX_AGE) ka regression-guard.
function normalizeFeedItems(rawItems, sourceName, perSource = 12, now = Date.now()) {
    return (rawItems || []).map((it) => ({
        title:  (it.title || '').trim(),
        link:   (it.link || it.guid || '').trim(),
        source: sourceName,
        publishedAt: parsePublishedAt(it.isoDate, it.pubDate, it.publishedAt),
        hasYear: [it.isoDate, it.pubDate, it.publishedAt].some(hasExplicitYear)
    })).filter((it) => {
        if (!it.title || !it.link || it.link.includes('127.0.0.1')) return false;
        // Strict freshness: an unknown/partial-year feed date is not proof of
        // recency. Require an explicit year and a real timestamp within 10d.
        if (!it.hasYear || !it.publishedAt || it.publishedAt > now ||
            !isRecentPublication(it.publishedAt, { now, maxAgeDays: MAX_SCRAPE_AGE_DAYS })) {
            console.log(`⏭️ Missing/invalid/old (>10d) source date: ${it.title.slice(0, 70)}`);
            return false;
        }
        return true;
    }).sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, perSource)
      .map(({ hasYear, ...item }) => item);
}
exports.normalizeFeedItems = normalizeFeedItems;
exports.isBlockedLink = isBlockedLink;
exports.sanitizeOfficialLink = sanitizeOfficialLink;
exports.verifiedDate = verifiedDate;
exports.extractLabeledDate = extractLabeledDate;
exports.buildJobDescription = buildJobDescription;

async function fetchAllJobItems(perSource = 12, limitTotal = 60) {
    const buckets = [];
    // Registry-enabled sources (Firestore `sources`), warna legacy fallback
    const sources = await getEnabledSources(db, JOB_SOURCES);
    for (const src of sources) {
        try {
            const feed = await parser.parseURL(src.url);
            const items = normalizeFeedItems(feed.items, src.name, perSource);
            buckets.push(items);
            console.log(`📰 ${src.name}: ${items.length} items`);
            await recordSourceCheck(db, src.name, { ok: true, itemCount: items.length });
        } catch (e) {
            console.warn(`⚠️ ${src.name} feed fail (skip): ${e.message.slice(0, 80)}`);
            await recordSourceCheck(db, src.name, { ok: false, error: e.message });
        }
        await sleep(1500);
    }
    // Round-robin merge: har site se baari-baari 1 item
    const merged = [];
    let added = true;
    for (let i = 0; added && merged.length < limitTotal; i++) {
        added = false;
        for (const bucket of buckets) {
            if (i < bucket.length && merged.length < limitTotal) {
                merged.push(bucket[i]);
                added = true;
            }
        }
    }
    // Newest-first: verified-fresh pehle, undated aakhir me (budget fresh pe lagega)
    merged.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
    console.log(`📊 Total candidates (all sources): ${merged.length}`);
    return merged;
}

// =========================================================
// ⭐ JOB QUALITY SCORE — best quality jobs hi save honge
// Facts completeness + article length (max ~14 points)
// =========================================================
function jobQualityScore(jobData, articleHtml) {
    let score = 0;
    if (jobData.lastDate)      score += 2;
    if (jobData.vacancies)     score += 2;
    if (jobData.qualification) score += 2;
    if (jobData.salary)        score += 1;
    if (jobData.startDate)     score += 1;
    if (jobData.organization)  score += 1;
    if (jobData.feeGen || jobData.applicationFee) score += 1;
    if (jobData.notificationLink || jobData.applyLink) score += 1;
    const words = String(articleHtml || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
    if (words >= 1500)      score += 3;
    else if (words >= 1000) score += 2;
    else if (words >= 600)  score += 1;
    return { score, words };
}

const QUALITY_GOOD  = 9; // isse upar = turant save
const QUALITY_FLOOR = 6; // 6-8 = backup pool (min-2 guarantee ke liye)
const MIN_JOBS_PER_RUN = 2;
const MAX_EVALUATIONS  = 12; // AI-quota/time budget per run

async function scrapeGovtJobsLogic(maxJobs = 5) {
    console.log("🚀 Govt Jobs Scraper Started (multi-source)...");

    const items = await fetchAllJobItems();

    // 🛡️ Cross-site duplicate protection: recent titles (published + drafts)
    const { overlapsAny } = require('./agents/article_agents/title_utils');
    const recentTitles = [];
    try {
        const [jobsSnap, draftsSnap] = await Promise.all([
            db.collection("jobs").orderBy("createdAt", "desc").limit(60).get(),
            db.collection("job_drafts").orderBy("createdAt", "desc").limit(60).get()
        ]);
        jobsSnap.forEach((d) => { const t = d.data().title; if (t) recentTitles.push(String(t)); });
        draftsSnap.forEach((d) => { const t = d.data().title; if (t) recentTitles.push(String(t)); });
        // v3.4 (2026-10-07): fast_track titles bhi shield me — cross-collection
        // duplicate content roko (jobs me wahi news dobara nahi aayegi)
        try {
            const ftSnap = await db.collection("fast_track").orderBy("createdAt", "desc").limit(60).get();
            ftSnap.forEach((d) => { const t = d.data().title; if (t) recentTitles.push(String(t)); });
        } catch (e) {
            console.warn("fast_track cross-shield skip:", e.message);
        }
    } catch (e) {
        console.warn("Recent titles fetch failed:", e.message);
    }

    const now = new Date();
    const dateSuffix = now.toLocaleString('en-IN', {
        month: 'short',
        year:  'numeric'
    }).toLowerCase().replace(' ', '-');

    let internalLinks = [];
    try {
        const recentBlogs = await db.collection("blogs")
            .orderBy("createdAt", "desc")
            .limit(3)
            .get();
        recentBlogs.forEach(b => {
            const data = b.data();
            internalLinks.push({
                title: data.title,
                slug:  data.slug || b.id
            });
        });
    } catch (e) {
        console.warn("Internal links fetch failed:", e.message);
    }

    let savedCount = 0;
    let evaluated = 0;
    const backupPool = []; // score 6-8 wale — min-2 guarantee ke liye

    for (const item of items) {
        if (savedCount >= maxJobs) break;
        if (evaluated >= MAX_EVALUATIONS) {
            console.log(`⏸️ Evaluation budget khatam (${MAX_EVALUATIONS}) — is run me itna hi`);
            break;
        }

        const titleText = (item.title || '').trim();

        if (shouldSkipTitle(titleText)) {
            console.log(`⏭️ Skipped: ${titleText}`);
            continue;
        }

        // 🛡️ Same job doosri site se? Title-overlap check
        const dup = overlapsAny(titleText, recentTitles);
        if (dup.dup) {
            console.log(`⏭️ Duplicate (cross-site): "${titleText}" ≈ "${dup.with}"`);
            continue;
        }

        // ✅ RSS link as-is fetch karo - block nahi karo
        const jobLink = (item.link || item.guid || '').trim();
        if (!jobLink || jobLink.includes('127.0.0.1')) continue;

        // 🚫 Interview-only / walk-in / interview-event notices are excluded,
        // but genuine vacancies whose selection includes interview are allowed.
        if (isInterviewNotice(titleText, jobLink)) {
            console.log(`⏭️ Interview-only notice skipped: ${titleText}`);
            continue;
        }

        const docId = Buffer.from(jobLink)
            .toString('base64')
            .replace(/\//g, '_')
            .replace(/\+/g, '-')
            .substring(0, 100);

        const alreadyDone = await db.collection("processed_links").doc(docId).get();
        if (alreadyDone.exists) {
            console.log(`⏭️ Already processed: ${titleText}`);
            continue;
        }

        try {
            evaluated++;
            console.log(`📡 [${evaluated}/${MAX_EVALUATIONS}] Scraping (${item.source || 'RSS'}): ${jobLink}`);
            await sleep(8000); // 🕊️ polite delay — source site 429 na de
            const scrapedContent = await scrapeJobPage(jobLink);

            console.log(`🤖 AI Processing: ${titleText}`);
            let jobData = await extractJobDataWithAI(scrapedContent, jobLink);

            const finalTitle = jobData.title || titleText;

            if (!finalTitle || finalTitle.length < 5) continue;

            // 🔎 Research agent: only missing/invalid core facts, using current
            // Google Search results + fetched official source evidence. Failure
            // is non-fatal; the field remains blank for human review.
            const research = await researchMissingJobFields(
                { ...jobData, title: finalTitle },
                { publishedAt: item.publishedAt },
            );
            jobData = research.jobData;
            if (research.filledFields.length) {
                console.log(
                    `🔎 Official research filled ${research.filledFields.join(', ')} from ${research.sourceUrls.join(', ')}`,
                );
            } else if (research.reason && research.reason !== "no-verified-field-evidence") {
                console.log(`ℹ️ Research left fields blank: ${research.reason}`);
            }

            // A current official deadline found by the agent supersedes a
            // stale/incorrect AI expiry guess; otherwise preserve the old gate.
            if (research.filledFields.includes("lastDate")) jobData.isExpired = false;
            if (jobData.isExpired === true) {
                console.log(`⏭️ Expired: ${finalTitle}`);
                await db.collection("processed_links").doc(docId).set({
                    link:        jobLink,
                    processedAt: admin.firestore.FieldValue.serverTimestamp(),
                    note:        "Expired"
                });
                continue;
            }

            // 🛡️ FACT GATE — draft/article se pehle number-tareekh
            // ki asal jaanch (switch ke peeche, upar dekho).
            jobData = await applyFactGate(db, jobData, scrapedContent);

            const baseSlug  = jobData.slug || createSlug(finalTitle);
            const finalSlug = `${baseSlug}-${dateSuffix}`;

            const slugExists = await db.collection("job_drafts").doc(finalSlug).get();
            if (slugExists.exists) {
                console.log(`⏭️ Slug exists: ${finalSlug}`);
                continue;
            }

            // =========================================================
            // ✅ Only verified official links enter public job fields.
            // Never fall back to the RSS/source article: it may be FreeJobAlert.
            // =========================================================
            const cleanApplyLink = sanitizeOfficialLink(jobData.applyLink);
            const cleanNotificationLink = sanitizeOfficialLink(jobData.notificationLink);
            const cleanOfficialSiteLink = sanitizeOfficialLink(jobData.officialSiteLink);
            const verifiedJobData = {
                ...jobData,
                title: finalTitle,
                startDate: normalizeDateStr(verifiedDate(jobData.startDate) || extractLabeledDate(scrapedContent, 'startDate')),
                lastDate: normalizeDateStr(verifiedDate(jobData.lastDate) || extractLabeledDate(scrapedContent, 'lastDate')),
                applyLink: cleanApplyLink,
                notificationLink: cleanNotificationLink,
                officialSiteLink: cleanOfficialSiteLink
            };

            console.log(`🔗 official applyLink: ${cleanApplyLink || '(not verified)'}`);

            // ✍️ FULL ARTICLE — pass sanitized links only; no aggregator URL can
            // be presented by the writer as an official application link.
            let articleHtml = '';
            try {
                articleHtml = await generateFullJobArticle(verifiedJobData, scrapedContent);
                const words = articleHtml.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
                console.log(`📝 Full article generated: ${words} words`);
            } catch (artErr) {
                // 2026-11-10: pehle ye fail CHUP-CHAAP hota tha aur draft
                // khaali article ke saath save ho jata tha (Eric ko panel
                // me "article banta hi nahi" dikhta tha). Ab: (1) poora
                // error log hoga, (2) chhote source ke saath ek aur
                // koshish, (3) phir bhi na bane to verified facts se
                // template article — khaali article kabhi save nahi.
                console.warn(`⚠️ Full article fail (chhota source dekar dobara koshish): ${String(artErr.message || artErr).slice(0, 300)}`);
                try {
                    articleHtml = await generateFullJobArticle(verifiedJobData, String(scrapedContent).slice(0, 7000));
                    const retryWords = articleHtml.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
                    console.log(`📝 Full article generated (dusri koshish): ${retryWords} words`);
                } catch (artErr2) {
                    console.warn(`⚠️ Article dusri koshish bhi fail: ${String(artErr2.message || artErr2).slice(0, 300)}`);
                }
            }
            if (!articleHtml) {
                try {
                    const { buildFallbackArticleHtml } = require('./description_fallback');
                    articleHtml = buildFallbackArticleHtml({
                        ...verifiedJobData,
                        kind: 'job',
                        title: finalTitle,
                        summary: String(jobData.description || '').trim(),
                    }) || '';
                    if (articleHtml) console.log('📝 Template article bhara (AI article nahi ban paya tha)');
                } catch (tplErr) {
                    console.warn('⚠️ Template article bhi fail:', tplErr.message);
                }
            }

            // 🏷️ Keywords/tags — verified facts se, bina AI ke (2026-12-04)
            const seoKeys = buildJobKeywords(verifiedJobData, finalTitle);

            const draftPayload = {
                title:            finalTitle,
                slug:             finalSlug,
                type:             "JOB",
                status:           "pending",
                metaDescription:  jobData.metaDescription  || '',
                keywords:         seoKeys.keywords,
                tags:             seoKeys.tags,
                description:      String(jobData.description || '').trim() || buildJobDescription(finalTitle, verifiedJobData),
                articleHtml:      articleHtml              || '',
                category:         jobData.category         || 'other',
                organization:     jobData.organization     || '',
                advtNo:           jobData.advtNo           || '',
                startDate:        verifiedJobData.startDate,
                lastDate:         verifiedJobData.lastDate,
                vacancies:        jobData.vacancies        || '',
                salary:           jobData.salary           || '',
                qualification:    jobData.qualification    || '',
                minAge:           jobData.minAge           || '',
                ageLimit:         jobData.ageLimit         || '',
                location:         jobData.location         || '',
                selectionProcess: jobData.selectionProcess || '',
                eligibility:      jobData.eligibility      || '',
                feeGen:           jobData.feeGen           || '',
                feeSCST:          jobData.feeSCST          || '',
                feeFemale:        jobData.feeFemale        || '',
                feeOBC:           jobData.feeOBC           || '',
                applicationFee:   jobData.applicationFee   || '',
                // ✅ Cleaned links - blocked domains nahi aayenge
                notificationLink: cleanNotificationLink,
                applyLink:        cleanApplyLink,
                officialSiteLink: cleanOfficialSiteLink,
                originalLink:     jobLink,
                internalLinks:    internalLinks,
                createdAt:        admin.firestore.FieldValue.serverTimestamp()
            };

            const cleanPayload = Object.fromEntries(
                Object.entries(draftPayload).filter(([, v]) => v !== undefined)
            );

            // ⭐ QUALITY GATE — sirf ache article wale jobs save honge
            const { score, words } = jobQualityScore(verifiedJobData, articleHtml);
            console.log(`⭐ Quality: ${score}/14 (${words} words) — ${finalTitle.slice(0, 50)}`);

            // Processed mark turant (dobara AI-quota waste na ho)
            await db.collection("processed_links").doc(docId).set({
                link:         jobLink,
                slug:         finalSlug,
                title:        finalTitle,
                qualityScore: score,
                processedAt:  admin.firestore.FieldValue.serverTimestamp()
            });

            if (score >= QUALITY_GOOD) {
                await db.collection("job_drafts").doc(finalSlug).set(cleanPayload);
                savedCount++;
                recentTitles.push(finalTitle);
                console.log(`✅ Saved (${savedCount}/${maxJobs}) [score ${score}]: ${finalTitle}`);
            } else if (score >= QUALITY_FLOOR) {
                backupPool.push({ finalSlug, cleanPayload, finalTitle, score });
                console.log(`🗂️ Backup pool [score ${score}]: ${finalTitle}`);
            } else {
                console.log(`🗑️ Low quality [score ${score}] — skip: ${finalTitle}`);
            }
            await sleep(2000);

        } catch (err) {
            console.error(`❌ Failed: ${jobLink} | ${err.message}`);
        }
    }

    // 📉 MIN GUARANTEE: 2 se kam save hue to backup pool ke BEST wale le lo
    if (savedCount < MIN_JOBS_PER_RUN && backupPool.length) {
        backupPool.sort((a, b) => b.score - a.score);
        for (const b of backupPool) {
            if (savedCount >= MIN_JOBS_PER_RUN) break;
            await db.collection("job_drafts").doc(b.finalSlug).set(b.cleanPayload);
            savedCount++;
            console.log(`✅ Saved from backup (${savedCount}) [score ${b.score}]: ${b.finalTitle}`);
        }
    }

    console.log(`🎯 Complete: ${savedCount} jobs saved`);
    return savedCount;
}

// =========================================================
// 1️⃣ HTTP TRIGGER - Scraper API
// =========================================================
exports.fetchLatestGovtJobs = functions.https.onRequest(async (req, res) => {

    if (req.method !== 'POST' && req.method !== 'GET') {
        return res.status(405).send("Method Not Allowed");
    }

    const authHeader  = req.headers['x-scraper-key'];
    const SCRAPER_KEY = process.env.SCRAPER_SECRET_KEY || "StudyGyaan_786_Secure";

    if (authHeader !== SCRAPER_KEY) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    try {
        const lastRunDoc = await db.collection("system_configs")
            .doc("scraper_status").get();

        if (lastRunDoc.exists) {
            const lastRun = lastRunDoc.data().lastRun?.toDate();
            if (lastRun) {
                const minsSince = (Date.now() - lastRun.getTime()) / 60000;
                if (minsSince < 30) {
                    return res.json({
                        success: false,
                        message: `Rate limited. Wait ${Math.round(30 - minsSince)} mins.`
                    });
                }
            }
        }

        await db.collection("system_configs").doc("scraper_status").set({
            lastRun: admin.firestore.FieldValue.serverTimestamp(),
            status:  "running"
        });

    } catch (e) {
        console.warn("Rate limit check failed:", e.message);
    }

    try {
        const count = await scrapeGovtJobsLogic(5);

        await db.collection("system_configs").doc("scraper_status").set({
            lastRun:   admin.firestore.FieldValue.serverTimestamp(),
            status:    "completed",
            lastCount: count
        }, { merge: true });

        res.json({
            success:   true,
            message:   `${count} new jobs saved to drafts!`,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error("❌ Scraper Error:", error.message);
        await db.collection("system_configs").doc("scraper_status").set({
            status:    "error",
            lastError: error.message
        }, { merge: true }).catch(() => {});
        res.status(500).json({ success: false, error: error.message });
    }
});

// =========================================================
// 2️⃣ FIRESTORE TRIGGER - Job Publish होने पर
// =========================================================
// =========================================================
// 2) FIRESTORE TRIGGER - Job publish hone par (v1 - Spark compatible)
// =========================================================
exports.onJobPublishedNotify = onDocumentCreated("jobs/{jobId}")(async (snap, context) => {

    if (!snap) return null;

    const job   = snap.data();
    const jobId = context.params.jobId;

    if (job.type && job.type !== 'JOB') {
        console.log("Skipping non-JOB type:", job.type);
        return null;
    }

    const jobUrl = `https://studygyaan.in/job/${job.slug || jobId}`;
    console.log("\n" + "=".repeat(50));
    console.log("New Job:", job.title);
    console.log("URL:", jobUrl);
    console.log("=".repeat(50) + "\n");
    // STEP 1: Schema Save
    // ─────────────────────────────────────
    try {
        const publishTime = job.createdAt?.toDate?.()?.toISOString()
            || new Date().toISOString();

        const jobSchema = {
            "@context":       "https://schema.org/",
            "@type":          "JobPosting",
            "title":          job.title || '',
            "description":    job.description || job.title || '',
            "datePosted":     publishTime,
            "employmentType": "FULL_TIME",
            "hiringOrganization": {
                "@type":  "Organization",
                "name":   job.organization || "Govt Department",
                "sameAs": "https://studygyaan.in",
                "logo":   "https://studygyaan.in/logo.png"
            },
            "jobLocation": {
                "@type": "Place",
                "address": {
                    "@type":          "PostalAddress",
                    "addressRegion":  job.location || "India",
                    "addressCountry": "IN"
                }
            },
            "validThrough": job.lastDate || '',
            "identifier": {
                "@type": "PropertyValue",
                "name":  job.organization || "StudyGyaan",
                "value": job.advtNo || jobId
            }
        };

        if (job.salary && job.salary.length > 2) {
            jobSchema.baseSalary = {
                "@type":    "MonetaryAmount",
                "currency": "INR",
                "value": {
                    "@type":       "QuantitativeValue",
                    "description": job.salary
                }
            };
        }

        await db.collection("jobs").doc(jobId).update({
            schemaMarkup: JSON.stringify(jobSchema)
        });
        console.log("✅ Schema saved");
    } catch (e) {
        console.error("Schema error:", e.message);
    }

    // ─────────────────────────────────────
    // STEP 1.5: Auto-Optimizer quality pass (fire-and-forget semantics).
    // The job document is ALREADY published at this point, so an optimizer
    // failure must never fail this trigger. Awaited with a hard timeout so
    // the v1 background function instance is not frozen mid-write.
    // ─────────────────────────────────────
    try {
        const { triggerOptimizerAfterPublish } = require('./agents/seo_intelligence/publish_hook');
        const optimizeWithTimeout = Promise.race([
            triggerOptimizerAfterPublish(db, admin.firestore.FieldValue,
                { ...job, id: jobId, type: 'JOB' }, 'jobs'),
            new Promise((resolve) => setTimeout(() => resolve(null), 90_000))
        ]);
        await optimizeWithTimeout.catch((optErr) =>
            console.warn("⚠️ Auto-optimizer hook failed (non-blocking):", optErr.message)
        );
    } catch (optErr) {
        console.warn("⚠️ Auto-optimizer hook skipped (non-blocking):", optErr.message);
    }

    // ─────────────────────────────────────
    // STEP 2: Search Engine Pings (Google Indexing API + IndexNow + Sitemap Ping)
    // ─────────────────────────────────────
    await notifyGoogle(jobUrl).catch(e =>
        console.log("Google indexing skip:", e.message)
    );

    // 🚀 Multi-endpoint IndexNow (Bing + Yandex + Seznam + Naver — 4 endpoints)
    // + Google/Bing/Yandex sitemap pings + WebSub — free, no API key needed
    try {
        const booster = require("./indexing_booster");
        booster.submitToAllIndexNow([jobUrl, "https://studygyaan.in/govt-jobs"]).catch(() => {});
        booster.pingAllSitemaps().catch(() => {});
        booster.publishWebSub().catch(() => {});
        console.log("✅ Multi-engine search ping dispatched");
    } catch (inErr) {
        console.warn("⚠️ Booster ping failed (fallback single-endpoint):", inErr.message);
        // Fallback: single-endpoint submit
        axios.post(
            "https://api.indexnow.org/indexnow",
            { host: "studygyaan.in", key: "9629c8c41fa94b898f83a53ecd320743", keyLocation: "https://studygyaan.in/9629c8c41fa94b898f83a53ecd320743.txt", urlList: [jobUrl] },
            { headers: { "Content-Type": "application/json; charset=utf-8" }, timeout: 8000, validateStatus: () => true }
        ).catch(() => {});
    }

    // ─────────────────────────────────────
    // STEP 3: GitHub Actions → Video
    // ─────────────────────────────────────
    let videoStatus = "⏳ Video trigger initiated";

    // Check automation guard
    try {
        const { isAutomationEnabled } = require('./agents/automation_guard');
        const guard = await isAutomationEnabled(db, 'video_maker');
        if (!guard.enabled) {
            console.log(`⏸️ Video trigger skipped — ${guard.reason}`);
            videoStatus = `⏸️ Paused: ${guard.reason}`;
            throw new Error(`Skipped: ${guard.reason}`);
        }
    } catch (guardErr) {
        if (guardErr.message && guardErr.message.startsWith('Skipped:')) throw guardErr;
        console.warn('Guard check failed (continuing):', guardErr.message);
    }

    try {
        const triggered = await triggerGitHubVideoAction({
            ...job,
            id:   jobId,
            slug: job.slug || jobId,
            type: 'JOB'
        });

        if (triggered) {
            videoStatus = "✅ Video generation started!";
            await db.collection("jobs").doc(jobId).update({
                videoTriggered:   true,
                videoTriggeredAt: admin.firestore.FieldValue.serverTimestamp()
            }).catch(() => {});
            console.log("✅ GitHub trigger success");
        } else {
            videoStatus = "⚠️ GitHub trigger failed";
            console.log("⚠️ GitHub trigger failed");
        }
    } catch (err) {
        console.error("Trigger error:", err.message);
        videoStatus = `❌ Error: ${err.message.substring(0, 50)}`;
    }

    // ─────────────────────────────────────
    // STEP 4: Telegram
    // ─────────────────────────────────────
    const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
    const CHAT_ID   = process.env.TELEGRAM_CHAT_ID;

    if (BOT_TOKEN && CHAT_ID) {
        const msg =
            `🚨 <b>New Govt Job Alert!</b>\n\n` +
            `📌 <b>Post:</b> ${job.title || 'New Job'}\n` +
            `🏢 <b>Dept:</b> ${job.organization || 'Govt Dept'}\n` +
            `🎓 <b>Qualification:</b> ${job.qualification || 'Check Details'}\n` +
            `⏳ <b>Last Date:</b> ${job.lastDate || 'Apply Soon'}\n` +
            `💼 <b>Vacancies:</b> ${job.vacancies || 'Check Notification'}\n\n` +
            `📖 <b>Full Details:</b>\n${jobUrl}\n\n` +
            `🎬 ${videoStatus}\n\n` +
            `🔔 @studygyaan_official`;

        await axios.post(
            `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
            {
                chat_id:                  CHAT_ID,
                text:                     withWhatsAppChannelLine(msg),
                parse_mode:               'HTML',
                disable_web_page_preview: false
            }
        ).catch(e => console.error("Telegram error:", e.message));

        console.log("✅ Telegram sent!");
    } else {
        console.log("⚠️ Telegram credentials missing");
    }

    // ─────────────────────────────────────
    // STEP 4B: Social Media Orchestrator — Twitter, LinkedIn, Facebook, Insta, YouTube
    // Respects automation guard (Pause All) and posts to all enabled platforms
    // Just add keys in .env and GitHub Secrets — no code change needed
    // ─────────────────────────────────────
    try {
        const { postToAllPlatforms } = require('./social_media/social_orchestrator');
        const socialResult = await postToAllPlatforms({
            type: 'JOB',
            data: job,
            url: jobUrl,
            db: db,
            FieldValue: admin.firestore.FieldValue
        });
        console.log(`📊 Social orchestrator: ${socialResult.summary}`);
        // Save result to job doc for debugging
        await db.collection("jobs").doc(jobId).update({
            socialPostedAt: admin.firestore.FieldValue.serverTimestamp(),
            socialSummary: socialResult.summary,
            socialSucceeded: socialResult.succeeded.map(s => s.platform)
        }).catch(() => {});
    } catch (socialErr) {
        console.error("Social orchestrator error (non-blocking):", socialErr.message);
    }

    // ─────────────────────────────────────
    // STEP 5: WhatsApp (अभी बंद है)
    // ─────────────────────────────────────
    /*
    const WA_SERVER = process.env.WHATSAPP_SERVER_URL;
    if (WA_SERVER) {
        const waMsg = `🚨 *New Govt Job!*\n\n📌 *${job.title}*\n\n🔗 ${jobUrl}`;
        axios.post(`${WA_SERVER}/send-job`, {
            targetId:    "120363425475163322@newsletter",
            messageText: waMsg
        }).catch(e => console.log("WhatsApp skip:", e.message));
    }
    */

    console.log(`\n✅ All done: ${job.title}`);
    return null;
});

// =========================================================
// 3️⃣ CLI RUNNER
// =========================================================
exports.runJobScraper = async (maxJobs = 5) => {
    // 2026-11-12 wiring fix #2: panel status YAHIN likho. Workflow
    // (govt_jobs_scraper.yml) require() karke runJobScraper(5) bulata
    // hai — require.main wala CLI path kabhi chalta hi nahi, isiliye
    // 2026-11-10 wala status-write wahan hone ke bawjud
    // system_configs/scraper_status doc kabhi bana hi nahi aur panel
    // hamesha laal raha. Status-write fail ho to bhi run nahi rukega.
    const writeStatus = async (fields) => {
        try {
            await db.collection("system_configs").doc("scraper_status").set({
                lastRun: admin.firestore.FieldValue.serverTimestamp(),
                ...fields,
            }, { merge: true });
        } catch (e) { console.warn("scraper status write failed:", e.message); }
    };
    try {
        console.log("🤖 CLI Scraper Started...");
        const count = await scrapeGovtJobsLogic(maxJobs);
        console.log(`🎯 Done: ${count} jobs saved`);
        await writeStatus({ status: "completed", lastCount: count });
        return count;
    } catch (error) {
        console.error("❌ CLI Failed:", error.message);
        await writeStatus({ status: "error", lastError: error.message });
        throw error;
    }
};

// =========================================================
// ✅ Direct Run (GitHub Actions / CLI)
// =========================================================
if (require.main === module) {
    const maxJobs = parseInt(process.argv[2]) || 5;
    // 2026-11-10 wiring fix: panel ka "Jobs Scraper" status
    // system_configs/scraper_status doc se banta hai — woh pehle sirf
    // Firebase Cloud Function (fetchLatestGovtJobs) likhta tha, jo
    // deploy hi nahi hai. Asli scraper (ye CLI, GitHub Actions se
    // chalta hai) status kabhi likhta hi nahi tha, isiliye doc bana
    // hi nahi aur panel hamesha "kabhi nahi chala" (red) dikhata tha.
    // FastTrack CLI ki tarah ab har run ke ant me status likhega;
    // status-write fail ho to bhi run ka natija nahi bigdega.
    const writeScraperStatus = async (fields) => {
        try {
            await db.collection("system_configs").doc("scraper_status").set({
                lastRun: admin.firestore.FieldValue.serverTimestamp(),
                ...fields,
            }, { merge: true });
        } catch (e) { console.warn("scraper status write failed:", e.message); }
    };
    scrapeGovtJobsLogic(maxJobs)
        .then(async count => {
            await writeScraperStatus({ status: "completed", lastCount: count });
            console.log(`✅ Complete: ${count} jobs saved`);
            process.exit(0);
        })
        .catch(async err => {
            await writeScraperStatus({ status: "error", lastError: err.message });
            console.error("❌ Failed:", err.message);
            process.exit(1);
        });
}

