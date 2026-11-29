import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_html/flutter_html.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../core/widgets.dart';
import '../data/models.dart';
import '../data/repository.dart';
import '../data/user_store.dart';

enum ContentKind { blog, update, job }

extension ContentKindX on ContentKind {
  String get collection {
    switch (this) {
      case ContentKind.blog:
        return Repo.blogs;
      case ContentKind.update:
        return Repo.updates;
      case ContentKind.job:
        return Repo.jobs;
    }
  }

  String get title {
    switch (this) {
      case ContentKind.blog:
        return 'Blogs';
      case ContentKind.update:
        return 'Fast Track';
      case ContentKind.job:
        return 'Govt Jobs';
    }
  }

  String get sitePath {
    switch (this) {
      case ContentKind.blog:
        return 'blog';
      case ContentKind.update:
        return 'update';
      case ContentKind.job:
        return 'job';
    }
  }
}

/// Job ki lastDate string ko DateTime me badlo — formats bohot tarah ke
/// aate hain ('28 Nov 2025', '04/12/2026', '2026-12-28', ISO...). Kuch
/// samajh na aaye to null — caller use sabse neeche rakhta hai.
DateTime? _parseJobDate(String raw) {
  var s = raw.trim();
  if (s.isEmpty) return null;
  final iso = DateTime.tryParse(s);
  if (iso != null) return iso;
  // String ke andar pehla date-jaisa hissa nikalo (prefix text hata kar).
  final m = RegExp(
    r'(\d{1,2}\s*[A-Za-z]{3,9}\.?\s*\d{2,4}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2})',
  ).firstMatch(s);
  if (m != null) s = m.group(0)!.trim();
  final iso2 = DateTime.tryParse(s);
  if (iso2 != null) return iso2;
  // dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy
  var parts = s.split(RegExp(r'[/\-.]')).map((e) => e.trim()).toList();
  if (parts.length == 3) {
    final a = int.tryParse(parts[0]);
    final b = int.tryParse(parts[1]);
    final c = int.tryParse(parts[2]);
    if (a != null && b != null && c != null) {
      final y = c < 100 ? 2000 + c : c;
      // Pehla hissa 12 se bada = din pehle wala format; warna bhi dd/mm
      // hi Bharat me aam hai, isiliye default din-pehle.
      final dt = DateTime(y, b, a);
      if (dt.month == b && dt.day == a) return dt;
      final dt2 = DateTime(y, a, b);
      if (dt2.month == a && dt2.day == b) return dt2;
    }
  }
  // '28 Nov 2025' / '28 November 2025' / 'Nov 28, 2025'
  const months = {
    'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
    'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12,
  };
  final words =
      s.toLowerCase().replaceAll(',', ' ').split(RegExp(r'\s+'));
  int? day, month, year;
  for (final w in words) {
    final n = int.tryParse(w);
    if (n != null) {
      if (n > 31 && year == null) {
        year = n;
      } else if (day == null) {
        day = n;
      } else if (year == null) {
        year = n < 100 ? 2000 + n : n;
      }
      continue;
    }
    for (final e in months.entries) {
      if (w.startsWith(e.key)) month = e.value;
    }
  }
  if (day != null && month != null && year != null) {
    final dt = DateTime(year, month, day);
    if (dt.month == month && dt.day == day) return dt;
  }
  return null;
}

/// DateTime ko '12 Nov 2026' jaisi chhoti string me (intl package bina).
String _fmtDate(DateTime d) {
  const mn = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return '${d.day} ${mn[d.month - 1]} ${d.year}';
}

// ---------------- LIST ----------------

/// Stateful sirf isliye: Jobs list me category filter chips ka
/// selection yaad rakhna hai. Constructor pehle jaisa hi hai.
class ContentListScreen extends StatefulWidget {
  final ContentKind kind;
  const ContentListScreen({super.key, required this.kind});

  @override
  State<ContentListScreen> createState() => _ContentListScreenState();
}

class _ContentListScreenState extends State<ContentListScreen> {
  String _filter = 'All';
  String _query = '';
  bool _endingSoon = false;
  final TextEditingController _searchCtl = TextEditingController();

