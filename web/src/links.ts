// Links for a fully static site: no server routes. Every app page lives behind the "#" of app.html, which a static host
// (including DeWEB) never has to understand. The terms of a pass ride in the same fragment, after "?t=".
/** The address of app.html itself, with no fragment and no query. Works under any host or folder. */
export const appBase = (): string => location.href.split('#')[0]!.split('?')[0]!;
export const appUrl = (to: string): string => `${appBase()}#${to}`;
