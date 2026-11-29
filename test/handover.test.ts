import { describe, expect, it } from "vitest";
import {
  differenceCents,
  estimateCustody,
  nextStatus,
  termEndNotice,
  type Handover,
} from "../src/domain/handover";

const base: Handover = {
  status: "draft",
  fromUserEmail: "saliente@example.com",
  toUserEmail: "entrante@example.com",
  expectedFundsCents: 1_088_880,
  cashCents: 800_000,
  transferCents: 288_880,
  differenceNote: null,
};

describe("handover", () => {
  it("the outgoing admin sends it, the incoming admin confirms it", () => {
    const sent = nextStatus(base, { kind: "send", by: "saliente@example.com" }, "administracion");
    expect(sent).toBe("sent");
    expect(nextStatus({ ...base, status: sent }, { kind: "confirm", by: "Entrante@example.com" }, "vecino")).toBe("completed");
  });

  it("can't be sent with a difference unless it is explained", () => {
    const short = { ...base, cashCents: 790_000 };
    expect(differenceCents(short)).toBe(-10_000);
    expect(() => nextStatus(short, { kind: "send", by: "saliente@example.com" }, "administracion")).toThrow(/diferencia/);
    const explained = { ...short, differenceNote: "Faltan $100 del garrafón que pagué en efectivo sin recibo" };
    expect(nextStatus(explained, { kind: "send", by: "saliente@example.com" }, "administracion")).toBe("sent");
  });

  it("only the incoming admin can confirm, not even a Superadmin", () => {
    const sent = { ...base, status: "sent" as const };
    expect(() => nextStatus(sent, { kind: "confirm", by: "karlos@example.com" }, "superadmin")).toThrow();
    expect(() => nextStatus(sent, { kind: "confirm", by: "saliente@example.com" }, "administracion")).toThrow();
  });

  it("can't be confirmed before it is sent", () => {
    expect(() => nextStatus(base, { kind: "confirm", by: "entrante@example.com" }, "vecino")).toThrow();
  });

  it("the incoming admin can reject it with a reason, back to draft", () => {
    const sent = { ...base, status: "sent" as const };
    expect(nextStatus(sent, { kind: "reject", by: "entrante@example.com", reason: "Recibí $7,000 en efectivo, no $8,000" }, "vecino")).toBe("draft");
    expect(() => nextStatus(sent, { kind: "reject", by: "entrante@example.com", reason: "" }, "vecino")).toThrow();
  });

  it("a Superadmin can send or cancel for an outgoing admin who isn't available", () => {
    expect(nextStatus(base, { kind: "send", by: "karlos@example.com" }, "superadmin")).toBe("sent");
    expect(nextStatus(base, { kind: "cancel", by: "karlos@example.com", reason: "Se eligió a otra persona" }, "superadmin")).toBe("cancelled");
    expect(() => nextStatus(base, { kind: "cancel", by: "otro@example.com", reason: "Porque sí, ya no" }, "administracion")).toThrow();
  });

  it("finished handovers can't change", () => {
    const done = { ...base, status: "completed" as const };
    expect(() => nextStatus(done, { kind: "cancel", by: "saliente@example.com", reason: "Me equivoqué de persona" }, "administracion")).toThrow();
  });
});

describe("termEndNotice", () => {
  it("warns the admin within 30 days of the general end month", () => {
    expect(termEndNotice(11, "2025-11-01", "2026-10-30")).toBeNull();
    expect(termEndNotice(11, "2025-11-01", "2026-11-01")).toEqual({ endsOn: "2026-11-30", daysLeft: 29 });
  });

  it("keeps warning, with negative days, until the handover happens", () => {
    expect(termEndNotice(11, "2025-11-01", "2026-12-15")).toEqual({ endsOn: "2026-11-30", daysLeft: -15 });
  });

  it("a late handover points at next year's month, not the one just gone", () => {
    expect(termEndNotice(11, "2026-12-05", "2027-11-10")).toEqual({ endsOn: "2027-11-30", daysLeft: 20 });
    expect(termEndNotice(11, "2026-12-05", "2026-12-20")).toBeNull();
  });

  it("no month set, no notice", () => {
    expect(termEndNotice(null, "2025-11-01", "2026-11-28")).toBeNull();
  });
});

describe("estimateCustody", () => {
  it("starts from what was received and follows cash and transfers", () => {
    const term = { startedAt: "2026-12-01T18:00:00Z", receivedCashCents: 800_000, receivedTransferCents: 288_880 };
    const c = estimateCustody(
      term,
      [
        { createdAt: "2026-11-30T12:00:00Z", amountCents: 100_000, method: "cash" }, // previous term
        { createdAt: "2026-12-02T12:00:00Z", amountCents: 100_000, method: "cash" },
        { createdAt: "2026-12-03T12:00:00Z", amountCents: 79_000, method: "transfer" },
      ],
      [
        { createdAt: "2026-12-04T12:00:00Z", amountCents: 120_000, method: "cash" },
        { createdAt: "2026-12-10T12:00:00Z", amountCents: 242_300, method: "transfer" },
        { createdAt: "2026-12-11T12:00:00Z", amountCents: 11_000, method: null },
      ],
    );
    expect(c).toEqual({ cashCents: 780_000, transferCents: 125_580, unknownCents: -11_000 });
  });
});
