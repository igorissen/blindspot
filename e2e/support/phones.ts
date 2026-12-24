import {
  type Browser,
  type BrowserContext,
  type Page,
  test as base,
  devices,
} from '@playwright/test';

/** The phones Players use in scenarios: each runs on its own engine, whatever the project's browser. */
export const PHONES = {
  iphone: devices['iPhone 15'],
  pixel: devices['Pixel 7'],
};

export type Phone = keyof typeof PHONES;

/**
 * Opens `path` on a new emulated phone, as a separate browser context.
 * Playwright traces it with the test, like any context from its own `playwright` fixture. */
export type OpenPhone = (phone: Phone, path: string) => Promise<Page>;

type Fixtures = {
  openPhone: OpenPhone;
};

export const test = base.extend<Fixtures>({
  openPhone: async ({ playwright, baseURL }, use) => {
    const browsers = new Map<(typeof PHONES)[Phone]['defaultBrowserType'], Browser>();
    const contexts: BrowserContext[] = [];

    await use(async (phone, path) => {
      const { defaultBrowserType, ...device } = PHONES[phone];
      let browser = browsers.get(defaultBrowserType);
      if (!browser) {
        browser = await playwright[defaultBrowserType].launch();
        browsers.set(defaultBrowserType, browser);
      }
      const context = await browser.newContext({ ...device, baseURL });
      contexts.push(context);
      const page = await context.newPage();
      await page.goto(path);
      return page;
    });

    for (const context of contexts) await context.close();
    for (const browser of browsers.values()) await browser.close();
  },
});

export { expect } from '@playwright/test';
