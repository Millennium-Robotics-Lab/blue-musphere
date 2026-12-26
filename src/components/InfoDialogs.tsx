import type { LibraryData, ViewMode } from '@/types';
import { formatNumber } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export type InfoDialog = 'audit' | 'method' | 'about';

interface InfoDialogsProps {
  view: ViewMode;
  library: LibraryData | null;
  active: InfoDialog | null;
  onClose: () => void;
}

const shortcuts = [
  ['/', 'Search the library'], ['↓ / ↑', 'Browse search results'],
  ['Enter', 'Play focused result'], ['Space', 'Play or pause on the map'],
  ['+ / −', 'Zoom in or out'], ['0', 'Fit filtered tracks'],
  ['C', 'Center selected track'], ['F', 'Toggle fullscreen'],
  ['P', 'Previous track'], ['N', 'Next similar track'],
  ['L', 'Toggle loop'], ['A', 'Toggle auto-play'],
  ['K', 'Play or pause'], ['Esc', 'Close a panel'],
];

export function InfoDialogs({ view, library, active, onClose }: InfoDialogsProps) {
  const onOpenChange = (open: boolean) => {
    if (!open) onClose();
  };
  const audit = library?.audit;
  const chosenLayout = library?.layouts.candidates.find((c) => c.id === library.layouts.selected);
  const links = chosenLayout?.quality.defaultLinks;

  const auditRows: Array<[string, number | string]> = audit
    ? [
        ['Referenced recordings', audit.recordings],
        ['Measured original files (saved audit)', audit.measured],
        ['Distinct file hashes', audit.distinctAudioHashes],
        ['Duplicate file entries', audit.duplicateFileEntries],
        ['Missing files', audit.fileMissing],
        ['Hash comparisons unavailable', audit.hashComparisonsUnavailable],
        ['Hash mismatches against saved metadata', audit.hashMismatches],
        ['Unmeasured recordings', audit.unmeasured],
        ['Stale measurements excluded', audit.staleMeasurements],
        ['Missing titles', audit.missingTitles],
        ['Placeholder titles', audit.placeholderTitles],
        ['Unknown composer credits', audit.unknownComposers],
        ['Imported credits not independently verified', audit.importedCreditsNotIndependentlyVerified],
        ['Note/catalog mismatches', audit.catalogNoteMismatches],
        ['Duration disagreements over 1 s', audit.durationDifferencesOverOneSecond],
        ['Non-recording notes skipped', audit.skippedNotes.length],
      ]
    : [];

  return (
    <>
      <Dialog open={active === 'audit'} onOpenChange={onOpenChange}>
        <DialogContent id="audit">
          <DialogTitle>Data quality</DialogTitle>
          <DialogDescription>
            {audit ? `Saved original-file audit. ${audit.scope}` : 'Loading audit data…'}
          </DialogDescription>

          {audit && (
            <>
              <table className="mt-4 w-full border-collapse text-xs">
                <tbody id="audit-summary">
                  {auditRows.map(([label, value]) => (
                    <tr key={label} className="border-b border-[var(--border)]">
                      <td className="py-2 pr-3 text-[var(--ink-secondary)]">{label}</td>
                      <td className="tabular-nums py-2 text-right font-semibold text-[var(--ink)]">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3 className="mt-6 text-sm font-semibold text-[var(--ink)]">{view === 'melody' ? 'Map accuracy' : 'Layout comparison'}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {view === 'melody' && links ? (
                  <>
                    At the default cutoff of 0.60, {links.nearby} of {links.pairs} linked pairs fall within each other’s
                    ten nearest stars. The table compares the ten highest scores for every recording with its ten nearest
                    stars, including weak matches. These checks measure placement. They cannot confirm a shared melody.
                  </>
                ) : 'Scored against MusicCoCa audio embeddings. These scores measure projection fidelity, not listening approval.'}
              </p>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[11px] text-[var(--ink-muted)]">
                      <th className="py-2 text-left font-medium">Layout</th>
                      <th className="py-2 text-right font-medium">10-neighbor retention</th>
                      <th className="py-2 text-right font-medium">Trustworthiness</th>
                    </tr>
                  </thead>
                  <tbody id="layout-comparison">
                    {library?.layouts.candidates.map((candidate) => {
                      const isChosen = candidate.id === library.layouts.selected;
                      return (
                        <tr
                          key={candidate.id}
                          className={isChosen ? 'chosen bg-[var(--accent-soft)]' : 'border-b border-[var(--border)]'}
                        >
                          <td className="py-2 px-1.5 font-medium text-[var(--ink)]">
                            {candidate.name}
                            {isChosen ? ' (selected)' : ''}
                          </td>
                          <td className="tabular-nums py-2 px-1.5 text-right text-[var(--ink)]">
                            {formatNumber(candidate.quality.neighborRetention * 100, 1)}%
                          </td>
                          <td className="tabular-nums py-2 px-1.5 text-right text-[var(--ink)]">
                            {formatNumber(candidate.quality.trustworthiness, 3)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div id="audit-limits" className="mt-4 space-y-1.5">
                {audit.limits.map((limit) => (
                  <p key={limit} className="text-xs leading-relaxed text-[var(--ink-muted)]">
                    {limit}
                  </p>
                ))}
              </div>
              <p id="audit-time" className="mt-4 text-[11px] text-[var(--ink-muted)]">
                Original-file audit saved: {new Date(audit.checkedAt).toLocaleString()}
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={active === 'method'} onOpenChange={onOpenChange}>
        <DialogContent id="method">
          <DialogTitle>How to read the atlas</DialogTitle>
          <DialogDescription>
            {view === 'melody'
              ? 'Follow the lines to compare tunes and arrangements. Nearby stars can be unrelated.'
              : 'Nearby recordings tend to sound alike. Select a marker to see its closest matches.'}
          </DialogDescription>

          <div className="mt-4 space-y-3 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
            <p>
              Each marker represents one recording, colored by its imported composer credit. Click any marker or title to
              listen and inspect its closest musical neighbors.
            </p>
            {view === 'melody' ? (
              <p id="projection-method">
                Strong matches pull stars together in the force-directed map. All stars repel each other.
                Positions stay fixed when you change the cutoff. Faint lines show matches at or above 0.60
                that also meet your cutoff. Select a star to see its top matches. Use the scores to compare pairs.
              </p>
            ) : chosenLayout && (
              <p id="projection-method">
                The current layout is {chosenLayout.name}, selected from three UMAP settings by 10-neighbor
                retention. Its retention is {formatNumber(chosenLayout.quality.neighborRetention * 100, 1)}%; this
                measures agreement with the original rankings, not listening approval. The axes have no physical units, and
                global distances or empty gaps should not be interpreted as genre boundaries.
              </p>
            )}
            <p>
              Music similarity compares 768-dimensional MusicCoCa audio embeddings from up to five 10-second sections
              of each original recording. Neighbor lists and connecting lines use cosine similarity before projection.
              Identical files are fitted once. Scores are similarities, not probabilities or proof of a shared melody.
            </p>
            <p>
              Melody similarity ranks each pair by its higher score. Solid lines show matches in the lead tune.
              Dashed lines show possible arrangements with similar changes in harmony. Both methods allow key changes.
              Each score compares the alignment with typical matches for both recordings. Titles and credits have no effect.
              Shared chords or repeated patterns can produce false matches. Times refer to the original recordings.
            </p>
            <p>
              Strong candidates and long matches rank in each other’s top four and score at least 0.60.
              Strong candidates share at least eight seconds of lead material. Long matches span at least
              20 seconds of harmony. These are experimental results awaiting listening review.
            </p>
            <p>
              Game context remains under research. Imported
              titles, composer credits, and game context remain unverified claims. Open Data quality to inspect known
              gaps.
            </p>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-xs">
              <p className="font-medium text-[var(--ink)]">Keyboard shortcuts</p>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-y-1.5 gap-x-4 text-[var(--ink-secondary)]">
                {shortcuts.map(([key, action]) => (
                  <span key={key} className="flex items-center gap-2">
                    <kbd className="rounded border border-[var(--border)] bg-[var(--surface-solid)] px-1.5 py-0.5 text-[11px]">
                      {key}
                    </kbd>
                    {action}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={active === 'about'} onOpenChange={onOpenChange}>
        <DialogContent id="about">
          <DialogTitle>About Blue Musphere</DialogTitle>
          <DialogDescription>
            Explore {library ? library.tracks.length + ' ' : ''}Blue Archive recordings by how they sound. Start with a favorite and
            follow the lines to find similar music.
          </DialogDescription>
          <div className="mt-4 space-y-4 text-[13px] text-[var(--ink-secondary)]">
            <div className="flex flex-wrap gap-4 font-medium text-[var(--accent-ink)]">
              <a className="underline underline-offset-4" href="https://github.com/Millennium-Robotics-Lab/blue-musphere"
                target="_blank" rel="noopener noreferrer">Source code</a>
              <a className="underline underline-offset-4" href="https://github.com/Millennium-Robotics-Lab/blue-musphere/issues"
                target="_blank" rel="noopener noreferrer">Report an issue</a>
            </div>
            <p className="border-t border-[var(--border)] pt-3 text-xs leading-relaxed text-[var(--ink-muted)]">
              Unofficial fan project, not affiliated with or endorsed by NEXON Games or Yostar. Blue Archive music,
              titles, and the night sky background belong to their respective rights holders. The default page uses
              embedded YouTube and Bilibili players. On mobile, Bilibili opens in the app or browser.
              The original audio version streams audio files directly.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
