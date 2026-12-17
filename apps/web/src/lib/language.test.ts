import { describe, expect, it } from "vitest";
import { baseName, detectMonacoLanguage } from "./language.js";

describe("@nightshift/web language helpers", () => {
  it("detects Monaco languages from file paths", () => {
    expect(detectMonacoLanguage("src/index.ts")).toBe("typescript");
    expect(detectMonacoLanguage("apps/web/src/App.tsx")).toBe("typescript");
    expect(detectMonacoLanguage("Dockerfile")).toBe("dockerfile");
    expect(detectMonacoLanguage("scripts/build.py")).toBe("python");
    expect(detectMonacoLanguage("README.md")).toBe("markdown");
    expect(detectMonacoLanguage("unknown.xyz")).toBe("plaintext");
  });

  it("extracts basenames", () => {
    expect(baseName("a/b/c.ts")).toBe("c.ts");
    expect(baseName("README.md")).toBe("README.md");
  });
});
