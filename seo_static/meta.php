<?php
/**
 * meta.php — 🤖 BOT SEO RENDERER v2 (StudyGyaan, 100% free — koi Google service nahi)
 * =================================================================================
 * .htaccess SAB crawlers (Googlebot, Bingbot, AhrefsSiteAudit, Semrush, WhatsApp,
 * Facebook, Telegram...) ko yahan bhejta hai. Ye file GitHub Actions ke banaye
 * seo-meta-*.json se turant clean static HTML deta hai — ZERO JavaScript:
 *
 *   - /job/...       → poora article + JobPosting + FAQ schema (Google Jobs ready!)
 *   - /update/...    → poora article + NewsArticle + FAQ schema
 *   - /blog|/test|/course|/material|/web-stories/... → per-page title/desc/canonical
 *   - listing pages  → /govt-jobs, /exam-calendar, hub pages etc. (seo-meta-pages.json)
 *   - baaki          → title/description/image preview
 *
 * Health-Score fix pack (Ahrefs):
 *   - Har URL ka sahi canonical + meta description (missing-description fix)
 *   - Real 404 for deleted/unknown detail URLs (soft-404 fix)
 *   - Footer/header me internal links har page pe (orphan + no-outgoing-links fix)
 *   - JSON-LD me </script> breakout escape (broken-JS fix)
 *   - Corrupt/missing JSON pe 5xx nahi — graceful fallback
 *
 * Normal users kabhi yahan nahi aate — unhe React app milti hai.
 */

$SITE = 'https://studygyaan.in';
$DEFAULT_TITLE = 'StudyGyaan - Free Study Material, Govt Jobs & Mock Tests ' . date('Y');
$DEFAULT_DESC = 'StudyGyaan पर पाएं Latest Sarkari Naukri, Free PDF Notes, Online Mock Tests, Admit Card, Result और Premium Study Material। SSC, Railway, Bank, Police Exam की सबसे बेहतर तैयारी।';
$DEFAULT_IMG = $SITE . '/og-image.jpg';

// ---------- path nikalo ----------
$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
// Hindi/unicode slugs percent-encoded aate hain — JSON keys raw UTF-8 me hain
$uri = urldecode($uri ?? '/');
$path = rtrim($uri, '/');
if ($path === '' || $path === '') $path = '/';
// double slashes normalize
$path = preg_replace('#/{2,}#', '/', $path);
if ($path === '') $path = '/';

$segments = array_values(array_filter(explode('/', trim($path, '/')), function ($s) { return $s !== ''; }));
$first = strtolower($segments[0] ?? '');
$isDetail = count($segments) >= 2 && trim($segments[1]) !== '';

// ---------- Legacy/alias paths → 301 canonical path ----------
// (Ahrefs/Google ke liye duplicate URL paths ek canonical URL pe consolidate)
$redirectMap = [
    'fasttrack'       => 'update',
    'fast-track'      => 'update',
    'updates'         => 'update',
    'blogs'           => 'blog',
    'tests'           => 'test',
    'mock-test'       => 'test',
    'mock-tests'      => 'test',
    'courses'         => 'course',
    'materials'       => 'material',
    'study-material'  => 'material',
    'study-materials' => 'material',
    'web-story'       => 'web-stories',
    'story'           => 'web-stories',
    'stories'         => 'web-stories',
];
if (isset($redirectMap[$first])) {
    if ($isDetail) {
        // Detail alias: /blogs/<slug> -> /blog/<slug> waghera (asal istemal yahi hai)
        $newSegments = array_merge([$redirectMap[$first]], array_slice($segments, 1));
        header('Location: ' . $SITE . '/' . implode('/', $newSegments), true, 301);
        exit;
    }
    // Bare alias (bina slug): sirf tab redirect karo jab target khud ek asal
    // listing page ho. Pehle /courses -> /course (404) aur /updates -> /update
    // (404) jaisi tooti chains banti thi (Ahrefs audit 2026-11-06: Broken redirect).
    $bareRedirectMap = [
        'blogs'           => 'blog',
        'tests'           => 'test',
        'mock-test'       => 'test',
        'mock-tests'      => 'test',
        'web-story'       => 'web-stories',
        'story'           => 'web-stories',
        'stories'         => 'web-stories',
        'updates'         => 'results',
        'materials'       => 'free-study-material',
        'study-material'  => 'free-study-material',
        'study-materials' => 'free-study-material',
    ];
    if (isset($bareRedirectMap[$first])) {
        header('Location: ' . $SITE . '/' . $bareRedirectMap[$first], true, 301);
        exit;
    }
    // 'courses' bare par redirect NAHI — woh khud asal listing hai (neeche
    // render hoga). 'fasttrack'/'fast-track' bare ko .htaccess pehle hi
    // /govt-jobs bhej deta hai, isliye yahan kabhi aata hi nahi.
}

