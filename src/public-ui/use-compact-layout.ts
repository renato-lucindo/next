import { useCallback, useSyncExternalStore } from "react";
function useMedia(query: string) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
export const useCompactPublicLayout = () => useMedia("(max-width: 639px)");
/** Celular e tablet: a busca fica dentro da barra de navegação. */
export const useSearchInBar = () => useMedia("(max-width: 1050px)");
