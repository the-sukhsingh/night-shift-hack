import { ArrowLeft, ArrowUpRight, ChevronDown, Github, Moon, Sun } from "lucide-react";
import { useEffect } from "react";
import { BrowcodeMark, BrowcodeWordmark } from "@/components/BrowcodeLogo";
import { BLOG_POSTS, getBlogPostBySlug } from "@/lib/blog-posts";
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

export function BlogPostPage({ slug }: { slug: string }) {
  const dark = useTheme() === "dark";
  const post = getBlogPostBySlug(slug);

  useEffect(() => {
    document.title = post ? `${post.title} — Browcode` : "Article not found — Browcode";
  }, [post]);

  if (!post) {
    return (
      <div className="landing lp" id="lp-top">
        <main className="lp-article-wrap">
          <a href="/blog" className="lp-back-link" onClick={(e) => navigatePath(e, "/blog")}>
            <ArrowLeft size={15} /> All articles
          </a>
          <h1>Article not found</h1>
          <p className="lp-article-desc">
            The requested article could not be found. Browse all Browcode engineering posts below.
          </p>
        </main>
      </div>
    );
  }

  const related = BLOG_POSTS.filter((p) => p.slug !== post.slug).slice(0, 2);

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
            <a href="/blog" onClick={(e) => navigatePath(e, "/blog")}>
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

      <main className="lp-article-wrap">
        <a href="/blog" className="lp-back-link" onClick={(e) => navigatePath(e, "/blog")}>
          <ArrowLeft size={15} /> All articles
        </a>

        <article>
          <header className="lp-article-header">
            <div className="lp-blog-meta">
              <span className="lp-blog-cat">{post.category}</span>
              <span>{post.readingTime}</span>
              <time dateTime={post.publishedAt}>{post.publishedAt}</time>
            </div>
            <h1>{post.title}</h1>
            <p className="lp-article-desc">{post.description}</p>
          </header>

          <aside className="lp-tldr" aria-label="Summary">
            <div className="lp-tldr-label">TL;DR</div>
            <p>{post.tldr}</p>
          </aside>

          <div className="lp-article-body">
            {post.sections.map((section) => (
              <section key={section.heading}>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((p) => (
                  <p key={p}>{p}</p>
                ))}
                {section.bullets && (
                  <ul>
                    {section.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                )}
                {section.code && (
                  <pre>
                    <code>{section.code.snippet}</code>
                  </pre>
                )}
              </section>
            ))}
          </div>

          {post.faq.length > 0 && (
            <section className="lp-article-faq" aria-label="Frequently asked questions">
              <h2>Frequently asked questions</h2>
              {post.faq.map((item) => (
                <details key={item.q}>
                  <summary>
                    {item.q}
                    <ChevronDown size={17} />
                  </summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </section>
          )}
        </article>

        <section className="lp-article-cta" aria-label="Try Browcode">
          <div>
            <strong>Try Browcode on your project</strong>
            <p style={{ color: "var(--sub)", fontSize: "14px", marginTop: "4px" }}>
              Run this in any folder with Node.js 20+:
            </p>
          </div>
          <code>npx browcode .</code>
        </section>

        {related.length > 0 && (
          <section style={{ marginTop: "48px" }} aria-label="More articles">
            <h2 style={{ fontFamily: '"Clash Grotesk", var(--font-sans)', fontSize: "22px", marginBottom: "16px" }}>
              More from Browcode Engineering
            </h2>
            <div className="lp-blog-grid" style={{ paddingBottom: 0 }}>
              {related.map((item) => (
                <a
                  key={item.slug}
                  href={`/blog/${item.slug}`}
                  className="lp-blog-card"
                  onClick={(e) => navigatePath(e, `/blog/${item.slug}`)}
                >
                  <div>
                    <div className="lp-blog-meta">
                      <span className="lp-blog-cat">{item.category}</span>
                      <span>{item.readingTime}</span>
                    </div>
                    <h2>{item.title}</h2>
                  </div>
                </a>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="lp-width lp-footnote">
        <span>© {new Date().getFullYear()} Browcode</span>
        <div className="lp-links">
          <a href="/blog" onClick={(e) => navigatePath(e, "/blog")}>
            All articles
          </a>
          <a href={GITHUB_URL} rel="noopener noreferrer">
            GitHub <ArrowUpRight size={13} />
          </a>
        </div>
      </footer>
    </div>
  );
}
