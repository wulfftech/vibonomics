import { matchPath } from 'react-router';

/** Each route's page name, for the tab title. Anything else is the catch-all route's "Not found". */
const PAGES: { path: string; name: string }[] = [
  { path: '/', name: 'Models' },
  { path: '/usage', name: 'Usage' },
  { path: '/presets', name: 'Presets' },
  { path: '/presets/:slug', name: 'Presets' },
  { path: '/settings', name: 'Settings' },
  { path: '/settings/:section', name: 'Settings' },
  { path: '/settings/:section/:sub', name: 'Settings' },
];

export function pageName(pathname: string): string {
  return PAGES.find((page) => matchPath({ path: page.path, end: true }, pathname) !== null)?.name ?? 'Not found';
}

/** "Usage · Home lab": the page first, so a row of tabs tells them apart. */
export function documentTitle(pathname: string, instanceName: string): string {
  return `${pageName(pathname)} · ${instanceName}`;
}
