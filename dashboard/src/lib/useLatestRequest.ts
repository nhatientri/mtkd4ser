import { useCallback, useEffect, useRef } from "react";

/**
 * Guards a page's loader against out-of-order responses.
 *
 * Call `begin()` at the start of each load; it returns `isLatest()`, which stays true only while no
 * newer load has started and the page is still mounted. Without it, a slow response for session A
 * could land after the user opened session B and show A's data under B's URL.
 */
export function useLatestRequest(): () => () => boolean {
  const counter = useRef(0);
  useEffect(
    () => () => {
      counter.current += 1; // unmounted: every pending response is stale
    },
    [],
  );
  return useCallback(() => {
    const mine = ++counter.current;
    return () => mine === counter.current;
  }, []);
}
