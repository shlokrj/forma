import type { ReactNode } from "react";

/**
 * Words that change in place, as a button's label while it works ("Connect", then "Checking").
 * Every one is laid out in the same spot, so the button is always as wide as the longest and
 * nothing beside it moves; the one shown fades in.
 */
export function Swap({ options, shown }: { options: ReactNode[]; shown: number }) {
  return (
    <span className="swap">
      {options.map((o, i) => (
        <span key={i} className={i === shown ? "is-on" : undefined} aria-hidden={i !== shown}>
          {o}
        </span>
      ))}
    </span>
  );
}
