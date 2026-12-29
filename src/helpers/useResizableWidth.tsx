import { useEffect, useRef, useState } from 'react';
import { useLocalStorageState } from './useStorageState';

export function useResizableWidth(key: string, defaultWidth: number, minWidth: number, maxWidth: number) {
  const [storedWidth, setStoredWidth] = useLocalStorageState<number>(key, defaultWidth);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const clamp = (value: number) => Math.max(minWidth, Math.min(maxWidth, value));

  useEffect(() => () => cleanupRef.current?.(), []);

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || cleanupRef.current || !containerRef.current) return;
    event.preventDefault();

    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startWidth = containerRef.current.getBoundingClientRect().width;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    const widthAt = (clientX: number) => clamp(Math.round(startWidth + clientX - startX));

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onWindowBlur);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      cleanupRef.current = null;
    };
    const onPointerMove = (move: PointerEvent) => {
      if (move.pointerId === pointerId) setDragWidth(widthAt(move.clientX));
    };
    const onPointerUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      setStoredWidth(widthAt(up.clientX));
      setDragWidth(null);
      cleanup();
    };
    const cancel = () => {
      setDragWidth(null);
      cleanup();
    };
    const onPointerCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId === pointerId) cancel();
    };
    const onWindowBlur = () => cancel();

    cleanupRef.current = cleanup;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onWindowBlur);
    try { handle.setPointerCapture(pointerId); } catch { /* Window listeners still handle the drag. */ }
  };

  const effective = clamp(Number(storedWidth) || defaultWidth);
  return { containerRef, width: dragWidth ?? effective, handleProps: { onPointerDown } };
}
