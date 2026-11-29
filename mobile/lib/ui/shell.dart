import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../data/auth.dart';
import '../data/messaging.dart';
import 'content.dart';
import 'home.dart';
import 'menu.dart';
import 'quiz.dart';

/// Bottom-nav shell: Home / Jobs / Tests / Fast Track / Profile.
/// (Stitch design me Material tab tha, lekin app me study-material ka
/// alag data source nahi hai — is slot me Fast Track hi rakha hai,
/// Profile slot me purana MenuScreen naye roop me aata hai.)
class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _index = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      MessagingService.init(uid: context.read<AuthService>().user?.uid);
    });
  }

  void _go(int i) => setState(() => _index = i);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(
        index: _index,
        children: [
          HomeScreen(onSeeAll: _go),
          const ContentListScreen(kind: ContentKind.job),
          const TestsScreen(),
          const ContentListScreen(kind: ContentKind.update),
          const MenuScreen(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: _go,
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.work_outline),
            selectedIcon: Icon(Icons.work),
            label: 'Jobs',
          ),
          NavigationDestination(
            icon: Icon(Icons.quiz_outlined),
            selectedIcon: Icon(Icons.quiz),
            label: 'Tests',
          ),
          NavigationDestination(
            icon: Icon(Icons.bolt_outlined),
            selectedIcon: Icon(Icons.bolt),
            label: 'Fast Track',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            selectedIcon: Icon(Icons.person),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}
