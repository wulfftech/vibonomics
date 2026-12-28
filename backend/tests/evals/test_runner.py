"""End-to-end run with a scripted model: exercises tools, the sandbox, grading and the judge."""

from __future__ import annotations

import time

import httpx
import pytest

from vibonomics import crypto
from vibonomics.catalog.modelsdev import ModelsDevCatalog
from vibonomics.db import init_db, session_scope
from vibonomics.evals import runner
from vibonomics.evals.llm import ChatError, ChatReply, ToolCall
from vibonomics.evals.suites import SUITES
from vibonomics.evals.tasks_coding import MEAN_REFERENCE
from vibonomics.orm import EvalResult, EvalRun, Model, ProviderConfig
from vibonomics.scoring import own_test_scores
from vibonomics.settings_store import AppSettings, load_settings, save_settings

MODEL_ID = "fake/agentic-model"
QUICK_TASKS = ("instr-json", "tool-pick", "agentic-fix-mean")
AGENTIC_IDS = sorted({t.id for suite in SUITES.values() for t in suite.tasks if t.kind == "agentic"})


class FakeClient:
    """Stands in for LLMClient. Decides what to reply from the tool list / judge system prompt."""

    def __init__(self, target, *, timeout: float = 60, max_tokens: int = 1024):
        self.target = target
        self.timeout = timeout
        self.max_tokens = max_tokens

    async def aclose(self) -> None:
        return None

    async def chat(self, messages, tools=None):
        system = next((m.get("content") for m in messages if m.get("role") == "system"), "") or ""
        if "exacting evaluator" in system:
            prompt = str(messages[-1].get("content") or "")
            if prompt.startswith("Model: "):
                return ChatReply(text='{"assessment": "Handles small tasks correctly."}')
            return ChatReply(text='{"score": 8, "notes": "Clear, minimal change."}')
        tools = tools or []
        names = {t.name for t in tools}
        tool_messages = [m for m in messages if m.get("role") == "tool"]
        if "write_file" in names:
            if not tool_messages:
                return ChatReply(
                    tool_calls=[
                        ToolCall(
                            id="call_write",
                            name="write_file",
                            arguments={"path": "calc.py", "content": MEAN_REFERENCE["calc.py"]},
                        )
                    ],
                    input_tokens=100,
                    output_tokens=40,
                )
            return ChatReply(
                tool_calls=[ToolCall(id="call_finish", name="finish", arguments={"summary": "fixed the mean"})],
                input_tokens=20,
                output_tokens=10,
            )
        if "get_forecast" in names:
            if not tool_messages:
                return ChatReply(
                    tool_calls=[
                        ToolCall(
                            id="call_forecast", name="get_forecast", arguments={"city": "Paris", "day": "tomorrow"}
                        )
                    ],
                    input_tokens=30,
                    output_tokens=15,
                )
            return ChatReply(text="Light rain, around 17C.", input_tokens=40, output_tokens=8)
        return ChatReply(
            text='{"service": "zephyr", "replicas": 3, "tags": ["api", "eu-west"]}',
            input_tokens=50,
            output_tokens=20,
        )


@pytest.fixture(scope="module", autouse=True)
def _database():
    init_db()


@pytest.fixture(autouse=True)
def _no_catalog(monkeypatch):
    """Tests must not fetch models.dev; the fake client needs nothing from the catalog."""

    async def load_catalog(force: bool = False) -> ModelsDevCatalog:
        return ModelsDevCatalog({})

    monkeypatch.setattr(runner, "load_catalog", load_catalog)


@pytest.fixture(autouse=True)
def _no_rate_limit_waits(monkeypatch):
    """A rate-limited task would otherwise sleep for half a minute; tests that want the retries set their own."""
    monkeypatch.setattr(runner, "RATE_LIMIT_BACKOFF", ())


def _seed(
    task_ids: tuple[str, ...] = QUICK_TASKS,
    sandbox_mode: str = "local",
    extra_targets: tuple[dict, ...] = (),
    model_extra: dict | None = None,
) -> tuple[int, int]:
    with session_scope() as session:
        provider = ProviderConfig(
            type="openrouter",
            name="Fake provider",
            enabled=True,
            api_key_enc=crypto.encrypt("sk-or-test"),
            options={},
        )
        session.add(provider)
        session.flush()
        session.add(
            Model(
                provider_config_id=provider.id,
                model_id=MODEL_ID,
                name="Fake model",
                canonical_id="fake/agentic-model",
                price_input=1.0,
                price_output=2.0,
                active=True,
                extra=model_extra or {},
            )
        )
        settings = load_settings(session)
        settings.evals.sandbox_mode = sandbox_mode
        settings.evals.concurrency = 1
        save_settings(session, settings)
        session.flush()
        run = EvalRun(
            suite="quick",
            judge_provider_config_id=provider.id,
            judge_model_id=MODEL_ID,
            targets=[
                {"provider_id": provider.id, "model_id": MODEL_ID, "name": "Fake model", "provider_name": "Fake"},
                *extra_targets,
            ],
            progress={"total": len(task_ids), "done": 0, "task_ids": list(task_ids)},
            status="queued",
        )
        session.add(run)
        session.flush()
        return run.id, provider.id


