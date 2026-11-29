# GitHub setup guide

Nothing has been pushed anywhere. These are the steps **the project owner** should follow, in order. Start with a **private** repository; make it public only after the checks in section 4.

Commands were not run by the authors against a real GitHub account *(untested)*.

## 1. What goes in the repository

Commit everything in `ME2U-V2-STAGE3/` **except** what `.gitignore` excludes. The committed `assets/js/config.js` must keep the placeholders
`YOUR_SUPABASE_URL` / `YOUR_SUPABASE_ANON_KEY` (a test, `node tests/static-check.mjs`, fails if a real project URL or key is present anywhere).
Real values are supplied at deploy time by `configure.sh` (see `DEPLOYMENT-GUIDE.md`, section 4).

Never commit: `.env`, service-role / `sb_secret_` keys, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `IP_SALT`, Supabase access tokens, database dumps, the original ZIP files.

## 2. Create a clean local repository

```sh
unzip ME2U-V2-STAGE3-FINAL.zip && cd ME2U-V2-STAGE3
git init -b main
git config user.name  "Your Name"
git config user.email "your-noreply-address@users.noreply.github.com"   # use GitHub's no-reply address, not a private email
```
Start a **fresh history** (the supplied project has no `.git`). Do not import an older repository's history without scanning it (section 4).

Review before the first commit:
```sh
git add -A
git status                      # read every line
git diff --cached --stat
git ls-files | grep -E '(^|/)\.env($|\.)|\.pem$|\.key$|\.zip$' && echo "STOP: sensitive-looking file staged"
grep -rInE "sb_secret_|service_role.?key|PRIVATE KEY|VAPID_PRIVATE_KEY *= *[A-Za-z0-9_-]{20,}" --exclude-dir=.git . \
  | grep -v -E "tests/|docs/|\.env\.example|SECURITY.md|CONTRIBUTING.md"          # expect no output
grep -n "YOUR_SUPABASE" assets/js/config.js | head -3                              # expect the placeholders
```
Then:
```sh
git commit -m "ME2U V2 Stage 3: audited release candidate (not deployed)"
```

## 3. Create the GitHub repository (private first)

**Web UI:** github.com > New repository > name `me2u` > **Private** > do **not** add a README/.gitignore/license (they already exist) > Create.

```sh
git remote add origin https://github.com/<you>/me2u.git        # or git@github.com:<you>/me2u.git with an SSH key
git push -u origin main
```
GitHub CLI alternative: `gh repo create me2u --private --source=. --remote=origin --push`.

Authenticate with a browser login / SSH key / fine-grained token limited to this one repository. Never paste a token into a file in the repo.

## 4. Before making it public

1. **Scan the whole history** for secrets, e.g. with gitleaks (`gitleaks detect --source . --log-opts="--all"`) or trufflehog. A fresh history created in section 2 should be clean; an imported one may not be.
2. If **any** real secret was ever committed (service-role key, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `IP_SALT`, access token): **rotate it first** (`DEPLOYMENT-GUIDE.md`, section 9), then rewrite or discard the history. Deleting the file in a later commit does not remove it from history.
3. The public anon/publishable key and project URL are designed to be public, but this project keeps them out of git anyway.
4. Personal data: `privacy.html` and `terms.html` contain the owner's published contact email (a Gmail address). Decide whether that should be a dedicated address before the source becomes public (audit finding S3-09).
5. Replace the contact line in `SECURITY.md` with a monitored security address, or enable GitHub private vulnerability reporting.
6. Read `docs/FINAL-AUDIT-REPORT.md` "Remaining risks": publishing the source also publishes your schema and function logic. Security must rest on RLS and secrets, not obscurity; make sure staging tests have passed first.
7. Choose and add a **LICENSE** (e.g. MIT, Apache-2.0, or keep "all rights reserved"). The authors did not choose one; the README states "no license". Legal review of `privacy.html` / `terms.html` is also still outstanding.

## 5. Recommended repository settings

* Settings > Code security: enable **Secret scanning** and **Push protection**, Dependabot alerts, private vulnerability reporting.
* Settings > Branches: protect `main` (require pull request, require status checks, no force-push).
* Settings > Actions > General: restrict workflow permissions to read-only by default.
* Do **not** store the Supabase service-role key in GitHub Secrets unless a workflow truly needs it; deploy functions from a trusted machine or a tightly scoped workflow.
* Optional CI *(untested sketch; add as `.github/workflows/tests.yml`)*:

```yaml
name: tests
on: [push, pull_request]
permissions: { contents: read }
jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - uses: actions/setup-python@v5
        with: { python-version: "3.12" }
      - run: npm i --no-save typescript
      - run: python -m pip install playwright opencv-python numpy && python -m playwright install --with-deps chromium
      - run: sh tests/run-all.sh
```
Pin third-party actions to commit SHAs if you want stricter supply-chain control.

## 6. Day-to-day workflow

```sh
git switch -c fix/short-description
# edit, then:
sh tests/run-all.sh
git checkout assets/js/config.js          # if you ran configure.sh locally: restore the placeholders
git add -p && git commit -m "..." && git push -u origin HEAD
```
Open a pull request; list what you tested **and what you could not** (see `CONTRIBUTING.md`). Releases: tag after the checklist passes, e.g. `git tag -a v3.3.0 -m "..." && git push origin v3.3.0`.

## 7. If a secret is pushed by mistake
1. Treat it as compromised: rotate it immediately.
2. Remove it from history (`git filter-repo`, or recreate the repository) and force-push; ask GitHub support to purge cached views if the repo was public.
3. Check Supabase logs for misuse. Record the incident.
