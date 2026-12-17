import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { getAppInfo } from "./api";

vi.mock("./api", () => ({ getAppInfo: vi.fn() }));

describe("App", () => {
  beforeEach(() => {
    vi.mocked(getAppInfo).mockReset();
  });

  it("affiche la version renvoyée par le cœur", async () => {
    vi.mocked(getAppInfo).mockResolvedValue({ version: "1.2.3" });
    render(<App />);
    expect(screen.getByRole("heading", { name: "TimeTracking" })).toBeInTheDocument();
    expect(await screen.findByText("Version 1.2.3")).toBeInTheDocument();
  });

  it("signale une erreur si le cœur ne répond pas", async () => {
    vi.mocked(getAppInfo).mockRejectedValue(new Error("IPC indisponible"));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("IPC indisponible");
  });
});