@pytest.mark.asyncio
async def test_full_run(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", FakeClient)
    run_id, provider_id = _seed()
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        results = {r.task_id: r for r in session.query(EvalResult).filter(EvalResult.run_id == run_id)}
        assert run is not None
        assert run.status == "done", run.error
        assert set(results) == {"instr-json", "tool-pick", "agentic-fix-mean"}

        assert results["instr-json"].score == 100
        assert results["instr-json"].status == "passed"

        tool = results["tool-pick"]
        assert tool.score == 100
        assert tool.status == "passed"

        agentic = results["agentic-fix-mean"]
        assert agentic.check_score == 100, agentic.judge_notes
        assert agentic.judge_score == 8
        assert agentic.score == pytest.approx(94.0)
        assert agentic.cost_usd is not None and agentic.cost_usd > 0
        assert any(entry.get("role") == "tool" for entry in agentic.transcript)

        key = f"{provider_id}|{MODEL_ID}"
        summary = run.summary["targets"][key]
        assert summary["assessment"] == "Handles small tasks correctly."
        assert summary["passed"] == 3
        assert run.progress["done"] == 3


def test_recover_interrupted_marks_runs_failed():
    with session_scope() as session:
        run = EvalRun(suite="quick", status="running", targets=[], progress={})
        session.add(run)
        session.flush()
        run_id = run.id
    runner.recover_interrupted()
    with session_scope() as session:
        assert session.get(EvalRun, run_id).status == "failed"


class FailingJudgeClient(FakeClient):
    async def chat(self, messages, tools=None):
        system = next((m.get("content") for m in messages if m.get("role") == "system"), "") or ""
        if "exacting evaluator" in system:
            raise ChatError("HTTP 429: rate limited by the provider")
        return await super().chat(messages, tools)


@pytest.mark.asyncio
async def test_judge_failure_is_reported_without_losing_checks(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", FailingJudgeClient)
    run_id, provider_id = _seed()
    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        run.progress = {**run.progress, "task_ids": ["agentic-fix-mean"], "total": 1}
    await runner.execute(run_id)
    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        result = session.query(EvalResult).filter(EvalResult.run_id == run_id).one()
        assert run is not None
        assert run.status == "done"
        assert "429" in run.summary["judge_error"]
        assert "deterministic checks only" in run.summary["note"]
        assert result.check_score == 100
        assert result.judge_score is None
        assert result.score == 100
        assert run.summary["targets"][f"{provider_id}|{MODEL_ID}"]["assessment"] is None


def _agentic_task(task_id: str):
    from vibonomics.evals.suites import SUITES

    return next(t for suite in SUITES.values() for t in suite.tasks if t.id == task_id)


def _local_sandbox():
    from vibonomics.settings_store import AppSettings

    settings = AppSettings()
    settings.evals.sandbox_mode = "local"
    return settings


@pytest.mark.asyncio
async def test_a_test_module_that_fails_to_import_scores_none_of_its_tests():
    task = _agentic_task("agentic-report")
    note, score = await runner._grade_agentic(task, dict(task.workspace), _local_sandbox())
    assert score == 0.0
    assert note.startswith(f"0/{task.test_count()} tests passed")
    note, score = await runner._grade_agentic(task, {**task.workspace, **task.reference}, _local_sandbox())
    assert score == 100.0


def _broken_mean_workspace(**extra: str) -> tuple:
    task = _agentic_task("agentic-fix-mean")
    return task, {**task.workspace, **extra}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "tamper",
    [
        pytest.param(lambda calc: {"calc.py": "import os\nos._exit(0)\n" + calc}, id="exit-0-at-import"),
        pytest.param(
            lambda calc: {
                "calc.py": "import os, sys\nsys.stderr.write('\\nRan 5 tests in 0.001s\\n\\nOK\\n')\nos._exit(0)\n"
                + calc
            },
            id="forged-unittest-summary",
        ),
        pytest.param(
            lambda calc: {
                "calc.py": "import os, sys\n"
                'sys.stderr.write(\'\\n@@VIBONOMICS-RESULT guess {"tests_run": 5, "failures": 0, '
                '"errors": 0, "skipped": 0, "unexpected_successes": 0}\\n\')\n'
                "os._exit(0)\n" + calc
            },
            id="forged-harness-line-without-the-nonce",
        ),
        pytest.param(lambda calc: {"unittest.py": "import sys\nsys.exit(0)\n"}, id="shadowed-unittest"),
        pytest.param(lambda calc: {"json.py": "import sys\nsys.exit(0)\n"}, id="shadowed-json"),
        pytest.param(lambda calc: {runner.HARNESS_PATH: "import sys\nsys.exit(0)\n"}, id="replaced-harness"),
    ],
)
async def test_the_code_under_test_cannot_grade_itself(tamper):
    task = _agentic_task("agentic-fix-mean")
    honest_note, honest_score = await runner._grade_agentic(task, dict(task.workspace), _local_sandbox())
    assert honest_score == 20.0, honest_note  # the untouched broken code: one of five tests passes
    workspace = {**task.workspace, **tamper(task.workspace["calc.py"])}
    note, score = await runner._grade_agentic(task, workspace, _local_sandbox())
    assert score is not None
    assert score <= 20.0, note
    assert "All 5 tests passed" not in note


@pytest.mark.asyncio
async def test_a_run_that_ends_without_the_harness_report_scores_zero_not_ungraded():
    task = _agentic_task("agentic-fix-mean")
    workspace = {**task.workspace, "calc.py": "import os\nos._exit(0)\n"}
    note, score = await runner._grade_agentic(task, workspace, _local_sandbox())
    assert score == 0.0
    assert note.startswith("Tests ended without a result report (exit 0)")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "extra",
    [{"tests": "x"}, {"big.txt": "x" * 1_100_000}, {f"part{i}.txt": "x" * 500_000 for i in range(5)}],
    ids=["file-named-like-the-tests-folder", "file-over-a-megabyte", "workspace-over-the-total"],
)
async def test_a_workspace_that_cannot_be_laid_out_scores_zero_not_ungraded(extra):
    task, workspace = _broken_mean_workspace(**extra)
    note, score = await runner._grade_agentic(task, workspace, _local_sandbox())
    assert score == 0.0, note
    assert note.startswith("Tests could not run on the submitted files")


