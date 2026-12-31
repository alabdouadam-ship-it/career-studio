"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

type PageGuide = { page: number; top: number };

const MAX_GUIDES = 15;

/**
 * Renders non-interactive dashed A4 page-boundary guides over the desktop CV
 * preview whenever the rendered document spans more than one A4 page.
 * Marked `.no-print` so it is excluded from printing and Word export.
 */
export function CvPageGuides({
  containerRef,
  label,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  label: string;
}) {
  const rulerRef = useRef<HTMLSpanElement | null>(null);
  const [guides, setGuides] = useState<PageGuide[]>([]);

  useEffect(() => {
    const container = containerRef.current;
    const ruler = rulerRef.current;
    if (!container || !ruler) return;

    let frame = 0;
    const compute = () => {
      const paper = container.querySelector<HTMLElement>(".resume-paper");
      const pagePx = ruler.getBoundingClientRect().height;
      if (!paper || !Number.isFinite(pagePx) || pagePx < 100) {
        setGuides([]);
        return;
      }
      const paperHeight = paper.offsetHeight;
      const paperTop = paper.offsetTop;
      const next: PageGuide[] = [];
      for (let page = 1; page <= MAX_GUIDES; page += 1) {
        const y = page * pagePx;
        if (y >= paperHeight - 8) break;
        next.push({ page, top: Math.round(paperTop + y) });
      }
      setGuides((prev) =>
        prev.length === next.length &&
        prev.every((item, i) => item.page === next[i].page && item.top === next[i].top)
          ? prev
          : next,
      );
    };

    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(compute);
    };

    schedule();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    const paper = container.querySelector<HTMLElement>(".resume-paper");
    if (observer) {
      observer.observe(container);
      if (paper) observer.observe(paper);
    }
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [containerRef]);

  return (
    <>
      <span ref={rulerRef} aria-hidden="true" className="cv-a4-ruler no-print" />
      {guides.map((guide) => (
        <div
          key={guide.page}
          aria-hidden="true"
          className="cv-page-guide no-print"
          style={{ top: `${guide.top}px` }}
        >
          <span>{label} {guide.page} · A4</span>
        </div>
      ))}
    </>
  );
}
