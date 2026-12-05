import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import BackThumb from "../media/BackThumb";
import { seededOffset, backCardStyle, longKindOf, extOf } from "../../lib/utils";
import type { PhotoEntry } from "../../lib/types";

type Props = {
  visibleQueue: PhotoEntry[];
  stackDepth: number;
  previewCache: MutableRefObject<Map<string, string>>;
  failedPreviews: MutableRefObject<Set<string>>;
  stackAspectRatios: Record<string, number>;
  setStackAspectRatios: Dispatch<SetStateAction<Record<string, number>>>;
  frontBox: { w: number; h: number } | null;
  hidden: boolean;
};

export default function BackStack(p: Props) {
  const { stackDepth: STACK_DEPTH } = p;
  if (p.hidden) return null;
  return (
    <>
      {p.visibleQueue
        .slice(1, STACK_DEPTH)
        .map((q, i) => {
          const depth = i + 1;
          const { rotate: rotSeed } = seededOffset(q.path, depth);
          const thumb =
            q.kind === "image" ? p.previewCache.current.get(q.path) : undefined;
          return (
            <div
              key={q.path}
              className="stack-sheet stack-sheet-appear"
              style={{
                transform: `translate(${-(depth * 7)}%, ${-(depth * 7)}%) rotate(${-(depth * 3) + rotSeed * 0.5}deg) scale(${1 - depth * 0.05})`,
                transformOrigin: "80% 80%",
                zIndex: STACK_DEPTH - depth,
                opacity: 1 - depth * 0.14,
                ["--depth-blur" as string]: `${depth * 0.3}px`,
                ["--depth-shadow-y" as string]: `${2 + depth * 2}px`,
                ["--depth-shadow-blur" as string]: `${8 + depth * 4}px`,
              }}
              aria-hidden="true"
            >
              <div
                className="stack-sheet-inner"
                data-kind={q.kind}
                data-long={longKindOf(p.stackAspectRatios[q.path])}
                style={backCardStyle(p.stackAspectRatios[q.path], p.frontBox)}
              >
                {q.kind !== "image" && (
                  <BackThumb
                    kind={q.kind}
                    path={q.path}
                    name={q.name}
                    onRatio={(r) =>
                      p.setStackAspectRatios((prev) =>
                        prev[q.path] === r ? prev : { ...prev, [q.path]: r },
                      )
                    }
                  />
                )}
                {!thumb &&
                  q.kind === "image" &&
                  !p.failedPreviews.current.has(q.path) && (
                    <l-tail-spin
                      size="18"
                      stroke="2.5"
                      speed="0.9"
                      color="#8c8b84"
                    />
                  )}
                {!thumb &&
                  q.kind === "image" &&
                  p.failedPreviews.current.has(q.path) && (
                    <div className="stack-sheet-kind mono">
                      <span className="stack-sheet-kind-label">
                        {extOf(q.name)}
                      </span>
                      <span className="stack-sheet-kind-name">Tanpa preview</span>
                    </div>
                  )}
                {thumb && (
                  <img
                    src={thumb}
                    alt=""
                    className="stack-sheet-thumb is-loaded"
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (
                        img.naturalWidth &&
                        img.naturalHeight &&
                        !p.stackAspectRatios[q.path]
                      ) {
                        p.setStackAspectRatios((prev) => ({
                          ...prev,
                          [q.path]: img.naturalWidth / img.naturalHeight,
                        }));
                      }
                    }}
                  />
                )}
              </div>
            </div>
          );
        })
        .reverse()}
    </>
  );
}
