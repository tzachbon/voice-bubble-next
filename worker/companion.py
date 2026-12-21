"""Private newline-delimited process transport. No listening socket or microphone."""

import asyncio
import base64
import json
import os
import re
import sys
import time
import uuid
from contextvars import ContextVar
from pathlib import Path

import httpx
import onnxruntime as ort
from freefall.audio import local_speech
from freefall.audio.local_speech import Model
from freefall.tasks import TaskStore
from operator_loop import MODEL, Navigation, check_model
from verify_models import verify
from windows_target import Target, bind


def independent_question(text):
    # Default to conversation. An incidental verb in a question is not a request
    # to operate a window. Explicit task corrections are handled before this.
    request = re.sub(
        r"^(?:(?:and|so|also|then|please|okay|ok|hey)[,\s]+)*"
        r"(?:(?:can|could|would|will) you (?:please )?)?",
        "",
        text.strip().casefold().replace("’", "'"),
    )
    action = re.match(
        r"(?:look at|show|open|read|click|select|switch|inspect|type|send|navigate|check|summari[sz]e)\b",
        request,
    )
    if action:
        return False

    # Match the whole target phrase. A noun inside a compound (e.g. a
    # message header) isn't a reference to an application.
    surface = r"(?:screen|discussion|conversation|thread|chat|channel|message|app|window|tab|view)s?"
    reference = rf"(?:this|these|that|those|my|the|your) (?:(?:current|active|selected|open|other|last|latest) )?{surface}\b"
    question = re.sub(r"^(?:tell me|find out) ", "", request)
    question = re.sub(r"(?:,? please)?[?.!]*$", "", question)
    if re.match(r"what(?:'s| is) selected\b|what changed here\b", question):
        return False
    if re.match(rf"what (?:does|did|do) {reference} (?:say|show|contain|display)\b", question):
        return False

    target = re.search(rf"\b(?:(?:in|on|from) {reference}|on screen\b)", question)
    if not target:
        return True
    qualifier = question[target.end():].strip(" ,")
    if qualifier and not re.match(
        r"(?:about|regarding|concerning|while|when|during|since|before|after|"
        r"today|yesterday|now|right now|recently|lately|last|this|over the|"
        r"in the (?:past|last))\b", qualifier
    ):
        if not (target.group().endswith("view") and qualifier.startswith(("of ", "on "))):
            return True

    # Require a request for visible state or communication content on every
    # surface. "What is ... in the chat?" alone can be a general question.
    inquiry = question[:target.start()].strip()
    if re.search(r"\b(?:discussions?|conversations?|threads?|chats?|channels?)$", target.group()):
        # Past activity in the named discussion requires evidence. Capability
        # questions and instructions about how to reply remain conversational.
        subject = r"(?!(?:.* )?(?:how|to|for|writing|advice|tips|should|could|can)\b)[\w'-]+(?: [\w'-]+)*"
        if re.fullmatch(
            rf"did {subject} (?:reply|respond|comment|post|write|change)"
            rf"|(?:has|have) {subject} (?:replied|responded|commented|posted|written|changed)"
            r"|(?:is|are|was|were|has|have) there (?:been )?(?:any )?(?:new )?"
            r"(?:messages?|updates?|posts?|repl(?:y|ies)|comments?|changes?)",
            inquiry,
        ):
            return False
    return not re.fullmatch(
        r"what(?: changed| happened| has changed|'s changed|'s happened)"
        r"|what(?:'s| is| was| are| were)(?: visible| displayed| shown| new| open| selected| happening| going on)?"
        r"|what(?:'s| is| was| are| were) (?:the )?(?:last |latest |most recent |new )?"
        r"(?:messages?|updates?|posts?|repl(?:y|ies)|comments?|changes?|news|decisions?|summary)"
        r"|what (?:is|was|were|has been|have been) (?:being )?(?:said|written|posted|discussed|decided|changed)"
        r"|what (?:did|do|does|have|has|are|is|were|was) .+? "
        r"(?:say|write|post|change|miss|saying|writing|posting|discussing|talking|said|written|posted|decided)"
        r"(?: about(?: .+)?)?"
        r"|(?:who|when) (?:wrote|said|posted|replied|responded|commented|sent)(?: .+)?",
        inquiry,
    )


