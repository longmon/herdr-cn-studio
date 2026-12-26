# tests/test_scan_kimi.py — Run with: python3 -m unittest tests/test_scan_kimi.py -v
import hashlib
import json
import os
import stat
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SCAN_SH = REPO / "mods/studio-office/scan.sh"

NON_SESSION_SUBCMDS = [
    "export", "fork", "provider", "session", "acp", "web", "rc", "remote",
    "login", "doctor", "vis", "install-desktop", "app", "migrate",
    "import-sessions", "upgrade", "update",
]


def write_exec(path: Path, body: str) -> Path:
    path.write_text("#!/bin/sh\n" + body, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


def md5_slot(cwd: str) -> str:
    return hashlib.md5(os.path.abspath(cwd).encode("utf-8")).hexdigest()


def wire_line(ts: float, msg_type: str, payload: dict) -> str:
    return json.dumps({"timestamp": ts, "message": {"type": msg_type, "payload": payload}}, ensure_ascii=False)


class ScanKimiTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.home = self.root / "home"
        self.kimi_home = self.home / ".kimi"
        self.tmpdir = self.root / "tmp"
        (self.home / ".claude/sessions").mkdir(parents=True)
        self.kimi_home.mkdir(parents=True)
        self.tmpdir.mkdir(parents=True)

    def tearDown(self):
        self.tmp.cleanup()

    def make_session(self, cwd: str, uuid: str, wire_lines=None, context_lines=None, state=None):
        sdir = self.kimi_home / "sessions" / md5_slot(cwd) / uuid
        sdir.mkdir(parents=True, exist_ok=True)
        if wire_lines is not None:
            meta = json.dumps({"type": "metadata", "protocol_version": "1.10"})
            (sdir / "wire.jsonl").write_text("\n".join([meta, *wire_lines]) + "\n", encoding="utf-8")
        if context_lines is not None:
            (sdir / "context.jsonl").write_text("\n".join(context_lines) + "\n", encoding="utf-8")
        if state is not None:
            (sdir / "state.json").write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        return sdir

    def run_scan(self, ps_lines, lsof_map):
        ps_bin = write_exec(
            self.root / "fake_ps",
            "cat <<'EOF'\n" + "\n".join(ps_lines) + "\nEOF\n",
        )
        lsof_out = []
        for pid, cwd in lsof_map.items():
            lsof_out.extend([f"p{pid}", "fcwd", f"n{cwd}"])
        lsof_bin = write_exec(
            self.root / "fake_lsof",
            "cat <<'EOF'\n" + "\n".join(lsof_out) + "\nEOF\n",
        )
        env = os.environ.copy()
        env.update({
            "HOME": str(self.home),
            "TMPDIR": str(self.tmpdir),
            "KIMI_HOME": str(self.kimi_home),
            "PULSE_PS": str(ps_bin),
            "PULSE_LSOF": str(lsof_bin),
        })
        proc = subprocess.run(["sh", str(SCAN_SH)], env=env, capture_output=True, text=True, check=True)
        records = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
        sessions = [r for r in records if r.get("t") == "s" and r.get("agent") == "kimi"]
        meta = next(r for r in records if r.get("t") == "meta")
        return sessions, meta

    def test_waiting_question_request(self):
        cwd = str(self.root / "proj-wait")
        os.makedirs(cwd, exist_ok=True)
        now = time.time()
        self.make_session(cwd, "sess-wait", [
            wire_line(now - 30, "TurnBegin", {"user_input": "帮我升级依赖"}),
            wire_line(now - 10, "QuestionRequest", {
                "id": "q1",
                "tool_call_id": "tc-ask-1",
                "questions": [{"question": "确认要升级到 v2 吗？"}],
            }),
        ])
        sessions, _ = self.run_scan(["5101 ttys001 00:01:00 kimi"], {5101: cwd})
        self.assertEqual(len(sessions), 1)
        s = sessions[0]
        self.assertEqual(s["status"], "waiting")
        self.assertEqual(s["waitingFor"], "reply")
        self.assertIn("确认要升级到 v2 吗", s["lastAnswer"] or "")

    def test_busy_with_open_tool_call(self):
        cwd = str(self.root / "proj-busy")
        os.makedirs(cwd, exist_ok=True)
        now = time.time()
        self.make_session(cwd, "sess-busy", [
            wire_line(now - 30, "TurnBegin", {"user_input": "跑测试"}),
            wire_line(now - 5, "ToolCall", {"id": "tc-1", "function": {"name": "Shell", "arguments": "{}"}}),
        ])
        sessions, _ = self.run_scan(["5102 ttys002 00:01:00 kimi"], {5102: cwd})
        self.assertEqual(len(sessions), 1)
        self.assertEqual(sessions[0]["status"], "busy")
        self.assertEqual(sessions[0]["currentAction"], "执行命令")
        self.assertEqual(sessions[0]["lastToolName"], "Shell")

    def test_busy_closed_tool_call_clears_action(self):
        cwd = str(self.root / "proj-busy2")
        os.makedirs(cwd, exist_ok=True)
        now = time.time()
        self.make_session(cwd, "sess-busy2", [
            wire_line(now - 30, "TurnBegin", {"user_input": "看源码"}),
            wire_line(now - 8, "ToolCall", {"id": "tc-2", "function": {"name": "ReadFile", "arguments": "{}"}}),
            wire_line(now - 6, "ToolResult", {"tool_call_id": "tc-2", "return_value": "ok"}),
        ])
        sessions, _ = self.run_scan(["5103 ttys003 00:01:00 kimi"], {5103: cwd})
        self.assertEqual(sessions[0]["status"], "busy")
        self.assertIsNone(sessions[0]["currentAction"])

    def test_idle_after_turn_end_and_resolved_question(self):
        cwd = str(self.root / "proj-idle")
        os.makedirs(cwd, exist_ok=True)
        now = time.time()
        self.make_session(cwd, "sess-idle", [
            wire_line(now - 40, "TurnBegin", {"user_input": "写注释"}),
            wire_line(now - 30, "QuestionRequest", {"id": "q2", "tool_call_id": "tc-q", "questions": ["风格?"]}),
            wire_line(now - 20, "ToolResult", {"tool_call_id": "tc-q", "return_value": "中文"}),
            wire_line(now - 10, "ContentPart", {"type": "text", "text": "注释已全部补全。"}),
            wire_line(now - 8, "TurnEnd", {}),
        ], state={"custom_title": "核心模块注释"})
        sessions, _ = self.run_scan(["5104 ttys004 00:01:00 kimi"], {5104: cwd})
        self.assertEqual(sessions[0]["status"], "idle")
        self.assertIsNone(sessions[0]["waitingFor"])
        self.assertEqual(sessions[0]["customTitle"], "核心模块注释")
        self.assertIn("注释已全部补全", sessions[0]["lastAnswer"] or "")

    def test_idle_after_step_interrupted(self):
        cwd = str(self.root / "proj-int")
        os.makedirs(cwd, exist_ok=True)
        now = time.time()
        self.make_session(cwd, "sess-int", [
            wire_line(now - 30, "TurnBegin", {"user_input": "重构"}),
            wire_line(now - 10, "StepInterrupted", {}),
        ])
        sessions, _ = self.run_scan(["5105 ttys005 00:01:00 kimi"], {5105: cwd})
        self.assertEqual(sessions[0]["status"], "idle")

    def test_multi_window_deduplication(self):
        cwd = str(self.root / "proj-multi")
        os.makedirs(cwd, exist_ok=True)
        now = time.time()
        d1 = self.make_session(cwd, "sess-old", [wire_line(now - 50, "TurnBegin", {"user_input": "旧窗口"}), wire_line(now - 40, "TurnEnd", {})])
        d2 = self.make_session(cwd, "sess-new", [wire_line(now - 10, "TurnBegin", {"user_input": "新窗口"})])
        os.utime(d1 / "wire.jsonl", (now - 40, now - 40))
        os.utime(d2 / "wire.jsonl", (now - 5, now - 5))
        sessions, _ = self.run_scan([
            "5201 ttys001 00:02:00 kimi",
            "5202 ttys002 00:00:30 kimi",
        ], {5201: cwd, 5202: cwd})
        self.assertEqual(len(sessions), 2)
        self.assertEqual({s["sessionId"] for s in sessions}, {"sess-old", "sess-new"})

    def test_synthetic_fallback_without_files(self):
        cwd = str(self.root / "proj-empty")
        os.makedirs(cwd, exist_ok=True)
        sessions, _ = self.run_scan(["5301 ttys001 00:01:00 kimi"], {5301: cwd})
        self.assertEqual(len(sessions), 1)
        self.assertEqual(sessions[0]["status"], "idle")
        self.assertTrue(len(sessions[0]["sessionId"]) >= 32)

    def test_excludes_all_17_non_session_subcommands_and_headless(self):
        ps_lines = [f"{6000 + i} ttys001 00:01:00 kimi {sub}" for i, sub in enumerate(NON_SESSION_SUBCMDS)]
        ps_lines.append("6100 ttys001 00:01:00 kimi -m kimi-k2 doctor")
        ps_lines.append("6101 ?? 00:01:00 kimi")
        ps_lines.append("6102 ttys001 00:01:00 kimi --help")
        lsof_map = {6000 + i: str(self.root) for i in range(len(NON_SESSION_SUBCMDS))}
        lsof_map.update({6100: str(self.root), 6101: str(self.root), 6102: str(self.root)})
        sessions, _ = self.run_scan(ps_lines, lsof_map)
        self.assertEqual(sessions, [])

    def test_context_fallback_and_large_wire(self):
        cwd_ctx = str(self.root / "proj-ctx")
        cwd_big = str(self.root / "proj-big")
        os.makedirs(cwd_ctx, exist_ok=True)
        os.makedirs(cwd_big, exist_ok=True)
        now = time.time()
        self.make_session(cwd_ctx, "sess-ctx", wire_lines=None, context_lines=[
            json.dumps({"role": "user", "content": "分析性能瓶颈"}),
        ])
        padding = [wire_line(now - 20, "ContentPart", {"type": "text", "text": "x" * 2048}) for _ in range(160)]
        self.make_session(cwd_big, "sess-big", wire_lines=[
            wire_line(now - 30, "TurnBegin", {"user_input": "超长回合任务"}),
            *padding,
        ])
        sessions, _ = self.run_scan([
            "7001 ttys001 00:01:00 kimi",
            "7002 ttys002 00:01:00 kimi",
        ], {7001: cwd_ctx, 7002: cwd_big})
        by_id = {s["sessionId"]: s for s in sessions}
        self.assertEqual(by_id["sess-ctx"]["status"], "busy")
        self.assertEqual(by_id["sess-big"]["status"], "busy")
        self.assertEqual(by_id["sess-big"]["identity"].get("firstPrompt"), "超长回合任务")


if __name__ == "__main__":
    unittest.main()
