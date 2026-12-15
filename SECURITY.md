# Security policy

CatTrainer handles health data (weight, medication, lab results, progress
photos). Please report security problems privately, never in a public issue
or pull request.

## How to report

- Preferred: GitHub's private vulnerability reporting, under
  **Security → Report a vulnerability** in this repository.
- Or by email to the address in `src/legal/holder.ts` (the privacy contact),
  with "Security" in the subject.

Please include what you found, how to reproduce it and what an attacker could
reach. Do not access, change or keep other people's data while testing: use
your own account, and stop as soon as you can show the problem.

## What happens next

You get an answer within 7 days. Fixes are made in private and published once
they are deployed. If personal data was exposed, the holder handles it as a
personal data breach under the GDPR (articles 33 and 34).

## Scope

This repository (the web app and the Android app built from it) and the
server fork at https://github.com/SleepyCat93/wger. Problems in upstream wger
that are not specific to CatTrainer are better reported to
https://github.com/wger-project/wger.
