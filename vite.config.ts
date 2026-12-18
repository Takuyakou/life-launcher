import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import packageJson from "./package.json";

export default defineConfig({
  plugins: [react()],
  // The app shows its version without a hand-maintained copy: the release bumps
  // package.json (checked against the other manifests by readme-contract.spec.ts).
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  clearScreen: false,
  // Let Rolldown separate dashboard hooks from helpers shared with other windows.
  // A shared app-core or catch-all vendor group would also pull in unrelated code.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: "motion",
              test: /[\\/]node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
    // Transform the entry, windows and dialogs when the server starts. Without this,
    // the first Visual QA test that opens the dictionary or the viewer pays for the transform and
    // can miss its 5 s expect timeout on a busy machine.
    warmup: {
      clientFiles: [
        "./src/main.tsx",
        "./src/App.tsx",
        "./src/components/ButtonEditDialog.tsx",
        "./src/components/DropRegisterDialog.tsx",
        "./src/components/HelpGuideDialog.tsx",
        "./src/components/ImportDialog.tsx",
        "./src/components/SettingsDialog.tsx",
        "./src/components/TodayPickerDialog.tsx",
        "./src/components/DictionaryWindow.tsx",
        "./src/components/InstructionViewer.tsx",
      ],
    },
  },
});
