import { DINOSAUR_DATA } from '@dino-park/game-data';
import { describe, expect, it } from 'vitest';
import { dinosaurArtwork, hybridAssetUrl, hybridArtworkUrl } from './parkArtwork';

describe('clay dinosaur portraits', () => {
  it('only accepts the model or sheet route issued for that lineage', () => {
    const url = '/api/experimental-hybrids/art/hybrid-abc/model';
    expect(hybridAssetUrl('hybrid-abc', 'model', url)).toBe(hybridArtworkUrl(url));
    expect(hybridAssetUrl('hybrid-abc', 'sheet', url)).toBeUndefined();
    expect(hybridAssetUrl('hybrid-def', 'model', url)).toBeUndefined();
    expect(hybridAssetUrl('hybrid-abc', 'model', 'https://example.org' + url)).toBeUndefined();
    expect(hybridAssetUrl('hybrid-abc', 'model', url + '/../other')).toBeUndefined();
    expect(hybridAssetUrl('hybrid-abc', 'model')).toBeUndefined();
  });
  it('keeps each of the original clay previews and leaves new species without a sheet unillustrated', () => {
    const sheets = DINOSAUR_DATA.filter(
      ({ unlockCondition }) => unlockCondition.value !== 'free-survey',
    ).map(({ id }) => dinosaurArtwork(id));
    expect(sheets).toHaveLength(83);
    for (const species of DINOSAUR_DATA.filter(
      ({ unlockCondition }) => unlockCondition.value === 'free-survey',
    )) {
      expect(dinosaurArtwork(species.id)).toBeUndefined();
    }
    expect(new Set(sheets).size).toBe(sheets.length);
    for (const image of sheets) expect(image).toMatch(/\.webp(?:\?.*)?$/);
  });

  it('keeps individual hybrid artwork and does not substitute another species', () => {
    expect(dinosaurArtwork('new-species')).toBeUndefined();
    expect(dinosaurArtwork('new-species', { artwork: null })).toBeUndefined();
    const idleUrl = '/custom/individual.webp';
    expect(dinosaurArtwork('new-species', { artwork: { idleUrl } })).toBe(idleUrl);
  });
});
