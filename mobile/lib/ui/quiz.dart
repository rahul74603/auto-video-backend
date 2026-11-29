import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../core/theme.dart';
import '../core/widgets.dart';
import '../data/auth.dart';
import '../data/models.dart';
import '../data/repository.dart';
import '../data/user_store.dart';
import 'menu.dart';

// ---------------- TEST LIST ----------------

class TestsScreen extends StatelessWidget {
  const TestsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Mock Tests')),
      body: StreamBuilder<List<MockTest>>(
        stream: Repo.streamLatest(Repo.tests, 50, MockTest.fromDoc),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingView();
          }
          if (snap.hasError) {
            return ErrorView(message: 'Load nahi hua: ${snap.error}');
          }
          final items =
              (snap.data ?? []).where((t) => t.title.isNotEmpty).toList();
          if (items.isEmpty) {
            return const EmptyView(message: 'Abhi koi test nahi hai');
          }
          return ListView.builder(
            padding: const EdgeInsets.only(top: 6, bottom: 10),
            itemCount: items.length,
            itemBuilder: (context, i) {
              final t = items[i];
              return TestCard(
                test: t,
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => TestInfoScreen(test: t)),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

// ---------------- TEST INFO ----------------

class TestInfoScreen extends StatelessWidget {
  final MockTest? test;
  final String? testId;
  const TestInfoScreen({super.key, this.test, this.testId});

  @override
  Widget build(BuildContext context) {
    if (test != null) return _scaffold(context, test!);
    return Scaffold(
      appBar: AppBar(title: const Text('Mock Test')),
      body: FutureBuilder<MockTest?>(
        future: Repo.getDoc(Repo.tests, testId ?? '', MockTest.fromDoc),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const LoadingView();
          }
          if (snap.hasError || snap.data == null) {
            return const ErrorView(message: 'Ye test nahi khula');
          }
          return _body(context, snap.data!);
        },
      ),
    );
  }

  Widget _scaffold(BuildContext context, MockTest t) {
    return Scaffold(
      appBar: AppBar(title: const Text('Mock Test')),
      body: _body(context, t),
    );
  }

  Widget _body(BuildContext context, MockTest t) {
    final loggedIn = context.watch<AuthService>().loggedIn;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          t.title,
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _chip('${t.totalQ} Questions'),
            _chip('${t.durationMin} min'),
            if (t.exam.isNotEmpty) _chip(t.exam),
            if (t.category.isNotEmpty) _chip(t.category),
            _chip('+2 sahi jawab'),
            if (t.negMarks > 0) _chip('-${t.negMarks} galat jawab'),
            if (t.premium) _chip('Premium'),
          ],
        ),
        if (t.premium && !loggedIn) ...[
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  const Icon(Icons.lock_outline),
                  const SizedBox(width: 8),
                  const Expanded(child: Text('Premium test — pehle login karo')),
                  FilledButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const MenuScreen()),
                    ),
                    child: const Text('Login'),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: t.questions.isEmpty
              ? null
              : () {
                  if (t.premium && !loggedIn) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Premium test ke liye login karo'),
                      ),
                    );
                    return;
                  }
                  Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => QuizScreen(test: t)),
                  );
                },
          icon: const Icon(Icons.play_arrow),
          label: const Text('Test Start Karo'),
        ),
        if (t.videoId.isNotEmpty) ...[
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () => openExternal(
              context,
              'https://www.youtube.com/watch?v=${t.videoId}',
            ),
            icon: const Icon(Icons.play_circle_outline),
            label: const Text('Solution Video'),
          ),
        ],
        if (t.questions.isEmpty) ...[
          const SizedBox(height: 12),
          const Text('Is test me abhi questions nahi hain.'),
        ],
      ],
    );
  }

  Widget _chip(String label) => Chip(label: Text(label));
}

// ---------------- QUIZ ----------------

class QuizScreen extends StatefulWidget {
  final MockTest test;
  const QuizScreen({super.key, required this.test});

  @override
  State<QuizScreen> createState() => _QuizScreenState();
}

