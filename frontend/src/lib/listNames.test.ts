import { listNames } from "./listNames";

it("puts names into a sentence", () => {
  expect(listNames(["Bank"], "en")).toBe("Bank");
  expect(listNames(["Bank", "Taxes", "Home"], "en")).toBe("Bank, Taxes, Home");
});
