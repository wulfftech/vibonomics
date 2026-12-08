import { Tooltip } from '@mantine/core';
import { useContext, type CSSProperties, type ReactNode } from 'react';
import { TipTarget } from '../TipTarget';
import { ROW_ITEM, RowTipsContext } from './rowTips';

const ROW_TARGET: CSSProperties = { display: 'inline-flex', alignItems: 'center', borderRadius: 4, cursor: 'help' };

/**
 * A tooltip that carries information, on a target keyboard and touch users can reach. Outside the table the target
 * is a `TipTarget` (a tab stop); inside a table row it is reached with the arrow keys, see `RowTipsContext`.
 */
export function Tip({
  label,
  children,
  maw,
  style,
}: {
  label: ReactNode;
  children: ReactNode;
  /** Wraps the tooltip text at this width. */
  maw?: number;
  style?: CSSProperties;
}) {
  const inRow = useContext(RowTipsContext);
  return (
    <Tooltip label={label} multiline={maw !== undefined} maw={maw} withArrow>
      {inRow ? (
        <span tabIndex={-1} {...{ [ROW_ITEM]: '' }} className="mantine-focus-auto" style={{ ...ROW_TARGET, ...style }}>
          {children}
        </span>
      ) : (
        <TipTarget style={style}>{children}</TipTarget>
      )}
    </Tooltip>
  );
}
