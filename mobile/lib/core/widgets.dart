import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/models.dart';
import '../data/user_store.dart';
import 'theme.dart';

/// Release CI --dart-define=APP_VERSION se set hota hai (About screen).
const String appVersion = String.fromEnvironment('APP_VERSION', defaultValue: '1.2.0');

/// Har jagah same loading / error / empty / image / tile.

class LoadingView extends StatelessWidget {
  final String label;
  const LoadingView({super.key, this.label = 'Loading...'});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 12),
          Text(label),
        ],
      ),
    );
  }
}

class ErrorView extends StatelessWidget {
  final String message;
  final VoidCallback? onRetry;
  const ErrorView({super.key, required this.message, this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.cloud_off_outlined,
              size: 48,
              color: Theme.of(context).colorScheme.onSurfaceVariant,
            ),
            const SizedBox(height: 12),
            Text(message, textAlign: TextAlign.center),
            if (onRetry != null) ...[
              const SizedBox(height: 12),
              FilledButton.tonal(onPressed: onRetry, child: const Text('Retry')),
            ],
          ],
        ),
      ),
    );
  }
}

class EmptyView extends StatelessWidget {
  final String message;
  const EmptyView({super.key, required this.message});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.inbox_outlined,
              size: 48,
              color: Theme.of(context).colorScheme.onSurfaceVariant,
            ),
            const SizedBox(height: 12),
            Text(message, textAlign: TextAlign.center),
          ],
        ),
      ),
    );
  }
}

/// Cache wali image + designed brand cover (khali/toota URL ab
/// placeholder nahi, ek pehchan-wala cover dikhta hai).
class ThumbImage extends StatelessWidget {
  final String? url;
  final double height;
  final double? width;
  final double radius;
  final IconData icon;
  const ThumbImage({
    super.key,
    required this.url,
    this.height = 120,
    this.width,
    this.radius = 12,
    this.icon = Icons.image_outlined,
  });

  @override
  Widget build(BuildContext context) {
    final u = (url ?? '').trim();
    Widget cover() => _CoverArt(height: height, width: width, icon: icon);

    if (u.isEmpty || !(u.startsWith('http://') || u.startsWith('https://'))) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: cover(),
      );
    }
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: CachedNetworkImage(
        imageUrl: u,
        height: height,
        width: width ?? double.infinity,
        fit: BoxFit.cover,
        placeholder: (_, __) => cover(),
        errorWidget: (_, __, ___) => cover(),
      ),
    );
  }
}

/// Brand cover art — gradient + frosted icon + halki sajawat.
/// Chhoti size (tile) par sirf icon, badi par wordmark bhi.
class _CoverArt extends StatelessWidget {
  final double height;
  final double? width;
  final IconData icon;
  const _CoverArt({required this.height, required this.width, required this.icon});

