import type { Clock } from '../../src/session/clock.js';

interface Scheduled {
  at: number;
  callback: () => void;
}

/** A Clock that moves only when a test calls `advance`, firing whatever falls due on the way. */
export class FakeClock implements Clock {
  private scheduled: Scheduled[] = [];

  constructor(private current = 1_700_000_000_000) {}

  now(): number {
    return this.current;
  }

  schedule(delayMs: number, callback: () => void): () => void {
    const entry = { at: this.current + delayMs, callback };
    this.scheduled.push(entry);
    return () => {
      this.scheduled = this.scheduled.filter((scheduled) => scheduled !== entry);
    };
  }

  advance(ms: number): void {
    const target = this.current + ms;
    for (;;) {
      const due = this.scheduled.filter(({ at }) => at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.scheduled = this.scheduled.filter((scheduled) => scheduled !== due);
      this.current = due.at;
      due.callback();
    }
    this.current = target;
  }
}
