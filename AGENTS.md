# Development server lifecycle

For all development and browser verification tasks:

- Check existing listeners before starting servers. FRAME web uses port 3000 and API uses port 3001. Verify process identity, project and runtime compatibility; reuse a compatible FRAME server when appropriate and never start an unnecessary duplicate.
- Record the PID, start time, command, and owned launcher/process tree for every server the agent starts. A listener alone does not establish agent ownership.
- Clean up agent-owned server processes and associated launchers after verification, including failure paths. Use bounded verification and `finally` cleanup, and recheck process identity before termination.
- Never terminate owner-owned or unrelated processes, VS Code, Codex, or database services. Stop at the owned process-tree boundary.
- Leave agent-owned servers running only with explicit authorization for owner handoff.
- Verify cleanup and report any remaining active servers, their ports and ownership in the final handoff.
