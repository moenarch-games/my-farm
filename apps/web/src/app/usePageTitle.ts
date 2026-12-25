import { useEffect } from "react";

/** Every route is served from the same HTML file, so routes other than the start page name themselves. */
export function usePageTitle(page: string) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${page} - My Farm`;
    return () => {
      document.title = previous;
    };
  }, [page]);
}
