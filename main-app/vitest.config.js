import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.js"],
    clearMocks: true,
    fileParallelism: false, // run test files one at a time, like jest --runInBand
  },
});
