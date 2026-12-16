declare const __ASSETS__: string;
/** A picture or sound from /assets. The version changes with the files, so nobody keeps an old one in their browser. */
export const asset = (path: string) => `/assets/${path}?v=${__ASSETS__}`;
