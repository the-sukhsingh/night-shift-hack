import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import cssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

let initialized = false;

/** Configure Monaco Editor with Vite-bundled workers and the `browcode-dark` and `browcode-light` themes. */
export function ensureMonacoSetup(): void {
  if (initialized || typeof self === "undefined") return;
  initialized = true;

  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker(_: unknown, label: string) {
      if (label === "json") return new jsonWorker();
      if (label === "css" || label === "scss" || label === "less") return new cssWorker();
      if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
      if (label === "typescript" || label === "javascript") return new tsWorker();
      return new editorWorker();
    },
  };

  monaco.editor.defineTheme("browcode-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#191919",
      "editor.foreground": "#f5f5f5",
      "editor.lineHighlightBackground": "#212121",
      "editor.selectionBackground": "#1e3a8a66",
      "editor.inactiveSelectionBackground": "#26262699",
      "editorLineNumber.foreground": "#737373",
      "editorLineNumber.activeForeground": "#e5e5e5",
      "editorGutter.background": "#191919",
      "editorIndentGuide.background1": "#2a2a2a",
      "editorIndentGuide.activeBackground1": "#333333",
      "editorCursor.foreground": "#2b7fff",
      "editorWidget.background": "#212121",
      "editorWidget.border": "#262626",
      "diffEditor.insertedTextBackground": "#3fb95022",
      "diffEditor.removedTextBackground": "#f8514922",
      "scrollbarSlider.background": "#33333380",
      "scrollbarSlider.hoverBackground": "#525252a0",
      "scrollbarSlider.activeBackground": "#2b7fff90",
    },
  });

  monaco.editor.defineTheme("browcode-light", {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#fbfbfb",
      "editor.foreground": "#181818",
      "editor.lineHighlightBackground": "#f2f2f2",
      "editor.selectionBackground": "#c7dbff",
      "editor.inactiveSelectionBackground": "#e5eefc",
      "editorLineNumber.foreground": "#a1a1a1",
      "editorLineNumber.activeForeground": "#262626",
      "editorGutter.background": "#fbfbfb",
      "editorIndentGuide.background1": "#e9e9e9",
      "editorIndentGuide.activeBackground1": "#d4d4d4",
      "editorCursor.foreground": "#056dff",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#e9e9e9",
      "diffEditor.insertedTextBackground": "#1a7f3722",
      "diffEditor.removedTextBackground": "#cf222e22",
      "scrollbarSlider.background": "#d4d4d480",
      "scrollbarSlider.hoverBackground": "#a1a1a1a0",
      "scrollbarSlider.activeBackground": "#056dff90",
    },
  });

  loader.config({ monaco });
}
