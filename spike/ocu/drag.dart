// 시험용 Flutter 프로젝트의 lib/main.dart로 복사해 Release로 실행한다.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';

void main() {
  var moves = 0, drops = 0;
  var held = false;
  var point = const Offset(100, 72);
  void record() => stdout.writeln(
    jsonEncode([held, moves, drops, point.dx.round(), point.dy.round()]),
  );
  record();
  runApp(
    MaterialApp(
      home: Scaffold(
        body: StatefulBuilder(
          builder: (context, update) => Listener(
            onPointerDown: (e) {
              held = true;
              record();
            },
            onPointerUp: (e) {
              held = false;
              record();
            },
            onPointerCancel: (e) {
              held = false;
              record();
            },
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onPanUpdate: (e) {
                if (!held) return;
                update(() {
                  point = e.localPosition;
                  moves++;
                });
                record();
              },
              onPanEnd: (_) {
                drops++;
                record();
              },
              child: Stack(
                fit: StackFit.expand,
                children: [
                  const ColoredBox(color: Colors.blue),
                  Positioned(
                    left: point.dx - 20,
                    top: point.dy - 20,
                    width: 40,
                    height: 40,
                    child: const ColoredBox(color: Colors.orange),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
