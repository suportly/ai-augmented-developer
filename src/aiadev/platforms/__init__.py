"""Per-platform install handlers.

Each module here (``claude_code``, future ``cursor``, ``codex``,
``opencode``, ``gemini``, ``antigravity``) owns two responsibilities for
its target:

* ``iter_preset_artifacts(preset_root)`` — enumerate the files this
  platform installs from a preset, tagged with role and name.
* ``resolve_target(role, name, project_root)`` — compute where a
  given artifact lands in the consumer project.

A handler may also define two optional functions the engine honours when
present (a handler without them behaves as before):

* ``role_supported(role) -> bool`` — refuse a whole artifact role; the
  engine skips it and notes it in the report (``antigravity`` refuses
  ``command``, since it has no commands directory).
* ``install_notes() -> tuple[str, ...]`` — declare the target's
  limitations; the engine copies them to the install report.

The install engine holds everything else: variable collection,
placeholder substitution, sha256 tracking, manifest updates.
"""
