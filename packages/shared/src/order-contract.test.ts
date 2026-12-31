import { describe, expect, it } from "vitest";
import { createOrderSchema, updateCustomerEmailSchema } from "./schemas.js";
import {
  calculateBudgetTotalCop,
  canonicalBudgetPayload,
  formatValidationErrors,
  normalizeMobilePhone,
} from "./utils.js";

describe("createOrderSchema", () => {
  it("accepts the synthetic README example and normalizes fields", () => {
    const input = {
      customerName: "Camila Ejemplo",
      customerPhone: "300 000 0000",
      equipmentLabel: "Bicicleta de ruta",
      plateOrSerial: "SER-0001",
      problemDescription: "Ajuste de cambios y revisión de frenos.",
      budgetItems: [{ description: "Ajuste general", quantity: 1, unitPriceCop: 45000 }],
    };

    const parsed = createOrderSchema.safeParse(input);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(normalizeMobilePhone(parsed.data.customerPhone)).toBe("+573000000000");
    expect(calculateBudgetTotalCop(parsed.data.budgetItems)).toBe(45000);
    expect(parsed.data.plateOrSerial).toBe("SER-0001");
  });

  it("rejects invalid phone, short description, and empty budgetItems with fieldErrors", () => {
    const result = createOrderSchema.safeParse({
      customerName: "Camila Ejemplo",
      customerPhone: "12345",
      equipmentLabel: "Bicicleta de ruta",
      problemDescription: "Ok",
      budgetItems: [],
    });

    expect(result.success).toBe(false);
    if (result.success) return;

    const formatted = formatValidationErrors(result.error);
    expect(formatted.message.length).toBeGreaterThan(0);
    expect(formatted.fieldErrors.customerPhone).toBeDefined();
    expect(formatted.fieldErrors.problemDescription).toBeDefined();
    expect(formatted.fieldErrors.budgetItems).toBeDefined();
  });

  it("allows free budget items (unitPriceCop: 0) and normalizes optional empty plateOrSerial", () => {
    const parsed = createOrderSchema.safeParse({
      customerName: "  Camila Ejemplo  ",
      customerPhone: "+57 300 000 0000",
      equipmentLabel: "Bicicleta de ruta",
      plateOrSerial: "   ",
      problemDescription: "Revisión inicial por garantía.",
      budgetItems: [{ description: "  Revisión inicial  ", quantity: 1, unitPriceCop: 0 }],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(parsed.data.customerName).toBe("Camila Ejemplo");
    expect(parsed.data.plateOrSerial).toBeUndefined();
    expect(parsed.data.customerEmail).toBeUndefined();
    expect(calculateBudgetTotalCop(parsed.data.budgetItems)).toBe(0);
    expect(canonicalBudgetPayload(parsed.data.budgetItems)).toBe(
      JSON.stringify({
        items: [{ d: "Revisión inicial", q: 1, p: 0 }],
        total: 0,
      }),
    );
  });

  it("rejects landline numbers in normalizeMobilePhone", () => {
    expect(normalizeMobilePhone("6012345678")).toBeNull();
    expect(normalizeMobilePhone("300 000 0000")).toBe("+573000000000");
    expect(normalizeMobilePhone("+57 300 000 0000")).toBe("+573000000000");
  });
});

describe("updateCustomerEmailSchema", () => {
  it("trims a valid address and accepts an explicit removal", () => {
    const expectedVersion = 2;
    expect(
      updateCustomerEmailSchema.parse({
        expectedVersion,
        customerEmail: " customer@example.test ",
      }),
    ).toEqual({ expectedVersion, customerEmail: "customer@example.test" });
    expect(
      updateCustomerEmailSchema.safeParse({ expectedVersion, customerEmail: null }).success,
    ).toBe(true);
  });

  it("requires a positive version and a valid address or null", () => {
    expect(
      updateCustomerEmailSchema.safeParse({ expectedVersion: 1, customerEmail: "invalid" }).success,
    ).toBe(false);
    expect(
      updateCustomerEmailSchema.safeParse({ expectedVersion: 0, customerEmail: null }).success,
    ).toBe(false);
    expect(updateCustomerEmailSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
  });
});
