import { Owner } from "@/auth/decorators/minimum-role.decorator";
import { Controller, Get, UseGuards } from "@nestjs/common";
import { JwtAuthGuard, Public } from "./auth";

@Controller()
export class AppController {
  @Get("health")
  @Public()
  healthCheck() {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
    };
  }

  @Get("api/sentry-test-error")
  @Owner()
  @UseGuards(JwtAuthGuard)
  sentryTestError(): never {
    throw new Error("Better Stack backend Sentry test error");
  }
}
