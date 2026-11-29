// 만든 가계부 앱에 예시 자료를 넣고 화면을 찍는다. 사용: node measure/shot.mjs <폴더> <그림 파일>
import path from 'node:path';
import { chromium } from '@playwright/test';
const [dir, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 }, locale: 'ko-KR' });
await p.goto('file://' + path.resolve(dir, 'index.html'));
const add = async (date, type, category, amount, memo) => { await p.fill('#date', date); await p.selectOption('#type', type); await p.fill('#category', category); await p.fill('#amount', amount); await p.fill('#memo', memo); await p.click('#save'); };
await add('2026-11-03', 'income', '월급', '2,500,000', '11월 급여');
await add('2026-11-03', 'expense', '교통', '1450', '버스');
await add('2026-11-08', 'expense', '식비', '12000', '점심');
await add('2026-11-15', 'expense', '식비', '30000', '저녁 모임');
await add('2026-11-20', 'expense', '책', '18000', '');
await add('2026-10-28', 'expense', '식비', '9000', '김밥');
await p.fill('#budget-category', '식비'); await p.fill('#budget-amount', '40000'); await p.click('#budget-save');
await p.selectOption('#month', '2026-11');
await p.click('#export');
await p.screenshot({ path: out, fullPage: true });
await b.close();
