import { useRef } from "react";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import PdfViewer from "../media/PdfViewer";
import VideoViewer from "../media/VideoViewer";
import { DelayedSpinner } from "./DelayedSpinner";
import { extOf } from "../../lib/utils";
import { useCardDrag } from "../../lib/useCardDrag";
import type { useCardPinchZoom } from "../../lib/useCardPinchZoom";
import type { useFitUpscale } from "../../lib/useFitUpscale";
import type { PhotoEntry, ExitDirection } from "../../lib/types";

type Props = {
  current: PhotoEntry | undefined;
  cardRef: RefObject<HTMLDivElement | null>;
  exitDir: ExitDirection;
  isExiting: boolean;
  burst: boolean;
  undoAnim: { path: string; kind: "from-tray" | "from-back" | "nav-next"; x?: number; y?: number; ms?: number } | null;
  stackDepth: number;
  enterRot: number;
  onExitAnimationEnd: () => void;
  pinch: ReturnType<typeof useCardPinchZoom>;
  upscale: ReturnType<typeof useFitUpscale>;
  longKind: "tall" | "wide" | undefined;
  skipResizeAnim: boolean;
  shapedRatio: number | null | undefined;
  scrolledPath: string | null;
  setScrolledPath: Dispatch<SetStateAction<string | null>>;
  setFullViewPhoto: (p: PhotoEntry | null) => void;
  setZoomPhoto: (p: PhotoEntry | null) => void;
  exitInProgress: MutableRefObject<boolean>;
  setCurrentAspectRatio: Dispatch<SetStateAction<number | null>>;
  setStackAspectRatios: Dispatch<SetStateAction<Record<string, number>>>;
  failedPreviews: MutableRefObject<Set<string>>;
  frontFull: MutableRefObject<Map<string, string>>;
  frontSrc: string | undefined;
  frontWaited: boolean;
  setFrontNat: (v: { path: string; w: number; h: number }) => void;
  setSkipResizeAnim: (v: boolean) => void;
  frameNumber: number;
  totalLoaded: number;
};

