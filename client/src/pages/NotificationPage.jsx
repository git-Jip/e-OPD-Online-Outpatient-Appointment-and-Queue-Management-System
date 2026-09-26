import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../services/api.js";
import { useRealtimeRefresh } from "../hooks/useRealtimeRefresh.js";
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/operationsService.js";

export function NotificationPage() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    try {
      const result = await getNotifications(unreadOnly);
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [unreadOnly]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);
  useRealtimeRefresh(loadNotifications);

  async function readOne(notificationId) {
    try {
      await markNotificationRead(notificationId);
      await loadNotifications();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function readAll() {
    try {
      await markAllNotificationsRead();
      await loadNotifications();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <div className="module-hero-card flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
            Updates
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">Notifications</h1>
          <p className="mt-2 text-slate-300">
            Appointment, queue, doctor cancellation, and payment updates.
          </p>
        </div>
        <button
          type="button"
          disabled={unreadCount === 0}
          onClick={readAll}
          className="rounded-xl border border-brand-300/25 bg-brand-400/10 px-4 py-2 font-semibold text-brand-100 transition hover:bg-brand-400/20 disabled:opacity-40"
        >
          Mark all read ({unreadCount})
        </button>
      </div>
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}
      <label className="mt-5 flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          type="checkbox"
          checked={unreadOnly}
          onChange={(event) => setUnreadOnly(event.target.checked)}
        />
        Show unread only
      </label>
      <div className="mt-5 grid gap-3">
        {notifications.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No notifications to show.
          </div>
        ) : (
          notifications.map((notification) => (
            <article
              key={notification.id}
              className={`rounded-2xl border p-5 shadow-sm ${
                notification.readAt
                  ? "border-slate-200 bg-white"
                  : "border-brand-300 bg-brand-50"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-ink-soft">
                    {notification.title}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {notification.message}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    {new Date(notification.createdAt).toLocaleString()}
                  </p>
                </div>
                {!notification.readAt ? (
                  <button
                    type="button"
                    onClick={() => readOne(notification.id)}
                    className="text-sm font-semibold text-brand-700"
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
