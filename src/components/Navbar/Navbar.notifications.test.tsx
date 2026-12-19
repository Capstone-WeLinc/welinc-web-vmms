// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Navbar from "./Navbar";
import { fetchJSON } from "../../lib/api/httpClient";

const { navigateMock, authState } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  authState: { userId: "notification-user" as string | null },
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...await importOriginal<typeof import("react-router-dom")>(),
  useLocation: () => ({ pathname: "/dashboard" }),
  useNavigate: () => navigateMock,
}));

vi.mock("../../lib/api/httpClient", () => ({
  fetchJSON: vi.fn(),
}));

vi.mock("../../store/authStore", () => ({
  useAuthStore: (selector: (state: { currentUser: { id: string } | null }) => unknown) =>
    selector(authState.userId ? { currentUser: { id: authState.userId } } : { currentUser: null }),
}));

const inbox = {
  items: [
    {
      id: "notification-1",
      source: "general" as const,
      category: "FUEL" as const,
      title: "Fuel efficiency anomaly",
      message: "TGD 908 is below its rolling average.",
      severity: "warning",
      isRead: false,
      createdAt: "2026-11-28T01:00:00.000Z",
      actionTarget: { type: "FUEL_MANAGEMENT", id: "anomaly-1" },
    },
  ],
  nextCursor: "older-page",
  counts: { total: 34, unread: 2 },
};