  @override
  void dispose() {
    _searchCtl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.kind.title)),
      body: switch (widget.kind) {
        ContentKind.job => _jobList(),
        ContentKind.update => _updateFeed(),
        ContentKind.blog => _articleList(),
      },
    );
  }

  Widget _articleList() {
    final kind = widget.kind;
    return StreamBuilder<List<ArticleItem>>(
      stream: Repo.streamLatest(kind.collection, 50, ArticleItem.fromDoc),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const LoadingView();
        }
        if (snap.hasError) {
          return ErrorView(message: 'Load nahi hua: ${snap.error}');
        }
        final items = snap.data ?? [];
        if (items.isEmpty) {
          return const EmptyView(message: 'Abhi kuch nahi hai');
        }
        return ListView.builder(
          itemCount: items.length,
          itemBuilder: (context, i) {
            final a = items[i];
            return ContentTile(
              image: a.image,
              title: a.title,
              subtitle: a.category,
              icon: Icons.article,
              date: timeAgo(a.date),
              trailing: BookmarkButton(
                entry: BookmarkEntry(
                  kind: kind == ContentKind.blog ? 'blog' : 'update',
                  id: a.id,
                  title: a.title,
                  image: a.image,
                  ts: DateTime.now(),
                ),
              ),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => ArticleScreen(kind: kind, id: a.id),
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _jobList() {
    return StreamBuilder<List<JobItem>>(
      stream: Repo.streamLatest(Repo.jobs, 50, JobItem.fromDoc),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const LoadingView();
        }
        if (snap.hasError) {
          return ErrorView(message: 'Load nahi hua: ${snap.error}');
        }
        final items = snap.data ?? [];
        if (items.isEmpty) {
          return const EmptyView(message: 'Abhi koi job nahi hai');
        }
        // Filter chips asal data ki categories se bante hain (All + har
        // alag category) — koi nakli taxonomy nahi.
        final cats = <String>[
          'All',
          ...{
            for (final j in items)
              if (j.category.trim().isNotEmpty) j.category.trim(),
          },
        ];
        var shown = _filter == 'All'
            ? List<JobItem>.of(items)
            : items.where((j) => j.category.trim() == _filter).toList();
        // Search: pehle se load hue items par hi client-side filter
        // (title + org, case-insensitive) — koi extra query nahi.
        final q = _query.trim().toLowerCase();
        if (q.isNotEmpty) {
          shown = shown
              .where(
                (j) =>
                    j.title.toLowerCase().contains(q) ||
                    j.org.toLowerCase().contains(q),
              )
              .toList();
        }
        // Ending Soon: lastDate parse karke sabse pehle khatm hone wali
        // upar. Parse na ho to woh item sabse neeche — crash kabhi nahi.
        if (_endingSoon) {
          final order = List<int>.generate(shown.length, (i) => i);
          order.sort((a, b) {
            final da = _parseJobDate(shown[a].lastDate);
            final db = _parseJobDate(shown[b].lastDate);
            if (da == null && db == null) return a.compareTo(b);
            if (da == null) return 1;
            if (db == null) return -1;
            final c = da.compareTo(db);
            return c != 0 ? c : a.compareTo(b);
          });
          shown = [for (final i in order) shown[i]];
        }
        return Column(
          children: [
            _searchBar(),
            _sortRow(),
            if (cats.length > 1) _chipRail(cats),
            Expanded(
              child: shown.isEmpty
                  ? EmptyView(
                      message: q.isNotEmpty
                          ? 'Search se kuch nahi mila'
                          : 'Is category me abhi koi job nahi hai',
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.only(top: 4, bottom: 10),
                      itemCount: shown.length,
                      itemBuilder: (context, i) {
                        final j = shown[i];
                        return JobCard(
                          job: j,
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => JobDetailScreen(id: j.id),
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        );
      },
    );
  }

  Widget _chipRail(List<String> cats) {
    return SizedBox(
      height: 52,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
        itemCount: cats.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final c = cats[i];
          return ChoiceChip(
            label: Text(c),
            selected: _filter == c,
            onSelected: (_) => setState(() => _filter = c),
          );
        },
      ),
    );
  }

  Widget _searchBar() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      child: TextField(
        controller: _searchCtl,
        onChanged: (v) => setState(() => _query = v),
        textInputAction: TextInputAction.search,
        decoration: InputDecoration(
          hintText: 'Search recruitment, post, department...',
          prefixIcon: const Icon(Icons.search),
          suffixIcon: _query.isEmpty
              ? null
              : IconButton(
                  icon: const Icon(Icons.close),
                  onPressed: () {
                    _searchCtl.clear();
                    setState(() => _query = '');
                  },
                ),
          isDense: true,
        ),
      ),
    );
  }

  Widget _sortRow() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
      child: Row(
        children: [
          ChoiceChip(
            label: const Text('Latest'),
            selected: !_endingSoon,
            onSelected: (_) => setState(() => _endingSoon = false),
          ),
          const SizedBox(width: 8),
          ChoiceChip(
            label: const Text('Ending Soon'),
            selected: _endingSoon,
            onSelected: (_) => setState(() => _endingSoon = true),
          ),
        ],
      ),
    );
  }

  /// Fast Track — Stitch feed style: rang-biranga category tag,
  /// headline, chhota excerpt, samay aur pehla official link button.
  Widget _updateFeed() {
    return StreamBuilder<List<ArticleItem>>(
      stream: Repo.streamLatest(Repo.updates, 50, ArticleItem.fromDoc),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const LoadingView();
        }
        if (snap.hasError) {
          return ErrorView(message: 'Load nahi hua: ${snap.error}');
        }
        final items = snap.data ?? [];
        if (items.isEmpty) {
          return const EmptyView(message: 'Abhi kuch nahi hai');
        }
        return ListView.builder(
          padding: const EdgeInsets.only(top: 6, bottom: 10),
          itemCount: items.length,
          itemBuilder: (context, i) => _UpdateTile(article: items[i]),
        );
      },
    );
  }
}

