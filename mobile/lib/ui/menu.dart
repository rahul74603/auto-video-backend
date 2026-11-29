import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../core/theme.dart';
import '../core/widgets.dart';
import '../data/auth.dart';
import '../data/messaging.dart';
import '../data/models.dart';
import '../data/repository.dart';
import '../data/user_store.dart';
import 'admin.dart';
import 'content.dart';
import 'quiz.dart';

// ---------------- MENU ----------------

class MenuScreen extends StatelessWidget {
  const MenuScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthService>();
    final store = context.watch<UserStore>();
    return Scaffold(
      appBar: AppBar(title: const Text('Profile')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _profileHeader(context, auth),
          const SizedBox(height: 14),
          _statsRow(context, store),
          const SizedBox(height: 14),
          if (isAdminEmail(auth.user?.email)) ...[
            _menuCard([
              _tile(
                context,
                icon: Icons.admin_panel_settings,
                color: AppTheme.brand,
                title: 'Admin Panel',
                subtitle: 'Sirf tumhe dikhta hai',
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const AdminScreen()),
                ),
              ),
            ]),
            const SizedBox(height: 12),
          ],
          _menuCard([
            _tile(
              context,
              icon: Icons.bolt_outlined,
              color: Colors.orange,
              title: 'Fast Track',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) =>
                      const ContentListScreen(kind: ContentKind.update),
                ),
              ),
            ),
            _tile(
              context,
              icon: Icons.article_outlined,
              color: AppTheme.brand,
              title: 'Blogs',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) =>
                      const ContentListScreen(kind: ContentKind.blog),
                ),
              ),
            ),
            _tile(
              context,
              icon: Icons.auto_stories_outlined,
              color: Colors.purple,
              title: 'Stories',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const StoriesScreen()),
              ),
            ),
            _tile(
              context,
              icon: Icons.ondemand_video_outlined,
              color: Colors.red,
              title: 'Videos',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const VideosScreen()),
              ),
            ),
          ]),
          const SizedBox(height: 12),
          _menuCard([
            _tile(
              context,
              icon: Icons.bookmark_outline,
              color: Colors.teal,
              title: 'Bookmarks',
              trailingText: '${store.bookmarks.length}',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const BookmarkScreen()),
              ),
            ),
            _tile(
              context,
              icon: Icons.history,
              color: Colors.indigo,
              title: 'Test History',
              trailingText: '${store.history.length}',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const HistoryScreen()),
              ),
            ),
            _tile(
              context,
              icon: Icons.notifications_outlined,
              color: Colors.amber.shade800,
              title: 'Notifications',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const NotifScreen()),
              ),
            ),
          ]),
          const SizedBox(height: 12),
          _menuCard([
            _tile(
              context,
              icon: Icons.share_outlined,
              color: AppTheme.brand,
              title: 'Share App',
              onTap: () => Share.share(
                'StudyGyaan — Free Govt Jobs, Mock Tests, Blogs: https://studygyaan.in',
              ),
            ),
            _tile(
              context,
              icon: Icons.language,
              color: Colors.blueGrey,
              title: 'Website kholo',
              onTap: () => openExternal(context, 'https://studygyaan.in'),
            ),
            _tile(
              context,
              icon: Icons.info_outline,
              color: Colors.grey,
              title: 'About',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const AboutScreen()),
              ),
            ),
          ]),
          if (auth.loggedIn) ...[
            const SizedBox(height: 12),
            _menuCard([
              _tile(
                context,
                icon: Icons.logout,
                color: Colors.red,
                title: 'Logout',
                danger: true,
                onTap: () => auth.signOut(),
              ),
            ]),
          ],
          const SizedBox(height: 18),
          Center(
            child: Text(
              'StudyGyaan v$appVersion',
              style: TextStyle(
                fontSize: 12,
                color: Theme.of(context).colorScheme.outline,
              ),
            ),
          ),
          const SizedBox(height: 6),
        ],
      ),
    );
  }

  Widget _menuCard(List<Widget> tiles) {
    return Card(margin: EdgeInsets.zero, child: Column(children: tiles));
  }

  Widget _tile(
    BuildContext context, {
    required IconData icon,
    required Color color,
    required String title,
    String? subtitle,
    String? trailingText,
    bool danger = false,
    required VoidCallback onTap,
  }) {
    final scheme = Theme.of(context).colorScheme;
    return ListTile(
      leading: Container(
        width: 38,
        height: 38,
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.12),
          shape: BoxShape.circle,
        ),
        child: Icon(icon, size: 19, color: color),
      ),
      title: Text(
        title,
        style: TextStyle(
          fontWeight: FontWeight.w600,
          color: danger ? Colors.red : null,
        ),
      ),
      subtitle: subtitle == null ? null : Text(subtitle),
      trailing: trailingText != null
          ? Text(
              trailingText,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: scheme.onSurfaceVariant,
              ),
            )
          : Icon(Icons.chevron_right, size: 20, color: scheme.outline),
      onTap: onTap,
    );
  }

  /// Profile ke do asal number: diye gaye tests aur saved items.
  /// (Stitch wala teesra 'Rank' number app ke paas hai hi nahi — chhoda.)
  Widget _statsRow(BuildContext context, UserStore store) {
    final scheme = Theme.of(context).colorScheme;
    Widget item(IconData icon, String value, String label) {
      return Expanded(
        child: Column(
          children: [
            Icon(icon, size: 20, color: scheme.primary),
            const SizedBox(height: 5),
            Text(
              value,
              style: const TextStyle(
                fontSize: 19,
                fontWeight: FontWeight.w800,
              ),
            ),
            Text(
              label,
              style: TextStyle(fontSize: 11.5, color: scheme.onSurfaceVariant),
            ),
          ],
        ),
      );
    }

    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 14),
        child: Row(
          children: [
            item(
              Icons.assignment_outlined,
              '${store.history.length}',
              'Tests Diye',
            ),
            Container(width: 1, height: 46, color: scheme.outlineVariant),
            item(
              Icons.bookmark_border,
              '${store.bookmarks.length}',
              'Saved Items',
            ),
          ],
        ),
      ),
    );
  }

  Widget _profileHeader(BuildContext context, AuthService auth) {
    final user = auth.user;
    if (user == null) {
      return Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Login karo',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
              const Text('Bookmarks + test history har device pe sync hogi'),
              const SizedBox(height: 12),
              if (auth.error != null) ...[
                Text(
                  auth.error!,
                  style: const TextStyle(color: Colors.red),
                ),
                const SizedBox(height: 8),
              ],
              FilledButton.icon(
                onPressed: auth.busy
                    ? null
                    : () async {
                        final ok = await context
                            .read<AuthService>()
                            .signInWithGoogle();
                        if (ok && context.mounted) {
                          final uid = context.read<AuthService>().user?.uid;
                          if (uid != null) {
                            MessagingService.saveToken(uid);
                          }
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Login ho gaya!')),
                          );
                        }
                      },
                icon: auth.busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.login),
                label: const Text('Google se Login'),
              ),
            ],
          ),
        ),
      );
    }
    final photo = user.photoURL ?? '';
    final name = (user.displayName ?? '').isEmpty
        ? (user.email ?? 'Student')
        : user.displayName!;
    final scheme = Theme.of(context).colorScheme;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          children: [
            CircleAvatar(
              radius: 36,
              backgroundColor: scheme.primaryContainer,
              backgroundImage: photo.isNotEmpty ? NetworkImage(photo) : null,
              child: photo.isEmpty
                  ? Text(
                      name[0].toUpperCase(),
                      style: TextStyle(
                        fontSize: 30,
                        fontWeight: FontWeight.w800,
                        color: scheme.primary,
                      ),
                    )
                  : null,
            ),
            const SizedBox(height: 10),
            Text(
              name,
              style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
            ),
            if ((user.email ?? '').isNotEmpty)
              Text(
                user.email!,
                style: TextStyle(fontSize: 13, color: scheme.onSurfaceVariant),
              ),
          ],
        ),
      ),
    );
  }
}

