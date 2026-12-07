import { describe, it, expect } from "vitest";
import { sellerAccount, isSellerTransfer } from "../src/services/sellerPayment.service";

describe("the shop's own payment accounts", () => {
  it("accepts and tidies real ones", () => {
    expect(sellerAccount("IBAN", "de89 3704 0044 0532 0130 00")).toEqual({ value: "DE89370400440532013000" });
    expect(sellerAccount("PAYPAL", "paypal.me/MyShop")).toEqual({ value: "https://paypal.me/MyShop" });
    expect(sellerAccount("PAYPAL", "shop@example.com")).toEqual({ value: "shop@example.com" });
    expect(sellerAccount("CARD_LINK", "https://buy.stripe.com/test_abc123")).toEqual({ value: "https://buy.stripe.com/test_abc123" });
  });
  it("refuses links that lead anywhere else", () => {
    for (const bad of ["https://evil.example/pay", "https://buy.stripe.com.evil.example/x12345", "javascript:alert(1)"]) {
      expect(sellerAccount("CARD_LINK", bad)).toHaveProperty("error");
      expect(sellerAccount("PAYPAL", bad)).toHaveProperty("error");
    }
    expect(sellerAccount("IBAN", "12345")).toHaveProperty("error");
  });
  it("treats every shop account as a transfer the shop confirms, but not cash", () => {
    expect(isSellerTransfer("IBAN")).toBe(true);
    expect(isSellerTransfer("MTN")).toBe(true);
    expect(isSellerTransfer("COD")).toBe(false);
    expect(isSellerTransfer("ONLINE")).toBe(false);
  });
});
