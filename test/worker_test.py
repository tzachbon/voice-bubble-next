"""Run against the pinned Windows runtime, with no access to any live windows."""

import asyncio
import json
import queue
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import companion
import windows_target as windows
from operator_loop import MODEL, Navigation, Planner


class Guards(unittest.TestCase):
    def test_idle_warmup_uses_only_constant_features_and_is_interruptible(self):
        encoder = unittest.mock.Mock()
        recognizer = SimpleNamespace(asr=SimpleNamespace(asr=SimpleNamespace(_encoder=encoder)))
        options = companion.ort.RunOptions()
        companion.prime_encoder(recognizer, options)
        _, inputs, run = encoder.run.call_args.args
        self.assertIs(run, options)
        self.assertEqual(inputs["input_features"].shape, (1, 80, 3000))
        self.assertFalse(inputs["input_features"].any())
        options.terminate = True
        companion.prime_encoder(recognizer, options)
        encoder.run.assert_called_once()

    def test_shortcut_capture_cannot_follow_an_unrelated_window(self):
        with (
            patch.object(windows.win32gui, "GetForegroundWindow", return_value=8),
            patch.object(windows, "identity", return_value=(7, 22, 123)),
        ):
            with self.assertRaises(ValueError):
                windows.bind(7, 12, {"pid": 22, "at": 124000}, 9)
            with self.assertRaises(ValueError):
                windows.bind(0, 12)

    def test_only_the_exact_bubble_can_hold_focus_during_target_work(self):
        with (
            patch.object(windows.win32gui, "GetForegroundWindow", return_value=9),
            patch.object(windows, "identity", return_value=(7, 22, 123)),
        ):
            self.assertEqual(
                windows.bind(7, 12, {"pid": 22, "at": 124000}, 9), (7, 22, 123)
            )
            for capture in ({"pid": 44, "at": 124000}, {"pid": 22, "at": 120000}):
                with self.assertRaises(ValueError):
                    windows.bind(7, 12, capture, 9)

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

            class Pattern:
                @property
                def IsSelected(self):
                    stop.set()
                    return False

                def Select(self, **kw):
                    selected.append("late")

            stop.clear()
            patterns = iter([row.GetSelectionItemPattern(), Pattern()])
            row.GetSelectionItemPattern = lambda: next(patterns)
            with self.assertRaises(ValueError):
                windows.inspect(bound, old, 1, stop)
            self.assertFalse(selected)
            group.ControlTypeName = "TabControl"
            row.ControlTypeName = "TabItemControl"
            row.GetSelectionItemPattern = lambda: SimpleNamespace(IsSelected=True)
            nested = control("Text", "Discussion content")
            password = control("Text", "Secret")
            password.IsPassword = True
            row.GetChildren = lambda: [
                control("Text", row.Name),
                nested,
                password,
                nested,
            ]
            self.assertEqual(windows.inspect(bound).labels, (nested.Name, nested.Name))

    def test_route_depends_on_question_and_target_together(self):
        for place in ("in this chat", "on screen", "in the other tab", "in my conversation"):
            for clause in ("", " while I was away", " about the deadline"):
                for request in (
                    "What’s changed", "What was posted", "What is the latest message",
                    "What did Alex say about our schedule", "What are they talking about",
                ):
                    text = f"{request} {place}{clause}?"
                    with self.subTest(text=text):
                        self.assertFalse(companion.independent_question(text))
            for question in ("What is a good font to use", "What is proper etiquette"):
                text = f"{question} {place}?"
                with self.subTest(text=text):
                    self.assertTrue(companion.independent_question(text))

    def test_independent_question_keeps_discussion_goals_on_desktop(self):
        for text in (
            "What changed in the discussion?",
            "What changed on screen?",
            "What did they say in the other chat about the deadline?",
            "What changed in the conversation while I was away?",
            "What changed in this discussion while I was away?",
            "What did Alice say in the other discussion about the deadline?",
            "What did Alex say in the other tab?",
            "What is the latest message on the screen?",
            "What is the latest message on my screen?",
            "What is the latest update in the active window?",
            "What is the latest message in this thread about shipping?",
            "What did I miss on screen while I was away?",
            "Who replied in this tab?",
            "What was said in the other window?",
            "What is visible on screen?",
            "What was said in the other discussion?",
            "What did I miss in the other discussion?",
            "What is the last message in this thread?",
            "What was the last update in the conversation?",
            "What happened in the chat today, please?",
            "What did Alex say in the discussion yesterday?",
            "Who replied in the conversation this morning?",
            "What is going on in the other chat?",
            "What are they saying in the current conversation?",
            "What does the other discussion say?",
            "What changed in the conversation, please?",
            "Did Alex reply in this discussion?",
            "Did Alex and Mira reply in this discussion?",
            "Has the project manager responded in my chat today?",
            "Has anything changed in this discussion?",
            "Has Mira responded in my chat today?",
            "Did anyone post in the thread about the budget?",
            "Were there new messages in the current conversation?",
            "What changed in the conversation today?",
            "What happened in the active thread since Monday?",
            "What is on the screen right now?",
            "What did they say in the other chat yesterday?",
            "What is the latest update in my conversation?",
            "Could you tell me what changed in this conversation?",
            "What does the conversation say?",
            "What is on my screen?",
            "What happened in the other chat?",
            "What is the latest message in this thread?",
            "What changed in the current view?",
            "What is visible in my current view?",
            "What changed in this view?",
            "What changed in this view on my desktop?",
            "What changed in this view of the dashboard?",
            "What changed in the current view of the dashboard?",
            "What does the current view show?",
            "What changed in the conversations?",
            "What is in the other threads?",
            "Can you open the app?",
        ):
            with self.subTest(text=text):
                self.assertFalse(companion.independent_question(text), text)
        for text in (
            "Is Paris the capital of France?",
            "What is the capital of France?",
            "What type of animal is a dolphin?",
            "And what is the capital of France?",
            "What is an open syllable?",
            "What is in the message queue of an operating system?",
            "What is in the window cleaning solution?",
            "What is in the message header of an email?",
            "What happened in the Channel Tunnel in 1996?",
            "What is in the window cleaner?",
            "What is the best way to tie a knot in the thread?",
            "What is the probability of a bit error in the channel?",
            "What is the origin of F in the chat?",
            "What is a good way to introduce myself in the chat?",
            "What is the history of the word in the message?",
            "Has anything changed in the window cleaning industry?",
            "Did Alex explain how to reply in the chat protocol?",
            "Are you able to reply in this discussion?",
            "Have you got any general tips for writing a reply in the chat?",
            "Did you learn how to write a post in this discussion?",
            "Did you get any advice on writing a reply in this chat?",
            "Have you seen the word reply in the chat protocol?",
            "What is the weather in the Channel Islands?",
            "What is the most recent version of the Windows operating system?",
            "What is new in the Windows 11 update?",
            "What is in the chat protocol header?",
            "What is causing condensation on the window?",
            "What is the best way to remove scratches from the screen?",
            "What did the bird see in the window?",
            "What is the weather like outside?",
            "What causes condensation on the window?",
            "Why is there condensation on the window?",
            "Who invented the screen?",
            "What is the function of the Tab key?",
            "What is the purpose of the message queue?",
            "How do open windows affect air conditioning?",
            "How is a jury selected?",
            "What is a window of opportunity?",
            "What is the English Channel?",
            "How do window screens work?",
            "What is a selected committee?",
            "What is a message queue?",
            "How wide is a browser tab?",
            "Could you explain how to read music?",
            "Tell me about dolphins.",
            "What is the current view on dark matter?",
        ):
            with self.subTest(text=text):
                self.assertTrue(companion.independent_question(text), text)


