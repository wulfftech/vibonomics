/**
 * Where a page that moved is now, so an old link or bookmark still lands somewhere. Keyed by `section` or
 * `section/sub`; a value ending in `/` takes the old sub-page along (an old preset address keeps its preset).
 */
const MOVED: Record<string, string> = {
  subscription: '/settings/providers/claude',
  presets: '/presets/',
  'providers/openrouter': '/presets',
};

/** The new address for an old one, or null when it has not moved. */
export function movedTo(section: string | undefined, sub: string | undefined, search = ''): string | null {
  if (section === undefined) {
    return null;
  }
  const exact = sub === undefined ? undefined : MOVED[`${section}/${sub}`];
  if (exact !== undefined) {
    return exact + search;
  }
  const target = MOVED[section];
  if (target === undefined) {
    return null;
  }
  if (target.endsWith('/')) {
    return (sub === undefined ? target.slice(0, -1) : target + encodeURIComponent(sub)) + search;
  }
  return target + search;
}
