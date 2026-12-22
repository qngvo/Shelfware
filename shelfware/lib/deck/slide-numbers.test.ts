import assert from "node:assert/strict";
import test from "node:test";
import { parseSlideNumbers } from "./slide-numbers.ts";

test("reads single slides and ranges, once each and in order", () => {
  assert.deepEqual(parseSlideNumbers("5, 1-3, 2", 6), { ok: true, indexes: [0, 1, 2, 4] });
});

test("explains numbers that cannot be used", () => {
  for (const input of ["", "0", "7", "3-1", "two", "1-"]) {
    assert.equal(parseSlideNumbers(input, 6).ok, false, input);
  }
});
