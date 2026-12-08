import { Tooltip } from '@mantine/core';
import { TipTarget } from '../TipTarget';
import { CREDIT_ONLY } from './creditOnly';

/** The "Per 1M tokens" column header, with why it leaves out own-key traffic one hover or focus away. */
export function CreditOnlyHeader() {
  return (
    <Tooltip label={CREDIT_ONLY} multiline w={280}>
      <TipTarget style={{ textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>Per 1M tokens</TipTarget>
    </Tooltip>
  );
}
