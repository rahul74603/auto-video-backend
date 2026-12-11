#!/usr/bin/env node
/**
 * backfill_update_articles.js — purane khaali fast_track updates me article bharna
 * ================================================================================
 * Saboot (11 Dec 2026, Firestore ginati): 932 published fast_track me se
 * 565 ke paas articleHtml hai hi nahi (Mar–Aug 2026 ke purane docs; naya
 * flow 12 Nov 2026 se fallback article ke saath theek chal raha hai —
 * Dec ke 38/38 docs me 300+ words ka article hai). Khaali update page
 * Google ko thin lagta hai = crawled-not-indexed ki badi wajah.
 *
 * Ye script SIRF un published docs ko chhoota hai jinka articleHtml
 * khaali hai (<100 words). Article doc ke apne verified fields
 * (title/org/category/updateDate/shortInfo/directLink) se banta hai —
 * wahi buildFallbackFastTrackArticleHtml jo fast_track_updates.js me
 * pehle se live hai. Koi fact invent nahi hota.
 *
 * Suraksha:
 *  - Default DRY-RUN hai. Asal likhne ke liye --apply lazmi.
 *  - --apply se pehle har doc ka backup JSON banta hai (id + purane
 *    articleHtml/description), taaki wapas laya ja sake.
 *  - Sirf articleHtml (+ description khaali ho to shortInfo se) badalta
 *    hai; status/slug/link kuch nahi chhoota. Kuch delete nahi hota.
 *  - --limit N se ek baar me kitne doc (default 50).
 *  - Dobara chalane par bhare hue doc apne aap skip (idempotent).
 *
 * Chalana (repo root se, jahan firebase-admin hai):
 *   node ai_backend/backfill_update_articles.js            # dry-run
 *   node ai_backend/backfill_update_articles.js --apply --limit 50
 * Env: SERVICE_ACCOUNT_JSON (GitHub Secret) ya FIREBASE_SERVICE_ACCOUNT.
 */
'use strict';

const fs = require('fs');
const path = require('path');

