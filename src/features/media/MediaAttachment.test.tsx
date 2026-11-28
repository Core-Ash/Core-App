import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MediaAttachmentList } from "./MediaAttachment";
import type { MessageAttachment } from "@/lib/api/types";
import { AppDataContext } from "@/app/app-data-context";
import type { ApiClient } from "@/lib/api/client";

const legacy = (id: string, name: string, content_type: string): MessageAttachment => ({ id, name, content_type, size_bytes: 2048, url: `https://cdn.core.invalid/${name}` });

function setup(attachments: MessageAttachment[], removal?: { kind: "channel"; messageId: string }, origin?: { authorName: string; createdAt?: string }) {
  const api = { delete: vi.fn().mockResolvedValue(undefined) } as unknown as ApiClient;
  render(<AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: vi.fn() }}><QueryClientProvider client={new QueryClient()}><MediaAttachmentList attachments={attachments} removal={removal} origin={origin} /></QueryClientProvider></AppDataContext.Provider>);
}

describe("inline message media", () => {
  it("renders images without filename/size chrome and hides removal without permission", () => {
    setup([legacy("a", "cat.png", "image/png")]);
    expect(screen.getByRole("img", { name: "cat.png" })).toBeInTheDocument();
    expect(screen.queryByText("2.0 KB")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove attachment/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download cat.png" })).toBeInTheDocument();
  });

  it("offers removal only when the caller grants it", () => {
    setup([legacy("a", "cat.png", "image/png")], { kind: "channel", messageId: "m" });
    expect(screen.getByRole("button", { name: "Remove attachment cat.png" })).toBeInTheDocument();
  });

  it("opens a viewer with keyboard navigation between images and closes on Escape", async () => {
    setup([legacy("a", "one.png", "image/png"), legacy("b", "two.gif", "image/gif"), legacy("c", "notes.pdf", "application/pdf")]);
    expect(screen.getByText("notes.pdf")).toBeInTheDocument();
    const opener = screen.getByRole("button", { name: "Open image one.png" });
    opener.focus(); fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Image 1 of 2")).toBeInTheDocument();
    fireEvent.keyDown(within(dialog).getByRole("button", { name: "Next image" }), { key: "ArrowRight" });
    expect(within(dialog).getByRole("heading", { name: "two.gif" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Zoom in" }));
    expect(within(dialog).getByRole("button", { name: "Zoom out" })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Show one.png" }));
    expect(within(dialog).getByRole("heading", { name: "one.png" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Show one.png" })).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await vi.waitFor(() => expect(opener).toHaveFocus());
  });

  it("shows the message author and time in the viewer header, and no strip for one image", async () => {
    setup([legacy("a", "cat.png", "image/png")], undefined, { authorName: "Ash", createdAt: "2026-11-01T18:50:00Z" });
    fireEvent.click(screen.getByRole("button", { name: "Open image cat.png" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Ash" })).toBeInTheDocument();
    expect(dialog.querySelector("time")).toHaveAttribute("dateTime", "2026-11-01T18:50:00Z");
    expect(within(dialog).queryByRole("navigation")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Next image" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close image viewer" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
