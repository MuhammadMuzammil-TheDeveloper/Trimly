import { describe, expect, it, jest } from "@jest/globals";
import {
  isDateTooFar,
  isSalonClosedOn,
  salonRefusal,
} from "../../services/booking/salonHoursService.js";
import { scheduleDaysRule } from "../../validation/schedule/scheduleDaysRule.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { errorHandler } from "../../middleware/errorHandler.js";
import { registerSchema } from "../../validation/auth/registerValidation.js";

// 2026-12-28 is a Monday, 2026-12-29 a Tuesday.
const salon = {
  isOpen: true,
  openingHours: [
    { dayOfWeek: "MONDAY", openTime: "14:00", closeTime: "22:00" },
    { dayOfWeek: "TUESDAY", isClosed: true },
  ],
};
const at = (h) => h * 60;

describe("salon opening hours", () => {
  it("refuses a closed weekday", () => {
    expect(salonRefusal(salon, "2026-12-29", at(15), at(16))).toBe("SALON_CLOSED");
  });

  it("refuses a salon that is switched off", () => {
    expect(isSalonClosedOn({ isOpen: false }, "2026-12-28")).toBe(true);
  });

  it("refuses a start before opening or at closing time", () => {
    expect(salonRefusal(salon, "2026-12-28", at(9), at(10))).toBe("OUTSIDE_SALON_HOURS");
    expect(salonRefusal(salon, "2026-12-28", at(22), at(23))).toBe("OUTSIDE_SALON_HOURS");
  });

  it("allows running past closing by one hour at most", () => {
    expect(salonRefusal(salon, "2026-12-28", at(21), at(23))).toBeNull();
    expect(salonRefusal(salon, "2026-12-28", at(21), at(23) + 1)).toBe("OUTSIDE_SALON_HOURS");
  });

  it("handles hours that run past midnight", () => {
    const late = { openingHours: [{ dayOfWeek: "MONDAY", openTime: "14:00", closeTime: "02:00" }] };
    expect(salonRefusal(late, "2026-12-28", at(1), at(2))).toBeNull();
    expect(salonRefusal(late, "2026-12-28", at(23), at(24))).toBeNull();
    expect(salonRefusal(late, "2026-12-28", at(9), at(10))).toBe("OUTSIDE_SALON_HOURS");
  });

  it("does not restrict a salon or day without saved hours", () => {
    expect(salonRefusal({}, "2026-12-28", at(3), at(4))).toBeNull();
    expect(salonRefusal(salon, "2026-12-30", at(3), at(4))).toBeNull();
  });
});

describe("advance booking window", () => {
  const now = new Date("2026-12-30T05:00:00Z");
  it("allows 30 days ahead and no more", () => {
    expect(isDateTooFar("2027-01-29", now)).toBe(false);
    expect(isDateTooFar("2027-01-30", now)).toBe(true);
    expect(isDateTooFar("2028-12-30", now)).toBe(true);
  });
});

describe("weekly schedule breaks", () => {
  const helpers = { message: (text) => text };
  const day = { dayOfWeek: "MONDAY", isWorkingDay: true, startTime: "10:00", endTime: "18:00" };
  const check = (extra) => scheduleDaysRule([{ ...day, ...extra }], helpers);

  it("accepts a break inside working hours or none at all", () => {
    expect(Array.isArray(check({}))).toBe(true);
    expect(Array.isArray(check({ breakStart: "13:00", breakEnd: "14:00" }))).toBe(true);
  });

  it("refuses a break outside working hours, reversed or half given", () => {
    expect(check({ breakStart: "20:00", breakEnd: "21:00" })).toMatch("inside working hours");
    expect(check({ breakStart: "14:00", breakEnd: "13:00" })).toMatch("inside working hours");
    expect(check({ breakStart: "13:00" })).toMatch("start and an end");
  });
});

describe("user input", () => {
  it("is matched literally in searches", () => {
    for (const text of ["(((", "a.b*", "[x", "c\\d"]) {
      expect(new RegExp(escapeRegex(text)).test(text)).toBe(true);
    }
  });

  it("does not ask a customer without roles for a CNIC", () => {
    const { error } = registerSchema.validate(
      { name: "Test User", email: "a@example.com", phone: "03001234567", password: "secret123" },
      { abortEarly: false },
    );
    expect(error?.details.some((d) => d.path[0] === "cnic")).toBeFalsy();
  });
});

describe("error handler", () => {
  const run = (error) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    errorHandler(error, {}, res, () => {});
    return [res.status.mock.calls[0][0], res.json.mock.calls[0][0]];
  };

  it("answers bad JSON with the JSON envelope", () => {
    const [status, body] = run({ type: "entity.parse.failed", status: 400 });
    expect(status).toBe(400);
    expect(body).toEqual({ success: false, error: { code: "INVALID_JSON", message: expect.any(String) } });
  });

  it("hides the details of an unexpected error", () => {
    const quiet = jest.spyOn(console, "error").mockImplementation(() => {});
    const [status, body] = run(new Error("secret path C:/x"));
    quiet.mockRestore();
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});
