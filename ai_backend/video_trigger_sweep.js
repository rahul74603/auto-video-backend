#!/usr/bin/env node
/**
 * video_trigger_sweep.js — 🧹 Video trigger safety-net
 * =====================================================================
 * Jad (2026-11-30): kabhi-kabhi Firestore ka instant trigger
 * (onJobPublishedNotify / onFastTrackApprovedSendTelegram) publish ke
 * baad chalta hi nahi — koi nishan nahi chhodta (na schemaMarkup, na
 * videoTriggered). Aisa hi ek case 30 Nov 2026 ko pakda gaya:
 * app se publish hua "Physiotherapist" job (seo-friendly-slug-nov-2026)
 * publish ho gaya, par video trigger kabhi aaya hi nahi.
 *
 * Ye sweep har 2 ghante wahi kaam dobara pakadta hai jo trigger ko
 * karna tha:
 *   - Pichhle 48 ghante me publish hue jobs / fast_track items jinke
 *     paas NA videoTriggered hai, NA videoStatus, NA youtubeVideoId —
 *     matlab unki video kabhi shuru hi nahi hui.
 *   - Unke liye bilkul wahi repository_dispatch bhejo jo asal trigger
 *     bhejta hai (generate_job_video / generate_fasttrack_video +
 *     client_payload.jobData) — dispatcher usi doc ko --doc se target
 *     karke video banata hai.
 *   - Dispatch safal ho to doc par videoTriggered + videoTriggerSource:
 *     'sweep' likh do, taaki dobara dispatch na ho.
 *
 * Eric ka pakka niyam (2026-11-14) surakshit hai: ye sweep SIRF unhi
 * items ko uthata hai jo pehle se PUBLISHED hain — koi naya content
 * publish nahi hota, aur jiski video ban chuki hai (koi bhi video
 * nishan maujood) use haath nahi lagta.
 *
 * Suraksha:
 *  - system_settings/automation: globalEnabled !== true ya
 *    emergencyPause === true ya features.video_maker === false ho to
 *    kuch nahi hoga.
 *  - Item kam se kam 20 minute purana ho (instant trigger ko pehla
 *    mauka), aur 48 ghante se purana na ho.
 *  - Ek run me zyada se zyada 5 dispatch.
 *  - videoExcluded / skipVideo / noVideo wale items hamesha skip.
 *
 * Env: SERVICE_ACCOUNT_JSON + GH_TOKEN (GitHub Secrets) — अनिवार्य।
 * Exit: 0 = theek / kuch karne ko nahi, 1 = koi dispatch fail hua.
 */
'use strict';

const admin = require('firebase-admin');

const REPO_OWNER = 'rahul74603';
const REPO_NAME = 'auto-video-backend';
const MAX_PER_RUN = 5;
const MIN_AGE_MS = 20 * 60 * 1000;          // instant trigger ko pehla mauka
const MAX_AGE_MS = 48 * 60 * 60 * 1000;     // 48 ghante se purana = chhod do
const FETCH_LIMIT = 150;

function initAdmin() {
    const raw = process.env.SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('SERVICE_ACCOUNT_JSON secret missing.');
    let sa;
    try { sa = JSON.parse(raw); } catch (e) {
        throw new Error('SERVICE_ACCOUNT_JSON is not valid JSON.');
    }
    admin.initializeApp({ credential: admin.credential.cert(sa) });
    return admin.firestore();
}

function toMs(v) {
    if (!v) return null;
    if (typeof v.toDate === 'function') return v.toDate().getTime();
    if (typeof v === 'string') {
        const t = Date.parse(v);
        return Number.isNaN(t) ? null : t;
    }
    if (typeof v === 'number') return v;
    return null;
}

function hasVideoTrace(d) {
    return d.videoTriggered === true
        || !!d.videoStatus
        || !!d.youtubeVideoId
        || !!d.videoYouTubeId
        || !!d.videoId;
}

const STUCK_MS = 3 * 60 * 60 * 1000;          // trigger ke 3 ghante baad bhi video nahi bani to atka hua
// Eric ka niyam (1 Dec 2026): publish ke 48 ghante se purani item ki
// video NAHI banegi — stuck cases par bhi wahi 48h cap (MAX_AGE_MS).

// Trigger gaya par video kabhi bani hi nahi (1 Dec 2026 ko 4 FT
// cases mile): videoTriggered hai, lekin na videoStatus, na koi
// YouTube id — aise doc ko dobara dispatch karo.
function isStuck(d, age) {
    if (d.videoTriggered !== true) return false;
    if (d.videoStatus || d.youtubeVideoId || d.videoYouTubeId || d.videoId) return false;
    return age >= STUCK_MS;
}

