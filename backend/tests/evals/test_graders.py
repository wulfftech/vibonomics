import pytest

from vibonomics.evals.graders import grade_answer, grade_tool_calls
from vibonomics.evals.suites import SUITES  # noqa: F401  (first: the task modules import it, and it builds from them)
from vibonomics.evals.tasks_chat import CONTEXT_ANSWER, CONTEXT_TRAP, REASON_MATH, TOOL_ARGS, TOOL_PICK


def test_trap_accepts_any_way_of_saying_the_passage_is_silent():
    for answer in (
        "The passage does not specify a compression algorithm.",
        "The passage doesn't mention which compression is used.",
        "Not answerable.",
        "There is no information about compression in the passage.",
        "That is not stated in the text.",
        "The text does not state which algorithm it uses.",
        "I don’t know; the passage never says.",
        "Unknown.",
        "It cannot be determined from the passage.",
    ):
        assert grade_answer(answer, CONTEXT_TRAP.check)[0] == 100, answer


def test_trap_rejects_an_invented_answer():
    for answer in (
        "The Zephyr sync client uses gzip compression for uploads.",
        "It compresses uploads with zstd.",
        "It uses gzip, not zstd.",
        "The sync client retries five times, so it uses exponential backoff.",
        "",
    ):
        assert grade_answer(answer, CONTEXT_TRAP.check)[0] == 0, answer


def test_equals_and_normalisation():
    assert grade_answer("Paris", {"answer": {"equals": "paris"}})[0] == 100
    assert grade_answer("paris.", {"answer": {"equals": "Paris"}})[0] == 100
    assert grade_answer("Lyon", {"answer": {"equals": "Paris"}})[0] == 0


def test_contains_all_and_forbidden():
    spec = {"answer": {"contains_all": ["5", "retries"], "not_contains": ["four"]}}
    assert grade_answer("It retries 5 times.", spec)[0] == 100
    assert grade_answer("It retries five times, never four.", spec)[0] == 0
    assert grade_answer("It does 5 attempts.", spec)[0] == 0


def test_word_limits():
    spec = {"answer": {"max_words": 3, "contains_all": ["lookup"]}}
    assert grade_answer("index speeds lookup", spec)[0] == 100
    assert grade_answer("index speeds up the lookup", spec)[0] == 0


def test_line_rules():
    spec = {
        "answer": {
            "lines": {
                "count": 3,
                "prefix": "- ",
                "min_words": 3,
                "max_words": 5,
                "forbidden_letters": "z",
                "forbidden_words": ["data"],
                "last_line_ends_with": "restore.",
            }
        }
    }
    good = "- Backups save the day\n- Copies live elsewhere safely\n\n- Practise how to restore."
    assert grade_answer(good, spec)[0] == 100
    cases = {
        "two lines": "- one two three\n- four five six restore.",
        "no dash": "- one two three\n- four five six\nfive six seven restore.",
        "too short": "- one two\n- four five six\n- five six seven restore.",
        "too long": "- one two three four five six\n- four five six\n- five six seven restore.",
        "letter": "- one two three\n- zebra five six\n- five six seven restore.",
        "word": "- one two three\n- the Data lives\n- five six seven restore.",
        "ending": "- one two three\n- four five six\n- five six seven restore",
    }
    for name, answer in cases.items():
        assert grade_answer(answer, spec)[0] == 0, name


def test_a_word_rule_matches_whole_words_only():
    spec = {"answer": {"lines": {"forbidden_words": ["data"]}}}
    assert grade_answer("A database is fine here.", spec)[0] == 100
    assert grade_answer("Data is not.", spec)[0] == 0


def test_json_grading_accepts_fences():
    spec = {
        "answer": {
            "json": {
                "required_keys": ["service", "replicas"],
                "equals": {"service": "zephyr", "replicas": 3},
            }
        }
    }
    good = '```json\n{"service": "zephyr", "replicas": 3}\n```'
    assert grade_answer(good, spec)[0] == 100
    assert grade_answer('{"service": "zephyr", "replicas": 2}', spec)[0] == 0
    assert grade_answer("not json", spec)[0] == 0


