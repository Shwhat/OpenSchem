"""Every merge gets its own version. Run: python3 tools/test_version.py"""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import re
import shutil
import unittest


class VersionTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        self.repo = self.folder / "repo"
        (self.repo / "tools").mkdir(parents=True)
        shutil.copy(Path(__file__).with_name("version.py"), self.repo / "tools")
        self.git("init", "-q", "-b", "main")
        self.set_version("1.2.0")

    def git(self, *command):
        run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *command],
            cwd=self.repo, check=True, capture_output=True)

    def set_version(self, version, name="x"):
        (self.repo / "package.json").write_text('{\n  "name": "' + name + '",\n  "version": "' + version + '"\n}\n')
        self.git("add", "-A")
        self.git("commit", "-qm", version + name)

    def merge(self, change=lambda: None):
        self.git("checkout", "-qb", "work")
        change()
        self.git("commit", "-q", "--allow-empty", "-m", "more work")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "merge", "work")
        self.git("branch", "-qD", "work")

    def version(self, repo=None):
        return run(["python3", "tools/version.py"], cwd=repo or self.repo, capture_output=True, text=True)

    def test_each_merge_counts_once_and_a_bigger_step_starts_again(self):
        self.assertEqual(self.version().stdout, "1.2.0\n")
        self.merge()
        self.assertEqual(self.version().stdout, "1.2.1\n")
        self.merge(lambda: self.set_version("1.2.0", "other"))
        self.assertEqual(self.version().stdout, "1.2.2\n")
        self.merge(lambda: self.set_version("1.3.0"))
        self.assertEqual(self.version().stdout, "1.3.0\n")
        self.merge()
        self.assertEqual(self.version().stdout, "1.3.1\n")

    def test_a_typed_last_number_or_missing_history_stops(self):
        self.merge()
        run(["git", "clone", "-q", "--depth", "1", self.repo.as_uri(), "shallow"], cwd=self.folder, check=True)
        self.assertIn("fetch-depth: 0", self.version(self.folder / "shallow").stderr)
        self.set_version("1.2.4")
        self.assertIn("MAJOR.MINOR.0", self.version().stderr)

    def test_every_merge_has_one_release_notes_section(self):
        notes = self.repo / "ui/about/13-release-notes.md"
        notes.parent.mkdir(parents=True)
        add = lambda title: notes.write_text(notes.read_text().replace("\n## ", f"\n## {title}\n\n- New.\n\n## ", 1))
        shutil.copy(Path(__file__).with_name("release_notes.py"), self.repo / "tools")
        notes.write_text("# Release notes\n\n## 1.2.0 (2026-01-01): Start\n\n- First.\n")
        self.set_version("1.2.0", "notes")
        self.merge(lambda: (add("Search (faster)"), self.git("add", "-A")))
        self.merge()
        self.merge(lambda: (add("Bigger step"), self.set_version("1.3.0")))
        self.merge(lambda: (add("Second topic"), add("First topic"), self.git("add", "-A")))
        add("Not merged")
        run(["python3", "tools/release_notes.py"], cwd=self.repo, check=True)
        result = notes.read_text()
        headings = [re.sub(r"\(20\d\d-\d\d-\d\d\)", "(date)", line[3:]) for line in result.splitlines() if line.startswith("## ")]
        self.assertEqual(headings, ["Not merged", "1.3.1 (date)", "1.3.0 (date): Bigger step", "1.2.3 (date)", "1.2.2 (date): Search (faster)",
                                    "1.2.1 (date)", "1.2.0 (date): Start"])
        self.assertEqual(result.count("- New."), 5)
        self.assertIn(")\n\n### First topic\n\n- New.\n\n### Second topic\n\n- New.\n\n## 1.3.0", result)


if __name__ == "__main__":
    unittest.main()
