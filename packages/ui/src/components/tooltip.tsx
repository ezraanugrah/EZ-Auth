"use client"

import { Tooltip as TooltipPrimitive } from "radix-ui"
import type { ReactNode } from "react"

export interface TooltipProps {
  /** Extra information only: anything needed to use the control must also be in its accessible name. */
  content: ReactNode
  children: ReactNode
  side?: "top" | "right" | "bottom" | "left"
}

export function Tooltip({ content, children, side = "top" }: TooltipProps) {
  return (
    <TooltipPrimitive.Provider delayDuration={300}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            className="z-50 max-w-64 rounded-control bg-text px-2 py-1 text-xs text-bg shadow-overlay data-[state=delayed-open]:animate-overlay-in"
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  )
}
