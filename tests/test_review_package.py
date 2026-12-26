"""Review package: commits + stat + diff of BASE..HEAD written to .aiadev/implement/<slug>/."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from aiadev.review_package import ReviewPackageError, clean_workspace, write_review_package

ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.com",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.com",
}


def git(repo: Path, *args: str) -> str:
    import os

    proc = subprocess.run(
        ["git", *args],
        cwd=repo,
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ, **ENV},
    )
    return proc.stdout.strip()


def commit(repo: Path, name: str, text: str) -> str:
    (repo / name).write_text(text)
    git(repo, "add", name)
    git(repo, "commit", "-q", "-m", f"add {name}")
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q", "-b", "main")
    return tmp_path


def _no_output(repo: Path) -> bool:
    return not (repo / ".aiadev").exists()


def test_writes_package(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    commit(repo, "b.txt", "two\n")
    head = commit(repo, "c.txt", "three\n")
    path, size = write_review_package(repo, "0040-x", base, head)
    assert path == repo / ".aiadev/implement/0040-x" / f"review-{base[:7]}..{head[:7]}.diff"
    data = path.read_bytes()
    assert size == len(data)
    text = data.decode()
    assert "add b.txt" in text and "add c.txt" in text
    assert "add a.txt" not in text
    assert "b.txt | 1 +" in text
    assert "+two" in text and "+three" in text


def test_refuses_empty_range(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    with pytest.raises(ReviewPackageError, match="empty"):
        write_review_package(repo, "s", base, base)
    assert _no_output(repo)


def test_refuses_non_descendant(repo: Path) -> None:
    commit(repo, "a.txt", "one\n")
    git(repo, "checkout", "-q", "-b", "other")
    other = commit(repo, "o.txt", "o\n")
    git(repo, "checkout", "-q", "main")
    main = commit(repo, "m.txt", "m\n")
    with pytest.raises(ReviewPackageError, match="descend"):
        write_review_package(repo, "s", other, main)
    assert _no_output(repo)


def test_refuses_unresolvable_rev(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    with pytest.raises(ReviewPackageError, match="commit"):
        write_review_package(repo, "s", base, "deadbeef" * 5)
    assert _no_output(repo)


def test_refuses_dash_argument(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    with pytest.raises(ReviewPackageError, match="-"):
        write_review_package(repo, "s", "--output=x", base)
    with pytest.raises(ReviewPackageError, match="-"):
        write_review_package(repo, "s", base, "-p")
    assert _no_output(repo)


@pytest.mark.parametrize("slug", ["", "../x", "a/b", "-x", "a b", "a..b", ".hidden"])
def test_refuses_bad_slug(repo: Path, slug: str) -> None:
    base = commit(repo, "a.txt", "one\n")
    head = commit(repo, "b.txt", "two\n")
    with pytest.raises(ReviewPackageError, match="slug"):
        write_review_package(repo, slug, base, head)
    assert _no_output(repo)


def test_latin1_file_does_not_break(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    (repo / "l.txt").write_bytes(b"caf\xe9\n")
    git(repo, "add", "l.txt")
    git(repo, "commit", "-q", "-m", "add latin1")
    head = git(repo, "rev-parse", "HEAD")
    path, size = write_review_package(repo, "s", base, head)
    assert path.is_file() and size > 0
    assert "add latin1" in path.read_text(encoding="utf-8")


def test_ignores_user_diff_config(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    git(repo, "config", "color.ui", "always")
    git(repo, "config", "diff.external", "false")
    head = commit(repo, "b.txt", "two\n")
    path, _ = write_review_package(repo, "s", base, head)
    text = path.read_text(encoding="utf-8")
    assert "\x1b[" not in text
    assert "+two" in text


def test_workspace_has_internal_gitignore(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    head = commit(repo, "b.txt", "two\n")
    path, _ = write_review_package(repo, "0040-x", base, head)
    assert (path.parent / ".gitignore").read_text() == "*\n"
    assert ".aiadev" not in git(repo, "status", "--porcelain")


def _workspace(repo: Path, slug: str) -> Path:
    d = repo / ".aiadev" / "implement" / slug
    d.mkdir(parents=True)
    (d / "x.diff").write_text("x")
    return d


def test_clean_workspace_happy(repo: Path) -> None:
    a = _workspace(repo, "a")
    b = _workspace(repo, "b")
    clean_workspace(repo, "a")
    assert not a.exists() and b.exists()


def test_clean_workspace_missing_is_ok(repo: Path) -> None:
    clean_workspace(repo, "nope")


@pytest.mark.parametrize("slug", ["..", "../x", "a/../b", "", "-x", "a/b", "/etc"])
def test_clean_workspace_refuses_bad_slug(repo: Path, slug: str) -> None:
    keep = _workspace(repo, "keep")
    with pytest.raises(ReviewPackageError):
        clean_workspace(repo, slug)
    assert keep.exists()


def test_clean_workspace_refuses_symlink_escape(repo: Path, tmp_path_factory: pytest.TempPathFactory) -> None:
    outside = tmp_path_factory.mktemp("outside")
    (outside / "precious.txt").write_text("keep")
    (repo / ".aiadev" / "implement").mkdir(parents=True)
    (repo / ".aiadev" / "implement" / "evil").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ReviewPackageError):
        clean_workspace(repo, "evil")
    assert (outside / "precious.txt").read_text() == "keep"


def _escape_dir(tmp_path_factory: pytest.TempPathFactory) -> Path:
    outside = tmp_path_factory.mktemp("outside")
    (outside / "victim").mkdir()
    (outside / "victim" / "f.txt").write_text("keep")
    return outside


def test_clean_refuses_implement_symlink(repo: Path, tmp_path_factory: pytest.TempPathFactory) -> None:
    outside = _escape_dir(tmp_path_factory)
    (repo / ".aiadev").mkdir()
    (repo / ".aiadev" / "implement").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ReviewPackageError):
        clean_workspace(repo, "victim")
    assert (outside / "victim" / "f.txt").read_text() == "keep"


def test_clean_refuses_aiadev_symlink(repo: Path, tmp_path_factory: pytest.TempPathFactory) -> None:
    outside = tmp_path_factory.mktemp("outside2")
    (outside / "implement" / "victim").mkdir(parents=True)
    (outside / "implement" / "victim" / "f.txt").write_text("keep")
    (repo / ".aiadev").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ReviewPackageError):
        clean_workspace(repo, "victim")
    assert (outside / "implement" / "victim" / "f.txt").read_text() == "keep"


def test_write_refuses_implement_symlink(repo: Path, tmp_path_factory: pytest.TempPathFactory) -> None:
    base = commit(repo, "a.txt", "one\n")
    head = commit(repo, "b.txt", "two\n")
    outside = tmp_path_factory.mktemp("outside3")
    (repo / ".aiadev").mkdir()
    (repo / ".aiadev" / "implement").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ReviewPackageError):
        write_review_package(repo, "s", base, head)
    assert list(outside.iterdir()) == []


def test_write_refuses_slug_symlink(repo: Path, tmp_path_factory: pytest.TempPathFactory) -> None:
    base = commit(repo, "a.txt", "one\n")
    head = commit(repo, "b.txt", "two\n")
    outside = tmp_path_factory.mktemp("outside4")
    (repo / ".aiadev" / "implement").mkdir(parents=True)
    (repo / ".aiadev" / "implement" / "evil").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ReviewPackageError):
        write_review_package(repo, "evil", base, head)
    assert list(outside.iterdir()) == []


# --- CLI (T003) -------------------------------------------------------------

from click.testing import CliRunner  # noqa: E402

from aiadev.cli import main  # noqa: E402


@pytest.fixture
def two(repo: Path) -> tuple[Path, str, str]:
    a = commit(repo, "a.txt", "one\n")
    b = commit(repo, "b.txt", "two\n")
    return repo, a, b


def _run(repo: Path, monkeypatch: pytest.MonkeyPatch, *args: str):
    monkeypatch.chdir(repo)
    return CliRunner().invoke(main, ["review-package", *args])


def test_cli_happy(two, monkeypatch) -> None:
    repo, a, b = two
    res = _run(repo, monkeypatch, "--feature", "demo", a, b)
    assert res.exit_code == 0, res.output
    path_s, size_s = res.output.strip().split("\t")
    assert Path(path_s).is_file()
    assert int(size_s) == Path(path_s).stat().st_size > 0


def test_cli_empty_range(two, monkeypatch) -> None:
    repo, _, b = two
    res = _run(repo, monkeypatch, "--feature", "demo", b, b)
    assert res.exit_code == 1 and "ERROR:" in res.output and _no_output(repo)


def test_cli_non_descendant(two, monkeypatch) -> None:
    repo, a, b = two
    res = _run(repo, monkeypatch, "--feature", "demo", b, a)
    assert res.exit_code == 1 and "ERROR:" in res.output and _no_output(repo)


def test_cli_invalid_rev(two, monkeypatch) -> None:
    repo, _, b = two
    res = _run(repo, monkeypatch, "--feature", "demo", "nope", b)
    assert res.exit_code == 1 and "ERROR:" in res.output and _no_output(repo)


def test_cli_dash_argument_reaches_function(two, monkeypatch) -> None:
    repo, _, b = two
    res = _run(repo, monkeypatch, "--feature", "demo", "--output=x", b)
    assert res.exit_code == 1 and "ERROR:" in res.output
    assert "No such option" not in res.output and _no_output(repo)


def test_cli_requires_base_head(two, monkeypatch) -> None:
    repo, _, _ = two
    res = _run(repo, monkeypatch, "--feature", "demo")
    assert res.exit_code == 1 and "ERROR:" in res.output and _no_output(repo)


def test_cli_clean_idempotent(two, monkeypatch) -> None:
    repo, a, b = two
    _run(repo, monkeypatch, "--feature", "demo", a, b)
    assert (repo / ".aiadev" / "implement" / "demo").exists()
    for _ in range(2):
        res = _run(repo, monkeypatch, "--feature", "demo", "--clean")
        assert res.exit_code == 0, res.output
        assert not (repo / ".aiadev" / "implement" / "demo").exists()


def test_cli_outside_repo(tmp_path, monkeypatch) -> None:
    res = _run(tmp_path, monkeypatch, "--feature", "demo", "--clean")
    assert res.exit_code == 1 and "not inside a git repository" in res.output


def test_cli_listed_in_help() -> None:
    res = CliRunner().invoke(main, ["--help"])
    assert "review-package" in res.output


# --- T025: --init protects the workspace before the first report ------------


def test_cli_init_creates_ignored_workspace(repo: Path, monkeypatch) -> None:
    res = _run(repo, monkeypatch, "--feature", "demo", "--init")
    assert res.exit_code == 0, res.output
    target = repo.resolve() / ".aiadev" / "implement" / "demo"
    assert res.output == f"{target}\n"
    assert (target / ".gitignore").read_text() == "*\n"


def test_cli_init_idempotent_keeps_reports(repo: Path, monkeypatch) -> None:
    _run(repo, monkeypatch, "--feature", "demo", "--init")
    report = repo / ".aiadev/implement/demo/task-T001-report.md"
    report.write_text("r")
    res = _run(repo, monkeypatch, "--feature", "demo", "--init")
    assert res.exit_code == 0, res.output
    assert report.read_text() == "r"


def test_report_written_after_init_is_invisible_to_git(repo: Path, monkeypatch) -> None:
    commit(repo, "a.txt", "one\n")
    assert not (repo / ".gitignore").exists()
    res = _run(repo, monkeypatch, "--feature", "demo", "--init")
    assert res.exit_code == 0, res.output
    (repo / ".aiadev/implement/demo/task-T001-report.md").write_text("report")
    assert git(repo, "status", "--porcelain", "-uall") == ""
    git(repo, "add", "-A")
    assert git(repo, "diff", "--cached", "--name-only") == ""


@pytest.mark.parametrize("slug", ["", "../x", "a/b", "a..b", ".hidden"])
def test_cli_init_refuses_bad_slug(repo: Path, monkeypatch, slug: str) -> None:
    res = _run(repo, monkeypatch, f"--feature={slug}", "--init")
    assert res.exit_code == 1 and "invalid slug" in res.output
    assert _no_output(repo)


@pytest.mark.parametrize("link", [".aiadev", ".aiadev/implement", ".aiadev/implement/demo"])
def test_cli_init_refuses_symlink_escape(
    repo: Path, monkeypatch, tmp_path_factory: pytest.TempPathFactory, link: str
) -> None:
    outside = tmp_path_factory.mktemp("outside5")
    (repo / link).parent.mkdir(parents=True, exist_ok=True)
    (repo / link).symlink_to(outside, target_is_directory=True)
    res = _run(repo, monkeypatch, "--feature", "demo", "--init")
    assert res.exit_code == 1 and "refusing" in res.output
    assert list(outside.iterdir()) == []


def test_cli_init_refuses_gitignore_symlink(
    repo: Path, monkeypatch, tmp_path_factory: pytest.TempPathFactory
) -> None:
    outside = tmp_path_factory.mktemp("outside6") / "victim"
    outside.write_text("keep")
    (repo / ".aiadev/implement/demo").mkdir(parents=True)
    (repo / ".aiadev/implement/demo/.gitignore").symlink_to(outside)
    res = _run(repo, monkeypatch, "--feature", "demo", "--init")
    assert res.exit_code == 1 and "refusing" in res.output
    assert outside.read_text() == "keep"


def test_cli_init_refuses_clean(repo: Path, monkeypatch) -> None:
    keep = _workspace(repo, "demo")
    res = _run(repo, monkeypatch, "--feature", "demo", "--init", "--clean")
    assert res.exit_code == 1 and "--init cannot be combined with --clean" in res.output
    assert (keep / "x.diff").exists()


def test_cli_init_refuses_base_head(two, monkeypatch) -> None:
    repo, a, b = two
    res = _run(repo, monkeypatch, "--feature", "demo", "--init", a, b)
    assert res.exit_code == 1 and "--init takes no BASE/HEAD" in res.output
    assert _no_output(repo)


def test_cli_clean_refuses_base_head(two, monkeypatch) -> None:
    repo, a, b = two
    keep = _workspace(repo, "demo")
    res = _run(repo, monkeypatch, "--feature", "demo", "--clean", a, b)
    assert res.exit_code == 1 and "--clean takes no BASE/HEAD" in res.output
    assert (keep / "x.diff").exists()
