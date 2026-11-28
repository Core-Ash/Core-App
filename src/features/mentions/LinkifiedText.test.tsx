import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LinkifiedText } from "./MentionText";

describe("LinkifiedText", () => {
  it("links http(s) URLs without changing the surrounding text", () => {
    const { container } = render(<p><LinkifiedText text="see https://github.com/Ash-833, and (https://en.wikipedia.org/wiki/Rust_(language)). javascript:alert(1)" /></p>);
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://github.com/Ash-833", "https://en.wikipedia.org/wiki/Rust_(language)"]);
    expect(links[0]).toHaveClass("message-link");
    expect(links[0]).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(container.textContent).toBe("see https://github.com/Ash-833, and (https://en.wikipedia.org/wiki/Rust_(language)). javascript:alert(1)");
  });
});
