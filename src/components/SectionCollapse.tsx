import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { springCollapse } from "../motion";


/**
 * P10-14f (F6): the same height/opacity spring for the sidebar and the main sections.
 *
 * v1.6.6: the body clips only while it moves. Before, `overflow` was one of motion's own values
 * (`initial`/`exit` hidden, `transitionEnd` visible) and, once a section had been closed and opened
 * again, it stayed hidden: the top of a hover lift or a focus ring in its first row was cut off. Now
 * React owns `overflow` alone: hidden from the moment `open` changes, visible again when the opening
 * spring has finished (`onAnimationComplete`). The first render (nothing moves) is visible.
 */
export function SectionCollapse({
  open,
  dragActive,
  children,
}: {
  open: boolean;
  dragActive: boolean;
  children: ReactNode;
}) {
  const [clipped, setClipped] = useState(false);
  const [lastOpen, setLastOpen] = useState(open);
  useLayoutEffect(() => {
    if (open === lastOpen) return;
    setLastOpen(open);
    setClipped(true);
  }, [open, lastOpen]);
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          onAnimationComplete={() => {
            if (open) setClipped(false);
          }}
          style={{ overflow: clipped ? "hidden" : "visible" }}
          transition={dragActive ? { duration: 0 } : springCollapse}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
