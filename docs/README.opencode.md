# AI-Augmented Developer for OpenCode

Complete guide for using AI-Augmented Developer with [OpenCode.ai](https://opencode.ai).

## Quick Install

Tell OpenCode:

```
Fetch and follow instructions from https://raw.githubusercontent.com/suportly/ai-augmented-developer/refs/heads/main/.opencode/INSTALL.md
```

## Manual Installation

### macOS / Linux

```bash
# 1. Clone (or update)
if [ -d ~/.config/opencode/ai-augmented-developer ]; then
  cd ~/.config/opencode/ai-augmented-developer && git pull
else
  git clone https://github.com/suportly/ai-augmented-developer.git ~/.config/opencode/ai-augmented-developer
fi

# 2. Create directories
mkdir -p ~/.config/opencode/skills

# 3. Remove old symlink if exists
rm -rf ~/.config/opencode/skills/ai-augmented-developer

# 4. Create skills symlink
ln -s ~/.config/opencode/ai-augmented-developer/skills ~/.config/opencode/skills/ai-augmented-developer

# 5. Restart OpenCode
```

### Windows (PowerShell)

```powershell
git clone https://github.com/suportly/ai-augmented-developer.git "$env:USERPROFILE\.config\opencode\ai-augmented-developer"
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.config\opencode\skills"
Remove-Item "$env:USERPROFILE\.config\opencode\skills\ai-augmented-developer" -Force -ErrorAction SilentlyContinue
New-Item -ItemType Junction -Path "$env:USERPROFILE\.config\opencode\skills\ai-augmented-developer" -Target "$env:USERPROFILE\.config\opencode\ai-augmented-developer\skills"
```

## Verify

```bash
ls -l ~/.config/opencode/skills/ai-augmented-developer
```

Should show a symlink pointing to the skills directory.

## Usage

### Finding Skills
Use OpenCode's native `skill` tool to list available skills.

### Loading a Skill
```
use skill tool to load ai-augmented-developer/specify
```

### Skill Priority
Project skills (`.opencode/skills/`) > Personal skills > AI-Augmented Developer skills

## Checked version and known limits

The `aiadev install --platform opencode` layout was checked against OpenCode
1.18.30 (see [platform-compat.md](platform-compat.md)). Three things differ
from other agents:

- Commands live in a subdirectory, so they are invoked as `/aia/<name>`, not `/aia:<name>`.
- `.opencode/rules/` is not read automatically. List the files in the
  `instructions` array of `opencode.json`, for example
  `"instructions": [".opencode/rules/*.md"]`.
- Agents are written without the `tools` field, because OpenCode rejects the
  Claude Code list format and refuses the whole configuration. Reviewer agents
  are therefore not restricted to read-only tools on OpenCode.

## Updating

```bash
cd ~/.config/opencode/ai-augmented-developer && git pull
```

Restart OpenCode to load updates.

## Uninstalling

```bash
rm -rf ~/.config/opencode/skills/ai-augmented-developer
rm -rf ~/.config/opencode/ai-augmented-developer
```
