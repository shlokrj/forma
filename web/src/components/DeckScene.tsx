import { useRef, useState } from "react";
import { SWATCHES, type Swatch } from "../kinds";
import { clamp, rest, span, useScrollScene } from "../scroll";
import { cx, reduceMotion } from "./DocMapView";

/** Pictures of the app itself, taken by `pnpm shots`. */
const SHOTS = import.meta.glob<string>("../shots/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});

interface Can {
  id: string;
  name: string;
  what: string;
  swatch: Swatch;
  /** Said above the first of a group. */
  group?: string;
}

/** What Forma can do, in the order someone going from an idea to a project meets it. */
const CAN: Can[] = [
  {
    id: "idea",
    name: "See its form",
    what: "The parts your idea needs and what uses what, before there is any code.",
    swatch: "lemon",
    group: "With an idea",
  },
  {
    id: "prompt",
    name: "Get its docs written",
    what: "Settle what's open, pick the files, and hand your coding agent one prompt.",
    swatch: "apricot",
  },
  {
    id: "architecture",
    name: "Walk the architecture",
    what: "Every part of the system and what it uses, with a tour through them.",
    swatch: "sky",
    group: "With a project",
  },
  {
    id: "checks",
    name: "Catch docs that drifted",
    what: "Where the docs say one thing and the code does another.",
    swatch: "coral",
  },
  {
    id: "timeline",
    name: "See what's next",
    what: "What to fix, what to build, and what is already done.",
    swatch: "mint",
  },
  {
    id: "ask",
    name: "Ask about it",
    what: "Answers in plain words, with the lines they come from.",
    swatch: "lilac",
  },
];
const LAST = CAN.length - 1;

/** What Forma does: each picture is dealt onto the last as the page is scrolled. */
export function DeckScene() {
  const scene = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLImageElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const item = CAN[active]!;

  useScrollScene(scene, ({ p, x, y, height }) => {
    const at = rest(p * LAST);
    setActive(Math.round(at));
    // Its top corners are round until it has the whole window.
    stage.current?.classList.toggle("is-full", p > 0);
    const still = reduceMotion();
    if (tilt.current)
      tilt.current.style.transform = `rotateY(${x * 5 - 3}deg) rotateX(${2 - y * 4}deg)`;
    cards.current.forEach((card, i) => {
      if (!card) return;
      const ahead = i - at;
      if (still) {
        card.style.opacity = i === Math.round(at) ? "1" : "0";
        return;
      }
      if (ahead > 0) {
        // On its way up from under the window, leaning back, then flat.
        const t = Math.min(1, ahead);
        card.style.transform = `translate3d(0, ${t * height * 0.95}px, ${t * 160}px) rotateX(${
          t * -38
        }deg) rotateZ(${t * (i % 2 ? 7 : -7)}deg)`;
        card.style.opacity = ahead >= 1 ? "0" : "1";
      } else {
        // Dealt: it steps back behind what comes after, its top edge still showing.
        const back = -ahead;
        card.style.transform = `translate3d(0, ${back * -26}px, ${back * -90}px)`;
        card.style.opacity = String(clamp(1 - span(back, 1.6, 2.8)));
      }
    });
  });

  const go = (i: number) => {
    const el = scene.current;
    const page = el?.closest<HTMLElement>(".site");
    if (!el || !page) return;
    const top = el.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
    page.scrollTo({
      top: top + (i / LAST) * (el.offsetHeight - page.clientHeight),
      behavior: reduceMotion() ? "auto" : "smooth",
    });
  };

  return (
    <section className="deck-scene" ref={scene} aria-label="What Forma does">
      <div
        className="deck-stage"
        ref={stage}
        style={
          {
            "--light": SWATCHES[item.swatch][0],
            "--deep": SWATCHES[item.swatch][1],
          } as React.CSSProperties
        }
      >
        <div>
          <ol className="deck-names">
            {CAN.map((c, i) => (
              <li key={c.id} className={cx(c.group && "is-first")}>
                {c.group && <h3>{c.group}</h3>}
                <button
                  type="button"
                  aria-current={i === active ? "true" : undefined}
                  onClick={() => go(i)}
                >
                  {c.name}
                </button>
              </li>
            ))}
          </ol>
          <p className="deck-what">
            <span key={item.id}>{item.what}</span>
          </p>
        </div>
        <div className="deck-cards">
          <div className="deck-tilt" ref={tilt}>
            {CAN.map((c, i) => (
              <picture key={c.id}>
                <source media="(max-width: 560px)" srcSet={SHOTS[`../shots/${c.id}-phone.webp`]} />
                <img
                  ref={(el) => {
                    cards.current[i] = el;
                  }}
                  src={SHOTS[`../shots/${c.id}.webp`]}
                  alt={i === active ? `Forma showing this: ${c.name.toLowerCase()}` : ""}
                  aria-hidden={i !== active}
                  decoding="async"
                />
              </picture>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
