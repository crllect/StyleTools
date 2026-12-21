# Security Policy

StyleTools runs with access to sensitive browser functionality: page content, cookies and site
storage, user scripts, and code injected into pages and their frames. Reports about security and
privacy problems are welcome and should be made privately.

## Reporting a vulnerability

Report vulnerabilities through GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** and fill in the form. The report is visible only to you and the
   maintainers.

This depends on private vulnerability reporting being enabled for the repository. If the button is
missing, open an issue that asks for a private way to report a security problem, and leave out every
detail of the problem itself.

## What to include

- What an attacker could do, and what they need first (a malicious page, a frame, a user script,
  site access, a user action).
- The affected part of StyleTools, and its version or commit.
- Browser, browser version and operating system.
- Steps to reproduce, ideally with a minimal page you made yourself.
- The StyleTools permissions and settings involved, such as site access and Premature injection.
- A suggested fix, if you have one.

Replace real cookies, tokens, credentials and personal information with placeholders, in private
reports too.

## Why not a public issue

A public report exposes people who use StyleTools before a fix exists. Reproduction material can
also contain session data or private page content, which stays visible in notifications and copies
even after an issue is edited or deleted.

## Responsible disclosure

- Give the maintainers a chance to investigate and fix the problem before you share details
  publicly, and coordinate the disclosure in the private report.
- Test only with your own accounts, data and browser profiles.
- Don't access, change or keep other people's data, and don't disrupt services.