// ---------- Stale single-segment URLs → live hub (GSC canonical samples, 13 Nov 2026) ----------
// /result aur /handwritten-premium bot ko 404 dete the — na sitemap me hain, na seo-meta me;
// asal live routes /results aur /premium-notes hain (bot 200, 13 Nov verify). Bot-only 301:
// aam users ko React app milti hai, unpar koi asar nahi. (GSC issue ke 2 sample URLs isi se band honge.)
$staleRedirect = ['result' => 'results', 'handwritten-premium' => 'premium-notes'];
if (!$isDetail && isset($staleRedirect[$first])) {
    header('Location: ' . $SITE . '/' . $staleRedirect[$first], true, 301);
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-LiteSpeed-Cache-Control: no-cache');
    exit;
}

// ---------- Legacy: bare /course -> asal listing /courses ----------
if ($path === '/course') {
    header('Location: ' . $SITE . '/courses', true, 301);
    exit;
}

// ---------- collection aliases → kaunsi JSON file ----------
// 'job' = detail (jobs json) | 'jobs' = hub pages (pages json) — dono alag hain!
$detailAlias = [
    'job'             => 'jobs',
    'update'          => 'updates',
    'blog'            => 'pages',
    'test'            => 'pages',
    'course'          => 'pages',
    'ebook'           => 'pages',
    'pdf'             => 'pages',
    'material'        => 'pages',
    'notice'          => 'pages',
    'web-stories'     => 'stories',
];

$entry = null;
if ($isDetail && isset($detailAlias[$first])) {
    $kind = $detailAlias[$first];
    $file = $kind === 'jobs'
        ? __DIR__ . '/seo-meta-jobs.json'
        : ($kind === 'updates'
            ? __DIR__ . '/seo-meta-updates.json'
            : ($kind === 'stories'
                ? __DIR__ . '/seo-meta-stories.json'
                : __DIR__ . '/seo-meta-pages.json'));
} else {
    // listing / static pages bhi pages JSON me se mil sakti hain (/govt-jobs, /exam-calendar...)
    $file = __DIR__ . '/seo-meta-pages.json';
}

$jsonOk = false;
if ($file && is_readable($file)) {
    $raw = file_get_contents($file);
    // JSON_INVALID_UTF8_SUBSTITUTE: lone-surrogate/invalid UTF-8 pe NULL ki
    // jagah substitute — warna ek kharab char POORI file ko null kar deta hai
    // (2026-10-07 incident: stories json ka lone surrogate → saare stories 404)
    $flags = defined('JSON_INVALID_UTF8_SUBSTITUTE') ? JSON_INVALID_UTF8_SUBSTITUTE : 0;
    $data = $raw ? json_decode($raw, true, 512, $flags) : null;
    if (is_array($data)) {
        $jsonOk = true;
        $entry = $data[$path] ?? null;
        if (!$entry && $path !== '/') {
            // Generator key-format guard: purani JSON me key me trailing slash/space
            // ho to trimmed variant retry karo (sirf fallback — normal path same hai)
            $alt = '/' . trim($path, " \t\n\r\0\x0B/");
            if ($alt !== $path) $entry = $data[$alt] ?? null;
        }
    }
    // corrupt/empty JSON → $entry null hi rahega, 5xx nahi aayega
}

// ---------- /jobs/<slug>: category hub hai ya job-detail ki nakli copy? ----------
// /jobs/<category> asal hub pages hain (footer se jude hue). Lekin
// /jobs/<job-slug> /job/<slug> ki duplicate copy bankar generic title ke
// saath khulta tha (Ahrefs 2026-11-06: 58 duplicate pages). Asal job maujood
// ho to canonical /job/ pate par 301; na category na job ho to asli 404
// (neeche wala soft-404 logic sambhalega).
$jobHubCategories = ['10th-pass', '12th-pass', 'graduate', 'diploma', 'iti',
    'engineering', 'teaching', 'ssc', 'railway', 'banking', 'police', 'defence',
    'upsc', 'up', 'rajasthan', 'mp', 'bihar', 'maharashtra'];