class _QuizScreenState extends State<QuizScreen> {
  late final PageController _controller;
  final Map<int, int> _answers = {};
  final Set<int> _marked = {};
  int _index = 0;
  late int _remaining;
  Timer? _timer;
  bool _submitting = false;

  MockTest get _test => widget.test;

  @override
  void initState() {
    super.initState();
    _controller = PageController();
    _remaining = _test.durationMin * 60;
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted || _submitting) return;
      setState(() => _remaining--);
      if (_remaining <= 0) _submit(auto: true);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  String get _clock {
    final s = _remaining < 0 ? 0 : _remaining;
    final mm = (s ~/ 60).toString().padLeft(2, '0');
    final ss = (s % 60).toString().padLeft(2, '0');
    return '$mm:$ss';
  }

  @override
  Widget build(BuildContext context) {
    final total = _test.questions.length;
    return Scaffold(
      appBar: AppBar(
        title: Text(_test.title, overflow: TextOverflow.ellipsis),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: Chip(
              avatar: const Icon(Icons.timer_outlined, size: 18),
              label: Text(_clock),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: Row(
              children: [
                Text(
                  'Question ${_index + 1} of $total',
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const Spacer(),
                Text(
                  '${_answers.length}/$total jawab diye',
                  style: TextStyle(
                    fontSize: 12.5,
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                _statusCount(
                  context,
                  AppTheme.success,
                  '${_answers.length} Answered',
                ),
                const SizedBox(width: 16),
                _statusCount(
                  context,
                  Colors.orange,
                  '${_marked.where((i) => !_answers.containsKey(i)).length} Marked',
                ),
                const SizedBox(width: 16),
                _statusCount(
                  context,
                  Theme.of(context).colorScheme.outline,
                  '${total - _answers.length - _marked.where((i) => !_answers.containsKey(i)).length} Left',
                ),
              ],
            ),
          ),
          LinearProgressIndicator(value: (_index + 1) / total),
          Expanded(
            child: PageView.builder(
              controller: _controller,
              itemCount: total,
              onPageChanged: (i) => setState(() => _index = i),
              itemBuilder: (context, i) => _questionCard(i),
            ),
          ),
          _bottomBar(total),
        ],
      ),
    );
  }

  Widget _statusCount(BuildContext context, Color color, String label) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.circle, size: 8, color: color),
        const SizedBox(width: 5),
        Text(label, style: const TextStyle(fontSize: 12.5)),
      ],
    );
  }

  Widget _questionCard(int i) {
    final q = _test.questions[i];
    final picked = _answers[i];
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          q.text,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
        ),
        if (q.image.isNotEmpty) ...[
          const SizedBox(height: 12),
          ThumbImage(url: q.image, height: 180),
        ],
        const SizedBox(height: 16),
        for (var o = 0; o < q.options.length; o++)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _optionTile(i, o, q.options[o], picked == o),
          ),
        if (picked != null)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => setState(() => _answers.remove(i)),
              icon: const Icon(Icons.backspace_outlined, size: 18),
              label: const Text('Clear Response'),
              style: TextButton.styleFrom(
                foregroundColor: Theme.of(context).colorScheme.error,
              ),
            ),
          ),
      ],
    );
  }

  Widget _optionTile(int qi, int oi, String text, bool selected) {
    final scheme = Theme.of(context).colorScheme;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: () => setState(() => _answers[qi] = oi),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: selected ? scheme.primary : scheme.outlineVariant,
            width: selected ? 2 : 1,
          ),
          color: selected
              ? scheme.primary.withValues(alpha: 0.08)
              : Colors.transparent,
        ),
        child: Row(
          children: [
            CircleAvatar(
              radius: 14,
              backgroundColor:
                  selected ? scheme.primary : scheme.surfaceContainerHighest,
              child: Text(
                String.fromCharCode(65 + oi),
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.bold,
                  color: selected
                      ? scheme.onPrimary
                      : scheme.onSurfaceVariant,
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(text, style: const TextStyle(fontSize: 15))),
          ],
        ),
      ),
    );
  }

  Widget _bottomBar(int total) {
    final last = _index == total - 1;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
        child: Row(
          children: [
            OutlinedButton(
              onPressed: _index == 0
                  ? null
                  : () => _controller.previousPage(
                        duration: const Duration(milliseconds: 250),
                        curve: Curves.easeOut,
                      ),
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 10),
              ),
              child: const Text('Previous'),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              onPressed: () => setState(() {
                if (_marked.contains(_index)) {
                  _marked.remove(_index);
                } else {
                  _marked.add(_index);
                }
              }),
              icon: Icon(
                _marked.contains(_index)
                    ? Icons.bookmark
                    : Icons.bookmark_border,
                size: 18,
              ),
              label: const Text('Mark'),
              style: OutlinedButton.styleFrom(
                foregroundColor:
                    _marked.contains(_index) ? Colors.orange : null,
                side: _marked.contains(_index)
                    ? const BorderSide(color: Colors.orange)
                    : null,
                padding: const EdgeInsets.symmetric(horizontal: 10),
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              onPressed: () => _palette(total),
              icon: const Icon(Icons.grid_view, size: 18),
              label: Text('${_answers.length}/$total'),
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 10),
              ),
            ),
            const Spacer(),
            FilledButton(
              onPressed: last
                  ? () => _confirmSubmit()
                  : () => _controller.nextPage(
                        duration: const Duration(milliseconds: 250),
                        curve: Curves.easeOut,
                      ),
              child: Text(last ? 'Submit' : 'Next'),
            ),
          ],
        ),
      ),
    );
  }

  void _palette(int total) {
    final scheme = Theme.of(context).colorScheme;
    showModalBottomSheet(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
              child: Row(
                children: [
                  _statusCount(context, scheme.primary, 'Answered'),
                  const SizedBox(width: 14),
                  _statusCount(context, Colors.orange, 'Marked'),
                  const SizedBox(width: 14),
                  _statusCount(
                    context,
                    scheme.outline,
                    'Current = kinara',
                  ),
                ],
              ),
            ),
            Flexible(
              child: GridView.builder(
                shrinkWrap: true,
                padding: const EdgeInsets.all(16),
                gridDelegate:
                    const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 6,
                  crossAxisSpacing: 8,
                  mainAxisSpacing: 8,
                ),
                itemCount: total,
                itemBuilder: (ctx, i) {
                  final done = _answers.containsKey(i);
                  final marked = !done && _marked.contains(i);
                  final current = i == _index;
                  return InkWell(
                    onTap: () {
                      Navigator.of(ctx).pop();
                      _controller.jumpToPage(i);
                    },
                    child: Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: done
                            ? scheme.primary
                            : marked
                                ? Colors.orange
                                : scheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(8),
                        border: current
                            ? Border.all(color: scheme.primary, width: 2.5)
                            : null,
                      ),
                      child: Text(
                        '${i + 1}',
                        style: TextStyle(
                          color: (done || marked) ? Colors.white : null,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ));
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _confirmSubmit() {
    final unanswered = _test.questions.length - _answers.length;
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Submit test?'),
        content: Text(
          unanswered == 0
              ? 'Saare jawab diye — result dekho!'
              : '$unanswered sawal chhoote hain. Phir bhi submit?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Ruko'),
          ),
          FilledButton(
            onPressed: () {
              Navigator.of(ctx).pop();
              _submit();
            },
            child: const Text('Submit'),
          ),
        ],
      ),
    );
  }

  Future<void> _submit({bool auto = false}) async {
    if (_submitting || !mounted) return;
    _submitting = true;
    _timer?.cancel();
    final result = ResultCalc.calc(_test, _answers);
    try {
      await context.read<UserStore>().saveHistory(
            HistoryEntry(
              testId: _test.id,
              title: _test.title,
              score: result.score,
              total: _test.questions.length * 2,
              correct: result.correct,
              wrong: result.wrong,
              skipped: result.skipped,
              ts: DateTime.now(),
            ),
          );
    } catch (_) {}
    if (!mounted) return;
    if (auto) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Time khatm — auto submit!')),
      );
    }
    var elapsed = _test.durationMin * 60 - _remaining;
    if (elapsed < 0) elapsed = 0;
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(
        builder: (_) => ResultScreen(
          test: _test,
          answers: Map.of(_answers),
          elapsedSeconds: elapsed,
        ),
      ),
    );
  }
}

