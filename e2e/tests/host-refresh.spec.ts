import { expect, test } from '../support/phones.js';
import { startSession } from '../support/session.js';

test('The Host refreshes the Host Console mid-Round, and one click resumes the music while the timer runs on', async ({
  page: host,
  context,
  openPhone,
}) => {
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);

  const alice = await openPhone('pixel', '/play');
  await alice.getByLabel('Your nickname').fill('Alice');
  await alice.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(alice.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();

  await host.getByRole('button', { name: 'Start Round' }).click();
  const countdown = (page: typeof host) => page.locator('[data-countdown]');
  const secondsLeft = async (page: typeof host) => Number(await countdown(page).textContent());
  await expect(countdown(board)).toBeVisible();
  await expect(host.getByRole('button', { name: 'Click to resume music' })).toHaveCount(0);

  // Let the 30 s Round run a few seconds, so a timer that restarted would show.
  await expect.poll(() => secondsLeft(board), { timeout: 10_000 }).toBeLessThanOrEqual(27);

  // The refresh leaves the Round running: the countdown carries on, it doesn't start over.
  await host.reload();
  const resume = host.getByRole('button', { name: 'Click to resume music' });
  await expect(resume).toBeVisible();
  await expect(countdown(host)).toBeVisible();
  expect(await secondsLeft(host)).toBeLessThanOrEqual(27);
  await resume.click();
  await expect(resume).toHaveCount(0);
  expect(await secondsLeft(board)).toBeLessThanOrEqual(27);

  // Leave the server's one Session in Setup for the next scenario.
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
