/** "3 days ago": how long since a time, in the largest whole unit. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return "";
  const steps: [number, string][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [30, "day"],
    [12, "month"],
  ];
  let n = s;
  for (const [size, unit] of steps) {
    if (n < size)
      return unit === "second"
        ? "just now"
        : `${Math.floor(n)} ${unit}${Math.floor(n) === 1 ? "" : "s"} ago`;
    n /= size;
  }
  return `${Math.floor(n)} year${Math.floor(n) === 1 ? "" : "s"} ago`;
}
