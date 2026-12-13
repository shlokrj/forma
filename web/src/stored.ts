import { useEffect, useState } from "react";

/*
 * What Forma keeps in this browser: ideas, the projects opened here and how it is set up. It is
 * read where it is shown, so when some of it is deleted or brought in, what shows it reads again.
 */

const CHANGED = "forma:stored";

/** Says that something kept was deleted or brought in. */
export const storedChanged = () => window.dispatchEvent(new Event(CHANGED));

/** Something kept, read again when `storedChanged` says so. */
export function useStored<T>(read: () => T): T {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const again = () => setValue(read);
    window.addEventListener(CHANGED, again);
    return () => window.removeEventListener(CHANGED, again);
  }, [read]);
  return value;
}
