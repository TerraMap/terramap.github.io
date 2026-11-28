import js from "@eslint/js";
import pluginReact from "eslint-plugin-react";
import pluginReactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  { ignores: ["dist/", "native/"] },
  {
    files: [
      "**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"
    ],
    plugins: { js },
    extends: [
      "js/recommended"
    ],
    languageOptions: {
      globals: globals.browser
    }
  },
  ...tseslint.configs.strict,
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./tsconfig.test.json", "./tsconfig.worker.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-deprecated": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-unnecessary-condition": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "no-restricted-syntax": ["error", {
        selector: "Identifier[name=/^(showOpenFilePicker|showSaveFilePicker|showDirectoryPicker)$/]",
        message: "Chrome's File System Access pickers refuse to open Terraria's save folders (they're 'system' folders), with no way to fall back. Use an <input type=\"file\"> instead. See src/lib/fileSource.ts.",
      }]
    }
  },
  pluginReact.configs.flat.recommended,
  pluginReact.configs.flat['jsx-runtime'],
  {
    plugins: { "react-hooks": pluginReactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    }
  },
  { settings: { react: { version: "detect" } } },
  {
    rules: {
      "quote-props": ["error", "as-needed"],
    }
  }
]);
