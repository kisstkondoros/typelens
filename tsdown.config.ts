import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { extension: "src/extension.ts" },
  format: ["cjs"],
  outDir: "dist",
  sourcemap: true,
  clean: true,
  outputOptions: {
    entryFileNames: "[name].js",
    codeSplitting: false,
  },
  deps: {
    alwaysBundle: [/.*/],
    neverBundle: ["vscode"],
    onlyBundle: false,
  },
});
