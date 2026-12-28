# OpenSchem: notes for AI workers

Project constraints, code map and test commands: [docs/HANDOFF.md](docs/HANDOFF.md).

## Text in the app

The screens, messages, the About guide (`ui/about/`) and release notes are for people who use the app. Say what they can do or what changed for them. Leave out how it is built, cached, tested or numbered, "unverified" notes, and pull request or commit references. Put those in the pull request or developer documentation. Keep warnings, limits and error help that users need, and keep the release history of removed features.

Full rule: [user-facing text](https://github.com/Shwhat/Agents/blob/main/docs/user-facing-text.md).

## Release notes

For changes users notice, add a new section at the top of the release notes as `## Short title`, without a number. Use one section per pull request, with `### Topic` headings inside it when it has several topics. Do not add to a section that is already on `main` or reword its title. The build adds the number and date. See [HANDOFF.md](docs/HANDOFF.md).
