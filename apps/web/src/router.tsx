import {
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { Suspense, lazy } from "react";
import { SITE_MODE } from "./lib/site-config.js";
import { ConnectPage } from "./routes/ConnectPage.js";
import { IdePage } from "./routes/IdePage.js";
import { NightShiftPage } from "./routes/NightShiftPage.js";
import { PairPage } from "./routes/PairPage.js";
import { TrainPage } from "./routes/TrainPage.js";

const LazyLandingPage = lazy(() =>
  import("./routes/LandingPage.js").then((m) => ({ default: m.LandingPage })),
);
const LazyBlogIndexPage = lazy(() =>
  import("./routes/BlogIndexPage.js").then((m) => ({ default: m.BlogIndexPage })),
);
const LazyBlogPostPage = lazy(() =>
  import("./routes/BlogPostPage.js").then((m) => ({ default: m.BlogPostPage })),
);
const LazyDocsPage = lazy(() =>
  import("./routes/DocsPage.js").then((m) => ({ default: m.DocsPage })),
);

function HomePage() {
  if (SITE_MODE === "app") {
    return <PairPage />;
  }
  return (
    <Suspense fallback={null}>
      <LazyLandingPage />
    </Suspense>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <div className="h-screen w-screen overflow-hidden bg-sunken text-foreground">
      <Outlet />
    </div>
  ),
});

const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

const pairRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pair",
  component: PairPage,
});

const connectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/connect",
  component: ConnectPage,
});

const ideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ide",
  component: IdePage,
});

const nightshiftRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nightshift",
  component: NightShiftPage,
});

const trainRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/train",
  component: TrainPage,
});

const blogIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/blog",
  component: () => (
    <Suspense fallback={null}>
      <LazyBlogIndexPage />
    </Suspense>
  ),
});

const blogPostRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/blog/$slug",
  component: () => {
    const { slug } = blogPostRoute.useParams();
    return (
      <Suspense fallback={null}>
        <LazyBlogPostPage slug={slug} />
      </Suspense>
    );
  },
});

const docsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/docs",
  component: () => (
    <Suspense fallback={null}>
      <LazyDocsPage />
    </Suspense>
  ),
});

const routeTree = rootRoute.addChildren([
  landingRoute,
  pairRoute,
  connectRoute,
  ideRoute,
  nightshiftRoute,
  trainRoute,
  blogIndexRoute,
  blogPostRoute,
  docsRoute,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
