# Blue Musphere

Explore Blue Archive recordings on a music similarity map and listen through YouTube or Bilibili.

## Run locally

Requires Node.js 22+. The bundled static dataset is ready to use.

```sh
npm install
npm start
```

Open http://127.0.0.1:4321. Set `PORT` to use another port. The server binds to loopback.

The unlisted local audio version is at http://127.0.0.1:4321/listen-local/.
It streams original files from `.local/audio-files.json` with seeking support.
The live version is https://millennium-robotics-lab.github.io/blue-musphere/listen-local/.
GitHub Pages downloads the `audio-library-v1` release bundle during deployment.
To rebuild the bundle, run `node scripts/package-pages-audio.mjs`.
To stage it locally, set `PAGES_AUDIO_DIR=.local/pages-audio` with `npm run build:pages`.
The path has no navigation link and requests no indexing. It does not require authentication.

For UI development with Vite HMR and production builds:

```sh
npm run dev:ui      # Vite dev server
npm run build       # Build UI bundle into public/
npm run build:pages # Build and stage static GitHub Pages output in dist/
```

Default-site startup and playback do not require local audio, `.local/`, Python, FFmpeg, or a measurement/import run. The site is purely static (`public/` locally, `dist/` on GitHub Pages). The default site does not serve recordings. The optional local listening path streams files from this machine. YouTube and Bilibili playback require internet access.

## Deployment (GitHub Pages)

The repository includes `.github/workflows/deploy-pages.yml` to build and deploy automatically to GitHub Pages on pushes to `main` (and manual workflow dispatches).

1. Push the repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Run the **Deploy to GitHub Pages** workflow (or push to `main`).

All asset and dataset URLs resolve relative to the page base (`./`), so the site works on both `https://<user>.github.io/<repo>/` and a custom root domain without changing code.

## Listening and sources

`public/library.json` is the static metadata and measurement dataset. Track IDs join it to two static source inventories:

- `public/youtube-sources.json`: 411 metadata matches (140 official and 271 community uploads) and 3 related-only records.
- `public/bilibili-sources.json`: 362 metadata matches (3 official `@蔚蓝档案` uploads, 358 community uploads, and 1 unclassified upload) and 52 related-only records (49 Sound Archive concert/live recordings referencing full concert uploads without per-track timestamps, plus 3 shortened/unmatched edits). Regenerate from `research/bilibili-evidence.json` via `npm run build:bilibili-sources`.

Metadata matches do not establish audio identity, embedding permission, regional availability, or upload rights.

The compact right panel includes a **Play source** switch (**YouTube** / **Bilibili**, saved in local storage), uploader classification, watch link, source selector, and retry/provider-switch controls. YouTube uses one persistent IFrame API player connected to the bottom playback bar (play/pause, Previous/Next/Loop, seek, volume). On mobile, **Open on Bilibili** opens the selected upload and part in the browser or Bilibili app. On desktop, Bilibili uses its embedded iframe player (`player.bilibili.com/player.html` with `bvid`, `cid`, `p`, `danmaku=0`, and `referrerpolicy="no-referrer"`). Because Bilibili's embedded iframe does not expose a cross-origin JavaScript transport API, play/pause, seek, and volume are controlled directly inside the visible Bilibili player while Previous/Next track navigation remains active in the bottom bar. Closing the track panel or switching providers pauses YouTube or unloads the Bilibili iframe so hidden audio does not continue playing.

The API loader retries interrupted or stalled requests up to three times with delays of 1.5 and 3 seconds. Stalled script attempts expire after 12 seconds and are replaced. The iframe reports slow readiness after 8 seconds and allows 30 seconds before showing Retry. Discarded players cannot update the current playback state.

The player reports removed/private videos, embedding refusal, player failures, referrer errors, API loading failures, and browser autoplay blocking. Some restrictions can only be described by YouTube itself. Use another listed source or Open on YouTube when playback fails. Playback is subject to ads, network delays, uploader restrictions, and regional rules. No gapless playback or crossfade is promised.

The player has at least a 200 × 200 pixel viewport. Desktop uses a fixed 380-pixel panel with a player at least 348 × 200 pixels. Mobile allocates a dedicated panel below the map. Fullscreen retains the listening panel. The server and page use `strict-origin-when-cross-origin` referrer policy and pass the page origin to the API.

