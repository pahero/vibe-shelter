import { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { StaffRoleGuard } from "./staff-role.guard";

describe("StaffRoleGuard", () => {
  const guard = new StaffRoleGuard();
  function context(role?: Express.User["role"]): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { role } : undefined }),
      }),
    } as ExecutionContext;
  }

  it.each(["STAFF", "ADMIN", "OWNER"] as const)("allows %s", (role) =>
    expect(guard.canActivate(context(role))).toBe(true),
  );
  it("rejects viewers", () => {
    expect(() => guard.canActivate(context("VIEWER"))).toThrow(
      "Staff access required",
    );
  });
  it("rejects unauthenticated requests", () => {
    expect(() => guard.canActivate(context())).toThrow(
      "User not authenticated",
    );
  });
});