$forceUnknownPath = false;
if ($first === 'jobs' && $isDetail) {
    $jobSlug = $segments[1];
    if (!in_array(strtolower($jobSlug), $jobHubCategories, true)) {
        $jobsFile = __DIR__ . '/seo-meta-jobs.json';
        $jflags = defined('JSON_INVALID_UTF8_SUBSTITUTE') ? JSON_INVALID_UTF8_SUBSTITUTE : 0;
        $jobsData = is_readable($jobsFile)
            ? json_decode((string)file_get_contents($jobsFile), true, 512, $jflags)
            : null;
        if (is_array($jobsData) && isset($jobsData['/job/' . $jobSlug])) {
            header('Location: ' . $SITE . '/job/' . $jobSlug, true, 301);
            header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
            header('X-LiteSpeed-Cache-Control: no-cache');
            exit;
        }
        $entry = null;
        $forceUnknownPath = true;
    }
}

// ---------- Legacy document-ID URL → current slug canonical (301) ----------
// SEO metadata generation records aliases for active blog/story docs. Validate
// the target locally so generated JSON can never create an open redirect.
if (is_array($entry) && !empty($entry['redirect'])) {
    $target = (string)$entry['redirect'];
    if (preg_match('~^/(blog|web-stories|job)/[^/?#\r\n]+$~uD', $target)) {
        header('Location: ' . $SITE . $target, true, 301);
        // Uniform policy: bot ka KOI jawab cache nahi (slug-alias badle to stale 301 ka risk zero)
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        header('X-LiteSpeed-Cache-Control: no-cache');
        exit;
    }
}

// ---------- values ----------
$title = $entry['t'] ?? $DEFAULT_TITLE;
$desc = $entry['d'] ?? $DEFAULT_DESC;
$img = $entry['img'] ?? $DEFAULT_IMG;
$ogType = $entry['type'] ?? 'website';
$canonical = $SITE . ($path === '/' ? '' : $path);
// /tools asal me directory hai — asal URL trailing slash wala hai aur
// sitemap me bhi wahi hai; bina slash wala canonical 301 par jaata tha.
if ($path === '/tools') $canonical .= '/';
$content = $entry['content'] ?? '';
$ld = $entry['ld'] ?? [];

$h = function ($s) { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); };

// ---------- 🧭 Extra schema: Home = Organization + WebSite · Detail = BreadcrumbList ----------
// (Google rich-results signals: clear entity + site structure)
$extraLd = [];
if ($path === '/') {
    $extraLd[] = [
        '@context' => 'https://schema.org',
        '@type' => 'Organization',
        'name' => 'StudyGyaan',
        'url' => $SITE,
        'logo' => $SITE . '/logo.png',
    ];
    $extraLd[] = [
        '@context' => 'https://schema.org',
        '@type' => 'WebSite',
        'name' => 'StudyGyaan',
        'url' => $SITE,
        'inLanguage' => 'hi',
        'publisher' => ['@type' => 'Organization', 'name' => 'StudyGyaan', 'url' => $SITE],
    ];
} else {
    $sectionMap = [
        'job'         => ['/govt-jobs', 'Govt Jobs'],
        'jobs'        => ['/govt-jobs', 'Govt Jobs'],
        'update'      => ['/results', 'Results & Updates'],
        'blog'        => ['/blog', 'Blog'],
        'test'        => ['/test', 'Mock Tests'],
        'material'    => ['/free-study-material', 'Free Study Material'],
        'pdf'         => ['/free-study-material', 'Free Study Material'],
        'ebook'       => ['/e-books', 'E-Books'],
        'web-stories' => ['/web-stories', 'Web Stories'],
    ];
    $seg1 = strtolower($segments[0] ?? '');
    $items = [['@type' => 'ListItem', 'position' => 1, 'name' => 'Home', 'item' => $SITE]];
    $pos = 2;
    if (isset($sectionMap[$seg1]) && $path !== $sectionMap[$seg1][0]) {
        $items[] = ['@type' => 'ListItem', 'position' => 2, 'name' => $sectionMap[$seg1][1], 'item' => $SITE . $sectionMap[$seg1][0]];
        $pos = 3;
    }
    $items[] = ['@type' => 'ListItem', 'position' => $pos, 'name' => $title, 'item' => $canonical];
    $extraLd[] = ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => $items];

    // 🎓 Course pages → Course schema (rich results: provider + offer)
    if ($seg1 === 'course') {
        $extraLd[] = [
            '@context' => 'https://schema.org',
            '@type' => 'Course',
            'name' => $title,
            'description' => function_exists('mb_substr') ? mb_substr((string)$desc, 0, 500) : substr((string)$desc, 0, 500),
            'url' => $canonical,
            'inLanguage' => 'hi',
            'provider' => ['@type' => 'Organization', 'name' => 'StudyGyaan', 'sameAs' => $SITE],
            'offers' => [
                '@type' => 'Offer',
                'priceCurrency' => 'INR',
                'availability' => 'https://schema.org/InStock',
            ],
        ];
    }
}
$allLd = array_merge(is_array($ld) ? $ld : [], $extraLd);

