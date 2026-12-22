import type { Backend } from "./backend";
import { tr } from "./i18n/lang";
import { changedFiles, type FileStamp } from "./team";

/** 저장한 글의 글자 수. null은 바뀐 글이 있는데 확인하지 못한 것, undefined는 알릴 것이 없는 것(길이를 정하지 않은 요청, 글을 저장하지 않음). */
export type SavedLength = number | null | undefined;

/** 글자 수를 정하거나 묻거나, 글을 줄여 달라는 요청인지. 잘못 잡아도 저장한 글의 실제 길이가 한 줄 더 보일 뿐이다. */
export function asksLength(text: string): boolean {
  return /글자\s*수(?!정)|몇\s*글?자(?![리루녀])|자\s*(?:이내|이하|미만)|\d\s*글자|\d\s*자(?=\s*(?:이상|안|내|까지|정도|쯤|로|만|짜리|를)|[^가-힣]|$)/.test(text.replace(/제\s*\d+\s*자/g, ""))
    || /더\s*짧게|(?:글|문장|문구|문자|답장|메시지|본문|내용|분량|길이)[^\n]{0,20}(?:줄여|줄이|단축)/.test(text)
    || /\d[\s-]*(?:characters?|chars?)\b|\bchar(?:acter)?\s+(?:count|limit)\b|\bhow many characters\b|\b(?:shorten|shorter|condense)\b/i.test(text);
}

/**
 * 작업 전후의 폴더를 비교해, 바뀐 파일이 글 파일 하나뿐일 때만 그 글을 센다.
 * 글 파일이 섞여 여럿이 바뀌었거나 읽지 못하면 어느 것인지 짐작하지 않고 null이다.
 */
export async function savedLength(backend: Backend, roomId: string, before: FileStamp[] | null, after: FileStamp[] | null): Promise<SavedLength> {
  if (!before || !after) return null;
  const { added, changed } = changedFiles(before, after);
  const files = [...added, ...changed];
  if (!files.some((path) => /\.(?:txt|text|md|markdown)$/i.test(path))) return undefined;
  return files.length === 1 ? backend.textLength(roomId, files[0]).catch(() => null) : null;
}

/**
 * AI의 답 앞에 앱이 센 길이를 적는다. AI의 글은 지우거나 고치지 않는다. always가 거짓이면(보고와 검토) 정정할 때만 적는다.
 * 답의 "100자"가 제한을 말한 것인지 틀린 길이인지는 알 수 없으므로, 어긋난 값이 없어 보여도 센 값을 먼저 읽게 한다.
 * 요청에도 없고 센 값과도 다른 글자 수가 있으면 정정으로 적고, 뒤의 글이 AI의 원문임을 밝힌다.
 * 실제로 75자인 글을 팀장이 67자라고 알린 일이 있었다(2026-12-23).
 */
export function withLength(answer: string, length: SavedLength, request: string, always = true): string {
  if (length === undefined) return answer;
  const t = tr().record;
  const mismatch = strays(answer, length, request);
  if (!mismatch && !always) return answer;
  const line = length === null ? t.savedLengthUnknown : mismatch ? t.savedLengthFix(length) : t.savedLength(length);
  return [line, mismatch ? t.aiOriginal : "", answer].filter(Boolean).join("\n\n");
}

/**
 * 팀장이 일을 넘기면서 글자 수를 미리 적었으면, 저장한 글의 값이 아님을 첫 줄에 적는다. AI의 글은 지우거나 고치지 않는다.
 * 실제로 넘기기 전에 초안과 "총 62자"를 보였는데 저장한 글은 80자였다(2026-12-23). length는 앞의 작업에서 앱이 센 값이다.
 */
export function beforeSave(answer: string, length: SavedLength, request: string): string {
  return strays(answer, length, request) ? `${tr().record.notSavedYet}\n\n${answer}` : answer;
}

/** 요청에도 없고 앱이 센 값과도 다른 글자 수가 답에 있는지. */
function strays(answer: string, length: SavedLength, request: string): boolean {
  const known = new Set([length, ...counts(request)]);
  return counts(answer).some((n) => !known.has(n));
}

/** 글에 적힌 글자 수(67자, 67글자, 67 characters). 3자리와 제3자는 글자 수가 아니다. */
function counts(text: string): number[] {
  const found = text.replace(/제\s*\d+\s*자/g, "").matchAll(/(\d[\d,]*)[\s-]*(?:글자|자(?![리녀루매])|characters?\b|chars?\b)/gi);
  return [...found].map((m) => Number(m[1].replaceAll(",", "")));
}