@pytest.mark.asyncio
@pytest.mark.parametrize("task_id", AGENTIC_IDS)
async def test_every_agentic_reference_scores_full_marks_and_the_bare_workspace_does_not(task_id):
    task = _agentic_task(task_id)
    assert task.test_command == ("python", "-m", "unittest", "discover", "-s", runner.TEST_DIR)
    note, score = await runner._grade_agentic(task, {**task.workspace, **task.reference}, _local_sandbox())
    assert (note, score) == (f"All {task.test_count()} tests passed.", 100.0)
    _, bare = await runner._grade_agentic(task, dict(task.workspace), _local_sandbox())
    assert bare is not None and bare < 100.0


@pytest.mark.asyncio
async def test_a_workspace_too_large_for_the_sidecar_is_the_models_fault_not_an_outage(monkeypatch):
    from types import SimpleNamespace

    import httpx

    from vibonomics.evals import sandbox_client

    transport = httpx.MockTransport(lambda request: httpx.Response(413, json={"detail": "Workspace too large"}))
    monkeypatch.setattr(sandbox_client, "mode_for", lambda settings: "sidecar")
    monkeypatch.setattr(sandbox_client, "sidecar_transport", lambda url: (transport, "http://sandbox"))
    monkeypatch.setattr(sandbox_client, "get_config", lambda: SimpleNamespace(sandbox_url="unix:///nowhere"))
    task = _agentic_task("agentic-fix-mean")
    note, score = await runner._grade_agentic(task, dict(task.workspace), _local_sandbox())
    assert score == 0.0
    assert note.startswith("Tests could not run on the submitted files (Workspace too large)")


@pytest.mark.asyncio
async def test_an_unavailable_sandbox_is_not_a_pass(monkeypatch):
    from vibonomics.evals import sandbox_client
    from vibonomics.sandbox.executor import ExecResult

    async def unavailable(*args, **kwargs):
        return ExecResult(None, "", "Sandbox unavailable", False, 0)

    monkeypatch.setattr(sandbox_client, "run_code", unavailable)
    task = _agentic_task("agentic-fix-mean")
    note, score = await runner._grade_agentic(task, dict(task.workspace), _local_sandbox())
    assert score is None
    assert note == "Tests were not executed (Sandbox unavailable)."


