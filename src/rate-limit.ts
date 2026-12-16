// In-memory sliding-window limiter (one process, resets on restart). Each limit is checked against
// the timestamps of earlier accepted takes; a refused take is not recorded.
// `now` exists so tests can inject a clock; production code uses the Date.now default.
export class SlidingWindowLimiter {
  private hits: number[] = [];

  constructor(
    private readonly limits: Array<{ windowMs: number; max: number }>,
    private readonly now: () => number = Date.now,
  ) {}

  take(): { ok: true } | { ok: false; retryAfterSeconds: number } {
    const t = this.now();
    const longest = Math.max(...this.limits.map(limit => limit.windowMs));
    this.hits = this.hits.filter(hit => t - hit < longest);
    for (const limit of this.limits) {
      const inWindow = this.hits.filter(hit => t - hit < limit.windowMs);
      if (inWindow.length >= limit.max) {
        return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((inWindow[0] + limit.windowMs - t) / 1000)) };
      }
    }
    this.hits.push(t);
    return { ok: true };
  }
}
