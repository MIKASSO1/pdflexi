import ast
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NOTEBOOK = ROOT / "notebooks" / "lexi_big_kaggle.ipynb"


def load_notebook():
    return json.loads(NOTEBOOK.read_text(encoding="utf-8"))


def cell_source(cell):
    source = cell.get("source", [])
    return "".join(source) if isinstance(source, list) else source


class NotebookStructureTests(unittest.TestCase):
    def test_notebook_is_valid_nbformat_json(self):
        nb = load_notebook()
        self.assertEqual(nb["nbformat"], 4)
        self.assertIsInstance(nb["cells"], list)
        self.assertGreaterEqual(len(nb["cells"]), 8)
        kinds = {cell["cell_type"] for cell in nb["cells"]}
        self.assertEqual(kinds, {"markdown", "code"})

    def test_all_outputs_are_cleared(self):
        for index, cell in enumerate(load_notebook()["cells"]):
            if cell["cell_type"] != "code":
                continue
            self.assertEqual(cell.get("outputs"), [], f"cell {index} has outputs")
            self.assertIsNone(cell.get("execution_count"), f"cell {index} has a count")

    def test_code_cells_are_valid_python(self):
        checked = 0
        for index, cell in enumerate(load_notebook()["cells"]):
            if cell["cell_type"] != "code":
                continue
            checked += 1
            source = "\n".join(
                re.sub(r"^(\s*)!.*$", r"\1pass", line)
                for line in cell_source(cell).splitlines()
            )
            ast.parse(source, filename=f"cell-{index}")
        self.assertGreaterEqual(checked, 6)

    def test_arabic_owner_instructions_present(self):
        text = "\n".join(cell_source(c) for c in load_notebook()["cells"])
        for phrase in ("GPU T4 x2", "Stop Session", "Settings", "ليكسي"):
            self.assertIn(phrase, text)


