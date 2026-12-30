import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  {
    ignores: [
      ".local/**",
      "**/dist/**",
      "test-results/**",
      "playwright-report/**",
      "coverage/**",
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
];
