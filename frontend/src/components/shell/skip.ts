/** The id of the app's main region, which the skip link moves focus to. */
export const MAIN_ID = 'main-content';
/** The Models page's table, a better landing spot than the page top when it is there. */
const MODELS_TABLE_ID = 'models-table';

/** Where "Skip to content" lands: the models table if this page has one, else the main region. */
export function skipTarget(root: Document = document): HTMLElement | null {
  return root.getElementById(MODELS_TABLE_ID) ?? root.getElementById(MAIN_ID);
}