function isExcluded(d) {
    return d.videoExcluded === true || d.skipVideo === true || d.noVideo === true;
}

async function dispatch(eventType, jobData) {
    const token = process.env.GH_TOKEN;
    if (!token) throw new Error('GH_TOKEN secret missing.');
    const res = await fetch(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/dispatches`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github.v3+json',
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ event_type: eventType, client_payload: { jobData } }),
    });
    return res.status === 204;
}

async function collectJobs(db, now) {
    const snap = await db.collection('jobs').orderBy('createdAt', 'desc').limit(FETCH_LIMIT).get();
    const out = [];
    snap.forEach(doc => {
        const d = doc.data();
        if (d.type && d.type !== 'JOB') return;
        if (isExcluded(d)) return;
        const t = toMs(d.createdAt);
        if (t === null) return;
        const age = now - t;
        if (age < MIN_AGE_MS) return;
        const stuck = isStuck(d, age);
        if (hasVideoTrace(d) && !stuck) return;
        if (age > MAX_AGE_MS) return; // 48h cap — stuck ho ya fresh, sab par
        out.push({
            kind: 'job',
            id: doc.id,
            at: t,
            eventType: 'generate_job_video',
            jobData: {
                id: String(doc.id),
                slug: String(d.slug || doc.id),
                title: String(d.title || 'Latest Govt Job'),
                category: String(d.category || 'Default'),
                type: 'JOB',
                startDate: String(d.startDate || ''),
                lastDate: String(d.lastDate || ''),
                updateDate: String(d.updateDate || ''),
                organization: String(d.organization || ''),
                vacancies: String(d.vacancies || ''),
            },
        });
    });
    return out;
}

async function collectFastTrack(db, now) {
    const snap = await db.collection('fast_track')
        .where('status', '==', 'published')
        .orderBy('publishedAt', 'desc')
        .limit(FETCH_LIMIT)
        .get();
    const out = [];
    snap.forEach(doc => {
        const d = doc.data();
        if (isExcluded(d)) return;
        const t = toMs(d.publishedAt) || toMs(d.createdAt);
        if (t === null) return;
        const age = now - t;
        if (age < MIN_AGE_MS) return;
        const stuck = isStuck(d, age);
        if (hasVideoTrace(d) && !stuck) return;
        if (age > MAX_AGE_MS) return; // 48h cap — stuck ho ya fresh, sab par
        out.push({
            kind: 'fast_track',
            id: doc.id,
            at: t,
            eventType: 'generate_fasttrack_video',
            jobData: {
                id: String(doc.id),
                slug: String(d.slug || doc.id),
                title: String(d.title || 'Fast Track Update'),
                category: String(d.category || 'Default'),
                type: 'FAST_TRACK',
                updateDate: String(d.updateDate || ''),
                organization: String(d.org || ''),
                directLink: String(d.directLink || ''),
                shortInfo: String(d.shortInfo || ''),
            },
        });
    });
    return out;
}

async function main() {
    const db = initAdmin();

    // Kill-switch: Eric ka automation guard
    const autoSnap = await db.doc('system_settings/automation').get();
    const auto = autoSnap.exists ? autoSnap.data() : {};
    if (auto.globalEnabled !== true || auto.emergencyPause === true
        || (auto.features && auto.features.video_maker === false)) {
        console.log('⏸️ Automation band/paused hai — sweep skip.');
        return;
    }

    const now = Date.now();
    const candidates = [
        ...(await collectJobs(db, now)),
        ...(await collectFastTrack(db, now)),
    ].sort((a, b) => a.at - b.at).slice(0, MAX_PER_RUN);

    if (!candidates.length) {
        console.log('✅ Koi chhuta hua video trigger nahi mila.');
        return;
    }

    console.log(`🧹 ${candidates.length} chhute hue trigger mile — dispatch ho rahe hain:`);
    let failed = 0;
    for (const c of candidates) {
        try {
            const ok = await dispatch(c.eventType, c.jobData);
            if (!ok) throw new Error('GitHub dispatch 204 nahi aaya');
            const col = c.kind === 'job' ? 'jobs' : 'fast_track';
            await db.collection(col).doc(c.id).update({
                videoTriggered: true,
                videoTriggeredAt: admin.firestore.FieldValue.serverTimestamp(),
                videoTriggerSource: 'sweep',
            }).catch(() => {});
            console.log(`  ✅ ${c.kind}: ${c.id}`);
        } catch (e) {
            failed++;
            console.error(`  ❌ ${c.kind}: ${c.id} — ${e.message}`);
        }
    }
    if (failed) process.exitCode = 1;
}

main().catch(e => {
    console.error('❌ Sweep fail:', e.message);
    process.exit(1);
});
