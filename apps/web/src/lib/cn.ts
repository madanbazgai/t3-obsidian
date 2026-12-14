import { twMerge } from "tailwind-merge";

export function cn(...inputs: readonly (string | false | null | undefined)[]): string {
  return twMerge(inputs.filter((value): value is string => typeof value === "string"));
}