// ---------------- BOOKMARKS ----------------

class BookmarkScreen extends StatelessWidget {
  const BookmarkScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final items = context.watch<UserStore>().bookmarks;
    return Scaffold(
      appBar: AppBar(title: const Text('Bookmarks')),
      body: items.isEmpty
          ? const EmptyView(message: 'Abhi kuch save nahi — bookmark dabao!')
          : ListView.builder(
              itemCount: items.length,
              itemBuilder: (context, i) {
                final b = items[i];
                return ContentTile(
                  image: b.image,
                  title: b.title,
                  subtitle: b.kind,
                  date: timeAgo(b.ts),
                  trailing: BookmarkButton(entry: b),
                  onTap: () => _open(context, b),
                );
              },
            ),
    );
  }

  Future<void> _open(BuildContext context, BookmarkEntry b) async {
    switch (b.kind) {
      case 'blog':
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ArticleScreen(kind: ContentKind.blog, id: b.id),
          ),
        );
        return;
      case 'update':
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ArticleScreen(kind: ContentKind.update, id: b.id),
          ),
        );
        return;
      case 'job':
        Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => JobDetailScreen(id: b.id)),
        );
        return;
      case 'test':
        Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => TestInfoScreen(testId: b.id)),
        );
        return;
      case 'video':
        openExternal(context, 'https://www.youtube.com/watch?v=${b.id}');
        return;
      case 'story':
        break; // neeche fetch karke kholo
      default: // 'article' (purana) — blogs phir updates try karo
        break;
    }
    if (b.kind == 'story') {
      final s = await Repo.getDoc(Repo.stories, b.id, StoryItem.fromDoc);
      if (!context.mounted) return;
      if (s == null || s.pages.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Ye story nahi khuli')),
        );
        return;
      }
      Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => StoryViewerScreen(story: s)),
      );
      return;
    }
    final blog = await Repo.getDoc(Repo.blogs, b.id, ArticleItem.fromDoc);
    if (!context.mounted) return;
    if (blog != null) {
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ArticleScreen(kind: ContentKind.blog, id: b.id),
        ),
      );
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ArticleScreen(kind: ContentKind.update, id: b.id),
      ),
    );
  }
}

