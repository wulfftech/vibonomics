import { Button } from '@mantine/core';
import { useState, type CSSProperties } from 'react';
import { MAIN_ID, skipTarget } from './skip';

const HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  border: 0,
};
const SHOWN: CSSProperties = { position: 'fixed', top: 8, left: 8, zIndex: 1000 };

/**
 * The first thing a keyboard reaches: a link past the header and the navbar. It stays out of sight until it has
 * focus. The focus is moved by hand, because a hash in the address would be read by the router as a navigation.
 */
export function SkipLink() {
  const [focused, setFocused] = useState(false);
  return (
    <Button
      component="a"
      href={`#${MAIN_ID}`}
      variant="default"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={(event) => {
        event.preventDefault();
        const target = skipTarget();
        if (target === null) {
          return;
        }
        if (!target.hasAttribute('tabindex')) {
          target.setAttribute('tabindex', '-1');
        }
        target.focus();
      }}
      style={focused ? SHOWN : HIDDEN}
    >
      Skip to content
    </Button>
  );
}
