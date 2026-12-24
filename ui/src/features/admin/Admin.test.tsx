import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Admin, PublishPreview } from "./Admin";
import { usePlugins, type Manifest } from "../plugins/store";
import { useAdmin } from "./store";
import { useAccount } from "../account/store";

vi.mock("../cloud/client", () => ({ supabase: {} }));

const setRole = vi.fn(async () => {});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  usePlugins.setState({ loadStore: async () => {}, store: [] });
  useAccount.setState({ userId: "me", role: "admin" });
  useAdmin.setState({
    load: async () => {},
    setRole,
    error: null,
    people: [
      { id: "me", label: "kiar@example.com", role: "admin" },
      { id: "f1", label: "friend@example.com", role: "user" },
      { id: "n1", label: "new@example.com", role: "pending" },
    ],
  });
}

test("admins approve new sign-ups and can take access away", () => {
  setup();
  render(<Admin />);
  const people = screen.getByRole("region", { name: "People" });
  expect(people.textContent).toContain("kiar@example.comyou");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(setRole).toHaveBeenCalledWith("n1", "user");
  fireEvent.click(screen.getByRole("button", { name: "Remove access" }));
  expect(setRole).toHaveBeenCalledWith("f1", "pending");
});

const discord: Manifest = {
  id: "discord",
  name: "Discord",
  version: "1.2.0",
  description: "Mute, deafen, join a channel.",
  sha256: "",
  lighting: false,
  bank: false,
  actions: [{ id: "join", label: "Join a channel", switch: false }],
  settings: [{ id: "connect", label: "Connect" }],
};

test("publish preview: store version → new one, what it adds, and only a newer version goes up", () => {
  const onPublish = vi.fn();
  const picked = { m: discord, exe: new Uint8Array(3 * 1_048_576) };
  const { rerender } = render(<PublishPreview picked={picked} live="1.1.0" busy={false} onPublish={onPublish} onCancel={() => {}} />);
  expect(screen.getByText("1.1.0 → 1.2.0")).toBeTruthy();
  expect(screen.getByText(/Join a channel/)).toBeTruthy();
  expect(screen.getByText(/3\.0 MB/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Publish 1.2.0" }));
  expect(onPublish).toHaveBeenCalledOnce();

  rerender(<PublishPreview picked={picked} live="1.2.0" busy={false} onPublish={onPublish} onCancel={() => {}} />);
  expect((screen.getByRole("button", { name: "Publish 1.2.0" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/The store already has 1\.2\.0/)).toBeTruthy();
});
