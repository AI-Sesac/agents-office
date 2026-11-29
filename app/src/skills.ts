/**
 * 입력창의 `/` 스킬 고르기. 글의 맨 앞에 `/`를 치면 이 방에서 내 말을 받는 AI의 스킬 목록이 뜬다.
 * 고르면 `/이름 `이 글 맨 앞에 들어간다. 클로드, 코덱스는 글 안의 `/이름`을 보고 그 스킬을 쓴다(docs/CLI_FLAGS.md).
 */
export type Skill = { name: string; description: string };

/** 글 맨 앞의 `/` 뒤, 커서까지 친 글자. 맨 앞이 아니거나 커서가 첫 낱말을 벗어나면 null. */
export function slashQuery(text: string, caret: number): string | null {
  const m = /^\/([^\s/]*)$/.exec(text.slice(0, caret));
  return m ? m[1] : null;
}

/** 친 글자가 들어간 스킬. 이름이 그 글자로 시작하는 것을 앞에 둔다. */
export function matchSkills(skills: Skill[], query: string): Skill[] {
  const q = query.toLowerCase();
  const hit = skills.filter((s) => s.name.toLowerCase().includes(q));
  const starts = (s: Skill) => (s.name.toLowerCase().startsWith(q) || s.name.toLowerCase().split(":").pop()!.startsWith(q) ? 0 : 1);
  return hit.sort((a, b) => starts(a) - starts(b));
}

/** 고른 스킬을 글 맨 앞에 넣는다. 첫 낱말(`/친글자`)을 바꾸고 뒤의 글은 그대로 둔다. */
export function putSkill(text: string, name: string): string {
  const rest = text.replace(/^\/[^\s]*\s?/, "");
  return `/${name} ${rest}`;
}
