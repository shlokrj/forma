import { useRef } from "react";
import { span, useScrollScene } from "../scroll";
import { LogoMark } from "./Logo";
import { reduceMotion } from "./DocMapView";

/** The end of the home page: the mark's three plates come together over the ways in. */
export function CloseScene({
  onIdea,
  onProject,
  onSample,
}: {
  onIdea: () => void;
  onProject: () => void;
  onSample: () => void;
}) {
  const scene = useRef<HTMLElement>(null);
  useScrollScene(
    scene,
    ({ p }) => {
      const plates = scene.current?.querySelectorAll<SVGPathElement>(".logo-mark > path");
      // Drawn from the bottom plate up; each lands on the one before it.
      plates?.forEach((plate, i) => {
        const t = reduceMotion() ? 1 : span(p, 0.3 + i * 0.1, 0.72 + i * 0.12);
        plate.style.transform = `translateY(${(1 - t) * (-14 - i * 13)}px) rotate(${
          (1 - t) * (i % 2 ? 16 : -16)
        }deg)`;
        plate.style.transformOrigin = "16px 16px";
        plate.style.opacity = String(Math.min(1, t * 2.2));
      });
    },
    false,
  );
  return (
    <section className="close-scene" ref={scene} aria-labelledby="close-title">
      <div className="close-mark">
        <LogoMark size={320} />
      </div>
      <h2 id="close-title">Give it form</h2>
      <div className="close-acts">
        <button type="button" className="btn btn-ink" onClick={onIdea}>
          Write an idea
        </button>
        <button type="button" className="btn" onClick={onProject}>
          Open a project
        </button>
      </div>
      <p>
        Nothing to open yet?{" "}
        <button type="button" className="link-btn" onClick={onSample}>
          Look around Forma's own repo
        </button>
      </p>
    </section>
  );
}
