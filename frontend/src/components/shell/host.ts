export const UNPROTECTED_MESSAGE =
  'No password is set: anyone who can reach this instance can change settings and use your keys.';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Whether the page was loaded from this machine, where no password is a reasonable choice. */
export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname.toLowerCase());
}
