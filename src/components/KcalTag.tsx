import React from "react";

interface KcalTagProps {
  kcalPer100g?: number;
  /** Where the number came from, shown on hover. */
  source?: string;
  className?: string;
}

/**
 * Energy per 100 g of one item, as a plain fact ("130 kcal/100 g"). Never a total:
 * the app does not add these up or set targets. Renders nothing when no value is set.
 */
export const KcalTag: React.FC<KcalTagProps> = ({ kcalPer100g, source, className = "" }) => {
  if (kcalPer100g === undefined || kcalPer100g === null) return null;
  return (
    <span
      title={source ? `From ${source}` : undefined}
      className={`inline-flex items-center whitespace-nowrap text-xs font-bold text-stone-600 dark:text-stone-400 ${className}`}
    >
      {Math.round(kcalPer100g)} kcal/100 g
    </span>
  );
};
