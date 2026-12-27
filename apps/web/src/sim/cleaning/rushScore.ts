export const RUSH_MS = 60_000
export const RUSH_VERSION = 1
export function rushPoints(completed: number, rate: number) {
  return completed * 100 + Math.floor(rate / 10)
}
