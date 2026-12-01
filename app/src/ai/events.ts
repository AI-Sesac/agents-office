/** AI마다 출력 모양이 다르다. 해석기가 이 한 가지 모양으로 바꿔 넘긴다. (docs/기술명세.md 4.1) */
export type AiEvent =
  | { kind: "session"; id: string }
  | { kind: "text"; delta: string } // 글자 단위 증분
  | { kind: "message"; text: string } // 완성된 말 한 덩어리. 한 턴에 여럿 올 수 있다
  | { kind: "tool"; name: string; denied?: boolean; detail?: string; ref?: string } // 도구를 썼다. denied면 권한이 없어 막혔다. detail은 그 대상(명령 첫 줄, 파일 이름, 찾는 말). ref는 그 도구 호출의 id
  | { kind: "blocked"; reason: string; tool?: string; detail?: string; ref?: string } // 도구가 막혔다. reason은 거부 문구의 원문. ref로 앞의 도구 호출과 짝짓는다
  | { kind: "limit" } // 한도에 걸렸다
  | { kind: "fail"; reason: "auth" | "model" | "other" } // model: 지정한 모델이 없거나 이 구독으로는 쓸 수 없다
  | { kind: "usage"; used?: number; window?: number } // 지금 대화의 크기(토큰)와 대화창 크기. 한 줄에 한쪽만 올 수 있다
  | { kind: "done"; ok: boolean; text?: string };

/** 도구의 대상을 한 줄로 줄인다. 파일은 경로를 빼고 이름만, 명령은 첫 줄만 남긴다. */
export function toolDetail(input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  const pick = (...keys: string[]) => keys.map((k) => input[k]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const file = pick("file_path", "notebook_path", "path", "Path", "AbsolutePath", "TargetFile", "DirectoryPath");
  if (file) return file.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || undefined;
  const text = pick("command", "CommandLine", "pattern", "query", "Query", "url", "Url", "description");
  return text ? text.trim().split("\n")[0].trim() || undefined : undefined;
}

/** 셸 감싸기(`/bin/zsh -lc "…"`)를 벗긴다. */
export const unwrapShell = (cmd: string) => cmd.replace(/^\S*(?:zsh|bash|sh|pwsh|powershell)(?:\.exe)?\s+(?:-\w+\s+)*(["'])([\s\S]*)\1\s*$/, "$2");

/** 대상이 있을 때만 detail을 붙인다. */
export const withDetail = (e: Extract<AiEvent, { kind: "tool" }>, detail: string | undefined): AiEvent => (detail ? { ...e, detail } : e);

/** 막혔다는 뜻의 문구. 권한 거부, 샌드박스, 네트워크 막힘. */
const DENIAL = /operation not permitted|permission denied|not permitted|requires approval|denied automatically|was denied|could not resolve host|sandbox_apply|sandbox-exec|EPERM|EACCES/i;

/** 출력에서 막혔다는 줄만 모은다(앞의 다섯 줄, 줄마다 300자까지). 없으면 null. */
export function denialLines(text: string): string | null {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && DENIAL.test(l));
  return lines.length ? [...new Set(lines)].slice(0, 5).map((l) => l.slice(0, 300)).join("\n") : null;
}
