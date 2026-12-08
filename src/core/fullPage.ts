/**
 * Full-page capture: the tab is scrolled one screen at a time, each screen is
 * captured, and the pieces are drawn into one tall picture. This file holds
 * the arithmetic, so it can be tested without a browser.
 */

/** The tallest picture made, in device pixels: browsers refuse canvases past 32 767 px on a side. */
export const MAX_PICTURE_HEIGHT = 32_000;

/** Chrome allows two `captureVisibleTab` calls a second; a little slack keeps it from refusing one. */
export const CAPTURE_INTERVAL_MS = 550;

export interface PageSize {
  /** The visible height of the page, in CSS pixels. */
  viewportHeight: number;
  /** The whole height of the page, in CSS pixels. */
  pageHeight: number;
  /** Device pixels per CSS pixel in the captured screens. */
  scale: number;
}

export interface FullPagePlan {
  /** Where to scroll for each screen, in CSS pixels, top first. */
  stops: number[];
  /** The height of the picture in CSS pixels (the page, or less when it's too tall). */
  height: number;
  /** True when the page is taller than a picture can be and the picture ends early. */
  cut: boolean;
}

export function planFullPage({ viewportHeight, pageHeight, scale }: PageSize): FullPagePlan {
  const viewport = Math.max(1, Math.floor(viewportHeight));
  const page = Math.max(viewport, Math.ceil(pageHeight));
  const limit = Math.floor(MAX_PICTURE_HEIGHT / Math.max(scale, 0.01));
  const height = Math.min(page, limit);
  const stops: number[] = [];
  for (let y = 0; y < height; y += viewport) stops.push(Math.min(y, Math.max(0, height - viewport)));
  return { stops: [...new Set(stops)], height, cut: height < page };
}

/**
 * Where one captured screen goes in the picture, in device pixels. `scrolledTo`
 * is where the page really scrolled (the last screen usually stops short of
 * its stop), `screenHeight` the captured screen's height in device pixels.
 * Returns null when nothing of it falls inside the picture.
 */
export function placeScreen(scrolledTo: number, screenHeight: number, scale: number, pictureHeight: number): { y: number; height: number } | null {
  const y = Math.round(scrolledTo * scale);
  const height = Math.min(screenHeight, pictureHeight - y);
  return height > 0 ? { y, height } : null;
}