// ---------------- HISTORY ----------------

class HistoryScreen extends StatelessWidget {
  const HistoryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final items = context.watch<UserStore>().history;
    return Scaffold(
      appBar: AppBar(title: const Text('Test History')),
      body: items.isEmpty
          ? const EmptyView(message: 'Abhi koi test nahi diya')
          : ListView.builder(
              itemCount: items.length,
              itemBuilder: (context, i) {
                final h = items[i];
                return ContentTile(
                  image: '',
                  title: h.title,
                  subtitle: 'Score ${h.score}/${h.total} • '
                      '${h.correct} sahi, ${h.wrong} galat',
                  date: timeAgo(h.ts),
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => TestInfoScreen(testId: h.testId),
                    ),
                  ),
                );
              },
            ),
    );
  }
}

// ---------------- NOTIFICATIONS ----------------

class NotifScreen extends StatefulWidget {
  const NotifScreen({super.key});

  @override
  State<NotifScreen> createState() => _NotifScreenState();
}

class _NotifScreenState extends State<NotifScreen> {
  Map<String, bool> _states = {};

  @override
  void initState() {
    super.initState();
    MessagingService.topicStates().then((m) {
      if (mounted) setState(() => _states = m);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: _states.isEmpty
          ? const LoadingView()
          : ListView(
              children: [
                for (final t in MessagingService.topics)
                  SwitchListTile(
                    title: Text(
                      MessagingService.topicLabels[t] ?? t,
                    ),
                    value: _states[t] ?? true,
                    onChanged: (on) async {
                      setState(() => _states[t] = on);
                      await MessagingService.setTopic(t, on);
                    },
                  ),
                const Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'Server-side alerts agle update me — tab tak topics ready hain.',
                  ),
                ),
              ],
            ),
    );
  }
}

// ---------------- ABOUT ----------------

class AboutScreen extends StatelessWidget {
  const AboutScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('About')),
      body: const Padding(
        padding: EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'StudyGyaan App v$appVersion',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
            ),
            SizedBox(height: 8),
            Text(
              'Free Govt Jobs, Mock Tests, Blogs, Stories aur Videos — '
              'website wala poora content, ab app me.\n\n'
              'Website: studygyaan.in',
              style: TextStyle(fontSize: 15, height: 1.6),
            ),
          ],
        ),
      ),
    );
  }
}
