import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';
import 'package:flutter/rendering.dart';

// 캡처 시험을 명시한 Windows 단일 창 전용. 일반 배포판에서는 켜지 않는다.
void runCaptureTest(Widget app) {
  if (!const bool.fromEnvironment('OFFICE_CAPTURE_TEST') ||
      !Platform.isWindows ||
      Platform.environment['OFFICE_CAPTURE_TEST'] != '1' ||
      stdin.hasTerminal ||
      stdout.hasTerminal) {
    runApp(app);
    return;
  }
  final root = GlobalKey();
  runApp(RepaintBoundary(key: root, child: app));
  _readRequests(root);
}

Future<void> _readRequests(GlobalKey root) async {
  await for (final request
      in stdin.transform(utf8.decoder).transform(const LineSplitter())) {
    if (request != 'capture') return;
    await WidgetsBinding.instance.endOfFrame;
    final context = root.currentContext;
    if (context == null ||
        WidgetsBinding.instance.platformDispatcher.views.length != 1)
      return;
    final layer = context.findRenderObject() as RenderRepaintBoundary;
    final image = await layer.toImage(
      pixelRatio: View.of(context).devicePixelRatio,
    );
    try {
      final data = await image.toByteData(format: ui.ImageByteFormat.png);
      if (data == null) return;
      stdout.writeln(
        'office-test-frame ${base64Encode(data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes))}',
      );
      await stdout.flush();
    } finally {
      image.dispose();
    }
  }
}
