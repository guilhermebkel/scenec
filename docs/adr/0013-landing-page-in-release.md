# 0013. The landing page is published by the release workflow

Status: accepted.

The landing page in `site/` used to have its own workflow, `pages.yml`, which ran on every push to `main` that touched `site/`. The release then started it a second time with `gh workflow run`, so one release ran two deploys, and a push that changed only the site went live without a version.

The `pages` job of `.github/workflows/release.yml` now deploys the page. It needs the `release` job and checks out the release tag, so the page is the one released with the package and the version and date the release wrote. The job runs also when a release is resumed with `none` on a tag that exists. `pages.yml` is gone.

Consequence: a change to `site/` reaches `scenec.guilherr.me` only with a release. A change to `site/` alone needs a `patch`, `minor` or `major` release: `none` publishes the page as the existing tag has it. The workflow keeps its own concurrency group `pages`, so a deploy is not cancelled by another one.
