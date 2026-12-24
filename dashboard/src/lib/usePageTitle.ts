import { useEffect } from "react";

/** Names the browser tab after the page: live alerts open calls in new tabs, so several can be open. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · MTKD4SER`;
  }, [title]);
}
