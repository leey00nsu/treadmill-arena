"use client";

// Button, Badge and Card adapted from TheOrcDev/8bitcn-ui @ c6258dc3.
// Copyright (c) 2025 8bitcn. MIT, see public/pixel/8bitcn-LICENSE.txt.
import * as Tabs from "@radix-ui/react-tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { useContext, type ComponentProps, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Badge as ShadcnBadge } from "@/shared/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import type { AudioStatus } from "./effect-audio";
import { PixelFeedback } from "./use-pixel-effects";
import { PixelArt, PixelIcon } from "./pixel-assets";
import theme from "./pixel-theme.module.css";
import styles from "./pixel-ui.module.css";

const buttonVariants = cva([styles.frame, styles.button], {
  variants: {
    variant: { default: styles.gold, secondary: styles.steel, outline: styles.outline },
    size: { default: "", sm: styles.small, lg: styles.large },
  },
  defaultVariants: { variant: "secondary", size: "default" },
});

export function PixelButton({
  className, type = "button", variant, size, busy, disabled, ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { busy?: boolean }) {
  return (
    <button
      aria-busy={busy}
      {...props}
      className={cn(buttonVariants({ variant, size }), className)}
      data-pixel-border={variant === "outline" ? "outline" : "shaded"}
      type={type}
      disabled={disabled || busy}
    />
  );
}

type VolumeProps = {
  volume: number;
  setVolume: (volume: number) => void;
};

export function PixelVolumeRange({ volume, setVolume, label = "효과음 음량" }: VolumeProps & { label?: string }) {
  return (
    <label className={styles.volume}>
      <span className={styles.range} style={{ "--volume": `${volume}%` } as CSSProperties}>
        <span aria-hidden="true" className={styles.track} />
        <input type="range" min={0} max={100} step={1} value={volume}
          aria-label={label} aria-valuetext={`${volume}%`}
          onChange={event => setVolume(event.currentTarget.valueAsNumber)} />
      </span>
      <span aria-hidden="true" className={styles.percent}>{volume}%</span>
    </label>
  );
}

export function PixelVolume({ volume, audioStatus, toggleAudio, setVolume }: VolumeProps & {
  audioStatus: AudioStatus;
  toggleAudio: () => void;
}) {
  const on = audioStatus === "on";
  const label = on ? "소리 끄기" : audioStatus === "starting" ? "소리 취소" : "소리 켜기";
  return (
    <>
      <PixelButton size="sm" aria-pressed={on} onClick={toggleAudio} aria-label={label}>
        <PixelIcon name={on ? "volume-3" : "volume-x"} /><span>{label}</span>
      </PixelButton>
      <PixelVolumeRange volume={volume} setVolume={setVolume} />
    </>
  );
}

const badgeVariants = cva(styles.badge, {
  variants: {
    tone: { info: styles.info, warning: styles.warning, success: styles.success, action: styles.action },
  },
  defaultVariants: { tone: "info" },
});

export function PixelBadge({
  tone, children, className, ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span {...props} className={cn(badgeVariants({ tone }), className)}>
      <ShadcnBadge variant="outline" className="rounded-none border-0 bg-transparent p-0 text-inherit">
        {children}
      </ShadcnBadge>
      <span aria-hidden="true" className="absolute inset-y-1 -left-1 w-1 bg-inherit" />
      <span aria-hidden="true" className="absolute inset-y-1 -right-1 w-1 bg-inherit" />
    </span>
  );
}

export function PixelPanel({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn(styles.frame, styles.panel, className)} />;
}

export const PixelTabs = Tabs.Root;
export const PixelTabContent = Tabs.Content;
export function PixelTabList({ className, ...props }: ComponentProps<typeof Tabs.List>) {
  const feedback = useContext(PixelFeedback);
  return <Tabs.List {...props} className={cn(styles.list, className)} onKeyDown={event => {
    props.onKeyDown?.(event);
    if (!feedback || !event.isTrusted || !event.defaultPrevented ||
      !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) return;
    // Radix defers roving focus. Only a changed selection in this list is a
    // commit. Pointer and Enter/Space activations have their own events.
    const list = event.currentTarget;
    const selected = () => list.querySelector('[role="tab"][aria-selected="true"]');
    const previous = selected();
    window.setTimeout(() => {
      const next = selected();
      if (next && next !== previous && next === document.activeElement) feedback.interact();
    });
  }} />;
}
export function PixelTab({ className, ...props }: ComponentProps<typeof Tabs.Trigger>) {
  const feedback = useContext(PixelFeedback);
  return <Tabs.Trigger {...props} className={cn(styles.tab, className)} onMouseDown={event => {
    props.onMouseDown?.(event);
    // Radix selects on mousedown. A resized panel can move the tab away
    // before mouseup, so the eventual click may target the list instead.
    if (event.isTrusted && !event.defaultPrevented && event.button === 0 && !event.ctrlKey &&
      !event.currentTarget.closest(':disabled, [aria-disabled="true"], [inert]')) feedback?.interact();
  }} />;
}

export function PixelHeader({ children, account }: { children: ReactNode; account: ReactNode }) {
  return (
    <header className={cn(styles.frame, styles.header)}>
      <PixelArt name="header" className={styles.logo} />
      {children}
      <div className={styles.account}>{account}</div>
    </header>
  );
}

export function PixelPoints({ points }: { points: number }) {
  return (
    <span className={styles.points}>
      <PixelArt name="coin" />{points.toLocaleString("ko-KR")}P
    </span>
  );
}

export function PixelRacerCard({
  art, name, children, selected, className, ...props
}: ComponentProps<"button"> & { art: ReactNode; name: string; selected: boolean }) {
  return (
    <button {...props} type="button" aria-pressed={selected} className={cn(styles.frame, styles.card, className)}>
      <span className={styles.picture}>{art}</span>
      <strong>{name}</strong>
      <span className={styles.metric}>{children}</span>
      {selected && <PixelIcon name="check" className={styles.check} />}
    </button>
  );
}

export function PixelStat({ label, value, amount }: {
  label: string;
  value: 0 | 1 | 2 | 3 | 4 | 5;
  amount?: number;
}) {
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={5}
      aria-valuenow={value} aria-valuetext={`${amount === undefined ? "" : amount + ", "}5칸 중 ${value}칸`} className={styles.stat}>
      <span>{label}</span>
      <span className={styles.cells} aria-hidden="true">
        {[1, 2, 3, 4, 5].map(n => <i key={n} data-filled={n <= value} />)}
      </span>
      <b>{amount ?? `${value}/5`}</b>
    </div>
  );
}

type PixelDialogProps = Pick<ComponentProps<typeof Dialog>, "open" | "onOpenChange"> & {
  trigger: ReactElement;
  title: string;
  description: string;
  children: ReactNode;
};

export function PixelDialog({ trigger, title, description, children, ...props }: PixelDialogProps) {
  return (
    <Dialog {...props}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={cn(theme.theme, styles.frame, styles.dialog, "overflow-visible rounded-none border-0 p-0")}>
        <div className={styles.dialogBody}>
          <DialogTitle className="pr-10 text-2xl font-bold">{title}</DialogTitle>
          <DialogDescription className={styles.description}>{description}</DialogDescription>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
