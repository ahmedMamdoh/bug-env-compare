# Bug Report Environment Compare

Capture the details that help explain why a project behaves differently on two machines. The comparison shows changes in the OS, architecture, installed tools, and project lockfiles.

## Try the example

With Node.js 18.11 or newer, run this from the repository.

```sh
node env-compare.mjs compare example-before.json example-after.json
```

## Compare two machines

Run this command on each machine with its copy of the project. Save the resulting files under different names.

```sh
node env-compare.mjs capture --project /path/to/project --output my-environment.json
```

Then compare the files.

```sh
node env-compare.mjs compare my-environment.json other-environment.json
```

The capture reads tool versions from the machine's command search path. It records lockfile names, sizes, and SHA-256 fingerprints for common JavaScript, Python, Go, and Rust projects. The report uses these allowlisted fields so you can review a short JSON file before attaching it to an issue. If a tool's version cannot be read, the report records it as unavailable.

Run `node --test` from the repository to verify report comparison and the command-line flow.

Available under the [MIT License](LICENSE).
