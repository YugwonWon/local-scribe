import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/shared/lib/utils";

const iconChipVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-sm",
  {
    variants: {
      tone: {
        accent: "bg-[var(--accent-bg)] text-[color:var(--accent-text)]",
        success: "bg-success-bg text-success-text",
        warning: "bg-warning-bg text-warning-text",
      },
      size: { md: "size-8", lg: "size-14 rounded-md" },
    },
    defaultVariants: { tone: "accent", size: "md" },
  },
);

/** 카드 제목 앞에 놓는, 옅은 바탕의 아이콘 칸. */
export function IconChip({
  tone,
  size,
  className,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof iconChipVariants>) {
  return (
    <span
      aria-hidden="true"
      className={cn(iconChipVariants({ tone, size }), className)}
      {...props}
    />
  );
}
