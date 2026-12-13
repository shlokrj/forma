import { useId } from "react";

/** Three plates stacked: a project read layer by layer. Apricot on top, then lilac, then sky. */
export function LogoMark({ size = 22 }: { size?: number }) {
  const id = useId();
  const plates = [
    { cy: 22.5, from: "#D8F0FF", to: "#2F9BE0" },
    { cy: 16, from: "#E6E1FF", to: "#7C6CF2" },
    { cy: 9.5, from: "#FFE3CC", to: "#EE7D52" },
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo-mark">
      <defs>
        {plates.map((p, i) => (
          <linearGradient key={i} id={`${id}-${i}`} x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0" stopColor={p.from} />
            <stop offset="1" stopColor={p.to} />
          </linearGradient>
        ))}
      </defs>
      {plates.map((p, i) => (
        <path
          key={i}
          d={`M16 ${p.cy - 7}L29.5 ${p.cy}L16 ${p.cy + 7}L2.5 ${p.cy}Z`}
          fill={`url(#${id}-${i})`}
          stroke="var(--mark-line)"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