async def converse(client, text):
    # Independent questions have no desktop tools or access to app observations.
    result = await client.post(
        "/api/chat",
        json={
            "model": MODEL,
            "stream": False,
            "messages": [
                {
                    "role": "system",
                    "content": "Reply to the question in a single short sentence. "
                    "You cannot inspect apps or perform actions. Do not claim to have done so.",
                },
                {"role": "user", "content": text},
            ],
            "options": {"num_predict": 80, "temperature": 0, "num_ctx": 4096},
        },
    )
    data = result.raise_for_status().json()
    await check_model(client)
    if data["model"] != MODEL or data["done_reason"] != "stop":
        raise ValueError("Incomplete reply")
    return data["message"]["content"].strip()


call_id = ContextVar("call_id", default=None)


def emit(kind, **data):
    print(
        json.dumps(
            dict(kind=kind, call=call_id.get(), at=round(time.time() * 1000), **data)
        ),
        flush=True,
    )


def load_voice():
    from kokoro_onnx import Kokoro

    folder = Path(os.environ["FREEFALL_MODELS_DIR"])
    opts = ort.SessionOptions()
    # Reserve capacity for recognition and the desktop during playback.
    opts.intra_op_num_threads = min(6, max(1, (os.cpu_count() or 2) // 2))
    engine = ort.InferenceSession(
        str(folder / "kokoro-v1.0.int8.onnx"),
        sess_options=opts,
        providers=["CPUExecutionProvider"],
    )
    return Kokoro.from_session(engine, str(folder / "voices-v1.0.bin"))


async def wait_native(pending):
    await asyncio.gather(asyncio.shield(pending), return_exceptions=True)


def prime_encoder(asr, options):
    # The pinned onnx-asr WhisperHf adapter owns this session. A single
    # encoder run initializes its buffers without decoding synthetic speech.
    import numpy as np

    if options.terminate:
        return
    try:
        encoder = asr.asr.asr._encoder
        encoder.run(None, {"input_features": np.zeros((1, 80, 3000), np.float32)}, options)
    except Exception:
        if not options.terminate:
            emit("warmup-skipped")


async def main():
    store = TaskStore(sys.argv[1], session=uuid.uuid4().hex)
    # Avoid creating and deleting a rollback journal for each Freefall event.
    # Keep full commit durability, including across an interrupted selection.
    store.db.execute("PRAGMA journal_mode=WAL").fetchone()
    store.db.execute("PRAGMA synchronous=FULL")
    # Never automatically replay a dispatch following process loss.
    for row in store.list():
        if row.status != "done":
            store.log("unknown", "Interrupted before readback", row.id)
            store.done(row.id)
    port = int(os.environ.get("VBN_PORT", "11434"))
    client = httpx.AsyncClient(
        base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=45
    )
    verify()
    # Import the shared native runtime once before starting either model loader.
    voice = asyncio.create_task(asyncio.to_thread(load_voice))

    async def warm():
        try:
            emit("warming")
            await check_model(client, "/api/tags")
            (
                await client.post(
                    "/api/generate", json={"model": MODEL, "keep_alive": "10m"}
                )
            ).raise_for_status()
            emit("planner-ready")
            return True
        except Exception:
            emit("unavailable")
            return False

    async def announce_ready():
        if not await planner:
            return
        try:
            await voice
        except Exception:
            emit("error", reason="Voice unavailable. Check the local speech files.")
            return
        emit("voice-ready")
        emit("ready")

    async def prime():
        if not turns and not bound and not muted and not priming.terminate:
            async with recognition_lock:
                await asyncio.to_thread(prime_encoder, asr, priming)
                emit("warmup-ended", interrupted=priming.terminate)

    current = None
    revisions = {}
    targets = {}
    calls = {}
    turns = set()
    speech_lock = asyncio.Lock()
    recognition_lock = asyncio.Lock()
    generation = 0
    speech_epoch = 0
    muted = False
    speaking = set()
    questions = set()
    bound = None

    def schedule(coro):
        job = asyncio.create_task(coro)
        speaking.add(job)
        job.add_done_callback(speaking.discard)

    def interrupt():
        nonlocal speech_epoch
        speech_epoch += 1
        for question in questions:
            question.cancel()

    async def answer_question(text, epoch):
        try:
            answer = await converse(client, text)
            if epoch != speech_epoch:
                return
            emit("dialogue", text=answer)
            # Synthesis has its own lock and must finish any active native call.
            schedule(speak(None, 0, answer, epoch))
        except Exception:
            if epoch == speech_epoch:
                emit(
                    "error", reason="The local companion couldn't answer that question."
                )

    async def speak(task, rev, text, epoch):
        def obsolete():
            return epoch != speech_epoch or (task and revisions.get(task) != rev)

        try:
            async with speech_lock:
                engine = await voice
                if obsolete():
                    return
                key = uuid.uuid4().hex
                chunks = re.split(r"(?<=[.!?])\s+(?=[A-Z])", text)
                emit("synthesizing", task=task, revision=rev, speech=key)
                for i, chunk in enumerate(chunks):
                    for attempt in range(2):
                        if obsolete():
                            return
                        try:
                            samples, rate = await asyncio.to_thread(
                                engine.create, chunk, voice="af_heart"
                            )
                            if len(samples) and abs(samples).max() > 0.001:
                                break
                        except Exception:
                            if attempt:
                                raise
                    else:
                        raise ValueError("Silent output")
                    if obsolete():
                        return
                    emit(
                        "audio" if task else "dialogue-audio",
                        task=task,
                        revision=rev,
                        speech=key,
                        part=i,
                        final=i == len(chunks) - 1,
                        rate=rate,
                        pcm=base64.b64encode(samples.astype("<f4").tobytes()).decode(),
                    )
        except Exception:
            if not obsolete():
                emit("silent", task=task, revision=rev)

    async def execute(task, rev, nav):
        nonlocal current
        try:
            goal = task.title + "".join(
                "\nCorrection: " + x for x in store.notes(task.id, rev)
            )
            async with asyncio.timeout(80):
                text = await nav.run(goal, store, client)
            if revisions[task.id] == rev:
                nav.event(
                    "answer",
                    text=text,
                    action=nav.action,
                    observation=nav.ring.newest().seq,
                )
                if not muted:
                    schedule(speak(task.id, rev, text, speech_epoch))
        except asyncio.CancelledError:
            return
        except Exception as error:
            reason = "Target or model unavailable. No result confirmed."
            if isinstance(error, ValueError) and str(error).startswith(
                (
                    "Missing or ambiguous",
                    "Window ",
                    "No independently",
                    "Selection ",
                    "Target changed",
                    "Local planner identity",
                )
            ):
                reason = str(error)
            nav.event("unknown" if nav.expected else "blocked", reason=reason)
        finally:
            if revisions[task.id] == rev:
                # Close revision admission before yielding. Keep the native writer
                # occupied until any already-dispatched operation has settled.
                store.done(task.id)
                if nav.pending:
                    nav.cancelled.set()
                    await wait_native(nav.pending)
                targets.pop(task.id).close()
                current = None
                advance()

    def advance():
        nonlocal current
        if current:
            return
        task = store.active()
        # Freefall may auto-activate a new submission while a terminal
        # operation settles. An older waiting goal still goes first.
        queue = store.list("queued")
        if queue and (task is None or queue[0].id < task.id):
            task = store.activate(queue[0].id)
        if task is None:
            return
        rev = revisions[task.id]
        hwnd, pid, created = targets[task.id].bound

        def event(kind, **kw):
            if revisions[task.id] == rev:
                emit(
                    kind,
                    task=task.id,
                    revision=rev,
                    target=str(hwnd),
                    pid=pid,
                    created=created,
                    **kw,
                )

        def log(kind, body):
            store.log(kind, json.dumps([rev, body]), task.id)

        nav = Navigation(targets[task.id], event, log)
        token = call_id.set(calls[task.id])
        try:
            current = (task.id, nav, asyncio.create_task(execute(task, rev, nav)))
        finally:
            call_id.reset(token)

    async def settle(key, nav, run):
        nonlocal current
        await asyncio.gather(run, return_exceptions=True)
        if nav.pending:
            await wait_native(nav.pending)
            store.log("settled_after_interrupt", str(revisions[key] - 1), key)
            emit("settled", task=key, revision=revisions[key])
        if store.get(key).status == "done":
            targets.pop(key).close()
        current = None
        advance()

    def revise(key, correction):
        nonlocal current
        task = store.get(key)
        if not task or task.status == "done":
            return
        revisions[key] += 1
        if correction:
            store.note_for(key, correction)
        else:
            store.done(key)
            if (
                not (current and current[0] == key and current[1].expected)
                and not store.db.execute(
                    "SELECT 1 FROM history WHERE task_id=? AND kind='dispatch' LIMIT 1",
                    (key,),
                ).fetchone()
            ):
                emit("no-dispatch", task=key, revision=revisions[key])
        if current and current[0] == key:
            _, nav, run = current
            nav.cancelled.set()
            nav.killswitch.trigger("revision")
            if run:
                run.cancel()
                current = (key, nav, None)
                asyncio.create_task(settle(key, nav, run))
            return
        if not correction:
            targets.pop(key).close()
        advance()

    async def process_turn(msg, call, destination, epoch):
        try:
            async with recognition_lock:
                if call != generation:
                    return
                text = await asyncio.to_thread(
                    asr.transcribe, base64.b64decode(msg["pcm"]), msg["rate"]
                )
            if call != generation:
                return
            if not text.strip():
                emit("empty")
                return
            emit("heard", text=text)
            if not await planner or call != generation:
                return
            if msg.get("steer") or text.lower().startswith(
                ("actually", "instead", "i meant")
            ):
                focus = msg.get("focus") or {}
                key = focus.get("task")
                if (
                    key not in targets
                    or store.get(key).status == "done"
                    or calls[key] != call_id.get()
                    or revisions[key] != focus.get("revision")
                ):
                    emit("error", reason="That task has already stopped.")
                    return
                emit("steer", task=key, revision=revisions[key])
                revise(key, text)
                return
            if independent_question(text):
                if epoch == speech_epoch:
                    question = asyncio.create_task(answer_question(text, epoch))
                    questions.add(question)
                    question.add_done_callback(questions.discard)
                return
            if not destination:
                emit(
                    "error",
                    reason="Focus the intended window and summon the bubble again.",
                )
                return
            target = Target(*destination)
            task = store.add(text)
            store.log("turn", msg["turn"], task.id)
            revisions[task.id] = 0
            calls[task.id] = call_id.get()
            targets[task.id] = target
            emit(
                "submitted",
                task=task.id,
                turn=msg["turn"],
                revision=0,
                title=text[:500],
                target=str(target.bound[0]),
                pid=target.bound[1],
                created=target.bound[2],
            )
            advance()
        except Exception:
            emit(
                "error",
                reason="Cannot read the target or transcribe audio. Check local setup.",
            )

    # Accept input during startup. Only model requests need the planner.
    planner = asyncio.create_task(warm())
    # Keep stdin buffered until the recognizer can consume audio. A concurrent
    # blocking Windows pipe read during native imports can stall initialization.
    try:
        if (os.cpu_count() or 1) >= 12:
            local_speech.THREADS = 6
        asr = await asyncio.to_thread(Model, "whisper:small")
        emit("asr-ready")
    except Exception:
        emit("unavailable")
        await client.aclose()
        return
    priming = ort.RunOptions()
    ready = asyncio.create_task(announce_ready())
    inputs = set()
    while line := await asyncio.to_thread(sys.stdin.buffer.readline):
        msg = json.loads(line)
        call_id.set(msg["call"])
        if msg["op"] in ("submit", "end", "mute"):
            priming.terminate = True
        if msg["op"] == "prime":
            warmup = asyncio.create_task(prime())
            inputs.add(warmup)
            warmup.add_done_callback(inputs.discard)
        elif msg["op"] == "bind":
            bound = None
            try:
                capture, bubble = msg.get("capture"), msg.get("bubble")
                window = bind(msg["hwnd"], msg["owner"], capture, bubble)
                bound = (window, capture is not None, bubble)
                emit("target", target=window[0])
            except Exception:
                emit("error", reason="Focus the target window, then use the shortcut.")
        elif msg["op"] == "interrupt":
            interrupt()
        elif msg["op"] == "mute":
            muted = True
            interrupt()
        elif msg["op"] == "resume":
            muted = False
        elif msg["op"] == "end":
            generation += 1
            muted = False
            # Do not cancel a native inference thread and prematurely release its lock.
            interrupt()
            bound = None
            turns.clear()
            for key in list(targets):
                revise(key, None)
        elif msg["op"] == "cancel":
            revise(msg["task"], None)
        elif msg["op"] == "repeat":
            revisions.setdefault(msg["task"], msg["revision"])
            schedule(speak(msg["task"], msg["revision"], msg["text"], speech_epoch))
        elif msg["op"] == "submit" and msg["turn"] not in turns:
            turns.add(msg["turn"])
            work = asyncio.create_task(
                process_turn(msg, generation, bound, speech_epoch)
            )
            inputs.add(work)
            work.add_done_callback(inputs.discard)
    await ready
    await client.aclose()
    store.close()


if __name__ == "__main__":
    asyncio.run(main())
