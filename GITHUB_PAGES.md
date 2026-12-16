# Publish Magic Container on GitHub Pages

The ZIP contains a complete static site and its editable sources. Extract its contents directly into your repository folder: `index.html` belongs beside `assets/`, `lab/`, `implementations/`, and `.nojekyll`. There is no enclosing project directory inside the archive.

## Publish

1. Create an empty GitHub repository named `magic-container`. Extract the ZIP into your local repository folder, including the hidden `.nojekyll` and `.gitignore` files.
2. Commit and push the extracted files. For a new local repository, run the following commands after replacing `YOUR-USERNAME`:

```sh
git init -b main
git add .
git commit -m "Publish Magic Container"
git remote add origin https://github.com/YOUR-USERNAME/magic-container.git
git push -u origin main
```

For an existing Git repository, use its existing branch and remote instead of running the initialization and remote-creation commands.

3. In the repository, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select **main** and **/(root)**, and save.
4. Open the address GitHub displays after deployment. A project repository named `magic-container` normally uses `https://YOUR-USERNAME.github.io/magic-container/`.

The checked-in HTML, CSS, JavaScript, shader code, and source browser are ready to serve. `.nojekyll` keeps this a static publication; no custom Actions workflow or build installation is required for the initial deployment. Local links retain the repository subpath.

GitHub Pages is normally public, including sites built from private repositories. This static package has no sign-in gate. Choose repository visibility and hosting access accordingly.

Official instructions: [configure the publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and [create a Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site).

## Run locally

From the repository root:

```sh
python3 serve.py
```

Open `http://127.0.0.1:8000/`. On Windows, use `py -3 serve.py` or `start.bat`. Stop the server with Ctrl+C. This local server binds to your own machine.

The hosted page uses HTTPS. Available GPU paths still depend on the browser, graphics driver, device, and existing permissions. The player reports the backend it actually uses; CPU workers provide a fallback. There are no API keys, account connections, remote simulation services, or external runtime packages to configure.

## Edit and rebuild

- **Page and teaching content:** `index.html` and `assets/`.
- **Demo:** `lab/src/`, `lab/index.html`, and `lab/styles.css`.
- **Language implementations:** `implementations/` and `metadata/`.
- **Algorithms and methodology:** `docs/` and `lab/docs/`.
- **Regression checks:** `tests/` and `lab/tests/`.

After editing demo modules, implementations, or metadata, regenerate the embedded player and source browser before committing:

```sh
python3 tools/build.py
npm test
python3 tools/check.py
```

Node and Python are development tools; visitors only need their browser. `assets/sources.js` and `lab/player.html` are generated files and are included in the repository so Pages can serve them directly.

To export a new ZIP from this repository:

```sh
python3 tools/export-pages.py --output ../magic-container-github-pages.zip
```

The export validates local links, embedded source parity, and ZIP integrity. It includes the 20 serial implementations and 60 acceleration recipes, with `index.html` at the root, plus a SHA-256 file manifest. Captured screenshots, historical execution logs, Git internals, build caches, and hosting account configuration are omitted.
