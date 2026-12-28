import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const toneClasses = {
  neutral: "border-border text-foreground",
  success: "border-state-success bg-state-success-tint text-state-success",
  caution: "border-state-caution bg-state-caution-tint text-state-caution",
  warning: "border-state-warning bg-state-warning-tint text-state-warning",
  info: "border-state-info bg-state-info-tint text-state-info",
} as const;

export type BadgeTone = keyof typeof toneClasses;

export function Badge({
  className,
  tone = "neutral",
  ...props
}: ComponentProps<"span"> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs whitespace-nowrap",
        toneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}
