import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // other sessions keep their own checkouts under .claude/worktrees: their tests are not this checkout's
    exclude: [...configDefaults.exclude, ".claude/**"],
    setupFiles: ["./tests/setup.ts"],
    testTimeout: 45000,
    hookTimeout: 20000,
    fileParallelism: false,
  },
});
