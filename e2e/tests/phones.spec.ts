import { expectJoinScreenShown } from '../support/displays.js';
import { expect, test } from '../support/phones.js';

test('The Player Controller opens on an emulated iPhone in WebKit and Pixel in Chromium', async ({
  openPhone,
}) => {
  const iphone = await openPhone('iphone', '/play');
  const pixel = await openPhone('pixel', '/play');

  expect(iphone.context().browser()?.browserType().name()).toBe('webkit');
  expect(await iphone.evaluate(() => navigator.userAgent)).toContain('iPhone');
  expect(pixel.context().browser()?.browserType().name()).toBe('chromium');
  expect(await pixel.evaluate(() => navigator.userAgent)).toContain('Pixel 7');
  for (const phone of [iphone, pixel]) {
    await expectJoinScreenShown(phone);
  }
});