  @override
  Widget build(BuildContext context) {
    final big = height >= 88;
    return Container(
      height: height,
      width: width ?? double.infinity,
      decoration: const BoxDecoration(gradient: brandGradient),
      child: Stack(
        children: [
          // Halki badi icon sajawat (neeche-dayein, kata hua)
          Positioned(
            right: -14,
            bottom: -18,
            child: Icon(
              icon,
              size: height * 0.95,
              color: Colors.white.withOpacity(0.10),
            ),
          ),
          Center(
            child: Container(
              padding: EdgeInsets.all(big ? 11 : 7),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.18),
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white.withOpacity(0.25)),
              ),
              child: Icon(
                icon,
                size: big ? 24 : 17,
                color: Colors.white,
              ),
            ),
          ),
          if (big)
            const Positioned(
              left: 10,
              bottom: 8,
              child: Text(
                'STUDYGYAAN',
                style: TextStyle(
                  color: Color(0xC7FFFFFF),
                  fontSize: 8.5,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 2.2,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Chhota label chip — card ke cover par (category / PREMIUM).
class CoverBadge extends StatelessWidget {
  final String label;
  final bool accent;
  const CoverBadge({super.key, required this.label, this.accent = false});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3.5),
      decoration: BoxDecoration(
        color: accent ? AppTheme.accent : Colors.black.withOpacity(0.55),
        borderRadius: BorderRadius.circular(7),
      ),
      child: Text(
        label.toUpperCase(),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          color: accent ? const Color(0xFF451A03) : Colors.white,
          fontSize: 9.5,
          fontWeight: FontWeight.w800,
          letterSpacing: 0.6,
        ),
      ),
    );
  }
}

class SectionHeader extends StatelessWidget {
  final String title;
  final IconData? icon;
  final VoidCallback? onSeeAll;
  const SectionHeader({super.key, required this.title, this.icon, this.onSeeAll});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 22, 8, 10),
      child: Row(
        children: [
          Container(
            width: 4,
            height: 19,
            decoration: BoxDecoration(
              color: scheme.primary,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              title,
              style: const TextStyle(
                fontSize: 17.5,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.2,
              ),
            ),
          ),
          if (onSeeAll != null)
            InkWell(
              onTap: onSeeAll,
              borderRadius: BorderRadius.circular(8),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'See all',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: scheme.primary,
                      ),
                    ),
                    Icon(Icons.chevron_right, size: 17, color: scheme.primary),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// List tile: chhoti image + title + subtitle + date (+ optional trailing).
class ContentTile extends StatelessWidget {
  final String? image;
  final String title;
  final String subtitle;
  final String date;
  final Widget? trailing;
  final VoidCallback onTap;
  final IconData icon;
  final String? badge;
  const ContentTile({
    super.key,
    required this.image,
    required this.title,
    required this.subtitle,
    required this.date,
    required this.onTap,
    this.trailing,
    this.icon = Icons.image_outlined,
    this.badge,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(11),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ThumbImage(url: image, height: 78, width: 78, radius: 12, icon: icon),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (badge != null && badge!.isNotEmpty) ...[
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: scheme.primary.withOpacity(0.10),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          badge!.toUpperCase(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 9.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.6,
                            color: scheme.primary,
                          ),
                        ),
                      ),
                      const SizedBox(height: 5),
                    ],
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        height: 1.25,
                      ),
                    ),
                    if (subtitle.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(
                        subtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          color: scheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                    if (date.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Icon(
                            Icons.schedule_outlined,
                            size: 12.5,
                            color: scheme.outline,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            date,
                            style: TextStyle(
                              fontSize: 12,
                              color: scheme.outline,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              if (trailing != null) trailing!,
            ],
          ),
        ),
      ),
    );
  }
}

/// Bahar ka link (browser/YouTube) — kharab URL pe SnackBar, crash nahi.
Future<void> openExternal(BuildContext context, String? url) async {
  final u = (url ?? '').trim();
  final uri = Uri.tryParse(u);
  if (u.isEmpty || uri == null || !uri.hasScheme) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Link uplabdh nahi hai')),
      );
    }
    return;
  }
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Link khol nahi paya')),
    );
  }
}

/// Bookmark toggle — provider se. (home + content + bookmarks sab use karte hain.)
class BookmarkButton extends StatelessWidget {
  final BookmarkEntry entry;
  const BookmarkButton({super.key, required this.entry});

  @override
  Widget build(BuildContext context) {
    final store = context.watch<UserStore>();
    final saved = store.isBookmarked(entry.kind, entry.id);
    return Container(
      decoration: BoxDecoration(
        color: Colors.black.withOpacity(0.45),
        borderRadius: BorderRadius.circular(20),
      ),
      child: IconButton(
        iconSize: 18,
        padding: const EdgeInsets.all(7),
        constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
        icon: Icon(
          saved ? Icons.bookmark : Icons.bookmark_border,
          color: saved ? AppTheme.accent : Colors.white,
        ),
        onPressed: () => store.toggleBookmark(entry),
      ),
    );
  }
}

// ---------- Stitch-style components (2026-11-29 redesign) ----------

