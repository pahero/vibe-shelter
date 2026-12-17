"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPaperPlane } from "@fortawesome/free-solid-svg-icons";
import { ContextMenu } from "@/components/context-menu";
import { notificationsApi, UserNotification } from "@/lib/api";
import { ApiErrorHandler, formatDate } from "@/lib/utils";
import {
  ensurePushSubscription,
  removePushSubscription,
} from "@/lib/push-subscription";

export function NotificationCenter({
  iconOnly = false,
}: {
  iconOnly?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);

  const refreshPushStatus = useCallback(async () => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      setPushEnabled(false);
      return false;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        setPushEnabled(false);
        return false;
      }
      await ensurePushSubscription();
      setPushEnabled(true);
      setPushMessage(null);
      return true;
    } catch (reason) {
      setPushEnabled(false);
      setPushMessage(
        reason instanceof Error
          ? reason.message
          : "Unable to register this device for notifications.",
      );
      return false;
    }
  }, []);

  useEffect(() => {
    void refreshPushStatus();
  }, [refreshPushStatus]);

  const enablePush = async () => {
    setPushMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted")
        throw new Error("Notification permission was not granted.");
      await ensurePushSubscription();
      if (await refreshPushStatus())
        setPushMessage("Push notifications enabled on this device.");
    } catch (reason) {
      setPushMessage(
        reason instanceof Error
          ? reason.message
          : "Unable to enable push notifications.",
      );
    }
  };

  const disablePush = async () => {
    setPushMessage(null);
    try {
      await removePushSubscription();
      await refreshPushStatus();
      setPushMessage("Phone notifications disabled on this device.");
    } catch (reason) {
      setPushMessage(
        reason instanceof Error
          ? reason.message
          : "Unable to disable phone notifications.",
      );
    }
  };

  const refresh = useCallback(async (showLoading: boolean) => {
    if (showLoading) setIsLoading(true);
    try {
      const response = await notificationsApi.list();
      setNotifications(response.data);
      setTotal(response.total);
    } catch (reason) {
      if (showLoading) setError(ApiErrorHandler.handle(reason));
    } finally {
      if (showLoading) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const openFromNotificationLink = () => {
      if (window.location.hash !== "#notifications") return;
      setIsOpen(true);
      void refresh(true);
    };

    openFromNotificationLink();
    window.addEventListener("hashchange", openFromNotificationLink);
    return () =>
      window.removeEventListener("hashchange", openFromNotificationLink);
  }, [refresh]);

  useEffect(() => {
    void refresh(false);
    const interval = window.setInterval(() => void refresh(false), 60_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const toggle = async () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    setError(null);
    setIsOpen(true);
    await refresh(true);
  };

  const dismiss = async (notificationId: string) => {
    setDismissingId(notificationId);
    setError(null);
    try {
      await notificationsApi.dismiss(notificationId);
      setNotifications((current) =>
        current.filter((notification) => notification.id !== notificationId),
      );
      setTotal((current) => Math.max(0, current - 1));
    } catch (reason) {
      setError(ApiErrorHandler.handle(reason));
    } finally {
      setDismissingId(null);
    }
  };

  return (
    <ContextMenu
      open={isOpen}
      onOpenChange={setIsOpen}
      menuLabel="Notifications"
      role="dialog"
      containerClassName="relative"
      className="fixed left-4 right-4 top-16 z-50 w-auto rounded-2xl border border-[#d4c7b4] bg-[#fff8ee] p-4 shadow-xl md:absolute md:left-auto md:right-0 md:top-full md:mt-2 md:w-96"
      trigger={
        <button
          type="button"
          onClick={toggle}
          aria-label="Notifications"
          title="Notifications"
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-[#4d514b] transition hover:bg-[#efe7da] hover:text-[#b24a20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d05a2c]"
        >
          {iconOnly ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4"
              />
            </svg>
          ) : (
            "Notifications"
          )}
          {total > 0 && (
            <span className="absolute right-1 top-1 rounded-full bg-[#d05a2c] px-1.5 py-0.5 text-[10px] leading-none text-white">
              {total > 99 ? "99+" : total}
            </span>
          )}
        </button>
      }
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-900">Notifications</h2>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={pushEnabled ? "Unsubscribe" : "Subscribe"}
            title={pushEnabled ? "Unsubscribe" : "Subscribe"}
            aria-pressed={pushEnabled}
            onClick={() => void (pushEnabled ? disablePush() : enablePush())}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition ${pushEnabled ? "text-[#b24a20] hover:bg-[#efe7da]" : "border border-[#b24a20] bg-[#d05a2c] text-white hover:bg-[#b24a20]"}`}
          >
            <FontAwesomeIcon icon={faPaperPlane} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="text-sm font-semibold text-[#b24a20]"
          >
            Close
          </button>
        </div>
      </div>
      {pushMessage && (
        <p className="mt-2 text-sm text-[#6d6a66]">{pushMessage}</p>
      )}
      {isLoading && (
        <p className="mt-4 text-sm text-[#6d6a66]">Loading notifications...</p>
      )}
      {error && (
        <p className="mt-4 text-sm font-medium text-red-700">{error}</p>
      )}
      {!isLoading && !error && notifications.length === 0 && (
        <p className="mt-4 text-sm text-[#6d6a66]">No notifications.</p>
      )}
      {!isLoading && notifications.length > 0 && (
        <ol className="mt-3 max-h-96 divide-y divide-[#d4c7b4] overflow-auto">
          {notifications.map((notification) => (
            <li key={notification.id} className="py-3">
              <p className="text-sm font-semibold text-gray-900">
                {notification.type === "treatment"
                  ? `New treatment ${notification.comment} starts for cat ${notification.catName} #${notification.catNameNumber}`
                  : notification.comment}
              </p>
              <p className="mt-1 text-xs text-[#6d6a66]">
                {notification.type === "treatment" ? "Starts" : "Due"}{" "}
                {formatDate(notification.dueDate)}
              </p>
              <div className="mt-2 flex items-center justify-between gap-3">
                <Link
                  href={`/cats/${notification.catId}`}
                  onClick={() => setIsOpen(false)}
                  className="inline-flex text-sm font-semibold text-[#b24a20] hover:text-[#8f3718]"
                >
                  Open cat →
                </Link>
                {notification.type === "treatment" && (
                  <button
                    type="button"
                    disabled={dismissingId === notification.id}
                    onClick={() => void dismiss(notification.id)}
                    className="rounded-lg border border-[#d4c7b4] px-3 py-1 text-sm font-semibold text-gray-800 hover:bg-white disabled:opacity-50"
                  >
                    {dismissingId === notification.id ? "Saving..." : "Done"}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </ContextMenu>
  );
}
