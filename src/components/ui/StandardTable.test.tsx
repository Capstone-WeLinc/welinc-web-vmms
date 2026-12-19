// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable } from "./StandardTable";

describe("DataTable mobile cards", () => {
  it("opens a row when tapped and keeps action button clicks and keys separate", () => {
    const onRowClick = vi.fn();
    const onActionClick = vi.fn();

    render(
      <DataTable
        data={[{ id: "row-1", name: "Work order 17" }]}
        getRowKey={(row) => row.id}
        onRowClick={onRowClick}
        columns={[
          { key: "name", header: "Name", render: (row) => row.name },
          {
            key: "actions",
            header: "Actions",
            render: () => <button onClick={onActionClick} type="button">Open actions</button>,
          },
        ]}
      />,
    );

    const results = screen.getByRole("list", { name: "Results" });
    const row = results.querySelector<HTMLElement>("[role='button']");
    const actionButton = results.querySelector<HTMLButtonElement>("button");

    expect(row).not.toBeNull();
    expect(actionButton).not.toBeNull();
    fireEvent.click(actionButton!);
    expect(onActionClick).toHaveBeenCalledOnce();
    expect(onRowClick).not.toHaveBeenCalled();

    fireEvent.keyDown(actionButton!, { key: "Enter" });
    expect(onRowClick).not.toHaveBeenCalled();

    fireEvent.click(row!);
    expect(onRowClick).toHaveBeenCalledOnce();

    fireEvent.keyDown(row!, { key: "Enter" });
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });
});
