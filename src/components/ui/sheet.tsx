"use client";

import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/misc";
import { IconButton, Button } from "./button";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Sticky action area at the bottom of the sheet. */
  footer?: ReactNode;
  /** "sheet" slides up from the bottom on phones; "modal" is a centred dialog. */
  kind?: "sheet" | "modal";
  size?: "sm" | "md" | "lg";
}

/** Bottom sheet on phones that becomes a centred dialog on larger screens. */
export function Sheet({ open, onClose, title, description, children, footer, kind = "sheet", size = "md" }: SheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content
          className={cn(
            "fixed z-50 flex flex-col border-line bg-surface text-fg shadow-2xl focus:outline-none",
            kind === "sheet"
              ? "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-3xl border-t data-[state=open]:animate-sheet-up"
              : "left-1/2 top-1/2 max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border data-[state=open]:animate-modal-in",
            kind === "modal" && (size === "lg" ? "max-w-3xl" : size === "sm" ? "max-w-sm" : "max-w-lg")
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold text-fg">
                {title}
              </Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-xs text-fg-3">{description}</Dialog.Description> : null}
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close" size="sm">
                <X className="h-4 w-4" />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className={cn("min-h-0 flex-1 overflow-y-auto px-5 py-4", kind === "sheet" && "pb-[max(1rem,env(safe-area-inset-bottom))]")}>{children}</div>
          {footer ? <div className="border-t border-line bg-surface px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Confirmation for actions that remove or overwrite data. */
export function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", tone = "primary", loading, onConfirm, onClose }: ConfirmProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line bg-surface p-5 text-fg shadow-2xl focus:outline-none">
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-relaxed text-fg-2">{message}</Dialog.Description>
          <div className="mt-5 flex gap-2">
            <Dialog.Close asChild>
              <Button variant="secondary" className="flex-1">
                {cancelLabel}
              </Button>
            </Dialog.Close>
            <Button variant={tone === "danger" ? "danger" : "primary"} className="flex-1" loading={loading} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
