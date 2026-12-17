import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationCenter } from "./notification-center";
import { ensurePushSubscription } from "@/lib/push-subscription";
import { notificationsApi } from "@/lib/api";

vi.mock("@/lib/push-subscription", () => ({
  ensurePushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    notificationsApi: { ...actual.notificationsApi, list: vi.fn() },
  };
});

describe("notification subscription status", () => {
  beforeEach(() => {
    vi.mocked(ensurePushSubscription).mockReset().mockResolvedValue();
    vi.mocked(notificationsApi.list).mockReset().mockResolvedValue({
      data: [],
      total: 0,
      skip: 0,
      limit: 20,
    });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi
              .fn()
              .mockResolvedValue({ endpoint: "https://push.example/device" }),
          },
        }),
      },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("registers an existing browser subscription for the signed-in user", async () => {
    render(<NotificationCenter />);
    await waitFor(() => expect(ensurePushSubscription).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(
      await screen.findByRole("button", { name: "Unsubscribe" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("does not claim the device is enabled when server registration fails", async () => {
    vi.mocked(ensurePushSubscription).mockRejectedValue(
      new Error("Unable to save this device."),
    );
    render(<NotificationCenter />);
    await waitFor(() => expect(ensurePushSubscription).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(
      await screen.findByText("Unable to save this device."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Subscribe" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});
