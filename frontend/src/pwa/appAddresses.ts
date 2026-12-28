/**
 * The addresses the service worker answers with the stored app; matched against
 * path and query. Every other page has to reach the network: a sign-on in front
 * of the app renews itself at `/sign-on` and comes back through addresses of its
 * own on this host, such as `/oauth2/callback`. `appAddresses.test.ts` holds the
 * list against the routes.
 */
export const APP_ADDRESSES = [
  /^\/(\?|$)/,
  /^\/(documents|manage)(\/|\?|$)/,
  /^\/(settings|login)\/?(\?|$)/,
];
