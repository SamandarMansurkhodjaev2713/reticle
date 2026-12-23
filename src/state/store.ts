/** Storage can be blocked; the page then simply forgets between visits. */
const guard = (area: () => Storage) => ({
  get(key: string): string | null {
    try {
      return area().getItem(`reticle-${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      area().setItem(`reticle-${key}`, value);
    } catch {
      // nothing depends on this value being kept
    }
  },
});
export const kept = guard(() => localStorage);
export const visit = guard(() => sessionStorage);
