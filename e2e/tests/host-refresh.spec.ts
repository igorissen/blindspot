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
  await alice.getByLabel('Nickname').fill('Alice');
  await alice.getByRole('button', { name: 'Join' }).click();
  await expect(alice.getByText('Joined as Alice')).toBeVisible();

  await host.getByRole('button', { name: 'Start Round' }).click();
  const boardCountdown = board.locator('[data-countdown]');
  await expect(boardCountdown).toBeVisible();
  await expect(host.getByRole('button', { name: 'Click to resume music' })).toHaveCount(0);

  // The refresh leaves the Round running: the countdown carries on from where it was, not from the top.
  await host.reload();
  const resume = host.getByRole('button', { name: 'Click to resume music' });
  await expect(resume).toBeVisible();
  await expect(host.locator('[data-countdown]')).toBeVisible();
  const before = Number(await boardCountdown.textContent());
  await resume.click();
  await expect(resume).toHaveCount(0);
  expect(Number(await host.locator('[data-countdown]').textContent())).toBeLessThanOrEqual(before);

  // Leave the server's one Session in Setup for the next scenario.
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