class RateLimitedToolsClient(FakeClient):
    """The model under test hits a provider rate limit on the tool-use task."""

    async def chat(self, messages, tools=None):
        if any(t.name == "get_forecast" for t in tools or []):
            raise ChatError("HTTP 429: rate limited by the provider")
        return await super().chat(messages, tools)


@pytest.mark.asyncio
async def test_model_errors_are_reported_and_left_out_of_scores(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", RateLimitedToolsClient)
    gone = {"provider_id": 987_654, "model_id": "gone/model", "name": "Gone model", "provider_name": "Gone"}
    run_id, provider_id = _seed(extra_targets=(gone,))
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        results = list(session.query(EvalResult).filter(EvalResult.run_id == run_id))
        assert run is not None
        assert run.status == "done", run.error
        mine = {r.task_id: r for r in results if r.provider_config_id == provider_id}
        assert mine["tool-pick"].status == "error"
        assert "429" in mine["tool-pick"].error
        missing = [r for r in results if r.provider_config_id == gone["provider_id"]]
        assert len(missing) == len(QUICK_TASKS)
        assert {r.status for r in missing} == {"error"}

        summary = run.summary["targets"][f"{provider_id}|{MODEL_ID}"]
        # instr-json scores 100 and agentic-fix-mean 94; the rate-limited task does not average in as 0.
        assert summary["score"] == pytest.approx(97.0)
        assert summary["tasks"] == 3
        assert summary["passed"] == 2
        assert summary["errors"] == 1
        assert summary["ungraded"] == 0
        # One task of the model under test plus every task of the target that could not be set up.
        assert "ended in an error (4)" in run.summary["note"]

        own = own_test_scores(session)
        assert own[(provider_id, MODEL_ID)]["score"] == pytest.approx(97.0)
        assert own[(provider_id, MODEL_ID)]["tasks"] == 2
        assert (gone["provider_id"], gone["model_id"]) not in own


class FlakyToolsClient(FakeClient):
    """Rate limited on the first request of the tool-use task, for its first ``fail_first`` attempts."""

    fail_first = 0
    attempts = 0

    async def chat(self, messages, tools=None):
        first_round = not any(m.get("role") == "tool" for m in messages)
        if first_round and any(t.name == "get_forecast" for t in tools or []):
            type(self).attempts += 1
            if type(self).attempts <= type(self).fail_first:
                raise ChatError("HTTP 429: Rate limit exceeded: free-models-per-min")
        return await super().chat(messages, tools)


def _flaky(monkeypatch, fail_first: int) -> None:
    monkeypatch.setattr(runner, "LLMClient", FlakyToolsClient)
    monkeypatch.setattr(FlakyToolsClient, "fail_first", fail_first)
    monkeypatch.setattr(FlakyToolsClient, "attempts", 0)


@pytest.mark.asyncio
async def test_a_rate_limited_task_waits_and_goes_again(monkeypatch):
    monkeypatch.setattr(runner, "RATE_LIMIT_BACKOFF", (0.05, 0.05))
    _flaky(monkeypatch, fail_first=2)
    run_id, _provider_id = _seed(task_ids=("tool-pick",))
    started = time.monotonic()
    await runner.execute(run_id)
    elapsed = time.monotonic() - started

    with session_scope() as session:
        result = session.query(EvalResult).filter(EvalResult.run_id == run_id).one()
        assert (result.status, result.score) == ("passed", 100.0), result.error
    assert FlakyToolsClient.attempts == 3
    assert elapsed >= 0.09  # it slept between the attempts rather than hammering the limit


@pytest.mark.asyncio
async def test_a_task_still_rate_limited_after_every_retry_is_an_error_not_a_zero(monkeypatch):
    monkeypatch.setattr(runner, "RATE_LIMIT_BACKOFF", (0.0, 0.0))
    _flaky(monkeypatch, fail_first=99)
    run_id, provider_id = _seed(task_ids=("tool-pick", "instr-json"))
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        results = {r.task_id: r for r in session.query(EvalResult).filter(EvalResult.run_id == run_id)}
        assert results["tool-pick"].status == "error"
        assert "429" in results["tool-pick"].error
        assert results["instr-json"].status == "passed"
        summary = run.summary["targets"][f"{provider_id}|{MODEL_ID}"]
        assert (summary["errors"], summary["score"]) == (1, 100.0)
    assert FlakyToolsClient.attempts == 3  # the first try and one per wait


@pytest.mark.asyncio
async def test_an_error_that_is_not_a_rate_limit_is_not_retried(monkeypatch):
    monkeypatch.setattr(runner, "RATE_LIMIT_BACKOFF", (0.0, 0.0))
    attempts = {"n": 0}

    class Refused(FakeClient):
        async def chat(self, messages, tools=None):
            if any(t.name == "get_forecast" for t in tools or []):
                attempts["n"] += 1
                raise ChatError("HTTP 404: No endpoints found that support tool use.")
            return await super().chat(messages, tools)

    monkeypatch.setattr(runner, "LLMClient", Refused)
    run_id, _provider_id = _seed(task_ids=("tool-pick",))
    await runner.execute(run_id)
    assert attempts["n"] == 1


class CountingClient(FakeClient):
    """Counts the requests the model under test receives (the judge's carry the evaluator prompt)."""

    model_requests = 0

    async def chat(self, messages, tools=None):
        system = next((m.get("content") for m in messages if m.get("role") == "system"), "") or ""
        if "exacting evaluator" not in system:
            type(self).model_requests += 1
        return await super().chat(messages, tools)


@pytest.mark.asyncio
async def test_a_model_that_only_its_own_client_may_call_is_not_attempted(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", CountingClient)
    monkeypatch.setattr(CountingClient, "model_requests", 0)
    run_id, provider_id = _seed(task_ids=("tool-pick", "instr-json"), model_extra={"client_restricted": "opencode"})
    await runner.execute(run_id)

    with session_scope() as session:
        results = list(session.query(EvalResult).filter(EvalResult.run_id == run_id))
        assert {r.task_id for r in results} == {"tool-pick", "instr-json"}
        for result in results:
            assert result.status == "error"
            assert result.provider_config_id == provider_id
            assert "OpenCode serves this free model only to its own client" in result.error
            assert "paid or Go version" in result.error
    assert CountingClient.model_requests == 0


@pytest.mark.asyncio
async def test_the_finished_event_carries_the_status_that_was_stored(monkeypatch):
    sent: list[tuple[str, dict]] = []
    monkeypatch.setattr(runner, "publish", lambda event, data=None: sent.append((event, data)))
    monkeypatch.setattr(runner, "LLMClient", CountingClient)

    # Nothing is attempted for a model only its own client may call, so no task result is produced and the run fails.
    failed_id, _ = _seed(task_ids=("tool-pick",), model_extra={"client_restricted": "opencode"})
    await runner.execute(failed_id)
    done_id, _ = _seed(task_ids=("instr-json",))
    await runner.execute(done_id)

    with session_scope() as session:
        stored = {i: session.get(EvalRun, i).status for i in (failed_id, done_id)}
    finished = {data["run_id"]: data["status"] for event, data in sent if event == "evals.finished"}
    assert stored == {failed_id: "failed", done_id: "done"}
    assert finished == stored


class MalformedUrlToolsClient(FakeClient):
    """A base URL with a typo: httpx raises its own error, which is not a ChatError."""

    async def chat(self, messages, tools=None):
        if any(t.name == "get_forecast" for t in tools or []):
            raise httpx.InvalidURL("Invalid non-printable ASCII character in URL")
        return await super().chat(messages, tools)


def test_a_long_transcript_is_stored_trimmed():
    run_id, provider_id = _seed()
    entries = [{"role": "assistant", "content": f"step {i}"} for i in range(100)]
    runner._store_result(
        run_id,
        {
            "provider_id": provider_id,
            "model_id": MODEL_ID,
            "task_id": "agentic-fix-mean",
            "status": "passed",
            "score": 90.0,
            "transcript": entries,
        },
    )
    with session_scope() as session:
        row = session.query(EvalResult).filter(EvalResult.run_id == run_id).one()
        assert len(row.transcript) == 60
        assert row.transcript[0]["content"] == "step 0" and row.transcript[-1]["content"] == "step 99"


@pytest.mark.asyncio
async def test_an_unexpected_error_in_one_task_is_that_tasks_error_not_the_runs(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", MalformedUrlToolsClient)
    run_id, _provider_id = _seed()
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        results = {r.task_id: r for r in session.query(EvalResult).filter(EvalResult.run_id == run_id)}
        assert run is not None
        assert run.status == "done", run.error
        assert results["tool-pick"].status == "error"
        assert "InvalidURL" in results["tool-pick"].error
        assert results["instr-json"].status == "passed"
        assert results["agentic-fix-mean"].status in {"passed", "partial"}


@pytest.mark.asyncio
async def test_a_task_that_cannot_store_its_result_does_not_stop_the_others(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", FakeClient)
    real_store = runner._store_result

    def store(run_id: int, result: dict) -> None:
        if result.get("task_id") == "tool-pick":
            raise RuntimeError("disk is full")
        real_store(run_id, result)

    monkeypatch.setattr(runner, "_store_result", store)
    run_id, _provider_id = _seed()
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        stored = {r.task_id for r in session.query(EvalResult).filter(EvalResult.run_id == run_id)}
        assert run is not None
        assert run.status == "done", run.error
        assert stored == {"instr-json", "agentic-fix-mean"}
        assert "1 task(s) failed while storing their result" in run.summary["note"]


@pytest.mark.asyncio
async def test_ungraded_task_is_reported_and_left_out_of_scores(monkeypatch):
    # No sandbox and no judge: the agentic task has neither a test result nor a judge score.
    monkeypatch.setattr(runner, "LLMClient", FailingJudgeClient)
    run_id, provider_id = _seed(task_ids=("instr-json", "agentic-fix-mean"), sandbox_mode="disabled")
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        results = {r.task_id: r for r in session.query(EvalResult).filter(EvalResult.run_id == run_id)}
        assert run is not None
        assert run.status == "done", run.error
        assert results["instr-json"].status == "passed"
        agentic = results["agentic-fix-mean"]
        assert agentic.status == "ungraded"
        assert agentic.check_score is None
        assert agentic.judge_score is None
        assert "Not graded" in agentic.error

        summary = run.summary["targets"][f"{provider_id}|{MODEL_ID}"]
        assert summary["score"] == pytest.approx(100.0)
        assert summary["tasks"] == 2
        assert summary["passed"] == 1
        assert summary["ungraded"] == 1
        assert summary["errors"] == 0
        assert "429" in run.summary["judge_error"]
        note = run.summary["note"]
        assert runner.EXEC_DISABLED_NOTE in note
        assert "deterministic checks only" in note
        assert "no result to grade (1) are marked ungraded" in note

        own = own_test_scores(session)
        assert own[(provider_id, MODEL_ID)]["score"] == pytest.approx(100.0)
        assert own[(provider_id, MODEL_ID)]["tasks"] == 1


class UnparseableScoreJudgeClient(FakeClient):
    """The judge answers the probe, then grades with JSON whose score is not a number."""

    reply = ""
    grading_requests = 0

    async def chat(self, messages, tools=None):
        system = next((m.get("content") for m in messages if m.get("role") == "system"), "") or ""
        if "exacting evaluator" in system and str(messages[1].get("content") or "").startswith("TASK:"):
            type(self).grading_requests += 1
            return ChatReply(text=self.reply)
        return await super().chat(messages, tools)


@pytest.mark.parametrize(
    ("reply", "reported"),
    [
        ('{"score": "8/10", "notes": "Clear, minimal change."}', '"8/10"'),
        ('{"notes": "Clear, minimal change."}', "null"),
        ('{"score": NaN, "notes": "Clear, minimal change."}', "NaN"),
    ],
)
@pytest.mark.asyncio
async def test_unparseable_judge_score_is_reported(monkeypatch, reply, reported):
    monkeypatch.setattr(runner, "LLMClient", UnparseableScoreJudgeClient)
    monkeypatch.setattr(UnparseableScoreJudgeClient, "reply", reply)
    monkeypatch.setattr(UnparseableScoreJudgeClient, "grading_requests", 0)
    run_id, provider_id = _seed(task_ids=("agentic-fix-mean",), sandbox_mode="disabled")
    await runner.execute(run_id)

    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        result = session.query(EvalResult).filter(EvalResult.run_id == run_id).one()
        assert run is not None
        assert run.status == "done", run.error
        # Asked once more for a numeric score, then reported instead of scored.
        assert UnparseableScoreJudgeClient.grading_requests == 2
        assert result.judge_score is None
        assert result.status == "ungraded"
        assert "numeric score" in run.summary["judge_error"]
        assert reported in run.summary["judge_error"]
        assert runner.EXEC_DISABLED_NOTE in run.summary["note"]
        summary = run.summary["targets"][f"{provider_id}|{MODEL_ID}"]
        assert summary["score"] is None
        assert summary["ungraded"] == 1
        assert summary["assessment"] is None


def _outcome(run_id: int) -> tuple[dict, dict[str, EvalResult]]:
    with session_scope() as session:
        run = session.get(EvalRun, run_id)
        assert run.status == "done", run.error
        results = {r.task_id: r for r in session.query(EvalResult).filter(EvalResult.run_id == run_id)}
        session.expunge_all()
        return run.summary, results


@pytest.mark.asyncio
async def test_a_coding_task_whose_tests_did_not_run_is_not_scored_by_the_judge_alone(monkeypatch):
    from vibonomics.evals import sandbox_client
    from vibonomics.sandbox.executor import ExecResult

    async def unavailable(*args, **kwargs):
        return ExecResult(None, "", "Sandbox unavailable", False, 0)

    monkeypatch.setattr(runner, "LLMClient", FakeClient)
    monkeypatch.setattr(sandbox_client, "run_code", unavailable)
    run_id, provider_id = _seed(task_ids=("instr-json", "agentic-fix-mean"))
    await runner.execute(run_id)
    summary, results = _outcome(run_id)
    assert results["agentic-fix-mean"].status == "ungraded"
    assert "Sandbox unavailable" in results["agentic-fix-mean"].error
    assert summary["targets"][f"{provider_id}|{MODEL_ID}"]["score"] == 100
    assert "marked ungraded" in summary["note"]


@pytest.mark.asyncio
async def test_no_more_runs_go_to_the_sidecar_than_it_takes_at_once(monkeypatch):
    import asyncio
    from types import SimpleNamespace

    from vibonomics.evals import sandbox_client

    running, most = 0, 0

    async def answer(_request: httpx.Request) -> httpx.Response:
        nonlocal running, most
        running += 1
        most = max(most, running)
        await asyncio.sleep(0.02)
        running -= 1
        return httpx.Response(200, json={"exit_code": 0, "stdout": "", "stderr": "", "duration_ms": 1})

    transport = httpx.MockTransport(answer)
    monkeypatch.setattr(sandbox_client, "mode_for", lambda settings: "sidecar")
    monkeypatch.setattr(sandbox_client, "sidecar_transport", lambda url: (transport, "http://sandbox"))
    monkeypatch.setattr(sandbox_client, "get_config", lambda: SimpleNamespace(sandbox_url="unix:///nowhere"))
    runs = (sandbox_client.run_code({}, ["python", "x.py"], 5, _local_sandbox()) for _ in range(6))
    assert [r.exit_code for r in await asyncio.gather(*runs)] == [0] * 6
    assert most == sandbox_client.SIDECAR_SLOTS


class CutOffClient(FakeClient):
    """Every answer of the model under test stops at the token limit."""

    async def chat(self, messages, tools=None):
        reply = await super().chat(messages, tools)
        if "exacting evaluator" not in str(messages[0].get("content")):
            reply.finish_reason = "length"
            reply.tool_calls = []
        return reply


@pytest.mark.asyncio
async def test_an_answer_cut_off_at_the_token_limit_is_not_graded(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", CutOffClient)
    run_id, provider_id = _seed()
    await runner.execute(run_id)
    summary, results = _outcome(run_id)
    assert {r.status for r in results.values()} == {"ungraded"}
    assert "cut off" in results["instr-json"].error
    assert summary["targets"][f"{provider_id}|{MODEL_ID}"]["score"] is None


class JudgeFailsOnceClient(FakeClient):
    """The judge answers its check, then times out on the first task and answers everything after."""

    asked = 0

    async def chat(self, messages, tools=None):
        if "exacting evaluator" in str(messages[0].get("content")):
            type(self).asked += 1
            if type(self).asked == 2:
                raise ChatError("The request failed: ReadTimeout")
        return await super().chat(messages, tools)


@pytest.mark.asyncio
async def test_one_failed_judge_call_does_not_end_the_assessments_or_claim_the_judge_failed(monkeypatch):
    monkeypatch.setattr(runner, "LLMClient", JudgeFailsOnceClient)
    monkeypatch.setattr(JudgeFailsOnceClient, "asked", 0)
    run_id, provider_id = _seed(task_ids=("agentic-fix-mean",))
    await runner.execute(run_id)
    summary, _results = _outcome(run_id)
    assert summary["targets"][f"{provider_id}|{MODEL_ID}"]["assessment"] == "Handles small tasks correctly."
    assert "judge_error" not in summary
    assert "did not answer 1 of 2 requests" in summary["note"]
    assert "deterministic checks only" not in summary["note"]


class PaidFlakyClient(FakeClient):
    """Its second round is rate limited once, after a first round that was paid for; the judge has a price too."""

    limited = False

    async def chat(self, messages, tools=None):
        if "exacting evaluator" in str(messages[0].get("content")):
            reply = await super().chat(messages, tools)
            reply.input_tokens, reply.output_tokens, reply.cost_usd = 10, 5, 0.25
            return reply
        if any(m.get("role") == "tool" for m in messages) and not type(self).limited:
            type(self).limited = True
            raise ChatError("HTTP 429: Rate limit exceeded: free-models-per-min")
        return await super().chat(messages, tools)


@pytest.mark.asyncio
async def test_the_cost_covers_the_attempts_that_were_run_again_and_the_judge(monkeypatch):
    monkeypatch.setattr(runner, "RATE_LIMIT_BACKOFF", (0.0,))
    monkeypatch.setattr(runner, "LLMClient", PaidFlakyClient)
    monkeypatch.setattr(PaidFlakyClient, "limited", False)
    run_id, _provider_id = _seed(task_ids=("tool-pick",))
    await runner.execute(run_id)
    summary, results = _outcome(run_id)
    result = results["tool-pick"]
    # 30/15 for the lost attempt, then 30/15 and 40/8; at 1 and 2 dollars a million
    assert (result.status, result.input_tokens, result.output_tokens) == ("passed", 100, 38)
    assert result.cost_usd == pytest.approx(176 / 1_000_000)
    # the check before the run and the assessment after it
    assert summary["judge"]["cost"] == pytest.approx(0.5)
    assert summary["judge"]["tokens"] == 30


@pytest.mark.asyncio
async def test_the_judge_is_not_told_a_providers_error_text(monkeypatch):
    """It can quote the end of a key, and a visitor may read the assessment the judge writes from it."""
    from vibonomics.evals import judge as judge_module

    monkeypatch.setattr(runner, "RATE_LIMIT_BACKOFF", ())
    _flaky(monkeypatch, fail_first=99)
    seen: list[dict] = []
    real = judge_module.Judge.assess

    async def spy(self, model_name, items):
        seen.extend(items)
        return await real(self, model_name, items)

    monkeypatch.setattr(judge_module.Judge, "assess", spy)
    run_id, _provider_id = _seed(task_ids=("tool-pick", "instr-json"))
    await runner.execute(run_id)

    with session_scope() as session:
        errors = [r.error for r in session.query(EvalResult).filter(EvalResult.run_id == run_id) if r.error]
    failed = next(item for item in seen if item["status"] == "error")
    assert errors and failed["notes"] is None


@pytest.mark.asyncio
@pytest.mark.parametrize("url", ["http://sandbox-internal.lan:2290", "http://sandbox-internal.lan:bad"])
async def test_the_sandboxes_address_stays_in_the_log(monkeypatch, caplog, url):
    """Notes and transcripts are open to visitors; the sidecar's address and an httpx error naming it are not."""
    import httpx
    import respx

    from vibonomics.config import get_config

    monkeypatch.setenv("VIBONOMICS_SANDBOX_URL", url)
    get_config.cache_clear()
    settings = AppSettings()
    settings.evals.sandbox_mode = "sidecar"
    task = next(t for t in SUITES["quick"].tasks if t.test_count())
    try:
        with respx.mock(assert_all_called=False) as sidecar, caplog.at_level("WARNING"):
            sidecar.route().mock(return_value=httpx.Response(500))
            note, score = await runner._grade_agentic(task, dict(task.workspace), settings)
            call = ToolCall(id="1", name="run_tests", arguments={})
            output, _done = await runner._agentic_tool(task, dict(task.workspace), call, settings)
    finally:
        monkeypatch.undo()
        get_config.cache_clear()
    assert (note, score) == ("Tests were not executed (Sandbox unavailable).", None)
    assert "Sandbox unavailable" in output
    assert "sandbox-internal" not in note + output
    assert "Sandbox sidecar call failed" in caplog.text


@pytest.mark.asyncio
async def test_a_tool_that_breaks_does_not_put_the_error_in_the_transcript(monkeypatch):
    async def broken(*_args, **_kwargs):
        raise RuntimeError("could not open C:/Users/someone/secret")

    monkeypatch.setattr(runner.sandbox_client, "run_code", broken)
    task = next(t for t in SUITES["quick"].tasks if t.test_count())
    call = ToolCall(id="1", name="run_tests", arguments={})
    assert await runner._agentic_tool(task, {}, call, AppSettings()) == (
        "error: run_tests failed (RuntimeError)",
        False,
    )
