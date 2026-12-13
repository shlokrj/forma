import { deepOf, tintOf, type Swatch } from "../kinds";
import { useTheme } from "../look";
import { Lines } from "./Lines";
import { cx } from "./DocMapView";

/** Pictures of the app itself, taken by `pnpm shots`. */
const SHOTS = import.meta.glob<string>("../shots/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});

interface Can {
  id: string;
  name: string;
  what: string[];
  swatch: Swatch;
  /** Takes the larger share of its row. */
  wide?: boolean;
  /** How wide the picture is shown, when not the usual. */
  width?: number;
}

/** What Forma can do, in the order someone going from an idea to a project meets it. */
const CAN: { title: string; items: Can[] }[] = [
  {
    title: "Start with an idea",
    items: [
      {
        id: "idea",
        name: "See its form",
        what: ["The parts it needs and what uses what.", "Before there is any code."],
        swatch: "apricot",
        width: 760,
      },
      {
        id: "prompt",
        name: "Get its docs written",
        what: ["Settle what's open and pick the files.", "Your coding agent gets one prompt."],
        swatch: "rose",
        width: 760,
      },
    ],
  },
  {
    title: "Understand a project",
    items: [
      {
        id: "architecture",
        name: "Walk the architecture",
        what: ["Every part, and what it uses.", "Take the tour to go through them in order."],
        swatch: "sky",
        wide: true,
      },
      {
        id: "checks",
        name: "Catch docs that drifted",
        what: ["Where the docs say one thing", "and the code does another."],
        swatch: "coral",
      },
      {
        id: "timeline",
        name: "See what's next",
        what: ["What to fix and what to build.", "And what is already done."],
        swatch: "mint",
      },
      {
        id: "ask",
        name: "Ask Amro about it",
        what: ["Answers in plain words,", "with the lines they come from."],
        swatch: "lilac",
        wide: true,
        width: 880,
      },
    ],
  },
];

/** What Forma does. It stands still: the one thing that moves is the picture under the pointer. */
export function Showcase() {
  const shot = useTheme() === "dark" ? "-dark" : "";
  return (
    <div className="can">
      {CAN.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h2>{group.title}</h2>
          <ul>
            {group.items.map((c) => (
              <li
                key={c.id}
                className={cx(c.wide && "is-wide")}
                style={
                  {
                    "--light": tintOf(c.swatch),
                    "--deep": deepOf(c.swatch),
                    "--width": `${c.width ?? 940}px`,
                  } as React.CSSProperties
                }
              >
                <h3>{c.name}</h3>
                <p>
                  <Lines of={c.what} />
                </p>
                <div className="can-shot">
                  <picture>
                    <source
                      media="(max-width: 560px)"
                      srcSet={SHOTS[`../shots/${c.id}-phone${shot}.webp`]}
                    />
                    <img src={SHOTS[`../shots/${c.id}${shot}.webp`]} alt="" loading="lazy" />
                  </picture>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
