import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Account } from "./Account";
import { useAccount } from "./store";

vi.mock("../cloud/client", () => ({
  supabase: {
    auth: {
      signInWithOtp: vi.fn(async () => ({ error: null })),
      verifyOtp: vi.fn(async () => ({ error: null })),
    },
  },
}));
const { supabase } = await import("../cloud/client");

afterEach(() => {
  cleanup();
  useAccount.setState({ userId: null, email: null, role: null, canShare: false, devices: [], deviceId: null, error: null });
});

test("email, then the 6-digit code, signs in", async () => {
  render(<Account />);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: " kiar@example.com " } });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await waitFor(() => expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({ email: "kiar@example.com" }));

  const code = await screen.findByLabelText("Code sent to kiar@example.com");
  const signIn = screen.getByRole("button", { name: "Sign in" });
  expect(signIn).toHaveProperty("disabled", true);
  fireEvent.change(code, { target: { value: "123456" } });
  fireEvent.click(signIn);
  await waitFor(() =>
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "kiar@example.com", token: "123456", type: "email" }),
  );
});

test("a pending account is told it waits for approval and sees no PCs", () => {
  useAccount.setState({ email: "friend@example.com", role: "pending", refresh: async () => {} });
  render(<Account />);
  expect(screen.getByText(/Waiting for approval/)).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Your PCs" })).toBeNull();
});

test("an approved account lists its PCs and marks this one", () => {
  useAccount.setState({
    email: "kiar@example.com",
    role: "admin",
    deviceId: "d1",
    devices: [
      { id: "d1", name: "KIAR-PC", owner: "u", last_seen: "2026-12-03T10:00:00Z" },
      { id: "d2", name: "LAPTOP", owner: "u", last_seen: "2026-12-01T10:00:00Z" },
    ],
    refresh: async () => {},
  });
  render(<Account />);
  const pcs = screen.getByRole("region", { name: "Your PCs" });
  expect(pcs.textContent).toContain("KIAR-PCthis PC");
  expect(pcs.textContent).toContain("LAPTOP");
  expect(screen.queryByText(/Waiting for approval/)).toBeNull();
});
