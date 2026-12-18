# Agent skill · `uav-avoidance`

This directory stores the **project-specific skill** used by an AI coding
assistant (DeepSeek Harness). It is *not* part of the runtime application.

- File: [`uav-avoidance/SKILL.md`](uav-avoidance/SKILL.md)
- Purpose: keep a new session aligned with this graduation project —
  architecture, data conventions, metric definitions, task-book targets,
  experiment matrix, and known pitfalls.
- How it is used: copy the folder to
  `<workspace>/.dsh/skills/uav-avoidance/SKILL.md`. DeepSeek Harness loads
  skills from that directory automatically and the assistant reads it
  before working on project tasks.

```powershell
# enable it in a workspace
New-Item -ItemType Directory -Force -Path ".dsh\skills\uav-avoidance" | Out-Null
Copy-Item "docs\agent\uav-avoidance\SKILL.md" ".dsh\skills\uav-avoidance\SKILL.md"
```

The canonical working copy lives in the workspace; this repo copy is for
version control and for onboarding a new machine / assistant. Keep them in
sync when the project conventions change.