import { defineConfig } from "vitest/config";

// 교차 검토의 효과를 잰다. 실제 AI를 수십 번 부른다. 시험이 아니라 실험이다: npm run measure
export default defineConfig({ test: { include: ["measure/**/*.measure.ts"], testTimeout: 3 * 60 * 60 * 1000, fileParallelism: false } });
