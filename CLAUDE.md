# Claude Code Instructions

Read and follow [AGENTS.md](AGENTS.md) for the repository's shared working instructions.
It is the common source for development workflow, verification and Group A/B invariants.
Follow its [plan file cleanup rule](AGENTS.md#plan-file-cleanup) when asked to implement a plan file.

For work on the Claude plugin or Chinese External Sources, follow the shared
[article and plugin rules](AGENTS.md#chinese-external-sources-and-chat-plugins)
and the [rollout procedure](docs/chinese-external-sources-rollout.md). Load the
repository package in Claude Code with
`claude --plugin-dir ./integrations/claude/vocab-trainer` and use the
[Claude integration guide](docs/claude-vocabulary.md) to check the remote
connector and its OAuth grant.

Detailed implementation and deployment notes formerly kept here are preserved in
[docs/development-reference.md](docs/development-reference.md). Read the sections
relevant to the task; update that reference and the feature documentation when behavior changes.

Keep shared guidance in `AGENTS.md` rather than copying it into this file.
