// Type-aware lint rules on top of the everyday config. Slower, so it runs as `pnpm lint:strict`.
import tseslint from "typescript-eslint";
import base from "./eslint.config.mjs";

const files = ["**/*.{ts,tsx}"];
const ignores = ["components/ui/**", "dist/**"];

export default [
  ...base,
  ...tseslint.configs.strictTypeChecked.map((config) => ({ ...config, files, ignores })),
  {
    files,
    ignores,
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Arrow functions that return a call's void result are this codebase's ordinary style.
      "@typescript-eslint/no-confusing-void-expression": "off",
      // Numbers in template strings are fine; anything else must be converted on purpose.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    // Tests assert on values they have just arranged, and write async callbacks to match real signatures.
    files: ["**/*.test.{ts,tsx}", "test/**"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/require-await": "off",
      // Testing Library queries return `HTMLElement`; the rule misreads casts to a narrower element as redundant.
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
      // Vitest's asymmetric matchers (`expect.stringMatching`) are typed as `any`.
      "@typescript-eslint/no-unsafe-assignment": "off",
    },
  },
];
