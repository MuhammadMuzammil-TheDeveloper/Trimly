import { describe, it, expect } from "@jest/globals";
import {
  reviewScheduleSchema,
  listScheduleRequestsQuerySchema,
} from "../../validation/schedule/scheduleRequestValidation.js";

const branchId = "a".repeat(24);

describe("owner schedule request validation", () => {
  it("needs the salon and at least one list of real weekdays", () => {
    expect(reviewScheduleSchema.validate({ branchId, approvedDays: ["MONDAY"] }).error).toBeUndefined();
    expect(reviewScheduleSchema.validate({ branchId, rejectedDays: ["FRIDAY"] }).error).toBeUndefined();
    expect(reviewScheduleSchema.validate({ approvedDays: ["MONDAY"] }).error).toBeDefined();
    expect(reviewScheduleSchema.validate({ branchId }).error).toBeDefined();
    expect(reviewScheduleSchema.validate({ branchId, approvedDays: ["FUNDAY"] }).error).toBeDefined();
    expect(reviewScheduleSchema.validate({ branchId, approvedDays: ["MONDAY", "MONDAY"] }).error).toBeDefined();
  });

  it("the list needs a salon id", () => {
    expect(listScheduleRequestsQuerySchema.validate({ branchId }).error).toBeUndefined();
    expect(listScheduleRequestsQuerySchema.validate({}).error).toBeDefined();
    expect(listScheduleRequestsQuerySchema.validate({ branchId: "x" }).error).toBeDefined();
  });
});
