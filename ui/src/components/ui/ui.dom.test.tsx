/**
 * @vitest-environment jsdom
 *
 * The stock shadcn components, mounted under this repository's React.
 *
 * Phase 1 of spec 048 vendors them before any surface draws one, so this file is their
 * only reader until phase 2. It is not a test of shadcn or of Base UI. It holds two
 * things that are Tervin's: that each component mounts here at all (React 19.2, Base UI
 * and the `@/` alias together), and that the three things deleted from the vendored
 * Sidebar stay deleted, because each of them breaks a rule the rest of the product keeps.
 *
 * Not checked: what any of them looks like. jsdom lays nothing out and reads no Tailwind
 * class, and Tailwind's reset is not loaded in this phase.
 */

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Badge } from "./badge";
import { Button } from "./button";
import { Card, CardContent, CardHeader, CardTitle } from "./card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu";
import { Kbd } from "./kbd";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./resizable";
import { ScrollArea } from "./scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "./sidebar";
import { Switch } from "./switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

beforeAll(() => {
  // jsdom has neither; Base UI's ScrollArea and the resizable panels observe their size.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

afterEach(cleanup);

function Navigation() {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton isActive>Terminal</SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarContent>
        </Sidebar>
        <SidebarTrigger />
      </SidebarProvider>
    </TooltipProvider>
  );
}

const sidebarState = () =>
  document.querySelector('[data-slot="sidebar"]')!.getAttribute("data-state");

describe("the stock components", () => {
  it("every_stock_component_mounts_under_this_react", () => {
    render(
      <TooltipProvider>
        <Card>
          <CardHeader>
            <CardTitle>Board</CardTitle>
          </CardHeader>
          <CardContent>
            <Button>New task</Button>
            <Badge>2</Badge>
            <Kbd>K</Kbd>
            <Switch aria-label="Token use" />
            <Tabs defaultValue="commands">
              <TabsList>
                <TabsTrigger value="commands">Commands</TabsTrigger>
                <TabsTrigger value="runs">Runs</TabsTrigger>
              </TabsList>
              <TabsContent value="commands">commands view</TabsContent>
              <TabsContent value="runs">runs view</TabsContent>
            </Tabs>
            <ToggleGroup defaultValue={["dark"]}>
              <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
              <ToggleGroupItem value="light">Light</ToggleGroupItem>
            </ToggleGroup>
            <ScrollArea>scrolled</ScrollArea>
            <Select defaultValue="follow">
              <SelectTrigger aria-label="Terminal colours">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="follow">Follow theme</SelectItem>
              </SelectContent>
            </Select>
            <Tooltip>
              <TooltipTrigger>Split</TooltipTrigger>
              <TooltipContent>Split pane</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger>More</DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem>History</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ResizablePanelGroup>
              <ResizablePanel>terminal</ResizablePanel>
              <ResizableHandle />
              <ResizablePanel>agents</ResizablePanel>
            </ResizablePanelGroup>
          </CardContent>
        </Card>
      </TooltipProvider>,
    );

    for (const slot of [
      "card", "button", "badge", "kbd", "switch", "tabs", "toggle-group", "scroll-area",
      "select-trigger", "tooltip-trigger", "dropdown-menu-trigger", "resizable-panel-group",
    ]) {
      expect(document.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull();
    }
    expect(screen.getByText("commands view")).toBeTruthy();
  });

  it("a_switch_changes_when_pressed_and_a_tab_shows_its_own_view", () => {
    render(
      <>
        <Switch aria-label="Token use" />
        <Tabs defaultValue="commands">
          <TabsList>
            <TabsTrigger value="commands">Commands</TabsTrigger>
            <TabsTrigger value="runs">Runs</TabsTrigger>
          </TabsList>
          <TabsContent value="commands">commands view</TabsContent>
          <TabsContent value="runs">runs view</TabsContent>
        </Tabs>
      </>,
    );
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    expect(screen.getByRole("tab", { name: "Commands" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("runs view")).toBeNull();
  });

  it("a_closed_dialog_and_a_closed_menu_put_nothing_in_the_page", () => {
    // What "unhandled keys reach the terminal" needs from a component that is not open:
    // nothing mounted, so nothing there to take a key.
    render(
      <>
        <Dialog>
          <DialogContent>
            <DialogTitle>Command palette</DialogTitle>
            <DialogDescription>Type a command or search</DialogDescription>
          </DialogContent>
        </Dialog>
        <DropdownMenu>
          <DropdownMenuTrigger>More</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>History</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </>,
    );
    expect(screen.queryByText("Command palette")).toBeNull();
    expect(screen.queryByText("History")).toBeNull();
    expect(document.querySelector('[role="dialog"], [role="menu"]')).toBeNull();
  });

  it("an_open_dialog_is_a_dialog_with_its_title_as_its_name", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Command palette</DialogTitle>
          <DialogDescription>Type a command or search</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Command palette" })).toBeTruthy();
  });
});

describe("the vendored sidebar", () => {
  it("binds_no_chord_of_its_own", () => {
    // shadcn's Sidebar ships a ⌘B listener on `window`. `lib/keymap.ts` is the only place
    // a chord is bound: a second listener takes a key the terminal would have received.
    render(<Navigation />);
    expect(sidebarState()).toBe("expanded");
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      const pressed = new KeyboardEvent("keydown", { key: "b", cancelable: true, bubbles: true, ...modifier });
      window.dispatchEvent(pressed);
      expect(pressed.defaultPrevented).toBe(false);
    }
    expect(sidebarState()).toBe("expanded");
  });

  it("collapses_from_its_own_button_and_writes_no_cookie", () => {
    // The stock component stored its state in a cookie. Tervin stores through `settingsSet`.
    render(<Navigation />);
    fireEvent.click(document.querySelector('[data-slot="sidebar-trigger"]')!);
    expect(sidebarState()).toBe("collapsed");
    expect(document.cookie).toBe("");
  });
});
