import { ArrowLeft, ArrowRight, ArrowUpRight, Github, Moon, Sun } from "lucide-react";
import { useEffect } from "react";
import { BrowcodeMark, BrowcodeWordmark } from "@/components/BrowcodeLogo";
import { BLOG_POSTS } from "@/lib/blog-posts";
import { APP_ORIGIN, SITE_MODE } from "@/lib/site-config";
import { toggleTheme, useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import "./landing.css";
import "./blog.css";

const GITHUB_URL = "https://github.com/the-sukhsingh/browcode";

function navigatePath(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

export function BlogIndexPage() {
  const dark = useTheme() === "dark";

  useEffect(() => {
    document.title = "Engineering Blog — Browcode";
  }, []);

  return (
    <div className="landing lp" id="lp-top">
      <header className="lp-header">
        <div className="lp-nav-bar">
          <a
            href="/"
            className="lp-logo"
            aria-label="Browcode home"
            onClick={(e) => navigatePath(e, "/")}
          >
            <BrowcodeMark size={29} />
            <BrowcodeWordmark />
          </a>
          <nav aria-label="Main">
            <a href="/" onClick={(e) => navigatePath(e, "/")}>
              Home
            </a>
            <a href="/blog" aria-current="page" onClick={(e) => navigatePath(e, "/blog")}>
              Blog
            </a>
          </nav>
          <div className="lp-actions">
            <a href={GITHUB_URL} rel="noopener noreferrer" aria-label="Browcode on GitHub">
              <Github size={17} /> GitHub
            </a>
            <button
              className="lp-theme"
              aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
              onClick={toggleTheme}
            >
              {dark ? <Sun size={18} /> : <Moon size={17} />}
            </button>
            <Button
              render={
                SITE_MODE === "landing" ? (
                  <a href={`${APP_ORIGIN}/pair`} />
                ) : (
                  <a href="/pair" onClick={(e) => navigatePath(e, "/pair")} />
                )
              }
              nativeButton={false}
              variant="default"
              size="lg"
              className="btn-tactile"
            >
              Open workspace <ArrowUpRight />
            </Button>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-width lp-blog-hero">
          <div className="lp-blog-eyebrow">Browcode Engineering</div>
          <h1>How Browcode works under the hood.</h1>
          <p>
            Deep dives into Browcode’s architecture: end-to-end encryption, WebRTC data channels, AI coding agents,
            Monaco editor RPC, integrated PTY terminals, and Git source control.
          </p>
        </section>

        <section className="lp-width lp-blog-grid" aria-label="Blog articles">
          {BLOG_POSTS.map((post) => (
            <a
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="lp-blog-card"
              onClick={(e) => navigatePath(e, `/blog/${post.slug}`)}
            >
              <div>
                <div className="lp-blog-meta">
                  <span className="lp-blog-cat">{post.category}</span>
                  <span>{post.readingTime}</span>
                  <time dateTime={post.publishedAt}>{post.publishedAt}</time>
                </div>
                <h2>{post.title}</h2>
                <p>{post.description}</p>
              </div>
              <span className="lp-blog-read">
                Read article <ArrowRight size={15} />
              </span>
            </a>
          ))}
        </section>
      </main>

      <footer className="lp-width lp-footnote">
        <span>© {new Date().getFullYear()} Browcode</span>
        <div className="lp-links">
          <a href="/" onClick={(e) => navigatePath(e, "/")}>
            <ArrowLeft size={13} /> Back to home
          </a>
          <a href={GITHUB_URL} rel="noopener noreferrer">
            GitHub <ArrowUpRight size={13} />
          </a>
        </div>
      </footer>
    </div>
  );
}