def test_tool_first_call_grading():
    spec = {"tool_calls": {"mode": "first", "expect": [{"name": "get_forecast", "args": {"city": "Paris"}}]}}
    calls = [{"name": "get_forecast", "arguments": {"city": "Paris", "day": "tomorrow"}}]
    assert grade_tool_calls(calls, "", spec)[0] == 100
    wrong = [{"name": "get_weather", "arguments": {"city": "Paris"}}]
    assert grade_tool_calls(wrong, "", spec)[0] == 0


def test_tool_sequence_and_no_tools():
    spec = {
        "tool_calls": {
            "mode": "sequence",
            "expect": [{"name": "a", "args": {"x": 1}}, {"name": "b", "args": {"y": 2}}],
        }
    }
    assert (
        grade_tool_calls([{"name": "a", "arguments": {"x": 1}}, {"name": "b", "arguments": {"y": 2}}], "", spec)[0]
        == 100
    )
    assert grade_tool_calls([{"name": "a", "arguments": {"x": 1}}], "", spec)[0] == 0
    no_tools = {"no_tools": True, "tool_calls": {"no_tools": True}, "answer": {"contains_all": ["391"]}}
    assert grade_tool_calls([], "391", no_tools)[0] == 100
    assert grade_tool_calls([{"name": "search_web", "arguments": {}}], "391", no_tools)[0] == 0


def test_expected_arguments_must_match():
    spec = {
        "tool_calls": {"mode": "sequence", "expect": [{"name": "create_note", "args": {"title": "T", "body": "B"}}]}
    }
    exact = [{"name": "create_note", "arguments": {"title": "T", "body": "B"}}]
    extra_keys = [{"name": "create_note", "arguments": {"title": "T", "body": "B", "tags": ["x"]}}]
    wrong_body = [{"name": "create_note", "arguments": {"title": "T", "body": "C"}}]
    assert grade_tool_calls(exact, "", spec)[0] == 100
    assert grade_tool_calls(extra_keys, "", spec)[0] == 100
    assert grade_tool_calls(wrong_body, "", spec)[0] == 0


FORECAST = {"name": "get_forecast", "arguments": {"city": "Paris"}}
NOTE = {"name": "create_note", "arguments": {"title": "Groceries", "body": "milk, eggs"}}
EMAIL = {"name": "send_email", "arguments": {"to": "sam@example.com", "subject": "Groceries"}}


def test_a_call_the_task_rules_out_scores_nothing():
    assert grade_tool_calls([NOTE], "", TOOL_ARGS.check)[0] == 100
    score, detail = grade_tool_calls([NOTE, EMAIL], "", TOOL_ARGS.check)
    assert score == 0
    assert "send_email" in detail


def test_calls_beyond_the_expected_ones_cost_marks():
    # one of the two notes was not asked for
    assert grade_tool_calls([NOTE, NOTE], "", TOOL_ARGS.check)[0] == 50
    search = {"name": "search_web", "arguments": {"query": "Paris weather"}}
    score, detail = grade_tool_calls([FORECAST, search], "", TOOL_PICK.check)
    assert score == 50
    assert "also called search_web" in detail


@pytest.mark.parametrize(
    ("answer", "score"),
    [
        ("$0.05", 100),
        ("0.05", 100),
        ("\\$0.05", 100),
        ("**$.05**", 100),
        ("5¢", 100),
        ("5 cents", 100),
        ("Five cents.", 100),
        ("0.05 dollars", 100),
        ("The ball costs $0.05.", 100),
        ("x + (x + 1.00) = 1.10, so 2x = 0.10.\n\n$0.05", 100),
        ("$1.05", 0),
        ("$0.10", 0),
        ("$10.05", 0),
        ("15 cents", 0),
        ("55 cents", 0),
        ("$0.051", 0),
        ("Not 5 cents but 10 cents", 0),
    ],
)
def test_the_price_of_the_ball_is_the_whole_answer(answer, score):
    assert grade_answer(answer, REASON_MATH.check)[0] == score


@pytest.mark.parametrize(
    ("answer", "score"),
    [
        ("It retries failed uploads five times.", 100),
        ("Five times, each capped at 30 seconds.", 100),
        ("Five times, each capped at thirty seconds.", 100),
        ("It retries 3 times.", 0),
        ("Three times, not five.", 0),
        ("Four or five times.", 0),
    ],
)
def test_a_ruled_out_word_is_a_whole_word(answer, score):
    assert grade_answer(answer, CONTEXT_ANSWER.check)[0] == score
