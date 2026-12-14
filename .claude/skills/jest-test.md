# Skill: Jest Unit Testing

When asked to write or fix tests:

1. Place test files in `tests/unit/`.
2. Import services and repositories directly.
3. Use `mongodb-memory-server` setup from `tests/setup.js` (already configured).
4. Test success paths and specific error codes (e.g., `TOO_LATE_TO_ACT`, `INVALID_STATE`).
5. Run `npm test` to verify. If tests fail, read the exact error and fix the logic, not the test, unless the test expectation is wrong.