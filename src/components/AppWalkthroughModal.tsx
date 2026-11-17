"use client";

import { ArrowLeft, ArrowRight, Check } from "@/components/icons";
import {
  MealMomentPreview,
  NavigationGuidePreview,
  PantryPlatePreview,
  SwapDemoPreview,
} from "@/components/WalkthroughPreviews";
import { ModalShell } from "@/components/ModalShell";
import { motion, PanInfo } from "framer-motion";
import React, { useEffect, useRef, useState } from "react";

interface AppWalkthroughModalProps {
  isOpen: boolean;
  onClose: () => void;
  owner?: string;
}

const STEPS = [
  {
    stepNumber: "1/4",
    tag: "Meal Moments",
    title: "Choose Your Meal Window",
    description:
      "Tap your meal slot. Provisions tailors recipes to the exact time of day—from quick breakfast eggs to rich evening swallows.",
    Component: MealMomentPreview,
  },
  {
    stepNumber: "2/4",
    tag: "Kitchen Intelligence",
    title: "100% In-Stock Nigerian Meals",
    description:
      "No phantom recipes or missing grocery runs. Provisions matches your pantry grains with verified in-stock proteins and fresh greens.",
    Component: PantryPlatePreview,
  },
  {
    stepNumber: "3/4",
    tag: "Instant Customization",
    title: "Swap Any Item In One Tap",
    description:
      "Don't feel like chicken tonight? Tap any protein or side on your plate to swap it with another ingredient from your pantry.",
    Component: SwapDemoPreview,
  },
  {
    stepNumber: "4/4",
    tag: "Kitchen Navigation",
    title: "Your 4 Essential Tools",
    description:
      "Use the bottom navigation to build meals in the Kitchen, save family recipes, track pantry stock, and personalize your health goals.",
    Component: NavigationGuidePreview,
  },
];

export const WALKTHROUGH_STORAGE_KEY = "provisions_walkthrough_seen_v1";

