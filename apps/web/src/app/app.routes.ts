import { DISPLAYS, type Display } from '@blindspot/shared';
import type { Routes } from '@angular/router';

type PageLoader = NonNullable<Routes[number]['loadComponent']>;

/** Each display is its own lazy chunk, so phones never load Host Console code. */
const PAGES: Record<Display, PageLoader> = {
  host: () => import('./host/host-page'),
  board: () => import('./board/board-page'),
  play: () => import('./play/play-page'),
};

export const routes: Routes = DISPLAYS.map((path) => ({ path, loadComponent: PAGES[path] }));
