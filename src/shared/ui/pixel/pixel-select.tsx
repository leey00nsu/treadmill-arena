"use client";

import { useContext, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { PixelFeedback } from "./use-pixel-effects";
import type { InteractionSound } from "./effect-audio";
import { PixelIcon } from "./pixel-assets";
import { PixelButton } from "./pixel-ui";
import styles from "./pixel-ui.module.css";

type Option = { value: string; label: string; badge?: string; disabled?: boolean };

type Props = {
  label: string;
  placeholder: string;
  action?: string;
  options: Option[];
  value: string | null;
  onChange: (value: string) => void | false;
  selectionSound?: InteractionSound;
  disabled?: boolean;
  fallbackFocus?: RefObject<HTMLButtonElement | null>;
  className?: string;
};

export function PixelSelect({ label, placeholder, action, options, value, onChange, selectionSound, disabled, fallbackFocus, className }: Props) {
  const id = useId();
  const feedback = useContext(PixelFeedback);
  const trigger = useRef<HTMLButtonElement>(null);
  const alternate = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const enabled = options.filter(option => !option.disabled);
  const selected = enabled.find(option => option.value === value);
  const index = enabled.findIndex(option => option.value === cursor);
  const unavailable = disabled || !enabled.length;
  const open = cursor !== null && !unavailable && index >= 0;

  // A disappearing candidate must never turn a pending Enter into a different choice.
  if (cursor !== null && !open) setCursor(null);

  function close() {
    setCursor(null);
    opener.current?.focus({ preventScroll: true });
  }

  function toggle(button: HTMLButtonElement) {
    if (open) return close();
    opener.current = button;
    setCursor((selected ?? enabled[0]).value);
  }

  useLayoutEffect(() => {
    if (!open) {
      const button = opener.current;
      if (button && document.activeElement === document.body) {
        (button.disabled ? fallbackFocus?.current : button)?.focus({ preventScroll: true });
      }
      opener.current = null;
      return;
    }
    const popup = list.current!;
    const anchor = trigger.current!;
    function position() {
      const rect = anchor.getBoundingClientRect();
      const above = rect.top > window.innerHeight - rect.bottom;
      const space = Math.min(window.innerHeight, above ? rect.top : window.innerHeight - rect.bottom);
      popup.style.left = Math.max(8, Math.min(window.innerWidth, rect.right) - popup.offsetWidth - 8) + "px";
      popup.style.maxHeight = Math.min(288, space - 18) + "px";
      const top = above ? rect.top - popup.offsetHeight - 10 : rect.bottom + 10;
      popup.style.top = Math.max(8, Math.min(top, window.innerHeight - popup.offsetHeight - 8)) + "px";
    }
    function outside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || popup.contains(target) ||
        anchor.contains(target) || alternate.current?.contains(target)) return;
      // Let another control take focus. On a blank surface keep it on the opener.
      if (!target.closest(":enabled, a[href], [tabindex], [contenteditable]")) {
        event.preventDefault();
      }
      close();
    }
    position();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, fallbackFocus]);

  useLayoutEffect(() => {
    const option = list.current?.querySelector<HTMLElement>('[data-cursor="true"]');
    option?.focus({ preventScroll: true });
    option?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  function commit(option: Option, event: MouseEvent | KeyboardEvent) {
    if (!open || option.disabled) return;
    close();
    if (onChange(option.value) !== false && event.isTrusted) feedback?.interact(selectionSound);
  }

  function navigate(event: KeyboardEvent) {
    let next = index;
    switch (event.key) {
      case "ArrowUp": next--; break;
      case "ArrowDown": next++; break;
      case "Home": next = 0; break;
      case "End": next = enabled.length - 1; break;
      case "Enter": case " ": event.preventDefault(); commit(enabled[index], event); return;
      case "Escape": event.preventDefault(); close(); return;
      case "Tab": close(); return;
      default: return;
    }
    event.preventDefault();
    setCursor(enabled[(next + enabled.length) % enabled.length].value);
  }

  const button = {
    disabled: unavailable,
    "aria-haspopup": "listbox" as const,
    "aria-expanded": open,
    "aria-controls": open ? id : undefined,
    onClick: (event: MouseEvent<HTMLButtonElement>) => toggle(event.currentTarget),
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        toggle(event.currentTarget);
        if (event.isTrusted) feedback?.interact();
      }
    },
  };
  return (
    <>
      {action && <PixelButton {...button} ref={alternate} size="sm" aria-pressed={!!selected}>{action}</PixelButton>}
      <PixelButton {...button} ref={trigger} size="sm" className={className}
        aria-label={[label, selected?.label ?? placeholder, selected?.badge].filter(Boolean).join(" ")}>
        <span className={styles.value}>{selected?.label ?? placeholder}</span>
        {selected?.badge && <span className={styles.optionBadge}>{selected.badge}</span>}
        <i aria-hidden="true" className={styles.arrow} />
      </PixelButton>
      {open && (
        <div ref={list} id={id} role="listbox" aria-label={label} onKeyDown={navigate} tabIndex={-1}
          className={`${styles.popup} ${styles.scroll}`}>
          {options.map(option => (
            <div key={option.value} role="option" tabIndex={-1} aria-selected={option.value === value}
              aria-disabled={!!option.disabled} data-cursor={option.value === cursor}
              onMouseDown={event => event.preventDefault()} onClick={event => commit(option, event)}>
              {option.badge ? <>
                <span className={styles.value}>{option.label}</span>
                <span className={styles.optionBadge}>{option.badge}</span>
              </> : option.label}
              {option.disabled ? <PixelIcon name="close" size={18} /> :
                option.value === value && <PixelIcon name="check" size={18} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
