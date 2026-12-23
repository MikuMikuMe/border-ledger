## CodeScene

- For each supported source file you modify in a repository, run the CodeScene `code_health_review` tool after the change and address maintainability regressions within scope.
- After fixing a Code Health regression, rerun `code_health_review` and use `code_health_score` to confirm the result.
- Before saying repository changes are ready to commit or initiating a commit, run `pre_commit_code_health_safeguard` for the repository's staged and modified files. Resolve degradations where practical; disclose any unresolved findings and never describe a failed gate as passing.
- Before saying a branch is ready for a pull request, run `analyze_change_set` against the pull request's base ref. Determine the base from the repository; ask if it is ambiguous.
- Skip per-file checks for non-code changes and unsupported or generated files. If CodeScene is unavailable, authentication fails, or the workspace is not a Git repository, say the check could not run.
- Use CodeScene project analytics only when relevant, and select the project before calling project-scoped tools.
- Follow a user's request to skip or defer a CodeScene check for a particular task.

## The agreed design

The Pulse design is agreed, and every version follows it. Before you call any version done, ask: does the UI and UX of this version agree with what was discussed in the original plan and the earlier phases?

- Open each changed screen on Android and web, and put it beside its picture in `docs/design/agreed/`. Compare layout, controls, wording and behavior. A feature that exists but looks or works differently does not agree.
- Also check `DESIGN.md` and `docs/design/`. A later decision by the owner wins over an older picture. Add it to `docs/design/agreed/README.md`.
- Ask must understand the person, not only draw their data. Follow "What the AI is for" in `docs/design/agreed/README.md`.
- Fix each difference, or list it for the owner with the reason. Never report a version as matching from code or tests alone.

## Smoothness

Every version stays buttery smooth. Do this for each change to web or Android screens, also when the task does not mention it.

- Read "Motion, feedback and speed" in `DESIGN.md` first. Its limits and its list of what keeps the app smooth apply to every version.
- After an Android screen change, run `node scripts/qa/pulse/smooth.mjs <adb serial>` with the QA build on a real phone. Fix a failure before calling the work done. If no phone is connected, say that smoothness was not checked. An emulator result does not count.
- After a web change, run `npm run build`. It stops when the first load is too large. Move code out of the first load instead of raising the limit.
- Compare with the previous version, not only with the limit. Report an action that became slower, even within the limit.
