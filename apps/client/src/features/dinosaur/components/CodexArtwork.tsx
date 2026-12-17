import {
  CODEX_SIZE_LABELS,
  CODEX_CATEGORY_LABELS,
  type DinosaurCodexEntry,
} from '@dino-park/shared';
import { dinosaurArtwork, hybridArtworkUrl } from '@/game/parkArtwork';

export function CodexArtwork({
  entry,
  silhouette = false,
}: {
  entry: DinosaurCodexEntry;
  silhouette?: boolean;
}) {
  const imageUrl = dinosaurArtwork(entry.speciesId) ?? entry.imageUrl;
  if (!imageUrl) {
    return (
      <span className="codex-profile-tag">
        {CODEX_CATEGORY_LABELS[entry.category]} · {CODEX_SIZE_LABELS[entry.size]}
      </span>
    );
  }
  return (
    <div className={`codex-art ${silhouette ? 'is-silhouette' : ''}`} aria-hidden="true">
      <img src={hybridArtworkUrl(imageUrl)} alt="" loading="lazy" width="120" height="108" />
    </div>
  );
}
