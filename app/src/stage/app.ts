// The Android app (folder android/) shows this same page and lends it a few things a browser
// tab doesn't have. In a browser this is undefined.
interface AndroidApp {
  get: (key: string) => string | null;
  set: (key: string, value: string) => void;
  /** the click was turned on or off: it has to go on with the screen off */
  ears: (on: boolean) => void;
  /** back to the list of laptops */
  home: () => void;
}

export const app = (window as unknown as { LittleSoundApp?: AndroidApp }).LittleSoundApp;

/** For Android browsers: opens the app at this stage, or gets it from the laptop first. */
export function appLink(code: string): string {
  const here = `h=${encodeURIComponent(location.host)}&k=${encodeURIComponent(code)}`;
  const get = encodeURIComponent(new URL("app.apk", location.href).href);
  return `intent://stage?${here}#Intent;scheme=littlesound;package=com.littlesound.stage;S.browser_fallback_url=${get};end`;
}