/// Category / org naam se tag ka rang — Stitch cards me har category
/// ki apni pehchan hoti hai (Admit Card neela, Result hara, Answer Key kesariya).
Color tagAccent(String text) {
  final t = text.toLowerCase();
  if (t.contains('admit')) return const Color(0xFF2563EB);
  if (t.contains('result') || t.contains('score')) return AppTheme.success;
  if (t.contains('answer')) return const Color(0xFFD97706);
  if (t.contains('syllabus')) return const Color(0xFF7C3AED);
  if (t.contains('railway') || t.contains('rrb')) return AppTheme.success;
  if (t.contains('bank') || t.contains('ibps') || t.contains('sbi')) {
    return const Color(0xFF1D4ED8);
  }
  if (t.contains('defence') || t.contains('police') || t.contains('army')) {
    return const Color(0xFFB45309);
  }
  return AppTheme.brand;
}

/// Halki tint wali pill — org / category tag ke liye.
class TagPill extends StatelessWidget {
  final String label;
  final Color color;
  const TagPill({super.key, required this.label, required this.color});

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
      decoration: BoxDecoration(
        color: color.withValues(alpha: dark ? 0.25 : 0.11),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label.toUpperCase(),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          color: color,
          fontSize: 9.5,
          fontWeight: FontWeight.w800,
          letterSpacing: 0.6,
        ),
      ),
    );
  }
}

/// Card ke andar ka halka bookmark button (cover wala BookmarkButton
/// safed card par bhaari lagta tha — ye usi store ko use karta hai).
class _CardBookmark extends StatelessWidget {
  final BookmarkEntry entry;
  const _CardBookmark({required this.entry});

  @override
  Widget build(BuildContext context) {
    final store = context.watch<UserStore>();
    final saved = store.isBookmarked(entry.kind, entry.id);
    final scheme = Theme.of(context).colorScheme;
    return IconButton(
      iconSize: 19,
      visualDensity: VisualDensity.compact,
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
      icon: Icon(
        saved ? Icons.bookmark : Icons.bookmark_border,
        color: saved ? AppTheme.accent : scheme.onSurfaceVariant,
      ),
      onPressed: () => store.toggleBookmark(entry),
    );
  }
}

