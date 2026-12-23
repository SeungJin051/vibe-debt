# CLAUDE.md (`vibe-debt`)

Follow [`AGENTS.md`](./AGENTS.md) in this repository root.

- If the user cloned or opened this repository to **use `vibe-debt`**, proactively guide them through [`docs/quickstart.ko.md`](./docs/quickstart.ko.md) (Korean) or [`docs/quickstart.md`](./docs/quickstart.md) (English), offer to run `vibe-debt setup`, and provide the copy-paste 2-Pass prompts.
- If the user is **developing `vibe-debt`**, edit Rust core under `src/` and embedded viewer assets under `assets/viewer/`, keep zero external CDNs and zero-footprint on target repos, and verify with `cargo clippy --all-targets -- -D warnings && cargo test`.