// 🛑 SOFT-404 KILLER: unknown paths without an SEO entry get a real 404.
// Known SPA routes and /jobs/<hub> remain valid; JSON failures never mass-404.
// 🧊 CACHE-KILLER (25-Oct-2026 proof: x-litespeed-cache:hit par stale bot-404):
//    LiteSpeed page-cache PLAIN `Cache-Control: no-store` ko ignore karke 404
//    chipka leta hai. `X-LiteSpeed-Cache-Control: no-cache` uska ASLI header
//    hai — ye lagao to bot response KABHI cache nahi hoga (Cloudflare/browsers
//    ke liye full no-cache set bhi saath me).
$spaRoutes = [
    'search', 'redirect', 'success', 'govt-jobs', 'exam-calendar', 'jobs',
    'admit-card', 'results', 'answer-key', 'syllabus', 'blog', 'test',
    'mock-tests', 'free-study-material', 'e-books', 'premium-notes',
    'my-courses', 'manual-payment', 'web-stories', 'all-stories', 'fasttrack',
    'privacy-policy', 'terms-conditions', 'refund-cancellation-policy',
    'shipping-policy', 'contact-us', 'about-us', 'disclaimer',
    'secret-admin', 'write-blog-secret', 'admin-stories-secret',
    'tools', 'courses', 'notice-board',
];
$isKnownSpaRoute = !$isDetail && in_array($first, $spaRoutes, true);
$isHubPath = $isDetail && $first === 'jobs' && !$forceUnknownPath;
$isUnknownPath = $forceUnknownPath || (!$entry && $jsonOk && $path !== '/' && !$isKnownSpaRoute && !$isHubPath);
if ($isUnknownPath) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex, nofollow');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-LiteSpeed-Cache-Control: no-cache');
    header('Pragma: no-cache');
    header('Expires: Wed, 11 Jan 1984 05:00:00 GMT');
    ?>
<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="utf-8">
<title>404 - Page Not Found | StudyGyaan</title>
<meta name="robots" content="noindex, nofollow">
</head>
<body>
<h1>404 — Ye page maujood nahi hai</h1>
<p><a href="<?= $h($SITE) ?>">StudyGyaan.in Home</a> | <a href="<?= $h($SITE) ?>/govt-jobs">Latest Govt Jobs</a></p>
</body>
</html>
    <?php
    exit;
}

header('Content-Type: text/html; charset=utf-8');
// Bot HTML DYNAMIC hai (roz deploy hota hai) — edge-cache me 5 min bhi stale
// snapshot ka risk hai (Oct-24 incident: stale cached 404). Kabhi cache mat karo.
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('X-LiteSpeed-Cache-Control: no-cache');
header('Pragma: no-cache');
header('Expires: Wed, 11 Jan 1984 05:00:00 GMT');
if (!$entry) { http_response_code(200); } // homepage/listing → generic meta, 200
?>
<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= $h($title) ?></title>
<meta name="description" content="<?= $h($desc) ?>">
<link rel="canonical" href="<?= $h($canonical) ?>">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="alternate" type="application/rss+xml" title="StudyGyaan RSS" href="<?= $h($SITE) ?>/rss.xml">
<meta property="og:site_name" content="StudyGyaan">
<meta property="og:type" content="<?= $h($ogType) ?>">
<meta property="og:title" content="<?= $h($title) ?>">
<meta property="og:description" content="<?= $h($desc) ?>">
<meta property="og:url" content="<?= $h($canonical) ?>">
<meta property="og:image" content="<?= $h($img) ?>">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="<?= $h($title) ?>">
<meta name="twitter:description" content="<?= $h($desc) ?>">
<meta name="twitter:image" content="<?= $h($img) ?>">
<?php foreach ($allLd as $schema): ?>
<script type="application/ld+json"><?= json_encode($schema, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) ?></script>
<?php endforeach; ?>
</head>
<body>
<header>
  <a href="<?= $h($SITE) ?>"><strong>StudyGyaan</strong></a> —
  <a href="<?= $h($SITE) ?>/govt-jobs">Govt Jobs</a> |
  <a href="<?= $h($SITE) ?>/test">Mock Tests</a> |
  <a href="<?= $h($SITE) ?>/blog">Blog</a> |
  <a href="<?= $h($SITE) ?>/web-stories">Web Stories</a>
