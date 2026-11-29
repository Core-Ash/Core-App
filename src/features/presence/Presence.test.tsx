import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppDataContext } from "@/app/app-data-context";
import { AuthContext } from "@/features/auth/auth-context";
import { sessionFixture, signedOutState } from "@/test/auth-fixture";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { MemberDirectory } from "@/features/community/members/MemberDirectory";
import { FriendsPage } from "@/features/friends/FriendsPage";
import { StatusMenu } from "@/features/presence/StatusMenu";
import { notificationPresentation } from "@/features/presence/notifications";
import { createApiClient } from "@/lib/api/client";
import type { ServerMember } from "@/lib/api/types";
import { RealtimeContext } from "@/lib/realtime/context";
import { PresenceStore } from "@/lib/realtime/presence";
import type { RealtimeClient } from "@/lib/realtime/RealtimeClient";
import { communityFixture, memberPageFixture, profileFixture } from "@/test/api-fixtures";

vi.mock("@/lib/env", () => ({ apiConfiguration: { url: "https://core.test", configured: true, error: null } }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ids = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"] as const;
const base = memberPageFixture.items[0]!;
const member = (id: string, name: string, roles: ServerMember["roles"] = []): ServerMember =>
  ({ ...base, id, username: name.toLowerCase(), display_name: name, roles });
const members = [
  member(ids[0], "Admin", [{ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "Admins", color: null, position: 5, hoist: true }]),
  member(ids[1], "Idler"),
  member(ids[2], "Ghost"),
];

let seq = 100;
function harness(children: ReactNode, routes: (path: string, init?: RequestInit) => unknown) {
  const store = new PresenceStore();
  const sent: [string, unknown][] = [];
  store.connected((type, data) => { sent.push([type, data]); return true; });
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => Response.json(routes(new URL(url).pathname, init)));
  vi.stubGlobal("fetch", fetcher);
  const api = createApiClient({ baseUrl: "https://core.test", sessionSignal: () => new AbortController().signal, onUnauthorized: async () => "active" });
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const client = { sendData: vi.fn(() => true), send: vi.fn(), subscribe: vi.fn(() => () => undefined) } as unknown as RealtimeClient;
  render(<AuthContext.Provider value={{ ...signedOutState, session: sessionFixture }}><QueryClientProvider client={queries}>
    <AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: vi.fn() }}>
      <RealtimeContext.Provider value={{ client, state: "connected", subscribed: new Set(), typing: {}, presence: store }}>
        <MemoryRouter>{children}</MemoryRouter>
      </RealtimeContext.Provider>
    </AppDataContext.Provider>
  </QueryClientProvider></AuthContext.Provider>);
  const push = (type: string, data: unknown) => act(() => { store.handle(type, ++seq, data); });
  return { store, sent, fetcher, push };
}

describe("presence indicators", () => {
  it("uses a distinct shape and an accessible name for every status", () => {
    const { container } = render(<>{(["online", "away", "busy", "offline", "invisible"] as const).map((s) => <StatusIndicator key={s} status={s} />)}</>);
    expect(screen.getAllByRole("img").map((el) => el.getAttribute("aria-label"))).toEqual(["Online", "Idle", "Do Not Disturb", "Offline", "Invisible"]);
    const shape = (s: string) => container.querySelector(`[data-status="${s}"] mask`)?.innerHTML ?? "solid";
    expect(new Set(["online", "away", "busy", "offline"].map(shape)).size).toBe(4);
    expect(shape("invisible")).toBe(shape("offline"));
  });

  it("Do Not Disturb suppresses only popups and sounds", () => {
    expect(notificationPresentation("busy")).toEqual({ desktopPopups: false, sounds: false });
    for (const p of ["online", "away", "invisible", undefined] as const) expect(notificationPresentation(p)).toEqual({ desktopPopups: true, sounds: true });
  });
});