function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("Navbar notifications inbox", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    authState.userId = "notification-user";
    vi.mocked(fetchJSON).mockResolvedValue(inbox);
  });

  it("uses server unread counts and supports mark-all-read and pagination", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await waitFor(() => {
      expect(fetchJSON).toHaveBeenCalledWith(
        expect.stringContaining("/notifications/inbox?"),
      );
    });
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Notifications, 2 unread" }));
    expect(await screen.findByRole("group", { name: "Show" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unread" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Mark all read" }));
    expect(fetchJSON).toHaveBeenCalledWith("/notifications/inbox/read-all", {
      method: "PATCH",
    });

    await user.click(screen.getByRole("button", { name: "Load older notifications" }));
    await waitFor(() => {
      expect(fetchJSON).toHaveBeenCalledWith(
        expect.stringContaining("cursor=older-page"),
      );
    });
  });

  it("does not append repeated page rows more than once", async () => {
    const user = userEvent.setup();
    const repeatedPage = {
      ...inbox,
      items: [
        inbox.items[0],
        { ...inbox.items[0], id: "notification-older", title: "Older notice", createdAt: "2026-11-27T01:00:00.000Z" },
      ],
      nextCursor: "same-older-page",
    };
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce(inbox)
      .mockResolvedValue(repeatedPage);
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(screen.getByRole("button", { name: "Load older notifications" }));
    await user.click(await screen.findByRole("button", { name: "Show 2 notification updates" }));
    await screen.findByText("Older notice");
    await user.click(screen.getByRole("button", { name: "Load older notifications" }));

    await waitFor(() => expect(screen.getAllByText("Older notice")).toHaveLength(1));
    expect(screen.getAllByText("Fuel efficiency anomaly")).toHaveLength(1);
  });

  it("merges real-time refreshes into loaded pages without stacking duplicate rows", async () => {
    const intervalCallbacks: (() => void)[] = [];
    vi.spyOn(window, "setInterval").mockImplementation((handler) => {
      if (typeof handler === "function") intervalCallbacks.push(handler as () => void);
      return 1;
    });
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce({ ...inbox, nextCursor: "older-page" })
      .mockResolvedValueOnce({
        ...inbox,
        items: [{ ...inbox.items[0], title: "Older retained alert", id: "notification-retained", createdAt: "2026-11-27T01:00:00.000Z" }],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        ...inbox,
        items: [
          { ...inbox.items[0], title: "New urgent alert", id: "notification-new", createdAt: "2026-11-29T01:00:00.000Z" },
          inbox.items[0],
        ],
        nextCursor: "newer-older-page",
        counts: { total: 35, unread: 3 },
      })
      .mockResolvedValueOnce({
        ...inbox,
        items: [{ ...inbox.items[0], title: "Older retained alert", id: "notification-retained", createdAt: "2026-11-27T01:00:00.000Z" }],
        nextCursor: null,
      });
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    const user = userEvent.setup();
    await waitFor(() => expect(fetchJSON).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(screen.getByRole("button", { name: "Load older notifications" }));
    await user.click(await screen.findByRole("button", { name: "Show 2 notification updates" }));
    expect(await screen.findByText("Older retained alert")).toBeTruthy();
    const pollNotifications = intervalCallbacks.find((callback) => callback.toString().includes("loadNotifications"));
    expect(pollNotifications).toBeTypeOf("function");
    await act(async () => {
      pollNotifications?.();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    await waitFor(() => expect(fetchJSON).toHaveBeenCalledTimes(3));
    expect(await screen.findByRole("button", { name: "Notifications, 3 unread" })).toBeTruthy();
    expect(await screen.findByText("New urgent alert")).toBeTruthy();
    expect(screen.getByText("Older retained alert")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load older notifications" }));
    await waitFor(() => expect(fetchJSON).toHaveBeenCalledTimes(4));
    expect(screen.getAllByText("Fuel efficiency anomaly")).toHaveLength(1);
  });

  it("switches between unread and all notifications without carrying forward a page cursor", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(screen.getByRole("button", { name: "All" }));
    await user.click(screen.getByRole("button", { name: "Unread" }));

    await waitFor(() => {
      const requestUrls = vi.mocked(fetchJSON).mock.calls
        .map(([url]) => url)
        .filter((url): url is string => typeof url === "string");
      const filteredRequest = requestUrls.find((url) => {
        const params = new URLSearchParams(url.split("?")[1]);
        return params.get("readState") === "UNREAD";
      });

      expect(filteredRequest).toBeTruthy();
      expect(new URLSearchParams(filteredRequest?.split("?")[1]).has("cursor")).toBe(false);
    });
  });

  it("ignores an older response after switching notification views", async () => {
    const user = userEvent.setup();
    const previousFilter = deferred<typeof inbox>();
    vi.mocked(fetchJSON)
      .mockReturnValueOnce(previousFilter.promise)
      .mockResolvedValue({
        ...inbox,
        items: [{ ...inbox.items[0], title: "Filtered notice", id: "filtered-notice" }],
      });
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(screen.getByRole("button", { name: "Notifications" }));
    await user.click(screen.getByRole("button", { name: "All" }));
    await user.click(screen.getByRole("button", { name: "Unread" }));
    expect(await screen.findByText("Filtered notice")).toBeTruthy();

    await act(async () => previousFilter.resolve({
      ...inbox,
      items: [{ ...inbox.items[0], title: "Stale unfiltered notice", id: "stale-notice" }],
    }));
    expect(screen.queryByText("Stale unfiltered notice")).toBeNull();
    expect(screen.getByText("Filtered notice")).toBeTruthy();
  });

  it("reconciles an already-read response with the server's unread count", async () => {
    const user = userEvent.setup();
    const unread = { ...inbox, items: [{ ...inbox.items[0], actionTarget: null }] };
    const read = { ...unread, items: [{ ...unread.items[0], isRead: true }], counts: { total: 34, unread: 1 } };
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce(unread)
      .mockResolvedValueOnce({ updated: 0 })
      .mockResolvedValueOnce(read);
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(await screen.findByRole("button", { name: /Fuel efficiency anomaly.*Mark as read/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Notifications, 1 unread" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "All" })).toBeTruthy();
  });

  it("removes a notification immediately when it is read inside the unread filter", async () => {
    const user = userEvent.setup();
    const unread = { ...inbox, items: [{ ...inbox.items[0], actionTarget: null }] };
    const afterRead = { ...unread, items: [], counts: { total: 34, unread: 1 } };
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce(unread)
      .mockResolvedValueOnce(unread)
      .mockResolvedValueOnce({ updated: 1 })
      .mockResolvedValueOnce(afterRead);
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    expect(screen.getByRole("button", { name: "Unread" }).getAttribute("aria-pressed")).toBe("true");
    const notification = await screen.findByRole("button", { name: /Fuel efficiency anomaly.*Mark as read/ });
    await user.click(notification);

    await waitFor(() => expect(screen.queryByText("Fuel efficiency anomaly")).toBeNull());
    expect(screen.getByRole("button", { name: "All" })).toBeTruthy();
  });

  it("hides the previous account inbox while the new account is loading", async () => {
    const user = userEvent.setup();
    let resolveSecondPage!: (response: typeof inbox) => void;
    const secondPage = new Promise<typeof inbox>((resolve) => {
      resolveSecondPage = resolve;
    });
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce(inbox)
      .mockReturnValueOnce(secondPage);
    const view = render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    expect(await screen.findByText("Fuel efficiency anomaly")).toBeTruthy();

    authState.userId = "another-user";
    view.rerender(<MemoryRouter><Navbar /></MemoryRouter>);
    expect(screen.queryByText("Fuel efficiency anomaly")).toBeNull();
    await waitFor(() => expect(fetchJSON).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveSecondPage({
        ...inbox,
        items: [{ ...inbox.items[0], title: "Another account notice" }],
      });
    });
    expect(await screen.findByText("Another account notice")).toBeTruthy();
    authState.userId = null;
    view.rerender(<MemoryRouter><Navbar /></MemoryRouter>);
    expect(screen.queryByText("Another account notice")).toBeNull();
    expect(screen.getByRole("button", { name: "Notifications" })).toBeTruthy();
  });

  it("ignores a pending response from the previous account", async () => {
    const user = userEvent.setup();
    const firstPage = deferred<typeof inbox>();
    const secondPage = deferred<typeof inbox>();
    vi.mocked(fetchJSON)
      .mockReturnValueOnce(firstPage.promise)
      .mockReturnValueOnce(secondPage.promise);
    const view = render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications" }));
    authState.userId = "another-user";
    view.rerender(<MemoryRouter><Navbar /></MemoryRouter>);
    await waitFor(() => expect(fetchJSON).toHaveBeenCalledTimes(2));

    await act(async () => firstPage.resolve(inbox));
    expect(screen.queryByText("Fuel efficiency anomaly")).toBeNull();

    await act(async () => {
      secondPage.resolve({
        ...inbox,
        items: [{ ...inbox.items[0], title: "Another account notice" }],
      });
    });
    expect(await screen.findByText("Another account notice")).toBeTruthy();
  });

  it("shows a retryable error and follows only known action targets", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchJSON)
      .mockRejectedValueOnce(new Error("Inbox unavailable"))
      .mockResolvedValueOnce(inbox)
      .mockResolvedValueOnce({ updated: 1 })
      .mockResolvedValue(inbox);
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(screen.getByRole("button", { name: "Notifications" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load your notifications.");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await user.click(await screen.findByRole("button", { name: /Fuel efficiency anomaly/ }));

    expect(navigateMock).toHaveBeenCalledWith("/fuel-management?period=all&record=anomaly-1");
    expect(fetchJSON).toHaveBeenCalledWith(
      "/notifications/inbox/general/notification-1/read",
      { method: "PATCH" },
    );
  });

  it("opens pending extension requests in the unified review queue", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchJSON).mockResolvedValueOnce({
      ...inbox,
      items: [{
        ...inbox.items[0],
        category: "MAINTENANCE",
        title: "Schedule extension requested",
        message: "WO-123456 (ABC 1234): Mechanic One requested a new due date.",
        actionTarget: { type: "MAINTENANCE_SCHEDULE", id: "schedule-1" },
      }],
    });
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(await screen.findByRole("button", { name: /Schedule extension requested/ }));

    expect(navigateMock).toHaveBeenCalledWith(
      "/requests-reviews?search=WO-123456&queue=schedule-extensions",
    );
  });

  it("opens the work order and its extension history for an extension decision", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchJSON).mockResolvedValueOnce({
      ...inbox,
      items: [{
        ...inbox.items[0],
        category: "MAINTENANCE",
        title: "Schedule extension approved",
        message: "WO-123456 (ABC 1234): your requested due date was approved.",
        actionTarget: { type: "MAINTENANCE_SCHEDULE", id: "schedule-1" },
      }],
    });
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(await screen.findByRole("button", { name: /Schedule extension approved/ }));

    expect(navigateMock).toHaveBeenCalledWith(
      "/work-orders?search=WO-123456&schedule=schedule-1",
    );
  });

  it("clears a mark-read error after the user retries successfully", async () => {
    const user = userEvent.setup();
    const noActionInbox = {
      ...inbox,
      items: [{ ...inbox.items[0], actionTarget: null }],
    };
    vi.mocked(fetchJSON)
      .mockResolvedValueOnce(noActionInbox)
      .mockRejectedValueOnce(new Error("Read update failed"))
      .mockResolvedValueOnce({ updated: 1 })
      .mockResolvedValueOnce(noActionInbox);
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    const item = await screen.findByRole("button", {
      name: /Fuel efficiency anomaly.*Mark as read/,
    });
    await user.click(item);
    expect(await screen.findByRole("alert")).toBeTruthy();

    await user.click(item);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("routes report actions without a record ID and ignores unknown action types", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchJSON).mockResolvedValueOnce({
      ...inbox,
      items: [
        { ...inbox.items[0], title: "Daily fleet report", actionTarget: { type: "REPORTS", id: null } },
        { ...inbox.items[0], id: "unknown-action", title: "Unknown action", actionTarget: { type: "UNSUPPORTED", id: "target-1" } },
      ],
    });
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(await screen.findByRole("button", { name: /Daily fleet report/ }));
    expect(navigateMock).toHaveBeenCalledWith("/reports");
    navigateMock.mockClear();

    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    await user.click(await screen.findByRole("button", { name: /Unknown action/ }));
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("announces and emphasizes critical notifications", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchJSON).mockResolvedValueOnce({
      ...inbox,
      items: [{
        ...inbox.items[0],
        title: "Critical fuel anomaly",
        severity: "critical",
      }],
    });
    render(<MemoryRouter><Navbar /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    const alert = await screen.findByRole("button", { name: /Critical alert\. Critical fuel anomaly/ });
    expect(Array.from(alert.querySelectorAll("span")).some((span) => span.className.includes("text-[var(--color-brand-danger)]"))).toBe(true);
  });
});