class NotebookContentTests(unittest.TestCase):
    def setUp(self):
        self.text = "\n".join(cell_source(c) for c in load_notebook()["cells"])

    def test_clones_repo_at_a_clear_ref_and_uses_same_core(self):
        self.assertIn('REPO_URL = "https://github.com/MIKASSO1/pdflexi.git"', self.text)
        self.assertIn('REPO_REF = "main"', self.text)
        self.assertIn("from lexi_big.service import LexiBigService", self.text)
        self.assertIn("from lexi_big.backend import create_backend", self.text)
        self.assertIn("from lexi_big.config import load_config", self.text)

    def test_model_cache_comes_from_the_kaggle_adapter(self):
        self.assertIn('apply_provider_env("kaggle", BASE_ENV)', self.text)
        self.assertIn('"MODEL_NAME": "Qwen/Qwen2.5-7B-Instruct"', self.text)

    def test_kaggle_requirements_do_not_reinstall_torch(self):
        self.assertIn("requirements-transformers-kaggle.txt", self.text)
        kaggle_req = (ROOT / "requirements-transformers-kaggle.txt").read_text(encoding="utf-8")
        names = [
            line.split("==")[0].strip()
            for line in kaggle_req.splitlines()
            if line.strip() and not line.startswith("#")
        ]
        self.assertNotIn("torch", names)
        self.assertIn("transformers", names)

    def test_evidence_is_written_under_kaggle_working_only(self):
        self.assertIn('EVIDENCE_DIR = Path("/kaggle/working/lexi_big_evidence")', self.text)
        self.assertNotIn("/kaggle/working/lexi_big_cache", self.text)
        self.assertNotIn("/kaggle/working/lexi_big_out", self.text)

    def test_live_chat_ui_streams_without_public_share(self):
        self.assertIn("gr.Chatbot(type=\"messages\"", self.text)
        self.assertIn("share=False", self.text)
        self.assertIn("إيقاف", self.text)
        self.assertIn("مسح المحادثة", self.text)
        self.assertIn("stream_prepared", self.text)
        self.assertIn("terminal_chat()", self.text)

    def test_document_actions_present(self):
        for phrase in ("read_pdf_pages", "لخّص الوثيقة", "استخرج الجداول", "اسأل عن الوثيقة", "page_count"):
            self.assertIn(phrase, self.text)

    def test_fixed_measurement_tests_and_metrics_present(self):
        for name in (
            "darija_question",
            "fusha_question",
            "follow_up_memory",
            "pdf_summary",
            "table_extraction",
            "document_question",
        ):
            self.assertIn(name, self.text)
        for metric in (
            "model_load_time_s",
            "gpu_memory_allocated_mb",
            "time_to_first_token_s",
            "tokens_per_s",
        ):
            self.assertIn(metric, self.text)
        self.assertIn("lexi_big_metrics_", self.text)

    def test_no_site_endpoint_tunnel_secret_or_old_environment(self):
        forbidden = [
            "share=True",
            "ng" + "rok",
            "cloud" + "flared",
            "trycloud" + "flare",
            "local" + "tunnel",
            "ser" + "veo",
            "ssh -R",
            "VITE_LEXI_BIG_" + "ENDPOINT",
            "mo" + "dal.run",
            "mo" + "dal_app",
            "VITE_" + "MO" + "DAL",
            "AI_PRO" + "VIDER",
            "gr" + "oq",
            "api.gr" + "oq.com",
            "pdflexi-gr" + "oq",
            "gpt-" + "oss",
            "llama-" + "3.3",
            "mix" + "tral",
            "hf" + "_",
            "gh" + "p_",
            "Bea" + "rer ",
            "s" + "k-",
        ]
        lowered = self.text.lower()
        for pattern in forbidden:
            self.assertNotIn(pattern.lower(), lowered, pattern)
        self.assertIsNone(re.search(r"(?i)(api[_-]?key|password)\s*=\s*['\"][^'\"]+", self.text))

    def test_notebook_does_not_connect_to_the_site(self):
        self.assertNotIn("server.py", self.text)
        self.assertNotIn("vercel.app", self.text)
        self.assertNotIn("localhost", self.text)

    def test_temporary_bridge_is_disabled_by_default(self):
        self.assertIn("ENABLE_TEMP_BRIDGE = False", self.text)
        self.assertIn('print("temporary bridge is disabled")', self.text)
        self.assertIn("start_temp_bridge()", self.text)

    def test_temporary_bridge_is_owner_only_and_loopback(self):
        self.assertIn('BRIDGE_HOST = "127.0.0.1"', self.text)
        self.assertIn("LEXI_BIG_API_TOKEN", self.text)
        self.assertIn("len(token) < 24", self.text)
        self.assertIn("temporary bridge refused", self.text)
        self.assertIn("BRIDGE_MAX_TOKENS = 512", self.text)
        self.assertIn("BRIDGE_MAX_BODY_BYTES = 200000", self.text)
        self.assertIn("BRIDGE_LIFETIME_MINUTES = 30", self.text)
        self.assertNotIn("0.0.0.0", self.text)
        self.assertNotIn("vercel.com", self.text)
        self.assertNotIn("VERCEL", self.text)

    def test_bridge_contract_uses_healthz_run_stream_and_never_chat(self):
        self.assertIn("from lexi_big.http_server import create_app", self.text)
        self.assertIn("uvicorn.Server(", self.text)
        self.assertIn("access_log=False", self.text)
        self.assertNotIn("/chat", self.text)
        self.assertNotIn("VITE_MODAL_ENDPOINT_URL", self.text)
        source = (ROOT / "lexi_big" / "http_server.py").read_text(encoding="utf-8")
        for route in ('"/healthz"', '"/run"', '"/stream"'):
            self.assertIn(route, source)
        self.assertNotIn('"/chat"', source)

    def test_temporary_bridge_has_shutdown_rotation_and_no_logging(self):
        for phrase in (
            "stop_temp_bridge",
            "rotate_temp_bridge_token",
            "secrets.token_urlsafe(32)",
            "access_log=False",
            "should_exit = True",
        ):
            self.assertIn(phrase, self.text)


class ErasureGrepTests(unittest.TestCase):
    def test_old_environment_patterns_have_zero_hits(self):
        # Split so this denylist itself never matches the grep it guards.
        patterns = [
            "gr" + "oq",
            "api.gr" + "oq.com",
            "pdflexi-gr" + "oq",
            "VITE_" + "MO" + "DAL",
            "MO" + "DAL_ENDPOINT",
            "mo" + "dal_app",
            "mo" + "dal.run",
            "gpt-" + "oss",
            "AI_PRO" + "VIDER",
            "llama-" + "3.3",
            "mix" + "tral",
        ]
        skip_dirs = {".git", ".mlai", "node_modules", "dist", "__pycache__"}
        hits = []
        for path in ROOT.rglob("*"):
            if not path.is_file() or any(part in skip_dirs for part in path.parts):
                continue
            # This file carries the denylist itself; it is not part of the product.
            if path == Path(__file__).resolve():
                continue
            if path.suffix.lower() in {".png", ".jpg", ".woff", ".ttf", ".zip", ".pdf", ".wasm"}:
                continue
            try:
                content = path.read_text(encoding="utf-8", errors="ignore").lower()
            except OSError:
                continue
            for pattern in patterns:
                if pattern.lower() in content:
                    hits.append((str(path.relative_to(ROOT)), pattern))
        self.assertEqual(hits, [])


if __name__ == "__main__":
    unittest.main()