/// Ek Fast Track update ka feed card (rang-patti + tag + headline).
class _UpdateTile extends StatelessWidget {
  final ArticleItem article;
  const _UpdateTile({required this.article});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final a = article;
    final accent = tagAccent(a.category.isNotEmpty ? a.category : a.title);
    final store = context.watch<UserStore>();
    final entry = BookmarkEntry(
      kind: 'update',
      id: a.id,
      title: a.title,
      image: a.image,
      ts: DateTime.now(),
    );
    final saved = store.isBookmarked(entry.kind, entry.id);
    final firstLink = a.links.isNotEmpty ? a.links.first : null;
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ArticleScreen(kind: ContentKind.update, id: a.id),
          ),
        ),
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(width: 4, color: accent),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 12, 10, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          if (a.category.isNotEmpty)
                            TagPill(label: a.category, color: accent),
                          const Spacer(),
                          Icon(
                            Icons.schedule_outlined,
                            size: 12.5,
                            color: scheme.outline,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            timeAgo(a.date),
                            style: TextStyle(
                              fontSize: 11.5,
                              color: scheme.outline,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        a.title,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.w700,
                          height: 1.3,
                        ),
                      ),
                      if (a.excerpt.isNotEmpty) ...[
                        const SizedBox(height: 5),
                        Text(
                          a.excerpt,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13,
                            height: 1.4,
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          if (firstLink != null)
                            FilledButton.tonal(
                              onPressed: () =>
                                  openExternal(context, firstLink.url),
                              style: FilledButton.styleFrom(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 13,
                                  vertical: 8,
                                ),
                                textStyle: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              child: Text(
                                firstLink.label.isEmpty
                                    ? 'Link kholo'
                                    : firstLink.label,
                              ),
                            ),
                          const Spacer(),
                          IconButton(
                            iconSize: 19,
                            visualDensity: VisualDensity.compact,
                            icon: Icon(
                              saved
                                  ? Icons.bookmark
                                  : Icons.bookmark_border,
                              color: saved
                                  ? scheme.primary
                                  : scheme.onSurfaceVariant,
                            ),
                            onPressed: () => store.toggleBookmark(entry),
                          ),
                          IconButton(
                            iconSize: 19,
                            visualDensity: VisualDensity.compact,
                            icon: Icon(
                              Icons.share_outlined,
                              color: scheme.onSurfaceVariant,
                            ),
                            onPressed: () => Share.share(
                              '${a.title}\nhttps://studygyaan.in',
                              subject: a.title,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ---------------- ARTICLE DETAIL (blog / update) ----------------

class ArticleScreen extends StatelessWidget {
  final ContentKind kind;
  final String id;
  const ArticleScreen({super.key, required this.kind, required this.id});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(kind.title)),
      body: FutureBuilder<ArticleItem?>(
        future: Repo.getDoc(kind.collection, id, ArticleItem.fromDoc),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingView();
          }
          if (snap.hasError || snap.data == null) {
            return const ErrorView(message: 'Ye page nahi khula');
          }
          return _body(context, snap.data!);
        },
      ),
    );
  }

  Widget _body(BuildContext context, ArticleItem a) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (a.image.isNotEmpty) ThumbImage(url: a.image, height: 200),
        const SizedBox(height: 12),
        if (a.category.isNotEmpty) ...[
          Align(
            alignment: Alignment.centerLeft,
            child: TagPill(label: a.category, color: tagAccent(a.category)),
          ),
          const SizedBox(height: 8),
        ],
        Text(
          a.title,
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 6),
        Text(
          [a.category, a.author, timeAgo(a.date)]
              .where((e) => e.isNotEmpty)
              .join(' • '),
          style: TextStyle(color: Theme.of(context).colorScheme.outline),
        ),
        const SizedBox(height: 12),
        if (a.html.isNotEmpty)
          Html(
            data: a.html,
            onLinkTap: (url, _, __) {
              openExternal(context, url);
            },
          )
        else if (a.excerpt.isNotEmpty)
          Text(
            a.excerpt,
            style: const TextStyle(fontSize: 16, height: 1.6),
          ),
        if (a.videoId.isNotEmpty) ...[
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: () => openExternal(
              context,
              'https://www.youtube.com/watch?v=${a.videoId}',
            ),
            icon: const Icon(Icons.play_circle_outline),
            label: const Text('Video dekho'),
          ),
        ],
        for (final l in a.links) ...[
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () => openExternal(context, l.url),
            icon: const Icon(Icons.open_in_new),
            label: Text(l.label.isEmpty ? 'Link kholo' : l.label),
          ),
        ],
        if (a.faqs.isNotEmpty) ...[
          const SizedBox(height: 16),
          const Text(
            'FAQs',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
          ),
          for (final f in a.faqs)
            ExpansionTile(
              title: Text(f.q),
              children: [
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: Text(f.a),
                  ),
                ),
              ],
            ),
        ],
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => Share.share(
                  '${a.title}\nhttps://studygyaan.in',
                  subject: a.title,
                ),
                icon: const Icon(Icons.share),
                label: const Text('Share'),
              ),
            ),
            const SizedBox(width: 12),
            BookmarkButton(
              entry: BookmarkEntry(
                kind: kind == ContentKind.blog ? 'blog' : 'update',
                id: id,
                title: a.title,
                image: a.image,
                ts: DateTime.now(),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

// ---------------- JOB DETAIL ----------------

class JobDetailScreen extends StatelessWidget {
  final String id;
  const JobDetailScreen({super.key, required this.id});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Job Details')),
      body: FutureBuilder<JobItem?>(
        future: Repo.getDoc(Repo.jobs, id, JobItem.fromDoc),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingView();
          }
          if (snap.hasError || snap.data == null) {
            return const ErrorView(message: 'Ye job nahi khuli');
          }
          return _body(context, snap.data!);
        },
      ),
    );
  }

  Widget _body(BuildContext context, JobItem j) {
    final scheme = Theme.of(context).colorScheme;
    final subtitle = j.highlights.isNotEmpty ? j.highlights.first : j.org;
    final hasOverview = j.qualification.trim().isNotEmpty ||
        j.salary.trim().isNotEmpty ||
        j.location.trim().isNotEmpty ||
        j.lastDate.trim().isNotEmpty ||
        j.examDate.trim().isNotEmpty;
    final hasLinks = j.applyLink.isNotEmpty ||
        j.notifLink.isNotEmpty ||
        j.siteLink.isNotEmpty ||
        j.videoId.isNotEmpty;
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // Upar: org tag + category tag (Stitch detail header).
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  if (j.org.isNotEmpty)
                    TagPill(label: j.org, color: tagAccent(j.org)),
                  if (j.category.isNotEmpty)
                    TagPill(
                      label: j.category,
                      color: tagAccent(j.category),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                j.title,
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  height: 1.25,
                ),
              ),
              if (subtitle.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  subtitle,
                  style: TextStyle(
                    fontSize: 14,
                    height: 1.4,
                    color: scheme.onSurfaceVariant,
                  ),
                ),
              ],
              if (j.image.isNotEmpty) ...[
                const SizedBox(height: 12),
                ThumbImage(url: j.image, height: 180),
              ],
              // Neela banner: kul posts (sirf jab vacancies asal me hai).
              if (j.vacancies.trim().isNotEmpty) ...[
                const SizedBox(height: 16),
                _postsBanner(context, j.vacancies),
              ],
              if (hasOverview) ...[
                const SizedBox(height: 18),
                _sectionTitle('Key Eligibility & Overview'),
                const SizedBox(height: 8),
                _overviewCard(context, j),
              ],
              if (j.highlights.isNotEmpty) ...[
                const SizedBox(height: 18),
                _sectionTitle('Highlights'),
                const SizedBox(height: 6),
                for (final h in j.highlights)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Icon(
                            Icons.circle,
                            size: 7,
                            color: scheme.primary,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            h,
                            style: const TextStyle(fontSize: 14, height: 1.4),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
              if (j.date != null ||
                  j.lastDate.trim().isNotEmpty ||
                  j.examDate.trim().isNotEmpty) ...[
                const SizedBox(height: 18),
                _sectionTitle('Important Dates'),
                const SizedBox(height: 8),
                _datesCard(context, j),
              ],
              if (hasLinks) ...[
                const SizedBox(height: 18),
                _sectionTitle('Important Links & Official PDFs'),
                const SizedBox(height: 8),
              ],
              if (j.applyLink.isNotEmpty) ...[
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: () => openExternal(context, j.applyLink),
                    icon: const Icon(Icons.how_to_reg),
                    label: const Text('Apply Online'),
                  ),
                ),
                const SizedBox(height: 8),
              ],
              if (j.notifLink.isNotEmpty) ...[
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () => openExternal(context, j.notifLink),
                    icon: const Icon(Icons.picture_as_pdf_outlined),
                    label: const Text('Download Notification'),
                  ),
                ),
                const SizedBox(height: 8),
              ],
              if (j.siteLink.isNotEmpty) ...[
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () => openExternal(context, j.siteLink),
                    icon: const Icon(Icons.language),
                    label: const Text('Official Website'),
                  ),
                ),
                const SizedBox(height: 8),
              ],
              if (j.videoId.isNotEmpty)
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () => openExternal(
                      context,
                      'https://www.youtube.com/watch?v=${j.videoId}',
                    ),
                    icon: const Icon(Icons.play_circle_outline),
                    label: const Text('Video dekho'),
                  ),
                ),
              if (j.html.isNotEmpty) ...[
                const SizedBox(height: 16),
                Html(
                  data: j.html,
                  onLinkTap: (url, _, __) {
                    openExternal(context, url);
                  },
                ),
              ],
              if (j.faqs.isNotEmpty) ...[
                const SizedBox(height: 16),
                const Text(
                  'FAQs',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
                for (final f in j.faqs)
                  ExpansionTile(
                    title: Text(f.q),
                    children: [
                      Padding(
                        padding: const EdgeInsets.all(12),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: Text(f.a),
                        ),
                      ),
                    ],
                  ),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => Share.share(
                        '${j.title}\nhttps://studygyaan.in',
                        subject: j.title,
                      ),
                      icon: const Icon(Icons.share),
                      label: const Text('Share'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  BookmarkButton(
                    entry: BookmarkEntry(
                      kind: 'job',
                      id: id,
                      title: j.title,
                      image: j.image,
                      ts: DateTime.now(),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (j.applyLink.isNotEmpty) _applyBar(context, j),
      ],
    );
  }

  Widget _sectionTitle(String t) {
    return Text(
      t,
      style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800),
    );
  }

  /// Neela banner — 'TOTAL ADVERTISED POSTS' + badi sankhya (design jaisa).
  Widget _postsBanner(BuildContext context, String vacancies) {
    final scheme = Theme.of(context).colorScheme;
    var v = vacancies.trim();
    // Sirf ank hai to 'Vacancies' shabd jodo; pehle se likha ho to waisa hi.
    if (!RegExp(r'[A-Za-z]').hasMatch(v)) v = '$v Vacancies';
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      decoration: BoxDecoration(
        color: scheme.primary,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'TOTAL ADVERTISED POSTS',
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              letterSpacing: 1.1,
              color: scheme.onPrimary.withValues(alpha: 0.75),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            v,
            style: TextStyle(
              fontSize: 21,
              fontWeight: FontWeight.w800,
              color: scheme.onPrimary,
            ),
          ),
        ],
      ),
    );
  }

  /// Icon wali overview rows — sirf woh fields jo asal data me bhare hon.
  /// (Age/Fee/Selection rows NAHI bante — JobItem me woh fields hi nahi.)
  Widget _overviewCard(BuildContext context, JobItem j) {
    final scheme = Theme.of(context).colorScheme;
    final rows = <(IconData, String, String, bool)>[
      if (j.qualification.trim().isNotEmpty)
        (Icons.school_outlined, 'Qualification', j.qualification, false),
      if (j.salary.trim().isNotEmpty)
        (Icons.payments_outlined, 'Pay Scale', j.salary, false),
      if (j.location.trim().isNotEmpty)
        (Icons.place_outlined, 'Location', j.location, false),
      if (j.lastDate.trim().isNotEmpty)
        (Icons.event_outlined, 'Last Date', j.lastDate, true),
      if (j.examDate.trim().isNotEmpty)
        (Icons.calendar_month_outlined, 'Exam Date', j.examDate, false),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        child: Column(
          children: [
            for (var i = 0; i < rows.length; i++) ...[
              if (i > 0) const Divider(height: 1),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(rows[i].$1, size: 20, color: scheme.primary),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            rows[i].$2,
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: scheme.onSurfaceVariant,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            rows[i].$3,
                            style: TextStyle(
                              fontSize: 14.5,
                              fontWeight: FontWeight.w600,
                              color: rows[i].$4 ? scheme.error : null,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Important Dates card — Published / Last Date / Exam Date (jo hai wahi).
  Widget _datesCard(BuildContext context, JobItem j) {
    final scheme = Theme.of(context).colorScheme;
    final rows = <(String, String, bool)>[
      if (j.date != null) ('Published', _fmtDate(j.date!), false),
      if (j.lastDate.trim().isNotEmpty) ('Last Date', j.lastDate, true),
      if (j.examDate.trim().isNotEmpty) ('Exam Date', j.examDate, false),
    ];
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        child: Column(
          children: [
            for (var i = 0; i < rows.length; i++) ...[
              if (i > 0) const Divider(height: 1),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  children: [
                    Icon(
                      Icons.schedule_outlined,
                      size: 19,
                      color: scheme.primary,
                    ),
                    const SizedBox(width: 12),
                    Text(
                      rows[i].$1,
                      style: TextStyle(
                        fontSize: 13.5,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const Spacer(),
                    Text(
                      rows[i].$2,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: rows[i].$3 ? scheme.error : null,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Neeche chipka hua Apply bar — Stitch detail screen jaisa.
  /// (Apply button ab list ke andar nahi, hamesha neeche dikhta hai.)
  Widget _applyBar(BuildContext context, JobItem j) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      decoration: BoxDecoration(
        color: scheme.surface,
        border: Border(top: BorderSide(color: scheme.outlineVariant)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          child: SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: () => openExternal(context, j.applyLink),
              icon: const Icon(Icons.how_to_reg),
              label: const Text('Apply Now'),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------- STORIES ----------------

class StoriesScreen extends StatelessWidget {
  const StoriesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Web Stories')),
      body: StreamBuilder<List<StoryItem>>(
        stream: Repo.streamLatest(Repo.stories, 40, StoryItem.fromDoc),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingView();
          }
          if (snap.hasError) {
            return ErrorView(message: 'Load nahi hua: ${snap.error}');
          }
          final items =
              (snap.data ?? []).where((s) => s.pages.isNotEmpty).toList();
          if (items.isEmpty) {
            return const EmptyView(message: 'Abhi koi story nahi hai');
          }
          return GridView.builder(
            padding: const EdgeInsets.all(12),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              childAspectRatio: 0.72,
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
            ),
            itemCount: items.length,
            itemBuilder: (context, i) {
              final s = items[i];
              return Card(
                margin: EdgeInsets.zero,
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => StoryViewerScreen(story: s),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(child: ThumbImage(url: s.poster, height: 300)),
                      Padding(
                        padding: const EdgeInsets.all(8),
                        child: Text(
                          s.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class StoryViewerScreen extends StatefulWidget {
  final StoryItem story;
  const StoryViewerScreen({super.key, required this.story});

  @override
  State<StoryViewerScreen> createState() => _StoryViewerScreenState();
}

class _StoryViewerScreenState extends State<StoryViewerScreen> {
  late final PageController _controller;
  int _index = 0;

  @override
  void initState() {
    super.initState();
    _controller = PageController();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pages = widget.story.pages;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text('${_index + 1} / ${pages.length}'),
        actions: [
          IconButton(
            icon: const Icon(Icons.close),
            onPressed: () => Navigator.of(context).pop(),
          ),
        ],
      ),
      body: Column(
        children: [
          LinearProgressIndicator(
            value: (_index + 1) / pages.length,
            backgroundColor: Colors.white24,
          ),
          Expanded(
            child: PageView.builder(
              controller: _controller,
              itemCount: pages.length,
              onPageChanged: (i) => setState(() => _index = i),
              itemBuilder: (context, i) => _page(context, pages[i]),
            ),
          ),
        ],
      ),
    );
  }

  Widget _page(BuildContext context, StoryPage p) {
    return Stack(
      fit: StackFit.expand,
      children: [
        if (p.image.isNotEmpty)
          CachedNetworkImage(
            imageUrl: p.image,
            fit: BoxFit.cover,
            placeholder: (_, __) => Container(color: Colors.grey[900]),
            errorWidget: (_, __, ___) => Container(color: Colors.grey[900]),
          )
        else
          Container(color: const Color(0xFF1E3A8A)),
        Container(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Colors.transparent, Colors.black87],
            ),
          ),
        ),
        Positioned(
          left: 20,
          right: 20,
          bottom: 32,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (p.heading.isNotEmpty)
                Text(
                  p.heading,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              if (p.text.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  p.text,
                  style: const TextStyle(color: Colors.white70, fontSize: 16),
                ),
              ],
              if (p.ctaLink.isNotEmpty) ...[
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => openExternal(context, p.ctaLink),
                  child: Text(
                    p.ctaText.isEmpty ? 'Aur padho' : p.ctaText,
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

// ---------------- VIDEOS ----------------

class VideosScreen extends StatelessWidget {
  const VideosScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Videos')),
      body: FutureBuilder<List<VideoItem>>(
        future: Repo.fetchVideos(),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingView();
          }
          if (snap.hasError) {
            return ErrorView(message: 'Load nahi hua: ${snap.error}');
          }
          final items = snap.data ?? [];
          if (items.isEmpty) {
            return const EmptyView(message: 'Abhi koi video nahi hai');
          }
          return ListView.builder(
            itemCount: items.length,
            itemBuilder: (context, i) {
              final v = items[i];
              return ContentTile(
                image: v.thumb,
                title: v.title,
                subtitle: v.source,
                icon: Icons.ondemand_video,
                date: timeAgo(v.date),
                trailing: BookmarkButton(
                  entry: BookmarkEntry(
                    kind: 'video',
                    id: v.videoId,
                    title: v.title,
                    image: v.thumb,
                    ts: DateTime.now(),
                  ),
                ),
                onTap: () => openExternal(context, v.watchUrl),
              );
            },
          );
        },
      ),
    );
  }
}
