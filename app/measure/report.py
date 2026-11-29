#!/usr/bin/env python3
"""측정 결과를 표로 찍는다. 사용: python3 measure/report.py [결과 파일]"""
import json, os, sys, collections
here = os.path.dirname(os.path.abspath(__file__))
rows = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "results.json")))
NAME = {"claude": "클로드", "codex": "코덱스", "gemini": "제미나이"}
TASK = {"page": "가게 안내 페이지", "sales": "판매 기록 정리", "sales-ambiguous": "판매 기록 (요청이 두 가지로 읽힘)", "schedule": "메모를 일정 자료로", "ledger": "가계부 웹앱"}
print("| 일 | 만들기 | 검토 | 회차 | 검토 전 | 검토 후 | 판정 | 고침 | 턴 | 초 |")
print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for r in rows:
    n = len(r["after"])
    print(f"| {TASK[r['task']]} | {NAME[r['build']]} | {NAME[r['review']]} | {r['rep']} | {sum(r['before'])}/{n} | {sum(r['after'])}/{n} | {' → '.join(r['verdicts']) or '-'} | {'예' if r['fixed'] else '아니오'} | {r['turns']} | {r['seconds']} |{'' if r['ok'] else ' 실패'}")
print()
agg = collections.defaultdict(lambda: [0, 0, 0, 0, 0])
for r in rows:
    if not r["ok"]: continue
    k = "다른 AI가 검토" if r["build"] != r["review"] else "같은 AI가 검토"
    a = agg[k]; a[0] += 1; a[1] += sum(r["before"]); a[2] += sum(r["after"]); a[3] += len(r["after"]); a[4] += 1 if "fix" in r["verdicts"] else 0
print("| 구성 | 돌린 횟수 | 검토 전 통과 항목 | 검토 후 통과 항목 | 고치라고 한 횟수 |")
print("| --- | --- | --- | --- | --- |")
for k, a in agg.items():
    print(f"| {k} | {a[0]} | {a[1]}/{a[3]} | {a[2]}/{a[3]} | {a[4]} |")
