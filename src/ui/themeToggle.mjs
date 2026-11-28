// A theme button must switch to the opposite variant. Kept separate from the
// components so the mapping is covered by tests.
export function themeForToggle(isSun) {
  return isSun ? "dark" : "light";
}
