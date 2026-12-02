import { expect, test } from 'bun:test';
import { noParams } from './about';

test('103 AC1: noParams accepts a missing param, null, and the empty object the Tiny bridge sends', () => {
  for (const params of [undefined, null, {}]) expect({ params, ok: noParams(params) }).toEqual({ params, ok: true });
});

test('103 AC1: noParams refuses an object with a key, an array, and any other value', () => {
  for (const params of [{ a: 1 }, { window: 'about' }, [], ['x'], 'x', 0, false, '', 1, true]) {
    expect({ params, ok: noParams(params) }).toEqual({ params, ok: false });
  }
});
