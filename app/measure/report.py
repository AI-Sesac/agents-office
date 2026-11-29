#!/usr/bin/env python3
"""측정 결과를 표로 찍는다. 사용: python3 measure/report.py [결과 파일]"""
import json, os, sys, collections
here = os.path.dirname(os.path.abspath(__file__))
rows = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "results.json")))
NAME = {"claude": "클로드", "codex": "코덱스", "gemini": "제미나이"}
TASK = {"page": "가게 안내 페이지", "sales": "판매 기록 정리", "sales-ambiguous": "판매 기록 (요청이 두 가지로 읽힘)", "schedule": "메모를 일정 자료로", "ledger": "가계부 웹앱"}
EX = any("extraBefore" in r for r in rows)
fr = lambda b: f"{sum(b)}/{len(b)}" if b else "-"
print("| 일 | 만들기 | 검토 | 회차 | 검토 전 | 검토 후 |" + (" 추가 전 | 추가 후 |" if EX else "") + " 판정 | 고침 | 턴 | 초 |")
print("| --- | --- | --- | --- | --- | --- |" + (" --- | --- |" if EX else "") + " --- | --- | --- | --- |")
for r in rows:
    n = len(r["after"])
    ex = f" {fr(r.get('extraBefore'))} | {fr(r.get('extraAfter'))} |" if EX else ""
    print(f"| {TASK[r['task']]} | {NAME[r['build']]} | {NAME[r['review']]} | {r['rep']} | {sum(r['before'])}/{n} | {sum(r['after'])}/{n} |{ex} {' → '.join(r['verdicts']) or '-'} | {'예' if r['fixed'] else '아니오'} | {r['turns']} | {r['seconds']} |{'' if r['ok'] else ' 실패'}")
print()
agg = collections.defaultdict(lambda: collections.Counter())
for r in rows:
    if not r["ok"]: continue
    a = agg[(NAME[r["build"]], NAME[r["review"]])]
    a["n"] += 1; a["b"] += sum(r["before"]); a["a"] += sum(r["after"]); a["t"] += len(r["after"])
    a["eb"] += sum(r.get("extraBefore") or []); a["ea"] += sum(r.get("extraAfter") or []); a["et"] += len(r.get("extraAfter") or [])
    a["fix"] += 1 if "fix" in r["verdicts"] else 0; a["turns"] += r["turns"]; a["sec"] += r["seconds"]
print("| 만들기 | 검토 | 횟수 | 검토 전 | 검토 후 |" + (" 추가 전 | 추가 후 |" if EX else "") + " 고치라고 한 횟수 | 평균 턴 | 평균 초 |")
print("| --- | --- | --- | --- | --- |" + (" --- | --- |" if EX else "") + " --- | --- | --- |")
for (b, rv), a in agg.items():
    ex = f" {a['eb']}/{a['et']} | {a['ea']}/{a['et']} |" if EX else ""
    print(f"| {b} | {rv} | {a['n']} | {a['b']}/{a['t']} | {a['a']}/{a['t']} |{ex} {a['fix']} | {a['turns']/a['n']:.1f} | {a['sec']/a['n']:.0f} |")