/// Scoring: +2 sahi (website jaisa), -negMarks galat.
class ResultCalc {
  final int score;
  final int correct;
  final int wrong;
  final int skipped;

  const ResultCalc({
    required this.score,
    required this.correct,
    required this.wrong,
    required this.skipped,
  });

  static ResultCalc calc(MockTest test, Map<int, int> answers) {
    var correct = 0;
    var wrong = 0;
    var skipped = 0;
    for (var i = 0; i < test.questions.length; i++) {
      final q = test.questions[i];
      final userAns = answers[i];
      if (userAns == null) {
        skipped++;
        continue;
      }
      final validCorrect = q.correct >= 0 && q.correct < q.options.length;
      if (validCorrect && userAns == q.correct) {
        correct++;
      } else {
        wrong++;
      }
    }
    final score = (correct * 2 - wrong * test.negMarks).round();
    return ResultCalc(
      score: score,
      correct: correct,
      wrong: wrong,
      skipped: skipped,
    );
  }
}

// ---------------- RESULT ----------------

/// Stateful sirf isliye: 'View Solutions' dabane par neeche wale
/// review hisse tak scroll karna hai. Constructor pehle jaisa hi hai.
class ResultScreen extends StatefulWidget {
  final MockTest test;
  final Map<int, int> answers;