</header>
<main>
<article>
<h1><?= $h($title) ?></h1>
<?php if ($content): ?>
<?= $content /* hamara apna Firestore article HTML — trusted */ ?>
<?php else: ?>
<p><?= $h($desc) ?></p>
<?php endif; ?>
<p><a href="<?= $h($canonical) ?>">Read on StudyGyaan.in →</a></p>
</article>
</main>
<footer>
  <p><strong>StudyGyaan — Free Exam Preparation</strong></p>
  <p>
    <a href="<?= $h($SITE) ?>">Home</a> |
    <a href="<?= $h($SITE) ?>/govt-jobs">Latest Govt Jobs</a> |
    <a href="<?= $h($SITE) ?>/exam-calendar">Exam Calendar</a> |
    <a href="<?= $h($SITE) ?>/results">Results</a> |
    <a href="<?= $h($SITE) ?>/admit-card">Admit Cards</a> |
    <a href="<?= $h($SITE) ?>/answer-key">Answer Keys</a> |
    <a href="<?= $h($SITE) ?>/syllabus">Syllabus</a>
  </p>
  <p>
    <a href="<?= $h($SITE) ?>/test">Free Mock Tests</a> |
    <a href="<?= $h($SITE) ?>/blog">Blog</a> |
    <a href="<?= $h($SITE) ?>/web-stories">Web Stories</a> |
    <a href="<?= $h($SITE) ?>/free-study-material">Free Study Material</a> |
    <a href="<?= $h($SITE) ?>/e-books">E-Books</a> |
    <a href="<?= $h($SITE) ?>/premium-notes">Premium Notes</a> |
    <a href="<?= $h($SITE) ?>/tools">Sarkari Tools</a>
  </p>
  <p>
    <a href="<?= $h($SITE) ?>/jobs/10th-pass">10th Pass Jobs</a> |
    <a href="<?= $h($SITE) ?>/jobs/12th-pass">12th Pass Jobs</a> |
    <a href="<?= $h($SITE) ?>/jobs/graduate">Graduate Jobs</a> |
    <a href="<?= $h($SITE) ?>/jobs/railway">Railway Jobs</a> |
    <a href="<?= $h($SITE) ?>/jobs/ssc">SSC Jobs</a> |
    <a href="<?= $h($SITE) ?>/jobs/banking">Bank Jobs</a> |
    <a href="<?= $h($SITE) ?>/jobs/police">Police Jobs</a>
  </p>
  <p>&copy; StudyGyaan.in — Sarkari Naukri &amp; Exam Preparation</p>
  <?php
  // 🕸️ SEO-NAV: latest detail pages ke static inbound links (orphan-pages fix)
  $navFile = __DIR__ . '/seo-nav.json';
  $nav = is_readable($navFile) ? json_decode((string)file_get_contents($navFile), true) : null;
  if (is_array($nav)): ?>
  <nav aria-label="Latest on StudyGyaan">
    <?php
    $navRows = [
      'Latest Govt Jobs'   => $nav['jobs'] ?? [],
      'Latest Updates'     => $nav['updates'] ?? [],
      'Free Mock Tests'    => $nav['tests'] ?? [],
      'Free Study Material'=> $nav['materials'] ?? [],
      'Web Stories'        => $nav['stories'] ?? [],
      'Premium Courses'    => $nav['courses'] ?? [],
    ];
    foreach ($navRows as $label => $links): if (!is_array($links) || !$links) continue; ?>
    <p><strong><?= $h($label) ?>:</strong>
      <?php foreach ($links as $l): if (!is_array($l) || empty($l['u'])) continue; ?>
      <a href="<?= $h($SITE . $l['u']) ?>"><?= $h($l['t'] ?? $l['u']) ?></a> ·
      <?php endforeach; ?>
    </p>
    <?php endforeach; ?>
  </nav>
  <?php endif; ?>
</footer>
</body>
</html>
