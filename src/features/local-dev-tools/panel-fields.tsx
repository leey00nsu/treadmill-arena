import type { ComponentProps } from "react";
import { PixelSelect } from "@/shared/ui/pixel/pixel-select";
import styles from "./panel.module.css";

type Choice<T> = { value: T; label: string; badge?: string; disabled?: boolean };

export function choices<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));
}

export function intervals(first: string, times: number[]) {
  return [{ value: 0, label: first }, ...times.map(value => ({ value, label: `순차 · ${value / 1000}초` }))];
}

// PixelSelect uses string keys. Keep command values (including 0, false and "") intact.
export function PanelSelect<T extends string | number | boolean>({
  label, value, options, onChange, disabled, placeholder = "선택", wide,
}: {
  label: string; value: T; options: Choice<T>[]; onChange: (value: T) => void;
  disabled?: boolean; placeholder?: string; wide?: boolean;
}) {
  return <div className={styles.field} data-wide={wide}>
    <span>{label}</span>
    <PixelSelect label={label} placeholder={placeholder} disabled={disabled} value={String(value)}
      options={options.map(option => ({ ...option, value: String(option.value) }))}
      onChange={key => {
        const option = options.find(item => String(item.value) === key);
        if (option) onChange(option.value);
      }} />
  </div>;
}

export function PanelInput({ label, ...props }: ComponentProps<"input"> & { label: string }) {
  return <label className={styles.field}>
    <span>{label}</span>
    <input inputMode={props.type === "number" ? "numeric" : undefined} {...props} />
  </label>;
}
