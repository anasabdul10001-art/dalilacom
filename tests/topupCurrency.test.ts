import { describe, expect, it } from "vitest";
import { creditsForAmount, usdRateFor } from "../src/services/wallet.service";

const settings = { creditsPerUsd: 100, payment: { sypPerUsd: 15000, usdRates: { TRY: 34, EUR: 0.92 } } };

describe("top-ups paid in another currency", () => {
  it("turns the amount into dollars at the admin's rate", () => {
    expect(creditsForAmount(340, "TRY", settings)).toBe(1000); // 340 lira = 10 dollars
    expect(creditsForAmount(9.2, "eur", settings)).toBe(1000);
    expect(creditsForAmount(10, "USD", settings)).toBe(1000);
    expect(creditsForAmount(150000, "SYP", settings)).toBe(1000); // Syrian pounds keep their own setting
  });

  it("leaves a currency with no rate to the team", () => {
    expect(usdRateFor("AED", settings.payment)).toBe(0);
    expect(creditsForAmount(100, "AED", settings)).toBeNull();
    expect(creditsForAmount(0, "TRY", settings)).toBeNull();
  });
});
