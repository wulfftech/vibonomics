import { TagsInput } from '@mantine/core';
import { cleanPatterns } from '../../lib/presets';

/**
 * A list of patterns, one tag each: Enter or a comma adds one, and Backspace in the empty field takes the last away,
 * which is how the keyboard removes a tag (the tag's own close button is not a tab stop).
 */
export function BlocklistField({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: string[];
  onChange: (patterns: string[]) => void;
}) {
  return (
    <TagsInput
      label={label}
      description={description}
      // A state, not an example: an example pattern here read as a saved one. The description carries the examples.
      placeholder={value.length === 0 ? 'None blocked' : undefined}
      value={value}
      onChange={(next) => onChange(cleanPatterns(next))}
      clearable
    />
  );
}
