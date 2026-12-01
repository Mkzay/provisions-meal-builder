"use client";

import { MotionConfig } from "framer-motion";
import React from "react";

/**
 * When the device asks for reduced motion, framer-motion drops movement and scale
 * animations everywhere (opacity fades stay, so nothing pops in abruptly).
 */
export function MotionPreferences({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
