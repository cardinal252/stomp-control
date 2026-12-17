# User guide website (GitHub Pages)

The guide at <https://cardinal252.github.io/stomp-control/> is built from this folder by
[.github/workflows/pages.yml](../.github/workflows/pages.yml) on every push to `main` that touches the guide.

- `index.md` (home) and `getting-started.md` live here.
- The chapters are **not** copied by hand: `prepare.sh` copies `docs/guide/*.md` into `site/guide/` and
  `docs/screenshots/` into `site/screenshots/` (both git-ignored), adds the front matter and points links outside the
  guide at GitHub. Edit the chapters in `docs/guide`.
- A new page in `docs/guide` must be added to the list in `prepare.sh` (its sidebar title and order); the script
  fails otherwise.
- Theme: [Just the Docs](https://just-the-docs.com), pinned in `_config.yml`, with the app's colours in
  `_sass/color_schemes/stomp.scss`.

Build locally (Ruby with Bundler; the `github-pages` gem matches what GitHub runs):

```bash
site/prepare.sh
bundle exec jekyll serve --source site    # with a Gemfile holding: gem "github-pages", group: :jekyll_plugins
```

Then open <http://localhost:4000/stomp-control/>.

First-time setup: in the repository's Settings > Pages, set Source to **GitHub Actions**.
