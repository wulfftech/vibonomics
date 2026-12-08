import { Group, Text } from '@mantine/core';
import { scoreColor } from '../../lib/modelText';
import { blendedColor, PRICE_LEGEND } from '../../lib/pricing';
import { tone } from '../../lib/tone';

/** The score grades as `scoreColor` draws them, each with a score inside it. */
const SCORE_LEGEND: { label: string; sample: number }[] = [
  { label: '80+', sample: 90 },
  { label: '60–79', sample: 70 },
  { label: '40–59', sample: 50 },
  { label: 'under 40', sample: 20 },
];

/** What the colours in the table mean: score grades (scores and value) and blended price bands. */
export function TableLegend() {
  return (
    <Group gap="lg" wrap="wrap" component="p" m={0}>
      <Group gap={8} wrap="wrap" component="span">
        <Text span size="xs" c="dimmed">
          Scores and value bars:
        </Text>
        {SCORE_LEGEND.map((band) => (
          <Text key={band.label} span size="xs" fw={600} style={{ color: tone(scoreColor(band.sample)) }}>
            {band.label}
          </Text>
        ))}
      </Group>
      <Group gap={8} wrap="wrap" component="span">
        <Text span size="xs" c="dimmed">
          Blended $/1M:
        </Text>
        <Text span size="xs" fw={600} style={{ color: blendedColor(0, true) }}>
          Free
        </Text>
        {PRICE_LEGEND.map((band) => (
          <Text key={band.label} span size="xs" fw={600} style={{ color: blendedColor(band.sample) }}>
            {band.label}
          </Text>
        ))}
      </Group>
    </Group>
  );
}