class VoiceWorker(unittest.IsolatedAsyncioTestCase):
    async def test_planner_rejects_reassigned_model_before_dispatch(self):
        client = unittest.mock.AsyncMock()
        reply = unittest.mock.Mock()
        reply.raise_for_status.return_value.json.return_value = {
            "model": MODEL,
            "done": True,
            "done_reason": "stop",
            "eval_count": 4,
            "message": {"content": "press #2"},
        }
        client.post.return_value = reply
        loaded = unittest.mock.Mock()
        loaded.raise_for_status.return_value.json.return_value = {
            "models": [{"name": MODEL, "digest": "changed"}],
        }
        client.get.return_value = loaded
        planner = Planner(client, lambda *a, **kw: None)
        with self.assertRaises(ValueError):
            await anext(
                planner.stream(
                    [SimpleNamespace(content="Inspect")],
                    images=[SimpleNamespace(meta={}, seq=1)],
                    max_tokens=30,
                )
            )

    async def test_native_cleanup_is_not_cancelled_with_its_waiter(self):
        gate = asyncio.Event()
        native = asyncio.create_task(gate.wait())
        waiter = asyncio.create_task(companion.wait_native(native))
        await asyncio.sleep(0)
        waiter.cancel()
        await asyncio.gather(waiter, return_exceptions=True)
        self.assertFalse(native.done())
        gate.set()
        self.assertTrue(await native)

    async def test_terminal_outcome_refuses_inflight_correction_during_cleanup(self):
        await self.exercise_voice("terminal")

    async def test_waiting_goal_keeps_priority_during_terminal_cleanup(self):
        await self.exercise_voice("queue")

    async def test_transcription_while_planner_loads(self):
        await self.exercise_voice("planner")

    async def test_mute_suppresses_new_synthesis_until_resume(self):
        await self.exercise_voice("mute")

    async def test_interrupt_cancels_pending_dialogue(self):
        await self.exercise_voice("dialogue")

    async def test_input_before_synthesis_and_interruption_between_sentences(self):
        await self.exercise_voice("synthesis")

    async def exercise_voice(self, scenario):
        import numpy as np

        inbox, events = queue.Queue(), []
        release, started = threading.Event(), threading.Event()
        generated = []

        def create(text, **kw):
            generated.append(text)
            started.set()
            release.wait(timeout=4)
            return np.ones(64), 24000

        async def wait_for(predicate):
            async with asyncio.timeout(2):
                while not predicate():
                    await asyncio.sleep(0.01)

        def send(op, **kw):
            inbox.put(json.dumps(dict(op=op, call="call", **kw)).encode())

        pin = json.loads(
            (Path(companion.__file__).parent.parent / "models.json").read_text()
        )["artifacts"][1]
        client = unittest.mock.AsyncMock()
        response = unittest.mock.Mock()
        response.raise_for_status.return_value.json.return_value = {
            "models": [{"name": pin["name"], "digest": pin["sha256"]}]
        }
        client.get.return_value = client.post.return_value = response
        planner = asyncio.Event()
        dialogue = asyncio.Event()
        cancelled = asyncio.Event()

        async def post(endpoint, **kw):
            if endpoint == "/api/generate":
                await planner.wait()
                return response
            dialogue.set()
            try:
                await asyncio.Future()
            finally:
                cancelled.set()

        client.post.side_effect = post
        if scenario != "planner":
            planner.set()
        recognized = "What is two plus two?" if scenario == "dialogue" else ""
        if scenario in ("mute", "terminal", "queue"):
            recognized = "Read the current discussion"
        selection = asyncio.Event()
        result = asyncio.Event()
        closed = asyncio.Event()

        order = []
        timeout = asyncio.Event()

        async def read_view(goal, *args):
            order.append(goal)
            selection.set()
            if scenario == "queue" and len(order) == 1:
                await timeout.wait()
                raise TimeoutError()
            if scenario == "terminal":
                raise TimeoutError()
            await result.wait()
            return "Verified text"

        with (
            patch.object(companion, "bind", return_value=(7, 42, 123)),
            patch.object(
                companion,
                "Target",
                return_value=SimpleNamespace(bound=(7, 42, 123), close=closed.set),
            ),
            patch.object(companion, "Navigation") as navigation,
            patch.object(companion, "verify"),
            patch.object(
                companion,
                "Model",
                return_value=SimpleNamespace(transcribe=lambda *_: recognized),
            ),
            patch.object(
                companion, "load_voice", return_value=SimpleNamespace(create=create)
            ),
            patch.object(companion.httpx, "AsyncClient", return_value=client),
            patch.object(companion.sys, "argv", ["worker", ":memory:"]),
            patch.object(
                companion.sys,
                "stdin",
                SimpleNamespace(buffer=SimpleNamespace(readline=inbox.get)),
            ),
            patch.object(
                companion, "emit", side_effect=lambda kind, **kw: events.append(kind)
            ),
        ):
            navigation.side_effect = lambda target, event, log: SimpleNamespace(
                action="reading",
                pending=asyncio.create_task(result.wait())
                if scenario in ("terminal", "queue") and not order else None,
                expected="selection",
                cancelled=threading.Event(),
                killswitch=unittest.mock.Mock(),
                event=event,
                run=read_view,
                ring=SimpleNamespace(newest=lambda: SimpleNamespace(seq=2)),
            )
            job = asyncio.create_task(companion.main())
            try:
                if scenario in ("mute", "terminal", "queue"):
                    send("bind", hwnd=7, owner=37)
                send("submit", turn="one", pcm="AAA=", rate=16000)
                if scenario == "queue":
                    await wait_for(selection.is_set)
                    send("mute")
                    recognized = "Read the second discussion"
                    send("submit", turn="two", pcm="AAA=", rate=16000)
                    await wait_for(lambda: events.count("submitted") == 2)
                    timeout.set()
                    await wait_for(lambda: "unknown" in events)
                    recognized = "Read the third discussion"
                    send("submit", turn="three", pcm="AAA=", rate=16000)
                    await wait_for(lambda: events.count("submitted") == 3)
                    self.assertEqual(len(order), 1)
                    result.set()
                    await wait_for(lambda: events.count("answer") == 2)
                    self.assertEqual(order, [
                        "Read the current discussion",
                        "Read the second discussion",
                        "Read the third discussion",
                    ])
                    return
                if scenario == "terminal":
                    await wait_for(lambda: "unknown" in events)
                    recognized = "Actually, read the other discussion"
                    send("submit", turn="two", pcm="AAA=", rate=16000,
                         focus={"task": 1, "revision": 0})
                    await wait_for(lambda: "steer" in events or "error" in events)
                    self.assertNotIn("steer", events)
                    self.assertIn("error", events)
                    return
                if scenario == "mute":
                    await wait_for(selection.is_set)
                    send("mute")
                    recognized = ""
                    send("submit", turn="boundary", pcm="AAA=", rate=16000)
                    await wait_for(lambda: "empty" in events)
                    result.set()
                    await wait_for(lambda: "answer" in events)
                    send("resume")
                    release.set()
                    send("repeat", task=1, revision=0, text="Explicit replay")
                    await wait_for(lambda: "Explicit replay" in generated)
                    self.assertEqual(generated, ["Explicit replay"])
                    return
                if scenario == "dialogue":
                    await wait_for(dialogue.is_set)
                    send("interrupt")
                    await wait_for(cancelled.is_set)
                    self.assertNotIn("dialogue", events)
                    return
                if scenario == "planner":
                    await asyncio.sleep(0.15)
                    self.assertIn("empty", events)
                    self.assertNotIn("ready", events)
                    return
                await wait_for(lambda: "empty" in events or started.is_set())
                self.assertIn("empty", events)
                send("repeat", task=1, revision=0, text="First. Obsolete.")
                await wait_for(started.is_set)
                send("interrupt")
                send("submit", turn="two", pcm="AAA=", rate=16000)
                await wait_for(lambda: events.count("empty") == 2)
                send("repeat", task=1, revision=0, text="Next.")
                release.set()
                await wait_for(lambda: "Next." in generated and "audio" in events)
                self.assertEqual(generated, ["First.", "Next."])
                self.assertEqual(events.count("audio"), 1)
            finally:
                result.set()
                if scenario == "terminal":
                    await wait_for(closed.is_set)
                planner.set()
                release.set()
                inbox.put(b"")
                await job


class Readback(unittest.IsolatedAsyncioTestCase):
    async def test_count_native_reads_including_dispatch_revalidation(self):
        bound = (7, 42, 123)
        with (
            patch.object(windows, "identity", return_value=bound),
            patch.object(windows.ui, "InitializeUIAutomationInCurrentThread"),
            patch.object(windows, "inspect", return_value="frame") as inspect,
        ):
            target = windows.Target(bound, foreground=False)
            try:
                await target.read()
                await target.read("frame", 1, threading.Event(), None)
                await target.read()
                await target.read()
                self.assertEqual(inspect.call_count, 4)
                self.assertEqual(target.reads, 4)
            finally:
                target.close()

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

            nav.target = SimpleNamespace(read=read, reads=1)
            nav.view = view
            result = await nav.decide([SimpleNamespace(name="step_done")])
            self.assertEqual(result[0].probability, ok)
        nav.prior = view.labels
        result = await nav.decide([SimpleNamespace(name="step_done")])
        self.assertEqual(result[0].probability, 0)


if __name__ == "__main__":
    unittest.main()
