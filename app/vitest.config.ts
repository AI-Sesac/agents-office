import { defineConfig } from "vitest/config";

// 화면 조작 시험(e2e/)은 Playwright가 돌린다. 여기서는 src의 단위 시험만.
export default defineConfig({ test: { include: ["src/**/*.test.ts"], setupFiles: ["./test.setup.ts"] } });
