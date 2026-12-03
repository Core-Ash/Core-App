import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { LiveNavigationRail } from "@/features/community/components/LiveNavigationRail";
import { notificationQueryKeys } from "@/features/notifications/api";
import type { ReadStatesSnapshot } from "@/features/notifications/types";
import type { ReactNode } from "react";

vi.mock("@/features/community/components/AddServerDialog", () => ({
  AddServerDialog: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/features/community/api/hooks", () => ({
  useCurrentUser: () => ({ isSuccess: false }),
}));
vi.mock("@/features/community/api/use-community-selection", () => ({
  useCommunitySelection: () => ({ communityItems: [], community: undefined }),
}));

function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}
function setup(path = "/app") {
  render(<MemoryRouter initialEntries={[path]}><LiveNavigationRail /><Location /></MemoryRouter>);
  return screen.getByRole("link", { name: "Core Home" });
}

describe("Core Home navigation", () => {
  it("preserves the destination, tooltip and click navigation", () => {
    const home = setup();
    expect(home).toHaveAttribute("href", "/app/friends");
    expect(home).toHaveAttribute("title", "Friends and direct messages");
    expect(home).not.toHaveAttribute("aria-current");
    fireEvent.click(home);
    expect(screen.getByTestId("location")).toHaveTextContent("/app/friends");
    expect(home).toHaveAttribute("aria-current", "page");
    expect(home).toHaveClass("is-active");
  });

  it.each(["/app/friends", "/app/messages"])("keeps Home selected at %s", (path) => {
    expect(setup(path)).toHaveAttribute("aria-current", "page");
  });

  it("activates with Space and suppresses held-key repeats", () => {
    const home = setup();
    const click = vi.fn();
    home.addEventListener("click", click);
    fireEvent.keyDown(home, { key: " ", repeat: true });
    expect(click).not.toHaveBeenCalled();
    fireEvent.keyDown(home, { key: " " });
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("location")).toHaveTextContent("/app/friends");
  });

  it("shows pending friend requests on the Home icon without creating DM avatar shortcuts", () => {
    const qc = new QueryClient();
    const snapshot: ReadStatesSnapshot = {
      channels: [],
      conversations: [],
      muted_communities: [],
      pending_friend_requests: 2,
    };
    qc.setQueryData(notificationQueryKeys.readStates, snapshot);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/app"]}>
          <LiveNavigationRail />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const home = screen.getByRole("link", { name: "Core Home, 2 pending friend requests" });
    expect(home).toHaveTextContent("2");
    expect(screen.queryByLabelText("Unread direct messages")).not.toBeInTheDocument();
  });

  it("separates unread DM shortcuts below Home from the Home friend request badge", () => {
    const qc = new QueryClient();
    const snapshot: ReadStatesSnapshot = {
      channels: [],
      conversations: [
        {
          conversation_id: "conv-ash",
          type: "direct",
          display_name: "Ash",
          avatar_url: "https://cdn.example.com/ash.png",
          other_user_id: "user-ash",
          has_unread: true,
          mention_count: 3,
          last_message_at: "2026-12-03T02:00:00Z",
          last_read_message_id: null,
          last_read_at: null,
          is_muted: false,
          muted_until: null,
          notification_mode: "all",
        },
      ],
      muted_communities: [],
      pending_friend_requests: 1,
    };
    qc.setQueryData(notificationQueryKeys.readStates, snapshot);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/app"]}>
          <LiveNavigationRail />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // Home badge shows ONLY the 1 pending friend request (not 1 + 3 = 4)
    const home = screen.getByRole("link", { name: "Core Home, 1 pending friend requests" });
    expect(home).toHaveTextContent("1");
    // DM shortcut shows Ash with 3 unread messages
    const dmShortcut = screen.getByRole("link", { name: "Ash, 3 unread messages" });
    expect(dmShortcut).toHaveAttribute("href", "/app/messages/conv-ash");
  });
});
