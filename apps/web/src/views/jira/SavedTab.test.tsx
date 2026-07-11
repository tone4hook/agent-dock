import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SavedTab } from "./SavedTab";

const { listSavedJiraDetails } = vi.hoisted(() => ({ listSavedJiraDetails: vi.fn() }));

vi.mock("@/lib/api", () => ({
  listSavedJiraDetails: (...args: unknown[]) => listSavedJiraDetails(...args),
}));

afterEach(() => cleanup());

describe("SavedTab", () => {
  it("opens a locally saved Jira issue", async () => {
    listSavedJiraDetails.mockResolvedValue([{ key: "PROJ-7", summary: "Local source", status: "Open", assignee: null, updated: "", fetchedAt: "2026-07-10T00:00:00Z", updatedAt: "" }]);
    const navigate = vi.fn();
    render(<SavedTab navigate={navigate} refreshSignal={0} />);
    const issue = await screen.findByText("PROJ-7");
    fireEvent.click(issue);
    expect(navigate).toHaveBeenCalledWith({ view: "jira-detail", key: "PROJ-7" });
  });
});
