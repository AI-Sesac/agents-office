import type { Ai, Level } from "../roles";
import { agy } from "./agy";
import { claude } from "./claude";
import { codex } from "./codex";
import type { AiEvent } from "./events";
import type { Reach } from "./reach";

/** AI 하나를 띄우고 읽는 방법. AI마다 명령, 옵션, 출력 모양이 다르다. (docs/기술명세.md 4장) */
export type Adapter = {
  cmd: string;
  /**
   * 권한과 추론 수준를 항상 명시한다. write가 아니면 읽기만 한다.
   * images는 붙인 이미지의 절대 경로다. 프롬프트에 적힌 경로만으로 이미지를 못 여는 AI가 옵션으로 받는다.
   * model은 넘길 모델 이름이다(추천이나 사용자가 고른 것, `models.ts`). 없으면 지정하지 않아 그 CLI의 기본으로 돈다.
   * reach는 파일을 고치는 쪽이 셸로 닿는 범위다(`reach.ts`). 없으면 방의 폴더 안만 고치고 네트워크는 막는다(윈도우, 시험).
   * userRuleDirs는 사용자 전역의 지침 파일이 있는 폴더들이다. 그 안의 지침은 읽지 않게 한다(끌 수 있는 AI만. 지금은 클로드).
   */
  args(o: { resume: string | null; write: boolean; level: Level; images?: string[]; model?: string | null; reach?: Reach | null; userRuleDirs?: string[] }): string[];
  /** stdout 한 줄을 사건으로 바꾼다. 모르는 줄은 버린다. */
  parse(line: string): AiEvent[];
  /** 이어가려던 대화가 없어서 난 오류인가. */
  lost(error: string): boolean;
};

export const ADAPTERS: Record<Ai, Adapter> = { claude, codex, gemini: agy };
