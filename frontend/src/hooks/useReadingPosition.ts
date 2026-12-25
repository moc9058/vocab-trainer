import { useLayoutEffect, useRef } from "react";

export function useReadingPosition(visible: boolean) {
  const reader = useRef<HTMLElement>(null);
  const position = useRef<{ id: string; offset: number } | null>(null);

  function remember() {
    const pane = reader.current;
    if (!pane?.clientHeight) return;
    const top = pane.getBoundingClientRect().top;
    const first = Array.from(pane.querySelectorAll<HTMLElement>("[data-reading-block]"))
      .find(block => block.getBoundingClientRect().bottom > top);
    if (first) position.current = { id: first.id, offset: first.getBoundingClientRect().top - top };
  }

  useLayoutEffect(() => {
    const pane = reader.current;
    if (!pane) return;

    function restore() {
      const anchor = position.current;
      if (!pane?.clientHeight || !anchor) return;
      const block = document.getElementById(anchor.id);
      if (!block || !pane.contains(block)) return;
      pane.scrollTop += block.getBoundingClientRect().top - pane.getBoundingClientRect().top - anchor.offset;
    }

    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [visible]);

  return { reader, remember };
}
