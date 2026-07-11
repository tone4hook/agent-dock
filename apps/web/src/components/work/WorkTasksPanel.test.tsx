import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkTasksPanel } from "./WorkTasksPanel";

const { listWorkTasks, createWorkTask } = vi.hoisted(() => ({
  listWorkTasks: vi.fn(),
  createWorkTask: vi.fn(),
}));

vi.mock("@/lib/workTasksApi", () => ({
  listWorkTasks: (...args: unknown[]) => listWorkTasks(...args),
  createWorkTask: (...args: unknown[]) => createWorkTask(...args),
}));

afterEach(() => cleanup());

describe("WorkTasksPanel", () => {
  it("renders active tasks and navigates to task detail", async () => {
    const task = {
        id: "task-1",
        title: "Investigate cache",
        descriptionMd: "",
        status: "in_progress",
        metadataJson: "{}",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-02",
        primaryProject: { id: "project-1", name: "AgentDock", rootPath: "/tmp/project", defaultBaseRef: "main", archivedAt: null, createdAt: "", updatedAt: "" },
        projectCount: 1,
        jiraCount: 1,
        noteCount: 2,
        fileCount: 3,
        activeSession: null,
      };
    listWorkTasks.mockImplementation((filter: { status?: string }) => Promise.resolve({
      tasks: filter.status === "in_progress" ? [task] : [],
      total: filter.status === "in_progress" ? 1 : 0,
      limit: 100,
      offset: 0,
    }));
    const navigate = vi.fn();
    render(<WorkTasksPanel projects={[]} navigate={navigate} />);

    const taskLink = await screen.findByText("Investigate cache");
    fireEvent.click(taskLink);
    expect(navigate).toHaveBeenCalledWith({ view: "work-task-detail", workTaskId: "task-1" });
    await waitFor(() => expect(listWorkTasks).toHaveBeenCalled());
  });
});
