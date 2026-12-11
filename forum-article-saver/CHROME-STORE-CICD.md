# Chrome Web Store CI/CD (API V2)

Existing published extension:
- Publisher ID: `b3fca490-b79d-4e84-990e-0695fef2ce64`
- Extension ID: `meeidfhagnjhdnbpikinacccpdmdogop`
- Store: https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop

## One-time setup

1. Open https://console.cloud.google.com/apis/library and select/create a Google Cloud project. Enable **Chrome Web Store API**.
2. In Google Cloud IAM > Service Accounts create an account for this publisher. No broad project-level permissions are needed for the Chrome Web Store itself. Create its JSON key (private); never commit or paste it into issues.
3. In https://chrome.google.com/webstore/devconsole/b3fca490-b79d-4e84-990e-0695fef2ce64/developer add the **service account email** under **Account** / service account access. The store currently permits one service account per publisher.
4. In GitHub repo Settings > Secrets and variables > Actions > New repository secret, create `CHROME_WEBSTORE_SERVICE_ACCOUNT_JSON` and paste the **entire JSON key file contents**. Do not put credentials in the workflow or repository.
5. Open GitHub Actions > `forum-article-saver-chrome-store` > Run workflow. Run first with **publish=false**: this authenticates and reads the item version without changing the store. Then run with **publish=true** to upload the current built version and request publication.

## Normal releases

When the version changes in `forum-article-saver/package.json` on `main`, the workflow validates, builds, verifies the ZIP, obtains a short-lived access token, checks the currently submitted/published versions, uploads only a newer version and calls V2 `publish`. Google reviews the submission; API acceptance is not evidence that the version is already live.

Bump the version with `npm version --no-git-tag-version` in the extension directory. WXT reads the manifest version from `package.json`. The ZIP verifier checks each archive against that version. Chrome and Firefox use separate API workflows and separate store approval processes.

If the JSON secret is absent, CI builds but **skips** Chrome authentication/upload with an explicit summary; no accidental anonymous store call occurs. If another version is pending, the workflow **fails safely** rather than replacing that submission. For manual read-only checks, select publish=false.

API details: https://developer.chrome.com/docs/webstore/using-api/ and https://developer.chrome.com/docs/webstore/service-accounts
