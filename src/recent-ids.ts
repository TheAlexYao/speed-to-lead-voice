// Remembers recently handled webhook ids (one process, in memory, resets on restart) so a Twilio
// retry is not handled twice. Entries expire after ttlMs; at `max` entries the oldest is dropped.
// `now` exists so tests can inject a clock; production code uses the Date.now default.
export class RecentIds {
  private seen = new Map<string, number>(); // insertion order is also age order

  constructor(private readonly ttlMs: number, private readonly max: number, private readonly now: () => number = Date.now) {}

  // True the first time an id is claimed, false while it is still remembered.
  claim(id: string): boolean {
    const t = this.now();
    for (const [old, at] of this.seen) {
      if (t - at < this.ttlMs) break;
      this.seen.delete(old);
    }
    if (this.seen.has(id)) return false;
    if (this.seen.size >= this.max) this.seen.delete(this.seen.keys().next().value!);
    this.seen.set(id, t);
    return true;
  }
}
