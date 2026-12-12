import { useEffect, useRef } from "react";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";

// The latest page has no cursor. Each older page adds just its exclusive upper bound.
export type HistoryPage = { cursors: string[]; nextCursor: string | null };

export function HistoryPages({ label, page, busy, failed, onMove }: {
  label: string;
  page: HistoryPage;
  busy: boolean;
  failed: boolean;
  onMove: (cursors: string[]) => void;
}) {
  const { cursors, nextCursor } = page;
  const controls = useRef<HTMLElement>(null);
  const pressed = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (busy || !pressed.current) return;
    const button = pressed.current;
    pressed.current = null;
    // Disabling a focused button during the request can move focus to the body.
    if (document.activeElement === document.body) {
      (button.disabled ? controls.current?.querySelector<HTMLButtonElement>("button:enabled") : button)?.focus();
    }
  }, [busy]);

  function move(button: HTMLButtonElement, target: string[]) {
    pressed.current = button;
    onMove(target);
  }

  return (
    <nav ref={controls} aria-label={label + " 페이지"} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center text-sm">
      <PixelButton size="sm" disabled={busy || !cursors.length}
        onClick={event => move(event.currentTarget, cursors.slice(0, -1))}>이전</PixelButton>
      <strong role="status" aria-atomic="true">
        {cursors.length + 1}페이지{busy && <><br />조회 중…</>}
      </strong>
      <PixelButton size="sm" disabled={busy || !nextCursor}
        onClick={event => nextCursor && move(event.currentTarget, [...cursors, nextCursor])}>다음</PixelButton>
      {failed && <div role="alert" className="col-span-full text-(--pixel-warning)">
        이동하지 못했습니다. 같은 버튼을 다시 눌러 주세요.
      </div>}
    </nav>
  );
}
