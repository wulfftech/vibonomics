/**
 * The providers filter stores the picked provider ids, with an empty list meaning all of them: a new provider then
 * shows up without anyone ticking it, and older saved filters keep working.
 */

/** The ids shown ticked: every one when the filter is empty. */
export function tickedProviders(picked: string[], all: string[]): string[] {
  const known = picked.filter((id) => all.includes(id));
  return known.length === 0 ? all : known;
}

/** What to store after the boxes change: every id ticked (or none left) is stored as all. */
export function storedProviders(ticked: string[], all: string[]): string[] {
  const known = all.filter((id) => ticked.includes(id));
  return known.length === 0 || known.length === all.length ? [] : known;
}

/** The text in the closed box. */
export function providersSummary(picked: string[], options: { value: string; label: string }[]): string {
  const ticked = tickedProviders(
    picked,
    options.map((o) => o.value),
  );
  if (ticked.length === options.length) return 'All';
  if (ticked.length === 1) return options.find((o) => o.value === ticked[0])?.label ?? '1 provider';
  return `${ticked.length} of ${options.length}`;
}
