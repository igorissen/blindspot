import type { Display } from '@blindspot/shared';
import type { Routes } from '@angular/router';

/** Each display is its own lazy chunk, so phones never load Host Console code. */
export const routes: Routes = [
  { path: 'host' satisfies Display, loadComponent: () => import('./host/host-page') },
  { path: 'board' satisfies Display, loadComponent: () => import('./board/board-page') },
  { path: 'play' satisfies Display, loadComponent: () => import('./play/play-page') },
];
