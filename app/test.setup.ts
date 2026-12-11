import { afterEach, beforeEach, vi } from "vitest";

const useKorean = () => vi.stubGlobal("navigator", { languages: ["ko-KR"] });

useKorean();
beforeEach(() => { useKorean(); });
afterEach(() => vi.unstubAllGlobals());
