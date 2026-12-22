# Put the studio online (GitHub Pages) - one time, about 5 minutes

Visitors only open a link. They do NOT need Node, Java, npm or a terminal. Only the people who edit the code need Node.

1. On github.com click **New repository**. Name it (for example `flower-studio`), keep it **Public**, create it.
2. Upload the project: easiest is **GitHub Desktop** (desktop.github.com). File > Add local repository > pick this folder > Publish repository.
   (Web-only alternative: on the new repo page click "uploading an existing file", drag in everything inside this folder EXCEPT `node_modules` and `dist`. GitHub accepts up to 100 files per upload, so upload `src` and `tests` separately if it complains.)
3. In the repo open **Settings > Pages**. Under **Source** choose **GitHub Actions**.
4. Open the **Actions** tab. The "Deploy to GitHub Pages" run starts by itself, takes about 1-2 minutes, and ends green.
5. Your link is `https://YOUR-NAME.github.io/REPO-NAME/` (also shown in Settings > Pages).

Every later push to `main` rebuilds and republishes the site automatically. If tests fail the site is NOT updated, so a broken build never goes live.

Needs a computer or phone with a normal modern browser that supports WebGL (Chrome, Edge, Firefox, Safari).
