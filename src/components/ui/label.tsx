import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Label({
  className,
  children,
  htmlFor,
  ...props
}: ComponentProps<"label"> & { children: ReactNode; htmlFor: string }) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn("text-sm font-medium", className)}
      {...props}
    >
      {children}
    </label>
  );
}