export default function FrontCard(p: Props) {
  const {
    current, cardRef, exitDir, isExiting, burst, undoAnim, enterRot, pinch,
    upscale, longKind, skipResizeAnim, shapedRatio, scrolledPath, setScrolledPath,
    setFullViewPhoto, setZoomPhoto, exitInProgress, setCurrentAspectRatio,
    setStackAspectRatios, failedPreviews, frontFull, frontSrc, frontWaited,
    setFrontNat, setSkipResizeAnim, frameNumber, totalLoaded,
  } = p;
  const STACK_DEPTH = p.stackDepth;
  const handleExitAnimationEnd = p.onExitAnimationEnd;
  // Ingat foto mana yang sempat menampilkan spinner: hanya foto itu yang
  // dimunculkan dengan fade, supaya foto yang sudah siap tidak ikut berkedip.
  const waitedFor = useRef<string | null>(null);
  if (
    current &&
    current.kind === "image" &&
    !frontSrc &&
    !(failedPreviews.current.has(current.path) && !frontFull.current.has(current.path))
  ) {
    waitedFor.current = current.path;
  }
  const waited = frontWaited || (!!current && waitedFor.current === current.path);
  const drag = useCardDrag(!isExiting && !pinch.zoomed);
  return (
                    <div
                      key={current?.path}
                      ref={cardRef}
                      {...drag}
                      className={
                        "preview-card" +
                        (exitDir === "left" ? " exit-left" : "") +
                        (exitDir === "right" ? " exit-right" : "") +
                        (burst ? " is-burst" : "") +
                        (!isExiting &&
                        undoAnim &&
                        current &&
                        undoAnim.path === current.path
                          ? ` undo-${undoAnim.kind}`
                          : "")
                      }
                      style={
                        isExiting
                          ? ({
                              zIndex: STACK_DEPTH + 1,
                            } as React.CSSProperties)
                          : {
                              ["--enter-rot" as string]: `${enterRot}deg`,
                              ["--undo-x" as string]:
                                undoAnim?.x !== undefined
                                  ? `${undoAnim.x}px`
                                  : "120%",
                              ["--undo-y" as string]:
                                undoAnim?.y !== undefined
                                  ? `${undoAnim.y}px`
                                  : "0px",
                              ["--undo-ms" as string]: undoAnim?.ms
                                ? `${undoAnim.ms}ms`
                                : "420ms",
                              zIndex: STACK_DEPTH + 1,
                            }
                      }
                      onAnimationEnd={(e) => {
                        if (e.target !== e.currentTarget) return;
                        handleExitAnimationEnd();
                      }}
                    >
                      <div
                        ref={pinch.setEl}
                        className={
                          "preview-photo-inner" +
                          (pinch.zoomed ? " is-zoomed" : "") +
                          (upscale ? " is-upscaled" : "") +
                          (upscale && upscale.fit >= 4 ? " is-pixel" : "") +
                          (longKind ? ` is-long-${longKind}` : "") +
                          (current?.kind === "pdf" || current?.kind === "video"
                            ? " is-clickable"
                            : "") +
                          (skipResizeAnim ||
                          current?.kind === "pdf" ||
                          current?.kind === "video"
                            ? " no-resize-anim"
                            : "")
                        }
                        style={
                          shapedRatio
                            ? {
                                aspectRatio: `${shapedRatio}`,
                                ...(upscale ? { width: upscale.w, height: upscale.h } : {}),
                              }
                            : undefined
                        }
                        onScroll={(e) => {
                          if (!longKind || !current) return;
                          const el = e.currentTarget;
                          const moved =
                            longKind === "tall" ? el.scrollTop : el.scrollLeft;
                          if (moved > 24 && scrolledPath !== current.path) {
                            setScrolledPath(current.path);
                          }
                        }}
                        onClick={() => {
                          if (pinch.zoomed) {
                            pinch.reset();
                            return;
                          }
                          if (
                            current &&
                            (current.kind === "pdf" || current.kind === "video")
                          ) {
                            setFullViewPhoto(current);
                          } else if (
                            current &&
                            current.kind === "image" &&
                            !exitInProgress.current
                          ) {
                            setZoomPhoto(current);
                          }
                        }}
                      >
                        {current?.kind === "pdf" ? (
                          <PdfViewer
                            path={current.path}
                            compact
                            onDimensionsChange={(r) => {
                              setCurrentAspectRatio(r);
                              if (current) {
                                setStackAspectRatios((prev) =>
                                  prev[current.path] === r
                                    ? prev
                                    : { ...prev, [current.path]: r },
                                );
                              }
                            }}
                          />
                        ) : current?.kind === "video" ? (
                          <VideoViewer
                            path={current.path}
                            compact
                            onDimensionsChange={(r) => {
                              setCurrentAspectRatio(r);
                              if (current) {
                                setStackAspectRatios((prev) =>
                                  prev[current.path] === r
                                    ? prev
                                    : { ...prev, [current.path]: r },
                                );
                              }
                            }}
                          />
                        ) : current &&
                          failedPreviews.current.has(current.path) &&
                          !frontFull.current.has(current.path) ? (
                          <div className="nopreview-card mono">
                            <span className="nopreview-ext">
                              {extOf(current.name)}
                            </span>
                            <span className="nopreview-title">
                              Preview tidak tersedia
                            </span>
                            <span className="nopreview-name">
                              {current.name}
                            </span>
                            <span className="nopreview-hint">
                              File tetap bisa dipilih dan diekspor
                            </span>
                          </div>
                        ) : !frontSrc ? (
                          <div className="front-wait">
                            <DelayedSpinner size="28" stroke="3" speed="0.9" color="#3d63ff" />
                          </div>
                        ) : (
                          <img
                            src={frontSrc}
                            alt={current?.name}
                            className={"preview-img" + (waited ? " is-fade-in" : "")}
                            draggable={false}
                            onLoad={(e) => {
                              const img = e.currentTarget;
                              if (img.naturalWidth && img.naturalHeight) {
                                if (current) setFrontNat({ path: current.path, w: img.naturalWidth, h: img.naturalHeight });
                                const newRatio =
                                  img.naturalWidth / img.naturalHeight;
                                setCurrentAspectRatio((prev) => {
                                  const RESIZE_ANIM_THRESHOLD = 0.08;
                                  const similar =
                                    prev != null &&
                                    Math.abs(newRatio - prev) / prev <
                                      RESIZE_ANIM_THRESHOLD;
                                  setSkipResizeAnim(similar);
                                  return newRatio;
                                });
                              }
                            }}
                          />
                        )}
                      </div>
                      {longKind && current && scrolledPath !== current.path && (
                        <span
                          className={`scroll-hint scroll-hint-${longKind} mono`}
                          aria-hidden="true"
                        >
                          <span className="scroll-hint-arrow">
                            {longKind === "tall" ? "↓" : "→"}
                          </span>
                          Gulir
                        </span>
                      )}
                      {current && (
                        <span className="frame-counter mono">
                          {String(frameNumber).padStart(3, "0")} /{" "}
                          {String(totalLoaded).padStart(3, "0")}
                        </span>
                      )}
                    </div>
  );
}
