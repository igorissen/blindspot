import type { Phase } from '@blindspot/shared';

const PHASE_LABELS: Record<Phase, string> = {
  setup: 'Setup',
  joining: 'Joining',
  round: 'Round',
  reveal: 'Reveal',
  voided: 'Round skipped',
  results: 'Results',
};

/** What a display shows for the Session's phase, or that it is still connecting. */
export function phaseLabel(snapshot: { phase: Phase } | undefined): string {
  return snapshot ? PHASE_LABELS[snapshot.phase] : 'Connecting…';
}