  /// Test me laga asal samay (seconds) — QuizScreen bhejta hai.
  /// Null ho to Time Taken wala tile nahi banta.
  final int? elapsedSeconds;
  const ResultScreen({
    super.key,
    required this.test,
    required this.answers,
    this.elapsedSeconds,
  });

  @override
  State<ResultScreen> createState() => _ResultScreenState();
}

class _ResultScreenState extends State<ResultScreen> {
  final ScrollController _scroll = ScrollController();
  final GlobalKey _solutionsKey = GlobalKey();

  MockTest get test => widget.test;
  Map<int, int> get answers => widget.answers;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _toSolutions() {
    final ctx = _solutionsKey.currentContext;
    if (ctx == null) return;
    Scrollable.ensureVisible(
      ctx,
      duration: const Duration(milliseconds: 400),
      curve: Curves.easeOut,
    );
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final r = ResultCalc.calc(test, answers);
    final total = test.questions.length;
    final pct = total == 0 ? 0 : (r.correct * 100 / total).round();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Result'),
        actions: [
          IconButton(
            icon: const Icon(Icons.share_outlined),
            tooltip: 'Share',
            onPressed: () => Share.share(
              'Maine "${test.title}" me ${r.score}/${total * 2} score kiya! Tum bhi try karo: https://studygyaan.in',
            ),
          ),
        ],
      ),
      body: ListView(
        controller: _scroll,
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  SizedBox(
                    width: 168,
                    height: 168,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        SizedBox(
                          width: 168,
                          height: 168,
                          child: CircularProgressIndicator(
                            value: total == 0 ? 0 : pct / 100,
                            strokeWidth: 12,
                            backgroundColor: scheme.surfaceContainerHighest,
                            color: scheme.primary,
                          ),
                        ),
                        Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              'NET SCORE',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 1.2,
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${r.score}/${total * 2}',
                              style: const TextStyle(
                                fontSize: 32,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            Text(
                              '$pct% Marks',
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: AppTheme.success,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(
                    children: [
                      _statBox(
                        context,
                        Icons.check_circle_outline,
                        '${r.correct}',
                        'Sahi',
                        Colors.green,
                      ),
                      const SizedBox(width: 10),
                      _statBox(
                        context,
                        Icons.cancel_outlined,
                        '${r.wrong}',
                        'Galat',
                        Colors.red,
                      ),
                      const SizedBox(width: 10),
                      _statBox(
                        context,
                        Icons.hourglass_empty,
                        '${r.skipped}',
                        'Chhoote',
                        Colors.grey,
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'Accuracy $pct% • +2 sahi • -${test.negMarks} galat',
                    style: TextStyle(color: scheme.outline),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: _toSolutions,
                  icon: const Icon(Icons.menu_book_outlined),
                  label: const Text('View Solutions'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => Navigator.of(context).pushReplacement(
                    MaterialPageRoute(builder: (_) => QuizScreen(test: test)),
                  ),
                  icon: const Icon(Icons.refresh),
                  label: const Text('Retake Test'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          _efficiencyCard(context, r),
          const SizedBox(height: 16),
          Container(
            key: _solutionsKey,
            child: const Text(
              'Solutions • Review answers',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
          ),
          for (var i = 0; i < total; i++) _reviewTile(context, i),
        ],
      ),
    );
  }

  /// Efficiency Metrics — sirf asal numbers: accuracy (diye gaye
  /// jawabon par), laga samay aur prati-sawal samay. Rank/percentile
  /// jaisa data system me hai hi nahi, isliye woh tiles NAHI bante.
  Widget _efficiencyCard(BuildContext context, ResultCalc r) {
    final attempted = answers.length;
    final acc = attempted == 0
        ? '—'
        : '${(r.correct * 100 / attempted).toStringAsFixed(1)}%';
    final el = widget.elapsedSeconds;
    final timeTaken = el == null
        ? null
        : '${el ~/ 60}:${(el % 60).toString().padLeft(2, '0')} / ${test.durationMin}m';
    final avg = (el != null && attempted > 0)
        ? '${(el / attempted).round()}s / Question'
        : null;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Efficiency Metrics',
              style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _metricTile(
                  context,
                  Icons.gps_fixed_outlined,
                  'Accuracy',
                  acc,
                ),
                if (timeTaken != null) ...[
                  const SizedBox(width: 10),
                  _metricTile(
                    context,
                    Icons.timer_outlined,
                    'Time Taken',
                    timeTaken,
                  ),
                ],
                if (avg != null) ...[
                  const SizedBox(width: 10),
                  _metricTile(
                    context,
                    Icons.speed_outlined,
                    'Avg / Question',
                    avg,
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _metricTile(
    BuildContext context,
    IconData icon,
    String label,
    String value,
  ) {
    final scheme = Theme.of(context).colorScheme;
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
        decoration: BoxDecoration(
          color: scheme.surfaceContainerHighest.withValues(alpha: 0.55),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          children: [
            Icon(icon, size: 19, color: scheme.primary),
            const SizedBox(height: 5),
            Text(
              value,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 15.5,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              label,
              style: TextStyle(
                fontSize: 11.5,
                color: scheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _statBox(
    BuildContext context,
    IconData icon,
    String n,
    String label,
    Color color,
  ) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          children: [
            Icon(icon, size: 21, color: color),
            const SizedBox(height: 5),
            Text(
              n,
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: color,
              ),
            ),
            Text(label, style: const TextStyle(fontSize: 12)),
          ],
        ),
      ),
    );
  }

  Widget _reviewTile(BuildContext context, int i) {
    final q = test.questions[i];
    final userAns = answers[i];
    final validCorrect = q.correct >= 0 && q.correct < q.options.length;
    final isRight = validCorrect && userAns == q.correct;
    return Card(
      margin: const EdgeInsets.only(top: 8),
      child: ExpansionTile(
        leading: Icon(
          userAns == null
              ? Icons.remove_circle_outline
              : (isRight ? Icons.check_circle : Icons.cancel),
          color: userAns == null
              ? Colors.orange
              : (isRight ? Colors.green : Colors.red),
        ),
        title: Text('Q${i + 1}. ${q.text}', maxLines: 2),
        children: [
          for (var o = 0; o < q.options.length; o++)
            ListTile(
              dense: true,
              leading: Text(String.fromCharCode(65 + o)),
              title: Text(q.options[o]),
              tileColor: (validCorrect && o == q.correct)
                  ? Colors.green.withValues(alpha: 0.12)
                  : (userAns == o ? Colors.red.withValues(alpha: 0.12) : null),
            ),
          if (q.explanation.isNotEmpty)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'Samjhao: ${q.explanation}',
                  style: const TextStyle(fontStyle: FontStyle.italic),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
