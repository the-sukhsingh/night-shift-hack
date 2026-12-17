import { IconContext } from "@phosphor-icons/react";
import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { SITE_MODE } from "./lib/site-config.js";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

const LazyLandingPage = lazy(() =>
  import("./routes/LandingPage.js").then((m) => ({ default: m.LandingPage })),
);
const LazyBlogIndexPage = lazy(() =>
  import("./routes/BlogIndexPage.js").then((m) => ({ default: m.BlogIndexPage })),
);
const LazyBlogPostPage = lazy(() =>
  import("./routes/BlogPostPage.js").then((m) => ({ default: m.BlogPostPage })),
);

function LandingRouter() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  let view = <LazyLandingPage />;
  if (cleanPath === "/blog") {
    view = <LazyBlogIndexPage />;
  } else if (cleanPath.startsWith("/blog/")) {
    const slug = cleanPath.slice("/blog/".length);
    view = <LazyBlogPostPage slug={slug} />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-sunken text-foreground">
      <Suspense fallback={null}>{view}</Suspense>
    </div>
  );
}

async function mount() {
  if (SITE_MODE === "landing") {
    createRoot(rootEl!).render(
      <StrictMode>
        <LandingRouter />
      </StrictMode>,
    );
    return;
  }

  const [{ RouterProvider }, { router }] = await Promise.all([
    import("@tanstack/react-router"),
    import("./router.js"),
  ]);

  createRoot(rootEl!).render(
    <StrictMode>
      <IconContext.Provider value={{ weight: "bold" }}>
        <RouterProvider router={router} />
      </IconContext.Provider>
    </StrictMode>,
  );
}

void mount();
