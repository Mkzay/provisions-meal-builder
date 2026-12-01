"use client";

import { motion, PanInfo, useDragControls, useReducedMotion } from "framer-motion";
import React, { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/**
 * The one wrapper every dialog and bottom sheet uses. It owns the behaviour that
 * used to be copied (or missing) per modal:
 *  - Escape closes the topmost dialog only
 *  - Tab stays inside the dialog; focus returns to where it was on close
 *  - tapping the backdrop closes
 *  - the page behind does not scroll
 *  - on phones, the handle at the top can be dragged down to dismiss
 *  - the phone's back gesture (or the browser Back button) closes it instead of
 *    leaving the page
 *  - it renders at the end of <body>, so no parent transform or stacking context
 *    can trap it under the header or the bottom tabs
 *
 * Mount it only while the dialog is open.
 */

export interface ModalShellProps {
  onClose: () => void;
  /** id of the heading that names this dialog. */
  labelledBy?: string;
  /** Used when there is no visible heading to point at. */
  label?: string;
  /**
   * "sheet" sits at the bottom on phones; "center" is always centred.
   * "screen" is a full-screen page on phones and tablets (under 1024px) that slides in
   * from the right like a pushed screen, and a centred dialog on larger screens.
   */
  variant?: "sheet" | "center" | "screen";
  /** Classes for the panel itself: size, colours, padding. */
  panelClassName: string;
  /** Extra classes for the drag handle wrapper, for panels that have their own padding. */
  handleClassName?: string;
  /** Raise a dialog that opens on top of another one. */
  zClassName?: string;
  children: React.ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Shared across every open shell so nested dialogs behave.
const openStack: string[] = [];
let scrollLocks = 0;
let savedOverflow = "";
let savedPaddingRight = "";

function lockScroll() {
  if (scrollLocks++ > 0) return;
  const body = document.body;
  savedOverflow = body.style.overflow;
  savedPaddingRight = body.style.paddingRight;
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
  body.style.overflow = "hidden";
}

function unlockScroll() {
  if (--scrollLocks > 0) return;
  scrollLocks = 0;
  document.body.style.overflow = savedOverflow;
  document.body.style.paddingRight = savedPaddingRight;
}

// Back gesture: each open dialog adds one history entry for the same URL. Going back
// removes it and closes the top dialog. Closing a dialog any other way (X, Escape,
// backdrop) takes its entry back off, so Back never has to be pressed twice.
const HISTORY_KEY = "provisionsDialog";
let ignoredPops = 0;

function pushDialogEntry(id: string) {
  try {
    window.history.pushState({ ...(window.history.state ?? {}), [HISTORY_KEY]: id }, "");
  } catch {
    // Some in-app browsers refuse pushState; the dialog still works without it.
  }
}

/** Removes this dialog's entry if it is still the current one. */
function popDialogEntry(id: string) {
  try {
    if (window.history.state?.[HISTORY_KEY] !== id) return;
    ignoredPops++;
    window.history.back();
  } catch {
    // Nothing to undo.
  }
}

// Matches Tailwind's lg breakpoint: below it, "screen" dialogs are full-screen pages.
const SMALL_SCREEN = "(max-width: 1023px)";

function subscribeSmallScreen(onChange: () => void) {
  const query = window.matchMedia(SMALL_SCREEN);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useIsSmallScreen(): boolean {
  return useSyncExternalStore(subscribeSmallScreen, () => window.matchMedia(SMALL_SCREEN).matches, () => false);
}

// On small screens a "screen" panel fills the viewport, whatever size the dialog asks for.
const SCREEN_PANEL =
  "max-lg:!w-full max-lg:!max-w-none max-lg:!h-[100dvh] max-lg:!max-h-none max-lg:!rounded-none max-lg:!border-0 max-lg:!shadow-none";

function visibleFocusable(root: Element | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
}

// Toasts render outside every dialog. Their buttons (Undo) join the Tab cycle so a
// keyboard user can still reach them while a dialog is open.
const TOAST_REGION = "[data-toast-region]";

export const DISMISS_DRAG_DISTANCE = 110;
export const DISMISS_DRAG_VELOCITY = 600;

/** A downward drag dismisses when it is long enough or fast enough. */
export function shouldDismissDrag(offsetY: number, velocityY: number): boolean {
  return offsetY > DISMISS_DRAG_DISTANCE || velocityY > DISMISS_DRAG_VELOCITY;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  onClose,
  labelledBy,
  label,
  variant = "sheet",
  panelClassName,
  handleClassName = "",
  zClassName = "z-50",
  children,
}) => {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const pressedBackdrop = useRef(false);
  const dragControls = useDragControls();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    openStack.push(id);
    lockScroll();

    // Leave focus alone if something inside (an autofocused field) already took it.
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== id) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = [...visibleFocusable(panelRef.current), ...visibleFocusable(document.querySelector(TOAST_REGION))];
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      // Move focus ourselves on every Tab. The toast region is not next to the dialog
      // in the page, so the browser's own Tab order would skip it or leave the dialog.
      e.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLElement);
      const step = e.shiftKey ? -1 : 1;
      const next = index === -1 ? items[e.shiftKey ? items.length - 1 : 0] : items[(index + step + items.length) % items.length];
      next.focus();
    };
    document.addEventListener("keydown", handleKeyDown);

    let closedByBack = false;
    pushDialogEntry(id);
    const handlePopState = () => {
      if (ignoredPops > 0) {
        ignoredPops--;
        return;
      }
      if (openStack[openStack.length - 1] !== id) return;
      closedByBack = true;
      onCloseRef.current();
    };
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handlePopState);
      if (!closedByBack) popDialogEntry(id);
      const index = openStack.lastIndexOf(id);
      if (index >= 0) openStack.splice(index, 1);
      unlockScroll();
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
    };
  }, [id]);

  const isSmallScreen = useIsSmallScreen();
  const isScreen = variant === "screen";
  // On phones and tablets a "screen" dialog is a page pushed in from the right.
  const isPage = isScreen && isSmallScreen;
  const isSheet = variant === "sheet";
  const hidden = reduceMotion
    ? { opacity: 0 }
    : isPage
    ? { opacity: 1, x: "100%" }
    : isSheet
    ? { opacity: 0, y: 28 }
    : { opacity: 0, scale: 0.95, y: 12 };
  const shown = reduceMotion
    ? { opacity: 1 }
    : isPage
    ? { opacity: 1, x: 0 }
    : isSheet
    ? { opacity: 1, y: 0 }
    : { opacity: 1, scale: 1, y: 0 };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (shouldDismissDrag(info.offset.y, info.velocity.y)) onCloseRef.current();
  };

  return createPortal(
    <div
      className={`fixed inset-0 ${zClassName} flex justify-center bg-stone-900/60 backdrop-blur-sm ${
        isScreen ? "items-stretch lg:items-center p-0 lg:p-4" : isSheet ? "items-end sm:items-center p-0 sm:p-4" : "items-center p-4"
      }`}
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        tabIndex={-1}
        initial={hidden}
        animate={shown}
        transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
        drag={isSheet ? "y" : false}
        dragControls={dragControls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.7 }}
        onDragEnd={handleDragEnd}
        className={`outline-none ${panelClassName} ${isScreen ? SCREEN_PANEL : ""}`}
      >
        {/* Full-screen page: keep the content clear of the notch. */}
        {isPage && <div aria-hidden="true" className="shrink-0 h-[env(safe-area-inset-top)]" />}
        {isSheet && (
          <div
            aria-hidden="true"
            onPointerDown={(e) => dragControls.start(e)}
            className={`sm:hidden shrink-0 flex justify-center pt-2.5 pb-1.5 cursor-grab active:cursor-grabbing touch-none ${handleClassName}`}
          >
            <div className="w-12 h-1.5 rounded-full bg-stone-300 dark:bg-stone-700" />
          </div>
        )}
        {children}
        {isPage && <div aria-hidden="true" className="shrink-0 h-[env(safe-area-inset-bottom)]" />}
      </motion.div>
    </div>,
    document.body
  );
};
