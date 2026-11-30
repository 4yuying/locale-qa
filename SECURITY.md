# Security Policy

## Supported versions

Security fixes are made on the latest release of Locale QA (`locale-layout-qa`). Please update to the latest version before reporting.

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

Report privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (GitHub private vulnerability reporting). Include:

- The affected version or commit SHA
- The exact command and configuration (with test data only)
- What you expected and what happened
- A sanitized report excerpt, if relevant

You should receive an acknowledgement within 7 days.

## Scope notes

Locale QA runs a local Chromium browser against URLs you choose and writes reports, crops and screenshots to paths you choose. Run it only against applications and test data you are allowed to test. Reports redact common credential keys, but readable page text and selected scenario values can still appear, so review reports before sharing them.
