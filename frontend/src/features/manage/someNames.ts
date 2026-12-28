import { listNames } from "@/lib/listNames";

/** So many entries are named in a warning; the others are counted. */
const MAX_NAMES = 5;

/** The first of these names as a list for a sentence, and how many are left out of it. */
export function someNames(all: readonly string[], language?: string): { names: string; more: number } {
  return {
    names: listNames(all.slice(0, MAX_NAMES), language),
    more: Math.max(0, all.length - MAX_NAMES),
  };
}
