import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/theme.dart';
import '../core/widgets.dart';
import '../data/auth.dart';
import '../data/models.dart';
import '../data/repository.dart';
import 'content.dart';
import 'menu.dart';
import 'quiz.dart';

/// Home: brand header + ghanti, greeting, search bar, quick category
/// chips, Latest Job Alerts (Stitch job cards), Free Mock Tests aur
/// Daily Current Affairs booster banner. 2026-11-29 Stitch redesign —
/// sirf dikhawa badla hai, data/navigation/bookmark logic waisa hi.
/// Tab indices (shell): 0 Home, 1 Jobs, 2 Tests, 3 Fast Track, 4 Profile.
class HomeScreen extends StatelessWidget {
  final void Function(int) onSeeAll;
  const HomeScreen({super.key, required this.onSeeAll});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const _BrandTitle(),
        titleSpacing: 16,
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications_outlined),
            tooltip: 'Notifications',
            onPressed: () => _push(context, const NotifScreen()),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.only(bottom: 8),
        children: [
          _greeting(context),
          _searchBar(context),
          _quickChips(context),
          SectionHeader(
            title: 'Latest Job Alerts',
            icon: Icons.work,
            onSeeAll: () => onSeeAll(1),
          ),
          _jobSection(context),
          SectionHeader(
            title: 'Free Mock Tests',
            icon: Icons.quiz,
            onSeeAll: () => onSeeAll(2),
          ),
          _testSection(context),
          const SizedBox(height: 14),
          _booster(context),
          const SizedBox(height: 24),
        ],
      ),
    );
  }

  void _push(BuildContext context, Widget page) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  // ---------- Greeting / search / chips ----------

  Widget _greeting(BuildContext context) {
    final user = context.watch<AuthService>().user;
    final rawName = (user?.displayName ?? '').trim();
    final firstName = rawName.isEmpty ? '' : rawName.split(' ').first;
    final hello = firstName.isEmpty
        ? 'Namaste! Kya padhna hai aaj?'
        : 'Namaste, $firstName!';
    final sub = firstName.isEmpty
        ? 'Jobs • Tests • Blogs • Stories — sab yahi'
        : 'Aaj kya padhna hai? Fast Track se shuru karo';
    final photo = (user?.photoURL ?? '').trim();
    final initials = firstName.isNotEmpty
        ? firstName.substring(0, 1).toUpperCase()
        : 'SG';
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 2),
      child: Row(
        children: [
          CircleAvatar(
            radius: 24,
            backgroundColor: scheme.primary.withValues(alpha: 0.12),
            backgroundImage: photo.isNotEmpty ? NetworkImage(photo) : null,
            child: photo.isEmpty
                ? Text(
                    initials,
                    style: TextStyle(
                      color: scheme.primary,
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                    ),
                  )
                : null,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  hello,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 17.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  sub,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    color: scheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Search screen app me alag se nahi hai — bar dabane par Jobs tab
  /// khulta hai (wahi sabse zyada khoja jata hai).
  Widget _searchBar(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 2),
      child: Material(
        color: scheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: scheme.outlineVariant),
        ),
        child: InkWell(
          onTap: () => onSeeAll(1),
          borderRadius: BorderRadius.circular(14),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            child: Row(
              children: [
                Icon(Icons.search, size: 20, color: scheme.onSurfaceVariant),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Search jobs, mock tests, study material',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                ),
                Icon(
                  Icons.tune_outlined,
                  size: 19,
                  color: scheme.onSurfaceVariant,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _quickChips(BuildContext context) {
    // Admit Card / Results / Answer Key ki alag list app me nahi hai —
    // teeno Jobs tab par hi jate hain (wahi unka data rehta hai).
    return CategoryChipRail(
      items: [
        CategoryChipItem(
          label: 'Latest Jobs',
          icon: Icons.work_outline,
          color: AppTheme.brand,
          onTap: () => onSeeAll(1),
        ),
        CategoryChipItem(
          label: 'Admit Card',
          icon: Icons.badge_outlined,
          color: AppTheme.success,
          onTap: () => onSeeAll(1),
        ),
        CategoryChipItem(
          label: 'Results',
          icon: Icons.assignment_turned_in_outlined,
          color: const Color(0xFF7C3AED),
          onTap: () => onSeeAll(1),
        ),
        CategoryChipItem(
          label: 'Answer Key',
          icon: Icons.key_outlined,
          color: const Color(0xFFD97706),
          onTap: () => onSeeAll(1),
        ),
        CategoryChipItem(
          label: 'Fast Track',
          icon: Icons.bolt_outlined,
          color: const Color(0xFFEA580C),
          onTap: () => onSeeAll(3),
        ),
        CategoryChipItem(
          label: 'Tests',
          icon: Icons.quiz_outlined,
          color: AppTheme.brandDeep,
          onTap: () => onSeeAll(2),
        ),
      ],
    );
  }

  // ---------- Sections ----------

  Widget _jobSection(BuildContext context) {
    return StreamBuilder<List<JobItem>>(
      stream: Repo.streamLatest(Repo.jobs, 8, JobItem.fromDoc),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const _CardSkeleton();
        }
        if (snap.hasError || !(snap.hasData && snap.data!.isNotEmpty)) {
          return const SizedBox(
            height: 60,
            child: EmptyView(message: 'Abhi kuch nahi — thodi der me dekho'),
          );
        }
        final items = snap.data!.take(4).toList();
        return Column(
          children: [
            for (final j in items)
              JobCard(
                job: j,
                onTap: () => _push(context, JobDetailScreen(id: j.id)),
              ),
          ],
        );
      },
    );
  }

  Widget _testSection(BuildContext context) {
    return StreamBuilder<List<MockTest>>(
      stream: Repo.streamLatest(Repo.tests, 8, MockTest.fromDoc),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const _CardSkeleton();
        }
        if (snap.hasError || !(snap.hasData && snap.data!.isNotEmpty)) {
          return const SizedBox(
            height: 60,
            child: EmptyView(message: 'Abhi kuch nahi — thodi der me dekho'),
          );
        }
        final items = snap.data!.take(3).toList();
        return Column(
          children: [
            for (final t in items)
              TestCard(
                test: t,
                onTap: () => _push(context, TestInfoScreen(test: t)),
              ),
          ],
        );
      },
    );
  }

  /// Booster banner — Daily Current Affairs asal me Blogs list hi hai.
  Widget _booster(BuildContext context) {
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      decoration: BoxDecoration(
        gradient: brandGradient,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.16),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.menu_book_outlined,
                color: Colors.white,
                size: 22,
              ),
            ),
            const SizedBox(width: 13),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Daily Current Affairs Capsule',
                    style: TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    'Aaj ki badi khabrein — Blogs me padho',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: Colors.white.withValues(alpha: 0.85),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Material(
              color: Colors.white,
              borderRadius: BorderRadius.circular(10),
              child: InkWell(
                onTap: () => _push(
                  context,
                  const ContentListScreen(kind: ContentKind.blog),
                ),
                borderRadius: BorderRadius.circular(10),
                child: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 13, vertical: 9),
                  child: Text(
                    'Read Now',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: AppTheme.brandDeep,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// App bar ki brand pehchan — website wala bolt logo + naam.
class _BrandTitle extends StatelessWidget {
  const _BrandTitle();

  @override
  Widget build(BuildContext context) {
    final ink = Theme.of(context).colorScheme.onSurface;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            gradient: brandGradient,
            borderRadius: BorderRadius.circular(10),
          ),
          child: const Icon(Icons.bolt, color: Colors.white, size: 20),
        ),
        const SizedBox(width: 10),
        RichText(
          text: TextSpan(
            style: TextStyle(
              fontSize: 20.5,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.3,
              color: ink,
            ),
            children: const [
              TextSpan(text: 'Study'),
              TextSpan(
                text: 'Gyaan',
                style: TextStyle(color: AppTheme.brand),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Loading ke samay spinner ki jagah card-jaisi khaali aakriti.
class _CardSkeleton extends StatelessWidget {
  const _CardSkeleton();

  @override
  Widget build(BuildContext context) {
    final base = Theme.of(context).colorScheme.surfaceContainerHighest;
    Widget block(double w, double h, [double r = 8]) {
      return Container(
        width: w,
        height: h,
        decoration: BoxDecoration(
          color: base,
          borderRadius: BorderRadius.circular(r),
        ),
      );
    }

    return Column(
      children: [
        for (var i = 0; i < 2; i++)
          Card(
            margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  block(120, 12),
                  const SizedBox(height: 10),
                  block(240, 14),
                  const SizedBox(height: 7),
                  block(180, 14),
                  const SizedBox(height: 10),
                  block(140, 11),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