function ftWordCount(html) {
    return String(html || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
}

function ftEsc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// fast_track_updates.js (live) wali fallback builder — shabdon me koi badlav nahi.
function buildFallbackFastTrackArticleHtml({ title, org, category, updateDate, shortInfo, directLink }) {
    const cat = String(category || '');
    const rows = [];
    if (org) rows.push(`<tr><td><strong>Organization</strong></td><td>${ftEsc(org)}</td></tr>`);
    rows.push(`<tr><td><strong>Update</strong></td><td>${ftEsc(title)}</td></tr>`);
    if (cat) rows.push(`<tr><td><strong>Category</strong></td><td>${ftEsc(cat)}</td></tr>`);
    if (updateDate) rows.push(`<tr><td><strong>Update Date</strong></td><td>${ftEsc(updateDate)}</td></tr>`);
    if (directLink) rows.push(`<tr><td><strong>Official Website</strong></td><td><a href="${ftEsc(directLink)}" target="_blank" rel="noopener">${ftEsc(directLink)}</a></td></tr>`);

    let steps = '';
    if (/admit/i.test(cat)) {
        steps = `<h2>Admit Card Kaise Download Karein?</h2><ol><li>Sabse pehle official website par jayein (neeche link diya hai).</li><li>Admit Card / Test Admit Card section kholein aur is exam ka link chunein.</li><li>Apna application number aur date of birth darj karein.</li><li>Submit karke apni exam date, shift aur centre details check karein.</li><li>Admit card download karke saaf printout nikaal lein — exam centre par printed copy aur original photo ID anivaarya hai.</li></ol>`;
    } else if (/result/i.test(cat)) {
        steps = `<h2>Result Kaise Check Karein?</h2><ol><li>Sabse pehle official website par jayein (neeche link diya hai).</li><li>Result section me is exam ka link kholein.</li><li>Apna roll number / application number aur date of birth darj karein.</li><li>Apna result screen par dekhein aur PDF/printout surakshit rakh lein.</li><li>Aage ki prakriya (document verification / next stage) ki jaankari official notice me dhyaan se padhein.</li></ol>`;
    } else if (/answer/i.test(cat)) {
        steps = `<h2>Answer Key Kaise Download Karein?</h2><ol><li>Sabse pehle official website par jayein (neeche link diya hai).</li><li>Answer Key section me is exam ka link kholein.</li><li>Login details (application number / date of birth) darj karein.</li><li>Apni answer key aur response sheet download karein.</li><li>Kisi prashn par aapatti ho to objection ki prakriya aur antim tithi official notice me dekhein.</li></ol>`;
    } else {
        steps = `<h2>Ye Update Kaise Dekhein?</h2><ol><li>Sabse pehle official website par jayein (neeche link diya hai).</li><li>Is update se sambandhit section/notification kholein.</li><li>Saari jaankari aur nirdesh dhyaan se padhein.</li><li>Zarurat pade to notification ka PDF/printout surakshit rakh lein.</li></ol>`;
    }

    const linkBlock = directLink
        ? `<h2>महत्वपूर्ण लिंक</h2><p>👉 <a href="${ftEsc(directLink)}" target="_blank" rel="noopener"><strong>${ftEsc(title)} — Official Website</strong></a></p>`
        : '';

    return `<p>${ftEsc(shortInfo || title)}</p>`
        + (org ? `<p><strong>${ftEsc(org)}</strong> ne ye update jaari kiya hai. Candidates se anurodh hai ki ve neeche di gayi jaankari dhyaan se padhein aur aage ki prakriya sirf official website se hi puri karein.</p>` : `<p>Candidates se anurodh hai ki ve neeche di gayi jaankari dhyaan se padhein aur aage ki prakriya sirf official website se hi puri karein.</p>`)
        + `<h2>मुख्य जानकारी (Overview)</h2><table><tbody>${rows.join('')}</tbody></table>`
        + steps
        + linkBlock
        + `<p><em>Note: Sabse sahi aur antim jaankari ke liye official website par jaari notification hi maanya hoga. StudyGyaan par hum aapko har naye update ki khabar sabse pehle dete rahenge.</em></p>`;
}

/** Ek doc ke liye update plan; null = chhoona nahi hai. */
function planUpdate(d) {
    if (!d || d.status !== 'published') return null;
    if (ftWordCount(d.articleHtml) >= 100) return null; // pehle se article hai
    if (!d.title) return null;
    const articleHtml = buildFallbackFastTrackArticleHtml({
        title: d.title,
        org: d.org || '',
        category: d.category || '',
        updateDate: d.updateDate || '',
        shortInfo: d.shortInfo || d.description || '',
        directLink: d.directLink || '',
    });
    const update = { articleHtml, articleBackfilledAt: new Date().toISOString() };
    if (!String(d.description || '').trim() && String(d.shortInfo || '').trim()) {
        update.description = d.shortInfo;
    }
    return update;
}

async function main() {
    const apply = process.argv.includes('--apply');
    const limIdx = process.argv.indexOf('--limit');
    const limit = limIdx >= 0 ? Math.max(1, parseInt(process.argv[limIdx + 1], 10) || 50) : 50;

    const admin = require('firebase-admin');
    const raw = process.env.SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('SERVICE_ACCOUNT_JSON secret missing.');
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
    const db = admin.firestore();

    const snap = await db.collection('fast_track').where('status', '==', 'published').get();
    const todo = [];
    for (const doc of snap.docs) {
        const plan = planUpdate(doc.data());
        if (plan) todo.push({ id: doc.id, ref: doc.ref, data: doc.data(), plan });
    }
    console.log(`Published fast_track: ${snap.size}, khaali article wale: ${todo.length}, is run me: ${Math.min(limit, todo.length)} (${apply ? 'APPLY' : 'DRY-RUN'})`);

    const batch = todo.slice(0, limit);
    for (const t of batch.slice(0, 5)) {
        console.log(`  - ${t.id} | ${t.data.title} | naya article ${ftWordCount(t.plan.articleHtml)} words`);
    }
    if (!apply) { console.log('DRY-RUN khatam — kuch likha nahi gaya. Asal ke liye --apply.'); return; }

    const backupPath = path.join(__dirname, `backfill-backup-${new Date().toISOString().slice(0, 10)}.json`);
    const backup = batch.map(t => ({ id: t.id, articleHtml: t.data.articleHtml || '', description: t.data.description || '' }));
    fs.writeFileSync(backupPath, JSON.stringify(backup, null, 1));
    console.log(`Backup: ${backupPath} (${backup.length} docs)`);

    let done = 0, failed = 0;
    for (const t of batch) {
        try { await t.ref.update(t.plan); done++; }
        catch (e) { console.error(`FAIL ${t.id}: ${e.message}`); failed++; }
    }
    console.log(`Natija: bhare=${done} fail=${failed} bache=${todo.length - done}`);
    if (failed > 0) process.exitCode = 1;
}

if (require.main === module) {
    main().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
}

module.exports = { buildFallbackFastTrackArticleHtml, planUpdate, ftWordCount };
