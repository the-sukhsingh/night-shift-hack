import * as React from "react";

const QUERY = "(min-width: 1024px)";

/** True at the `lg` breakpoint and wider. */
export function useIsDesktop() {
  const [matches, setMatches] = React.useState(() => window.matchMedia(QUERY).matches);
  React.useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return matches;
}