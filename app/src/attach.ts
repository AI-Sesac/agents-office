/** 붙인 파일 다루기. 붙인 파일은 방의 폴더에서 본 경로로 들고 다닌다. */

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|heic|tiff?)$/i;
export const isImage = (path: string) => IMAGE.test(path);
/** 화면에 보이는 이름. 경로는 보이지 않는다. */
/** 경로의 마지막 이름. 윈도우 경로(`\\`)도 나눈다. */
export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** 커서 바로 앞이 `@글자`이면 그 자리와 글자를 돌려준다. `@`는 줄의 처음이나 공백 뒤에서만 친다(메일 주소와 구분). */
export function atQuery(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null;
}

/** `@` 뒤에 친 글자가 들어간 파일만 남긴다. 맥의 파일 이름은 풀어쓴 한글일 수 있어 맞춰서 비교한다. */
export function matchFiles(files: string[], query: string): string[] {
  const q = query.normalize("NFC").toLowerCase();
  return files.filter((f) => fileName(f).normalize("NFC").toLowerCase().includes(q));
}

/** `@글자`를 지운 글. 고른 파일은 칩으로 올라간다. */
export function dropAt(text: string, at: { start: number; query: string }): string {
  return text.slice(0, at.start) + text.slice(at.start + 1 + at.query.length);
}

/** AI에게 건넬 글. 붙인 파일의 경로를 글 뒤에 적는다. */
export function withFiles(body: string, files: string[]): string {
  if (files.length === 0) return body;
  return `${body}\n\n[붙인 파일]\n${files.map((f) => `- ${f}`).join("\n")}`.trim();
}
