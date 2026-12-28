"use client";

import { DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils/misc";
import { IconButton } from "./button";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

interface MenuProps {
  items: MenuItem[];
  /** Accessible name for the default trigger button. */
  label?: string;
  /** Custom trigger, for a row that ends in a label or an avatar instead of the dots. */
  trigger?: ReactNode;
  align?: "start" | "end";
  className?: string;
}

/** Anchored action list. Every entry does something real; there are no decorative items. */
export function Menu({ items, label = "More actions", trigger, align = "end", className }: MenuProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {trigger ?? (
          <IconButton label={label}>
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </IconButton>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          className={cn(
            "z-50 min-w-52 overflow-hidden rounded-2xl border border-line bg-surface p-1.5 text-fg shadow-2xl data-[state=open]:animate-modal-in",
            className
          )}
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={(event) => {
                event.preventDefault();
                item.onSelect();
              }}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm outline-none transition-colors data-[highlighted]:bg-surface-2 data-[disabled]:cursor-default data-[disabled]:opacity-45",
                item.danger && "text-negative data-[highlighted]:bg-negative/10"
              )}
            >
              {item.icon}
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
