"use client";

import * as React from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A button for an operation the backend does not offer yet. It is disabled and
 * its tooltip names the route that is missing, so the gap is visible instead
 * of the control being absent.
 */
export function GapButton({
  endpoint,
  why,
  children,
  ...props
}: Omit<ButtonProps, "disabled" | "onClick"> & { endpoint: string; why: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex">
          <Button type="button" disabled {...props}>
            {children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent collisionPadding={16} className="max-w-xs space-y-1">
        <p className="text-xs font-semibold">Not available yet</p>
        <p className="text-xs">{why}</p>
        <p className="break-all font-mono text-[11px] text-muted-foreground">Needs {endpoint}</p>
      </TooltipContent>
    </Tooltip>
  );
}
