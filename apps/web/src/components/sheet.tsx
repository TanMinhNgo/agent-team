"use client";

import { AnimatePresence, motion, useDragControls } from "motion/react";
import { useEffect, useRef } from "react";
import { spring } from "@/lib/motion";

/**
 * Bottom sheet for narrow screens. Rises from the bottom edge and leaves the same way;
 * drag the handle down (or flick) to dismiss, Esc or the scrim also close it.
 */
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  const controls = useDragControls();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" aria-hidden className="fixed inset-0 z-40 bg-black/25" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.div
            key="sheet"
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88vh] max-w-xl flex-col rounded-t-[28px] bg-card shadow-[0_-8px_40px_rgb(0_0_0/0.18)] outline-none"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={spring}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.9 }}
            // Decide by distance or by flick velocity, so a quick short flick also dismisses.
            onDragEnd={(_, info) => { if (info.offset.y > 120 || info.velocity.y > 500) onClose(); }}
          >
            <div className="flex cursor-grab touch-none justify-center pt-2.5 pb-1.5 active:cursor-grabbing" onPointerDown={(e) => controls.start(e)}>
              <span aria-hidden className="h-[5px] w-10 rounded-full bg-black/20" />
            </div>
            <button type="button" onClick={onClose} className="absolute top-2 right-3 min-h-9 rounded-full px-3 text-[15px] font-medium text-st-blue hover:bg-black/5">Xong</button>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
