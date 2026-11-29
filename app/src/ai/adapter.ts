import type { Ai, Level } from "../roles";
import { agy } from "./agy";
import { claude } from "./claude";
import { codex } from "./codex";
import type { AiEvent } from "./events";

/** AI 하나를 띄우고 읽는 방법. AI마다 명령, 옵션, 출력 모양이 다르다. (docs/기술명세.md 4장) */
export type Adapter = {
  cmd: string;
  /**
   * 권한과 생각 깊이를 항상 명시한다. write가 아니면 읽기만 한다.
   * images는 붙인 이미지의 절대 경로다. 프롬프트에 적힌 경로만으로 이미지를 못 여는 AI가 옵션으로 받는다.
   * noModel이면 모델을 지정하지 않는다. 지정한 모델을 이 구독으로 쓸 수 없을 때 물러나는 길이다.
   */
  args(o: { resume: string | null; write: boolean; level: Level; images?: string[]; noModel?: boolean }): string[];
  /** stdout 한 줄을 사건으로 바꾼다. 모르는 줄은 버린다. */
  parse(line: string): AiEvent[];
  /** 이어가려던 대화가 없어서 난 오류인가. */
  lost(error: string): boolean;
};

export const ADAPTERS: Record<Ai, Adapter> = { claude, codex, gemini: agy };
