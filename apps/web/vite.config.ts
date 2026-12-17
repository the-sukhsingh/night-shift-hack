import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { BLOG_POSTS } from "./src/lib/blog-posts";
import {
  SEO_TITLE,
  getAppHeadTags,
  getLandingHeadTags,
  getLandingSemanticFallback,
  renderBlogIndexHtml,
  renderBlogPostHtml,
} from "./src/lib/seo";

function browcodeSeoPlugin(siteMode: "landing" | "app" | "all", outDir: string): Plugin {
  const isAppOnly = siteMode === "app";
  return {
    name: "browcode-seo",
    transformIndexHtml(html) {
      const title = isAppOnly ? "Browcode Workspace" : SEO_TITLE;
      let nextHtml = html.replace("<title>Browcode</title>", `<title>${title}</title>`);
      if (!isAppOnly) {
        nextHtml = nextHtml.replace(
          '<div id="root"></div>',
          `<div id="root">${getLandingSemanticFallback()}\n    </div>`,
        );
      }
      return {
        html: nextHtml,
        tags: isAppOnly ? getAppHeadTags() : getLandingHeadTags(),
      };
    },
    closeBundle() {
      if (isAppOnly) return;
      const distRoot = path.resolve(__dirname, outDir);
      const indexPath = path.join(distRoot, "index.html");
      if (!fs.existsSync(indexPath)) return;

      const builtHtml = fs.readFileSync(indexPath, "utf8");
      const blogDir = path.join(distRoot, "blog");
      fs.mkdirSync(blogDir, { recursive: true });
      fs.writeFileSync(path.join(blogDir, "index.html"), renderBlogIndexHtml(builtHtml), "utf8");

      for (const post of BLOG_POSTS) {
        const postDir = path.join(blogDir, post.slug);
        fs.mkdirSync(postDir, { recursive: true });
        fs.writeFileSync(path.join(postDir, "index.html"), renderBlogPostHtml(builtHtml, post), "utf8");
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const siteMode = mode === "landing" || mode === "app" ? mode : "all";
  const outDir = siteMode === "all" ? "dist" : `dist-${siteMode}`;

  return {
    plugins: [react(), tailwindcss(), browcodeSeoPlugin(siteMode, outDir)],
    define: {
      "import.meta.env.VITE_SITE_MODE": JSON.stringify(siteMode),
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      port: 3000,
    },
    build: {
      outDir,
    },
    optimizeDeps: {
      include: ["monaco-editor", "@xterm/xterm", "@xterm/addon-fit"],
    },
  };
});