describe("member list presence", () => {
  it("groups online members by hoisted role, moves offline and invisible members to Offline, and updates live", async () => {
    const { push, sent } = harness(<MemberDirectory communityId={communityFixture.id} />,
      () => ({ ...memberPageFixture, channel_id: null, total: 3, items: members }));
    await screen.findByRole("button", { name: "View profile for Ghost" });
    await waitFor(() => expect(sent.some(([type]) => type === "presence.subscribe")).toBe(true));
    push("presence.snapshot", { statuses: { [ids[0]]: "busy", [ids[1]]: "away", [ids[2]]: "offline" } });
    expect(screen.getByRole("heading", { name: "Admins — 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Online — 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Offline — 1" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Offline" })).getByRole("img", { name: "Offline" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Admins" })).getByRole("img", { name: "Do Not Disturb" })).toBeInTheDocument();
    push("presence.updated", { user_id: ids[2], status: "online" });
    expect(screen.getByRole("heading", { name: "Online — 2" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Offline/ })).not.toBeInTheDocument();
    push("presence.updated", { user_id: ids[0], status: "offline" });
    expect(screen.queryByRole("heading", { name: /Admins/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Offline — 1" })).toBeInTheDocument();
  });
});

describe("friends presence", () => {
  it("Online shows online, idle and do-not-disturb friends and treats invisible as offline", async () => {
    const friends = members.map(({ id, username, display_name, avatar_url }) => ({ id, username, display_name, avatar_url, discriminator: "0001" }));
    const { push } = harness(<FriendsPage />, (path) => {
      if (path === "/bootstrap") return { profile: profileFixture, communities: { items: [] } };
      if (path === "/friends/summary") return { friends: 3, incoming: 0, outgoing: 0, blocked: 0 };
      return { items: path === "/friends" ? friends : [], next_cursor: null };
    });
    await screen.findByText("Ghost");
    push("presence.snapshot", { statuses: { [ids[0]]: "online", [ids[1]]: "busy", [ids[2]]: "offline" } });
    expect(screen.getAllByText("Do Not Disturb").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Online" }));
    expect(await screen.findByRole("heading", { name: "Online friends — 2" })).toBeInTheDocument();
    expect(screen.queryByText("Ghost")).not.toBeInTheDocument();
    push("presence.updated", { user_id: ids[2], status: "away" });
    expect(screen.getByText("Ghost")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Online friends — 3" })).toBeInTheDocument();
  });
});

describe("current-user status menu", () => {
  it("shows the private preference, persists a new choice through the API and syncs from other sessions", async () => {
    const { store, fetcher, push } = harness(<StatusMenu profile={{ ...profileFixture, discriminator: "2662" }} />, (path, init) => {
      if (path === "/me/status" && init?.method === "PATCH") {
        const status = (JSON.parse(String(init.body)) as { status: string }).status;
        return { selected_status: status, effective_status: status === "invisible" ? "offline" : status };
      }
      return { selected_status: "online", effective_status: "online" };
    });
    push("presence.self", { preference: "online", status: "online" });
    const trigger = screen.getByRole("button", { name: /Account and status menu for Core Member, Online/ });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const menu = await screen.findByRole("menu", { name: "Account and status" });
    expect(within(menu).getByText("core_member#2662")).toBeInTheDocument();
    expect(within(menu).getByRole("menuitemradio", { name: /^Online/ })).toHaveAttribute("aria-checked", "true");
    expect(within(menu).getByRole("menuitem", { name: "User Settings" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Sign Out" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /Do Not Disturb/ }));
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(store.getSelf()?.preference).toBe("busy");
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith("https://core.test/me/status", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ status: "busy" }) })));
    expect(screen.getByRole("button", { name: /Do Not Disturb/ })).toBeInTheDocument();
    // Another tab chose Invisible: the owner sees Invisible, never "offline".
    push("presence.self", { preference: "invisible", status: "offline" });
    expect(screen.getByRole("button", { name: /Invisible · others see you as offline/ })).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /Invisible/ })).getByRole("img", { name: "Invisible" })).toBeInTheDocument();
  });

  it("restores the previous status when saving fails", async () => {
    const { store } = harness(<StatusMenu profile={profileFixture} />, (_path, init) => {
      if (init?.method === "PATCH") throw new Error("offline");
      return { selected_status: "away", effective_status: "away" };
    });
    act(() => store.setSelf({ preference: "away", status: "away" }));
    fireEvent.keyDown(screen.getByRole("button", { name: /Account and status menu/ }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /Invisible/ }));
    await waitFor(() => expect(screen.getByText("Status not updated")).toBeInTheDocument());
    expect(store.getSelf()?.preference).toBe("away");
  });
});
