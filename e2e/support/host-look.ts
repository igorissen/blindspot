import { type Locator, type Page } from '@playwright/test';

/** The "Host: …" artboards' width, and a narrow laptop window. */
export const WIDE = { width: 1440, height: 900 };
export const NARROW = { width: 390, height: 844 };

/** How far the Host Console scrolls sideways: nothing should. */
export function sidewaysOverflow(host: Page): Promise<number> {
  return host.evaluate(() => {
    const console = document.querySelector('.console')!;
    return console.scrollWidth - console.clientWidth;
  });
}

/** The Host Console's stage, under every translucent ground. */
const STAGE = [20, 5, 46].map((channel) => channel / 255);

/**
 * A computed CSS colour as sRGB channels from 0 to 1, laid over the stage when translucent:
 * `rgb(…)`, `rgba(…)`, or `color(srgb …)` for a `color-mix()`.
 */
function opaqueChannels(css: string): number[] {
  const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/.exec(css);
  const rgb = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(css);
  const match = srgb ?? rgb;
  if (!match) throw new Error(`Unreadable colour: ${css}`);
  const channels = match.slice(1, 4).map((channel) => Number(channel) / (srgb ? 1 : 255));
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  return channels.map((channel, i) => channel * alpha + STAGE[i] * (1 - alpha));
}

/**
 * WCAG 2's contrast ratio between the text colour of `text` and the background of `ground`, as the
 * browser computed them, a translucent ground laid over the stage.
 */
export async function contrast(text: Locator, ground: Locator): Promise<number> {
  const luminance = (css: string) => {
    const [r, g, b] = opaqueChannels(css).map((channel) =>
      channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const color = await text.evaluate((element) => getComputedStyle(element).color);
  const background = await ground.evaluate((element) => getComputedStyle(element).backgroundColor);
  const [lighter, darker] = [luminance(color), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** `#RRGGBB` as the browser reports a colour: `rgb(r, g, b)`. */
export function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}
