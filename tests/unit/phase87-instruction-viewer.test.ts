// V165 PR 3 E2: the pure-function case from
// tests/e2e/regression/phase87-instruction-viewer.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import {
  fitInstructionWindowBounds,
  INSTRUCTION_WINDOW_SIZE_PRESETS,
  nextInstructionWindowSizePreset,
} from "../../src/instructionWindow";

test("viewer size cycle includes a 1920 x 1080 extra-large preset", () => {
  expect(INSTRUCTION_WINDOW_SIZE_PRESETS.extraLarge).toEqual({ width: 1920, height: 1080 });
  expect(nextInstructionWindowSizePreset(760, 540)).toBe("standard");
  expect(nextInstructionWindowSizePreset(960, 680)).toBe("large");
  expect(nextInstructionWindowSizePreset(1280, 840)).toBe("extraLarge");
  expect(nextInstructionWindowSizePreset(1920, 1080)).toBe("compact");

  const fitted = fitInstructionWindowBounds(
    { x: 0, y: 0, width: 1280, height: 840 },
    { x: 0, y: 0, width: 1920, height: 1080 },
    INSTRUCTION_WINDOW_SIZE_PRESETS.extraLarge,
  );
  expect(fitted).toMatchObject({ width: 1888, height: 1048 });
  expect(nextInstructionWindowSizePreset(1888, 1048, 1888, 1048)).toBe("compact");
});
