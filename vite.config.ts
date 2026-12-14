import "vite-plus/test/config";
import { defineConfig } from "vite-plus";

const IGNORE_PATTERNS = [
  "dist",
  "**/dist/**",
  "node_modules",
  "pnpm-lock.yaml",
  "*.tsbuildinfo",
  ".agents/**",
  "docs/**",
];

export default defineConfig({
  test: {
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
    allowOnly: !process.env.CI,
    retry: 0,
  },
  fmt: {
    ignorePatterns: IGNORE_PATTERNS,
    sortPackageJson: {},
  },
  lint: {
    ignorePatterns: IGNORE_PATTERNS,
    plugins: ["eslint", "oxc", "react", "unicorn", "typescript"],
    categories: {
      correctness: "warn",
      suspicious: "warn",
      perf: "warn",
    },
    rules: {
      "oxc/no-accumulating-spread": "error",
      "react/purity": "error",
      "react/refs": "error",
      "react/exhaustive-effect-dependencies": "error",
      "react/set-state-in-effect": "error",
      "react/immutability": "error",
      "react/no-array-index-key": "error",
      "react/no-unstable-nested-components": "error",
      "react/static-components": "error",
      "react-in-jsx-scope": "off",
      "eslint/no-underscore-dangle": "off",
      "eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "react",
              importNames: ["useMemo", "useCallback", "memo"],
              message:
                "React Compiler handles memoization automatically; remove manual memoization.",
            },
          ],
        },
      ],
      "unicorn/no-useless-spread": "error",
      "unicorn/require-module-specifiers": "error",
      "unicorn/prefer-add-event-listener": "off",
      "unicorn/no-array-sort": "off",
      "unicorn/consistent-function-scoping": "off",
    },
  },
});