Official requirements checked on 2026-12-05: [IFrame API reference](https://developers.google.com/youtube/iframe_api_reference), [embedded-player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality). Keep the player visible and its native controls unobstructed.

## Metadata and measurements

The dataset retains 414 referenced recordings, 72 placeholder titles, and 73 unknown composer credits. Other credits remain imported claims. Known Hina and Hatsune Miku vocals are separated from composer credits. Source filenames, edition labels, and game context can be incomplete or wrong.

Measurements describe the original files sampled before this migration, not the YouTube audio. The saved original-file audit does not establish current third-party playback. Measurements summarize up to three 12-second excerpts and do not classify genre, emotion, or BPM.

Music similarity is the default view. `public/music-layout.json` supplies positions and top-20 neighbors for all 414 recordings. It uses normalized 768-dimensional MusicCoCa embeddings from up to five 10-second sections per original recording. Neighbors and connecting lines use cosine similarity in the original embedding space. Three deterministic UMAP projections are compared by ten-neighbor retention; the selected projection supplies map positions. Identical audio hashes share a position and are excluded from each other’s neighbor lists. The listening panel shows cosine scores, not probabilities.

Game context remains disabled while research continues. No game-context relationships affect map positions. Unreviewed style candidates are not shown as verified genres. Distances and gaps do not establish musical categories. Data quality exposes projection fidelity and the saved original-file audit.

To regenerate the compact public layout from local offline analysis, run `npm run build:music-layout` (requires local `research/music/full.json`, which is excluded from the public repository). The browser and ordinary startup use only the compact public files.

## Melody similarity

Select **Melody similarity** or open [Burning love from Sound Archive Live](http://127.0.0.1:4321/listen-local/?view=melody#ba-bgm-variant-abd2cff12b0a5d15-original).
Each star represents one recording. Solid lines connect similar lead tunes. Dashed lines connect possible arrangements with similar changes in harmony.
Select a star and press **C** to zoom in. Press **0** to fit the map.

The player lists up to eight recordings, ranked by the higher score for each pair.
When both methods meet the cutoff, the player shows both scores and separate passage times under one title.
With original audio available, **Here** and **Match** start playback at the two passage times.
Third-party uploads may have different timings. Switching views keeps the current recording and changes the links and playback recommendations.

**Minimum score** defaults to 0.60. Adjust it in the player from 0.40 to 0.90. The browser saves the setting across both maps.
The cutoff applies independently to each method, including the scores, selected links, Next and automatic playback.
Faint background lines show links that meet both your cutoff and the default 0.60 threshold.
Every recording remains searchable. Changing the cutoff keeps star positions fixed.
Each method calculates its scores separately. A shared catalog entry has no effect on either score.
Old links with `?view=arrangement` open the unified map.

The app loads `public/melody-layout.json` on demand. It contains star positions and two independent rankings with passage times.
Each ranking includes the top 20 results and all other matches scoring at least 0.40.
The offline pipeline checks each original file against its SHA-256 digest and uses the canonical IDs from the atlas.
No title, composer, story relationship or MusicCoCa score enters the melody matcher.

1. [MELODIA](https://essentia.upf.edu/reference/std_PredominantPitchMelodia.html) estimates the lead pitch across each recording. Each 200 ms frame combines lead pitch classes (60%) with spectral peaks from 180 to 2000 Hz (40%). The matcher removes a local average, includes nearby frames and discounts frames without a detected lead.
2. [Local sequence alignment](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C7/C7S3_CommonSubsequence.html) searches for matching passages. It tests the original key and two offsets estimated from pitch-class profiles. Steps can advance one or two frames on either side. Each step pays 0.29, plus 0.16 for an unequal step.
3. For a raw alignment score `r`, let `b` be the geometric mean of the two recordings’ median raw scores. The displayed score is `r / (r + 3b)`. It measures relative alignment strength. It does not estimate a probability.
4. A strong candidate must rank in both top fours, score at least 0.60 and span eight seconds on both sides. These are exploratory review criteria. Shared accompaniment, repeated patterns and pitch errors can mislead the matcher.
5. The builder gives each pair one spring based on its higher score. Stronger matches get shorter, stiffer springs.
   Below 0.60, only mutual first choices scoring at least 0.40 get a weak spring.
   Stars repel each other. A seeded simulation runs for 800 steps offline and saves the resulting positions.

The arrangement matcher uses the same spectral peaks without the lead estimate. It compresses the energy of each of twelve pitch classes, averages pairs of frames and removes a ten-second moving background.
It runs the local alignment at all twelve key offsets. The best window on each side has 400 ms resolution.
It uses the same score formula with its own medians. The two scores are never averaged.
The **Long match** label requires a reciprocal top-four ranking, a score of at least 0.60 and at least 20 seconds on each side.
These review thresholds are provisional. Different melodies can share a chord progression.

### Reproduce the analysis

Use the project root, FFmpeg, uv, Node.js and the local original-file inventory. Run `npm run build` first if the canonical catalog changed.
The Python scripts use Python 3.12 and store intermediate features in `.local/melody-v1/`. Change the cache version if the extraction method changes.

```sh
uv run scripts/extract-melody.py --selection scripts/melody-pilot.json
uv run scripts/analyze-melody.py --selection scripts/melody-pilot.json
uv run scripts/extract-melody.py
uv run scripts/analyze-melody.py
uv run scripts/analyze-melody.py --method arrangement
npm run build:melody-layout
npm run test:melody
uv run scripts/check-melody.py --controls
uv run scripts/check-melody.py --arrangement --controls
```

The 30-recording pilot covers 435 pairs. The full run covers 83,845 pairs across 410 recordings.
Run `node scripts/evaluate-melody.mjs` to regenerate the local listening list at `research/melody/review.md` from the bundled results.
Run `node scripts/evaluate-melody.mjs arrangement` for `research/arrangement/review.md`.
Groups connect direct candidates for review. Membership does not imply that every pair shares a theme.

The first run retrieved another same-title recording in the top four for 80 of 95 queries. MusicCoCa did so for 9.
Excluding pilot titles gave 50 of 61 and 5 of 61 respectively. Repeated titles are an imperfect proxy for related versions.
All 79 strong pairs outscored ten two-second block shuffles per pair. This control checks temporal order, and selection favors high scores.

The arrangement ranking retrieved a same-title version for 95 of 95 eligible recordings in the top four.
Using the imported catalog entries, the top four included another version for 97 of 97 recordings. Of 72 catalog pairs, 71 matched in both directions.
All 140 long matches outscored ten shuffled controls.

The unified map links 162 pairs at 0.60. For each pair, both stars fall within each other’s ten nearest neighbors.
Across all 410 recordings, the map retains 12.9% of the top ten matches when weak matches count.
Use the links and scores to identify candidates. Proximity alone gives limited evidence.
These results apply to this catalog, which informed development. The candidates still need listening review.


## Interaction

Search titles, numbers, credits, vocalists, and edition labels. Filter by imported composer or saved recordings. Click any star or title to listen and inspect its closest musical neighbors. Drag to pan; scroll, pinch, or use zoom controls. Fit restores the filtered extent. Fullscreen (`F`) retains the player; Escape returns. `/` focuses search. Space on the map toggles playback. Saved tracks use browser local storage.

Enable **Auto-play similar music** beside Loop in the playback controls to continue when each YouTube track ends. It chooses playable neighbors from the active map and respects your filters. It avoids the last six recordings when other neighbors are available. If no playable neighbor matches, auto-play stops and shows a notice. Auto-play, Loop, and Auto-explore are mutually exclusive. Auto-explore previews another similar track after 25 seconds. Automatic track changes require YouTube; Bilibili playback stays controlled inside its player.

The map retains data-anchored bins, resolution hysteresis, fixed color ranges, stable SVG nodes, cached title offsets, selectable 14px labels, and the enlarged Fit control.

## Verification

```sh
npm run check
npm test
# Start the server, then:
npm run test:browser
```

The default tests use only bundled static data. They check credits, map geometry, source coverage, static serving, error messages, and source selection queued before API readiness. The browser test uses a simulated IFrame API to verify deterministic app behavior. It does not verify actual YouTube playback.

The mobile test checks touch targets and opens a multipart Bilibili link against a simulated destination. It does not verify external playback.

Browser coverage includes 40 drag frames, retained cell/title DOM identity and camera-relative movement, small wheel reversals, resolution changes, cell/title selection, persistent player identity, saving, related-only source selection, embedding errors, autoplay blocking, retries, composer filters, both map views, fullscreen, and responsive widths of 900, 700, 390, and 320 pixels. `TARGET_URL`, `BROWSER_EXECUTABLE`, and `PLAYWRIGHT_PACKAGE` override the URL and browser installation. It runs headless to isolate navigation from desktop input. `HEADED=1` shows it; `RECORD_DIR` optionally records motion.

The offline import, measurement, and source-research scripts remain in `scripts/` for reproducibility; they require local environment variables (`OST_ROOT`, `BA_LIBRARY_ROOT`) and local research inputs not included in the public repository. Do not run `measure` or `import` to start or deploy the public version.

## Night sky appearance

Individual recordings appear as colored stars at their exact map positions. Fixed composer colors stay consistent between the map and library. Unknown credits use gray. The expandable Composer colors legend identifies each credit. The night theme is the default; saved theme choices persist across reloads.

The background is stored at `public/images/sky-night.jpg`, from the [Blue Archive wiki sky reference](https://static.wikitide.net/bluearchivewiki/5/5f/BG_View_Sky_Night.jpg?_=20221021110540). It loads locally at runtime.

Stars use tapered four-point shapes, a white center, and blurred composer-colored light. Marker size grows as zoom^0.35. Label offsets include each star’s visible radius. This keeps labels available when zoomed in.

## License and disclaimer

Source code and scripts in this repository are licensed under the [MIT License](LICENSE).

Blue Musphere is an unofficial fan project and is not affiliated with, endorsed by, or sponsored by NEXON Games or Yostar. Blue Archive music, titles, and the night sky background belong to their respective rights holders. The public site uses YouTube and Bilibili for playback. The optional local listening path streams original files from this machine. Audio files are stored in a release bundle and included under the unlisted listening path during deployment.