const AppWalkthroughModalBody: React.FC<AppWalkthroughModalProps> = ({
  isOpen,
  onClose,
  owner,
}) => {
  const [currentStep, setCurrentStep] = useState(0);


  const triggerHaptic = (ms = 8) => {
    if (typeof window !== "undefined" && window.navigator?.vibrate) {
      window.navigator.vibrate(ms);
    }
  };

  const handleFinish = () => {
    try {
      localStorage.setItem(WALKTHROUGH_STORAGE_KEY, "true");
    } catch {}
    onClose();
  };

  const handleNext = () => {
    triggerHaptic(8);
    if (currentStep < STEPS.length - 1) {
      setCurrentStep((s) => s + 1);
    } else {
      handleFinish();
    }
  };

  const handlePrev = () => {
    triggerHaptic(6);
    if (currentStep > 0) {
      setCurrentStep((s) => s - 1);
    }
  };

  // Arrow keys step through the tour. Escape, Tab and focus are handled by ModalShell.
  // The listener reads the latest handlers through a ref, so it is added once.
  const stepKeys = useRef({ handleNext, handlePrev });
  useEffect(() => {
    stepKeys.current = { handleNext, handlePrev };
  });
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") stepKeys.current.handleNext();
      if (e.key === "ArrowLeft") stepKeys.current.handlePrev();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Touch swipe gesture handler (Mobile thumb-friendly)
  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    const swipeThreshold = 45;
    const velocityThreshold = 280;
    if (info.offset.x < -swipeThreshold || info.velocity.x < -velocityThreshold) {
      handleNext();
    } else if (info.offset.x > swipeThreshold || info.velocity.x > velocityThreshold) {
      handlePrev();
    }
  };

  if (!isOpen) return null;

  const step = STEPS[currentStep];
  const StepComponent = step.Component;

  return (
    <ModalShell
      onClose={handleFinish}
      labelledBy="walkthrough-title"
      panelClassName="relative w-full max-w-lg bg-[#FAF8F5] dark:bg-[#141210] border-t-[2.5px] sm:border-[2.5px] border-stone-900 dark:border-stone-700 rounded-t-[28px] sm:rounded-3xl shadow-brutal-lg dark:shadow-brutal-dark overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88vh]"
    >
          {/* Story-Style Segmented Progress Bar */}
          <div className="flex items-center gap-1.5 px-5 shrink-0">
            {STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setCurrentStep(idx);
                }}
                className="flex-1 h-11 flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 dark:focus-visible:ring-amber-400"
                aria-label={`Go to step ${idx + 1}`}
                aria-current={idx === currentStep ? "step" : undefined}
              >
                <span className="block w-full h-1.5 rounded-full overflow-hidden bg-stone-200 dark:bg-stone-800">
                  <span
                    className={`block h-full transition-all duration-300 ${
                      idx <= currentStep ? "bg-stone-900 dark:bg-amber-400" : "bg-transparent"
                    }`}
                  />
                </span>
              </button>
            ))}
          </div>

          {/* Top Header */}
          <div className="flex items-center justify-between px-5 pt-2 pb-2.5 border-b border-stone-900/10 dark:border-stone-700/60 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-300 dark:bg-amber-400 border border-stone-900 dark:border-amber-700 text-stone-900 dark:text-stone-950 shadow-2xs">
                {step.tag}
              </span>
              {owner && (
                <span className="text-xs font-bold text-stone-500 dark:text-stone-400 hidden xs:inline">
                  Welcome, {owner}
                </span>
              )}
            </div>

            <button
              onClick={handleFinish}
              aria-label="Skip walkthrough"
              className="inline-flex items-center justify-center min-h-11 text-xs font-bold text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 transition-colors px-2 py-1"
            >
              Skip tour
            </button>
          </div>

          {/* Swipeable Body Stage */}
          <motion.div
            key={currentStep}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            onDragEnd={handleDragEnd}
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -18 }}
            transition={{ duration: 0.2 }}
            className="p-5 sm:p-6 space-y-4 overflow-y-auto no-scrollbar modal-scroll-contain select-none cursor-grab active:cursor-grabbing"
          >
            {/* Title & Description */}
            <div className="text-center space-y-1.5">
              <h3
                id="walkthrough-title"
                className="text-lg sm:text-xl font-display font-black text-stone-900 dark:text-stone-100 leading-tight tracking-tight"
              >
                {step.title}
              </h3>
              <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-300 font-medium leading-relaxed max-w-md mx-auto">
                {step.description}
              </p>
            </div>

            {/* Interactive Live Micro-Preview Widget */}
            <div className="py-1">
              <StepComponent />
            </div>

            {/* Mobile Swipe Hint */}
            <div className="text-center pt-1">
              <span className="text-xs font-bold text-stone-400 dark:text-stone-500 sm:hidden">
                ← Swipe left or right with your thumb →
              </span>
              <span className="text-xs font-bold text-stone-400 dark:text-stone-500 hidden sm:inline">
                Use arrow keys ← → or buttons to navigate
              </span>
            </div>
          </motion.div>

          {/* Footer Navigation Bar */}
          <div className="p-4 bg-stone-100/95 dark:bg-stone-900/95 border-t-2 border-stone-900 dark:border-stone-700 flex items-center justify-between gap-3 shrink-0 safe-area-bottom">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentStep === 0}
              className={`min-h-11 py-2 px-3.5 rounded-xl border-2 border-stone-900 dark:border-stone-700 font-black text-xs transition-all flex items-center gap-1.5 ${
                currentStep === 0
                  ? "opacity-30 cursor-not-allowed bg-stone-200 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                  : "bg-white dark:bg-stone-800 hover:bg-stone-50 dark:hover:bg-stone-700 text-stone-900 dark:text-stone-100 shadow-brutal-2xs active:translate-x-0.5 active:translate-y-0.5"
              }`}
            >
              <ArrowLeft size={14} weight="bold" />
              <span>Back</span>
            </button>

            <span className="text-xs font-black text-stone-500 dark:text-stone-400">
              {step.stepNumber}
            </span>

            <button
              type="button"
              onClick={handleNext}
              className="min-h-11 py-2.5 px-5 rounded-xl border-2 border-stone-900 dark:border-stone-950 bg-amber-300 dark:bg-amber-400 hover:bg-amber-400 dark:hover:bg-amber-300 font-black text-xs text-stone-900 dark:text-stone-950 shadow-brutal-2xs active:translate-x-0.5 active:translate-y-0.5 transition-all flex items-center gap-1.5"
            >
              <span>
                {currentStep === STEPS.length - 1 ? "Start Cooking" : "Next"}
              </span>
              {currentStep === STEPS.length - 1 ? (
                <Check size={14} weight="bold" />
              ) : (
                <ArrowRight size={14} weight="bold" />
              )}
            </button>
          </div>
    </ModalShell>
  );
};

/** Mounted only while open, so the tour always starts at step one. */
export const AppWalkthroughModal: React.FC<AppWalkthroughModalProps> = (props) =>
  props.isOpen ? <AppWalkthroughModalBody {...props} /> : null;
