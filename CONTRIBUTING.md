# Contributing Guidelines

Thank you for your interest in contributing to **Cloud Dynasty — Enterprise Operational Digital Twin**!

## How to Contribute

1. Fork the repository.
2. Clone your fork:
   ```bash
   git clone https://github.com/<your-username>/cloud-dynasty-twin.git
   cd cloud-dynasty-twin
   ```
3. Create a new branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
4. Make your changes.
5. Test your changes locally:
   ```bash
   npm install
   npm run lint
   npm run build
   npm test
   ```
6. Commit your changes with a clear commit message.
7. Open a Pull Request against `main`.

## Code Guidelines

- Write clean and readable TypeScript/React code.
- Follow existing coding conventions (strict TypeScript, Zod validation on inputs, Tailwind CSS styling in `client/src`).
- Keep security boundaries intact (no hardcoded secrets, preserve RBAC checks and SSRF guards).
- Add comments where necessary to explain non-obvious logic.
- Update documentation (`README.md`, `FAQ.md`, `CHANGELOG.md`) when adding or changing features.
- Always run `npm run lint`, `npm run build`, and `npm test` before submitting changes.

## Reporting Issues

Use GitHub Issues (and the [Bug Report Template](.github/ISSUE_TEMPLATE/bug_report.md)) to report bugs or suggest features.

Thank you for helping improve this project!
