"""One UIA apartment. No global input, executable lookup or foreground fallback."""

import asyncio
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import uiautomation as ui
import win32api
import win32gui
import win32process


@dataclass(frozen=True)
class View:
    identity: tuple
    bounds: tuple
    controls: dict
    labels: tuple

    def selected(self):
        return [c["runtime"] for c in self.controls.values() if c["selected"]]


def identity(hwnd):
    if not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd):
        raise ValueError("Window hidden, minimized or closed")
    pid = win32process.GetWindowThreadProcessId(hwnd)[1]
    proc = win32api.OpenProcess(0x1000, False, pid)
    try:
        return (
            hwnd,
            pid,
            win32process.GetProcessTimes(proc)["CreationTime"].timestamp(),
        )
    finally:
        proc.Close()


def bind(hwnd, owner, capture=None, bubble=None):
    if not hwnd:
        raise ValueError("No target at activation")
    bound = identity(hwnd)
    if bound[1] == owner:
        raise ValueError("Focus the intended target before calling")
    if capture is not None and (
        capture["pid"] != bound[1]
        or bound[2] * 1000 > capture["at"] + 1
        or not still_focused(hwnd, bubble)
    ):
        raise ValueError("Window changed after activation")
    return bound


def still_focused(hwnd, bubble):
    active = win32gui.GetForegroundWindow()
    return active == hwnd or bool(bubble and active == bubble)


def uncovered(hwnd, bounds, rect):
    try:
        if (
            win32gui.GetForegroundWindow() != hwnd
            or win32gui.GetWindowRect(hwnd) != bounds
        ):
            return False
        x, y, w, h = rect
        for px in (x, x + w // 2, x + w - 1):
            for py in (y, y + h // 2, y + h - 1):
                if not win32api.MonitorFromPoint((px, py), 0):
                    return False
                hit = win32gui.WindowFromPoint((px, py))
                if not hit or (hit != hwnd and not win32gui.IsChild(hwnd, hit)):
                    return False
        return True
    except Exception:
        return False


def inspect(
    bound,
    expected=None,
    number=None,
    cancelled=None,
    mark=None,
    foreground=False,
    bubble=None,
):
    hwnd, pid, _ = bound
    if identity(hwnd) != bound or (foreground and not still_focused(hwnd, bubble)):
        raise ValueError("Window identity changed")
    root = ui.ControlFromHandle(hwnd)
    box = root.BoundingRectangle
    controls, labels, handles = {}, [], {}
    seen = 0

    def walk(parent, depth, caption=None):
        nonlocal seen
        if depth > 18:
            return
        for item in parent.GetChildren():
            seen += 1
            if seen > 600:
                raise ValueError("Accessibility tree too large to verify")
            if item.ProcessId != pid or item.IsPassword or item.IsOffscreen:
                continue
            kind = item.ControlTypeName
            r = item.BoundingRectangle
            if r.width() <= 0 or r.height() <= 0:
                continue
            if not (
                box.left <= r.xcenter() < box.right
                and box.top <= r.ycenter() < box.bottom
            ):
                continue
            if kind in ("ListItemControl", "TabItemControl", "TreeItemControl"):
                if caption is not None:
                    continue
                if parent.ControlTypeName not in (
                    "ListControl",
                    "TabControl",
                    "TreeControl",
                ):
                    continue
                if (
                    not re.fullmatch(
                        r"(navigation|conversations|discussions|threads|channels|chats)",
                        parent.Name.strip(),
                        re.IGNORECASE,
                    )
                    or not item.IsEnabled
                    or not item.Name
                    or re.match(
                        r"^(delete|send|remove|buy|submit|erase|pay|confirm|install|post|publish|share|run|execute|sign out|shut down)\b",
                        item.Name.strip(),
                        re.IGNORECASE,
                    )
                ):
                    continue
                n = len(controls) + 1
                selected = bool(item.GetSelectionItemPattern().IsSelected)
                controls[n] = dict(
                    title=item.Name,
                    role="AXTab" if kind == "TabItemControl" else "AXRow",
                    x=r.left - box.left,
                    y=r.top - box.top,
                    w=r.width(),
                    h=r.height(),
                    enabled=True,
                    selected=selected,
                    value="selected" if selected else "",
                    runtime=(
                        tuple(parent.GetRuntimeId()),
                        tuple(item.GetRuntimeId()),
                        item.Name,
                    ),
                )
                handles[n] = item
                if selected and kind == "TabItemControl":
                    walk(item, depth + 1, item.Name.strip())
            elif kind == "TextControl":
                if item.Name.strip() and item.Name.strip() != caption:
                    labels.append(item.Name.strip())
            elif kind not in (
                "EditControl",
                "TitleBarControl",
                "MenuBarControl",
                "ButtonControl",
            ):
                walk(item, depth + 1, caption)

    walk(root, 0)
    if not controls or len({c["title"].casefold() for c in controls.values()}) != len(
        controls
    ):
        raise ValueError("Missing or ambiguous navigation controls")
    view = View(
        bound, (box.left, box.top, box.width(), box.height()), controls, tuple(labels)
    )
    if expected is not None:
        if view != expected or number not in handles or identity(hwnd) != bound:
            raise ValueError("Target changed before dispatch")
        pattern = handles[number].GetSelectionItemPattern()
        if mark:
            c = controls[number]
            rect = (box.left + c["x"], box.top + c["y"], c["w"], c["h"])
            bounds = (box.left, box.top, box.right, box.bottom)
            if uncovered(hwnd, bounds, rect):
                mark(bounds, rect)
        if (
            pattern.IsSelected
            or identity(hwnd) != bound
            or (foreground and not still_focused(hwnd, bubble))
            or cancelled.is_set()
        ):
            raise ValueError("Obsolete or already selected control")
        pattern.Select(waitTime=0)
    return view


class Target:
    def __init__(self, bound, foreground=True, bubble=None):
        if identity(bound[0]) != bound:
            raise ValueError("Window identity changed")
        self.bound = bound
        self.reads = 0
        self.foreground = foreground
        self.bubble = bubble
        self.pool = ThreadPoolExecutor(
            max_workers=1, initializer=ui.InitializeUIAutomationInCurrentThread
        )

    async def read(self, *args):
        if self.foreground and not still_focused(self.bound[0], self.bubble):
            raise ValueError("Target changed before dispatch")
        from functools import partial

        work = partial(
            inspect, self.bound, *args, foreground=self.foreground, bubble=self.bubble
        )
        self.reads += 1
        return await asyncio.get_running_loop().run_in_executor(self.pool, work)

    def close(self):
        self.pool.shutdown(wait=False, cancel_futures=True)
