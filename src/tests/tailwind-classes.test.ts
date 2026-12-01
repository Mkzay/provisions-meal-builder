import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import tailwindcss from "tailwindcss";
import { describe, expect, it } from "vitest";
import config from "../../tailwind.config";

// Class names copied from Tailwind 4 (shadow-xs, backdrop-blur-xs, z-60, border-3...)
// compile to nothing on this project's Tailwind 3 and fail silently. This test compiles
// the real stylesheet and fails if any class name used in src/ produces no CSS.

const UTILITY = /^-?(bg|text|border|shadow|rounded|z|p[xytrbl]?|m[xytrbl]?|w|h|min-w|min-h|max-w|max-h|gap|ring|backdrop|blur|font|tracking|leading|inset|top|left|right|bottom|translate|scale|rotate|opacity|space|divide|outline|decoration|underline|col|row|basis|grow|shrink|line-clamp|aspect|object|overflow|cursor|duration|ease|delay|animate|size|items|justify|self|place|whitespace|break|drop-shadow|backdrop-blur|touch|snap|scroll|origin|skew|ring-offset)-/;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "tests" && name !== "dev-preview") sourceFiles(p, out);
    } else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

function classTokens(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const tokens: string[] = [];
  // className="..." and className={`...`} plus string props that carry classes (panelClassName, cardBg...).
  for (const m of src.matchAll(/(?:[cC]lassName|Bg|Text|pos|rotate|bg)\s*[=:]\s*(?:\{?\s*)?(["`])([^"`]*)\1/g)) {
    for (const t of m[2].replace(/\$\{[^}]*\}/g, " ").split(/\s+/)) {
      const base = t.replace(/^([a-z0-9-]+:)+/, "").replace(/^!/, "");
      if (UTILITY.test(base)) tokens.push(t);
    }
  }
  return tokens;
}

describe("Tailwind classes", () => {
  it("every utility class used in src/ generates CSS", async () => {
    const files = sourceFiles(path.resolve(__dirname, ".."));
    const result = await postcss([tailwindcss(config)]).process("@tailwind base; @tailwind components; @tailwind utilities;", { from: undefined });
    const generated = new Set<string>();
    result.root.walkRules((rule) => {
      selectorParser((sel) => sel.walkClasses((c) => void generated.add(c.value))).processSync(rule.selector);
    });

    const missing = new Map<string, string>();
    for (const file of files) {
      for (const token of classTokens(file)) {
        if (!generated.has(token) && !missing.has(token)) missing.set(token, path.relative(process.cwd(), file));
      }
    }
    expect([...missing].map(([t, f]) => `${t} (${f})`)).toEqual([]);
  }, 30000);
});