/// Meta chip — card ke andar icon + chhoti jaankari (posts, salary, samay).
class _MetaChip extends StatelessWidget {
  final IconData icon;
  final String text;
  const _MetaChip(this.icon, this.text);

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
      decoration: BoxDecoration(
        color: scheme.onSurface.withValues(alpha: 0.055),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: scheme.onSurfaceVariant),
          const SizedBox(width: 4),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 168),
            child: Text(
              text,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                color: scheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Stitch job card — left rang-patti, org pill, title, meta chips,
/// last-date strip aur neeche View Details + Apply Now.
class JobCard extends StatelessWidget {
  final JobItem job;
  final VoidCallback onTap;
  final bool showBookmark;
  const JobCard({
    super.key,
    required this.job,
    required this.onTap,
    this.showBookmark = true,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final j = job;
    final pill = j.org.isNotEmpty ? j.org : j.category;
    final accent = tagAccent(pill.isNotEmpty ? pill : j.title);
    final metas = <Widget>[
      if (j.vacancies.trim().isNotEmpty)
        _MetaChip(Icons.people_outline, '${j.vacancies.trim()} Posts'),
      if (j.salary.trim().isNotEmpty)
        _MetaChip(Icons.payments_outlined, j.salary.trim()),
      if (j.qualification.trim().isNotEmpty)
        _MetaChip(Icons.school_outlined, j.qualification.trim()),
    ].take(2).toList();
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(width: 4, color: accent),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 12, 8, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          if (pill.isNotEmpty)
                            Expanded(
                              child: Align(
                                alignment: Alignment.centerLeft,
                                child: TagPill(label: pill, color: accent),
                              ),
                            )
                          else
                            const Spacer(),
                          if (showBookmark)
                            _CardBookmark(
                              entry: BookmarkEntry(
                                kind: 'job',
                                id: j.id,
                                title: j.title,
                                image: j.image,
                                ts: DateTime.now(),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 7),
                      Text(
                        j.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.w700,
                          height: 1.25,
                        ),
                      ),
                      if (j.category.isNotEmpty || j.location.isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(
                          [j.category, j.location]
                              .where((e) => e.trim().isNotEmpty)
                              .join(' • '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12.5,
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                      if (metas.isNotEmpty) ...[
                        const SizedBox(height: 9),
                        Wrap(spacing: 6, runSpacing: 6, children: metas),
                      ],
                      if (j.lastDate.trim().isNotEmpty) ...[
                        const SizedBox(height: 9),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 7,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xFFDC2626)
                                .withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.timer_outlined,
                                size: 14,
                                color: Color(0xFFDC2626),
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  'Last Date: ${j.lastDate.trim()}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFFDC2626),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          TextButton(
                            onPressed: onTap,
                            style: TextButton.styleFrom(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 4,
                                vertical: 6,
                              ),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  'View Details',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w700,
                                    color: scheme.primary,
                                  ),
                                ),
                                const SizedBox(width: 3),
                                Icon(
                                  Icons.arrow_forward,
                                  size: 15,
                                  color: scheme.primary,
                                ),
                              ],
                            ),
                          ),
                          const Spacer(),
                          if (j.applyLink.trim().isNotEmpty)
                            FilledButton(
                              onPressed: () =>
                                  openExternal(context, j.applyLink),
                              style: FilledButton.styleFrom(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 16,
                                  vertical: 9,
                                ),
                                textStyle: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              child: const Text('Apply Now'),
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

/// Stitch test card — FREE/PREMIUM pill, title, meta line, Start Test.
class TestCard extends StatelessWidget {
  final MockTest test;
  final VoidCallback onTap;
  final bool showBookmark;
  const TestCard({
    super.key,
    required this.test,
    required this.onTap,
    this.showBookmark = true,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final t = test;
    final catLabel = t.category.isNotEmpty ? t.category : t.exam;
    final meta = <String>[
      '${t.totalQ} Questions',
      if (t.durationMin > 0) '${t.durationMin} min',
      '${t.totalQ * 2} Marks',
      if (t.exam.isNotEmpty && t.category.isNotEmpty) t.exam,
    ].join(' • ');
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 8, 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (t.premium)
                    const TagPill(label: 'Premium', color: Color(0xFFD97706))
                  else
                    const TagPill(label: 'Free', color: AppTheme.success),
                  if (catLabel.isNotEmpty) ...[
                    const SizedBox(width: 6),
                    TagPill(label: catLabel, color: tagAccent(catLabel)),
                  ],
                  const Spacer(),
                  if (showBookmark)
                    _CardBookmark(
                      entry: BookmarkEntry(
                        kind: 'test',
                        id: t.id,
                        title: t.title,
                        image: '',
                        ts: DateTime.now(),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 7),
              Text(
                t.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w700,
                  height: 1.25,
                ),
              ),
              const SizedBox(height: 5),
              Row(
                children: [
                  Icon(
                    Icons.fact_check_outlined,
                    size: 13.5,
                    color: scheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: 5),
                  Expanded(
                    child: Text(
                      meta,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12.5,
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  if (timeAgo(t.date).isNotEmpty)
                    Text(
                      timeAgo(t.date),
                      style: TextStyle(fontSize: 12, color: scheme.outline),
                    ),
                  const Spacer(),
                  FilledButton.icon(
                    onPressed: onTap,
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 9,
                      ),
                      textStyle: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    icon: const Icon(Icons.play_arrow, size: 17),
                    label: const Text('Start Test'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Quick-category chip — home par upar wali rail (icon ghare me + label).
class CategoryChipItem {
  final String label;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;
  const CategoryChipItem({
    required this.label,
    required this.icon,
    required this.color,
    required this.onTap,
  });
}

class CategoryChipRail extends StatelessWidget {
  final List<CategoryChipItem> items;
  const CategoryChipRail({super.key, required this.items});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      height: 48,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
        itemCount: items.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final chip = items[i];
          return Material(
            color: scheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(color: scheme.outlineVariant),
            ),
            child: InkWell(
              onTap: chip.onTap,
              borderRadius: BorderRadius.circular(12),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(5),
                      decoration: BoxDecoration(
                        color: chip.color.withValues(alpha: 0.12),
                        shape: BoxShape.circle,
                      ),
                      child: Icon(chip.icon, size: 15, color: chip.color),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      chip.label,
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}
