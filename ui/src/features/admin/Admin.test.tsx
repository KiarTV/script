import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Admin, PublishPreview } from "./Admin";
import { usePlugins, type Manifest } from "../plugins/store";
import { useAdmin } from "./store";
import { useAccount } from "../account/store";
import { useMacros } from "../macros/store";
import { autoClick } from "../macros/testMacro";

vi.mock("../cloud/client", () => ({ supabase: {} }));

const send = vi.fn(async () => 3);
const setRole = vi.fn(async () => {});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(role: "admin" | "user") {
  usePlugins.setState({ loadStore: async () => {}, store: [] });
  useAccount.setState({ userId: "me", role, canShare: true });
  useMacros.setState({ macros: [autoClick] });
  useAdmin.setState({
    load: async () => {},
    send,
    setRole,
    mode: "admin_only",
    error: null,
    recipients: [{ id: "f1", label: "friend@example.com", role: "user" }],
    people: [
      { id: "me", label: "kiar@example.com", role: "admin" },
      { id: "f1", label: "friend@example.com", role: "user" },
      { id: "n1", label: "new@example.com", role: "pending" },
    ],
  });
}

test("pick a macro and people, and it lands in their Inbox", async () => {
  setup("admin");
  render(<Admin />);
  const button = screen.getByRole("button", { name: "Send to their Inbox" });
  expect(button).toHaveProperty("disabled", true);
  fireEvent.change(screen.getByLabelText("Macro"), { target: { value: "1" } });
  fireEvent.click(screen.getByLabelText("friend@example.com"));
  fireEvent.click(button);
  await waitFor(() => expect(send).toHaveBeenCalledWith("1", ["f1"]));
  expect((await screen.findByRole("status")).textContent).toBe(
    "Sent Auto-click (version 3) to 1 person. It waits in their Inbox until they install it.",
  );
});

test("admins approve new sign-ups and can take access away", () => {
  setup("admin");
  render(<Admin />);
  const people = screen.getByRole("region", { name: "People" });
  expect(people.textContent).toContain("kiar@example.comyou");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(setRole).toHaveBeenCalledWith("n1", "user");
  fireEvent.click(screen.getByRole("button", { name: "Remove access" }));
  expect(setRole).toHaveBeenCalledWith("f1", "pending");
});

test("a non-admin allowed to send sees only Send", () => {
  setup("user");
  render(<Admin />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Send");
  expect(screen.queryByRole("region", { name: "People" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Who can send macros" })).toBeNull();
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
