import { useEffect, useState } from "react";
import { fetchInfo } from "./api";

/** Whether this Forma is a hosted site, which can't see folders. Null until it is known. */
export function useHosted(): boolean | null {
  const [hosted, setHosted] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void fetchInfo().then((i) => live && setHosted(i.hosted));
    return () => {
      live = false;
    };
  }, []);
  return hosted;
}
