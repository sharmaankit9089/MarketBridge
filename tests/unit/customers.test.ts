import { expect, it } from "vitest";
import { csvCell } from "../../apps/api/src/modules/customers/service.js";
it("quotes CSV fields and neutralizes spreadsheet formulas", () => {
  for (const input of [
    "=SUM(A1)",
    " +cmd",
    "-42",
    "\tformula",
    "\rvalue",
    "\nvalue",
    "@abc",
    "＝1",
  ])
    expect(csvCell(input).startsWith("\"'")).toBe(true);
  expect(csvCell('Anita, "A"')).toBe('"Anita, ""A"""');
});
