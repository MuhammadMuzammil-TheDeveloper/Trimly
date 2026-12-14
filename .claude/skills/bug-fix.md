# Skill: Systematic Bug Fixing

When asked to fix a bug:

1. Identify the file and function causing the error based on the stack trace.
2. Read the surrounding code and `CLAUDE.md` rules to understand context.
3. Check if the bug is due to a missing `branchId`, wrong status name, or missing `isActive` flag (common in this repo).
4. Suggest a fix.
5. If applicable, write/update a test to prevent regression.
6. Run the test to verify.