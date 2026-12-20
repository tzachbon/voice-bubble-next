"""Run against the pinned Windows runtime, with no access to any live windows."""

import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import windows_target as windows
from operator_loop import Navigation


class Guards(unittest.TestCase):
    def test_suppress_obscured_or_moved_guides(self):
        with (
            patch.object(windows.win32gui, "GetForegroundWindow", return_value=7),
            patch.object(
                windows.win32api, "MonitorFromPoint", return_value=1
            ) as monitor,
            patch.object(
                windows.win32gui, "GetWindowRect", return_value=(0, 0, 400, 250)
            ),
            patch.object(windows.win32gui, "WindowFromPoint", return_value=7) as hit,
        ):
            self.assertTrue(windows.uncovered(7, (0, 0, 400, 250), (10, 20, 30, 40)))
            hit.return_value = 0
            self.assertFalse(windows.uncovered(7, (0, 0, 400, 250), (10, 20, 30, 40)))
            hit.return_value = 7
            self.assertFalse(windows.uncovered(7, (0, 0, 410, 250), (10, 20, 30, 40)))
            monitor.return_value = None
            self.assertFalse(windows.uncovered(7, (0, 0, 400, 250), (10, 20, 30, 40)))

    def test_never_select_from_an_action_list(self):
        rect = SimpleNamespace(
            left=0,
            top=0,
            right=200,
            bottom=100,
            width=lambda: 200,
            height=lambda: 100,
            xcenter=lambda: 100,
            ycenter=lambda: 50,
        )
        selected = []

        def control(kind, title, children=()):
            return SimpleNamespace(
                Name=title,
                ControlTypeName=kind + "Control",
                ProcessId=22,
                IsOffscreen=False,
                IsPassword=False,
                IsEnabled=True,
                BoundingRectangle=rect,
                GetRuntimeId=lambda: [len(title)],
                GetChildren=lambda: children,
                GetSelectionItemPattern=lambda: SimpleNamespace(
                    IsSelected=False, Select=lambda **kw: selected.append(title)
                ),
            )

        row = control("ListItem", "Delete files")
        group = control("List", "Actions", [row])
        root = control("Window", "Untitled", [group])
        bound = (1, 22, 123)
        with (
            patch.object(windows, "identity", return_value=bound),
            patch.object(windows.ui, "ControlFromHandle", return_value=root),
        ):
            with self.assertRaises(ValueError):
                windows.inspect(bound)
            group.Name = "Navigation"
            with self.assertRaises(ValueError):
                windows.inspect(bound)
            row.Name = "Unread"
            old = windows.inspect(bound)
            other = control("ListItem", "Unread")
            group.GetChildren = lambda: [row, other]
            with self.assertRaises(ValueError):
                windows.inspect(bound)
            group.GetChildren = lambda: [row]
            row.Name = "Other"
            with self.assertRaises(ValueError):
                windows.inspect(bound, old, 1, threading.Event())
            row.Name = "Unread"
            stop = threading.Event()
            stop.set()
            with self.assertRaises(ValueError):
                windows.inspect(bound, old, 1, stop)
            self.assertFalse(selected)


class Readback(unittest.IsolatedAsyncioTestCase):
    async def test_same_label_in_the_wrong_view_never_verifies(self):
        nav = Navigation(None, lambda *a, **kw: None, lambda *a: None)
        nav.expected = ("requested",)
        nav.initial = ("Previous",)
        nav.prior = ("Stale",)
        nav.answer = "New facts"
        for selection, labels, ok in [
            (("other",), ("New facts",), 0),
            (nav.expected, ("New facts", "New facts"), 0),
            (nav.expected, ("New facts",), 1),
        ]:
            view = windows.View(
                (1, 2, 3),
                (0, 0, 20, 20),
                {1: dict(title="View", selected=True, runtime=selection)},
                labels,
            )

            async def read(view=view):
                return view

            nav.target = SimpleNamespace(read=read)
            nav.view = view
            result = await nav.decide([SimpleNamespace(name="step_done")])
            self.assertEqual(result[0].probability, ok)
        nav.prior = view.labels
        result = await nav.decide([SimpleNamespace(name="step_done")])
        self.assertEqual(result[0].probability, 0)


if __name__ == "__main__":
    unittest.main()
