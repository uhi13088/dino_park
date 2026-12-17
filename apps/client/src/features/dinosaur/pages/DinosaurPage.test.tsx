import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCodexAcquisition, getDinosaurById } from '@dino-park/game-data';
import { DinosaurOrigin, type DinosaurCodexEntry } from '@dino-park/shared';
import DinosaurPage from './DinosaurPage';
import { discoveryLocations } from '../../exploration/discovery';

const { codex } = vi.hoisted(() => ({ codex: vi.fn() }));
vi.mock('@/api', () => ({
  tokenManager: { isAuthenticated: () => true },
  useDinosaurCodex: codex,
}));
vi.mock('@/stores/useAuthStore', () => ({ useAuthStore: () => false }));

function entry(id: string, collected: boolean): DinosaurCodexEntry {
  const species = getDinosaurById(id)!;
  return {
    speciesId: id,
    name: species.name,
    nameKo: species.nameKo,
    origin: DinosaurOrigin.NATURAL,
    category: species.category,
    rarity: species.rarity,
    size: species.size,
    description: species.description,
    habitatNames: species.habitat,
    popularity: species.stats.popularity,
    maintenanceCost: species.stats.maintenanceCost,
    hatchTimeMs: species.hatchTime,
    imageUrl: null,
    recipe: null,
    acquisition: getCodexAcquisition(species),
    collection: { discovered: true, collected, ownedCount: 0, firstCollectedAt: null },
  };
}

function openCodex(species: string) {
  codex.mockReturnValue({
    data: {
      entries: [entry('coelophysis', true), entry('helicoprion', false)],
      summary: {
        totalSpecies: 2,
        collectedSpecies: 1,
        discoveredNaturalSpecies: 2,
        collectedNaturalSpecies: 1,
        ownedSpecies: 0,
        ownedDinosaurs: 0,
        unlistedOwnedCount: 0,
      },
    },
  });
  render(
    <MemoryRouter
      initialEntries={['/dinosaur?species=' + species]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <DinosaurPage />
    </MemoryRouter>,
  );
}

afterEach(cleanup);
describe('natural species discovery in the codex', () => {
  it('indexes all natural species and all discovery spots', () => {
    expect(discoveryLocations).toHaveLength(400);
    expect(new Set(discoveryLocations.map(({ candidate }) => candidate.speciesId)).size).toBe(200);
    expect(new Set(discoveryLocations.map(({ spot }) => spot.id)).size).toBe(40);
  });
  it('shows a new egg as discovered until hatch collection, with the species requirements and a direct link', () => {
    openCodex('helicoprion');
    expect(screen.getByText(/알 포함 발견 2종 · 도감 등록 1종/)).toBeVisible();
    expect(screen.getByText(/알 발견 · 부화 후/)).toBeVisible();
    const card = screen.getByTestId('codex-entry-helicoprion');
    expect(card.querySelector('img')).toBeNull();
    expect(within(card).getByText('알 발견 · 미등록')).toBeVisible();
    expect(screen.getByText(/이 종의 연구 · DNA 연구소 Lv.20/)).toBeVisible();
    expect(screen.getByRole('link', { name: /깊은 바다 · 해저 협곡/ })).toHaveAttribute(
      'href',
      '/exploration?mission=discovery%3Asubmarine-canyon&spot=submarine-canyon&candidate=helicoprion',
    );
    fireEvent.change(screen.getByRole('combobox', { name: '수집 상태' }), {
      target: { value: 'egg' },
    });
    expect(screen.getByText('1종 표시')).toBeVisible();
    expect(screen.queryByTestId('codex-entry-coelophysis')).toBeNull();
  });
  it('keeps the guaranteed target distinct from the three random survey sites', () => {
    openCodex('coelophysis');
    expect(screen.getByText('지정 조사 · 알 1개 확정')).toBeVisible();
    expect(screen.getByText('자유 조사 해금 조건')).toBeVisible();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.filter((href) => href?.includes('mission=discovery%3A'))).toHaveLength(3);
    expect(hrefs).toContain(
      '/exploration?mission=gene-target-coelophysis&spot=dry-riverbed&hatch=coelophysis',
    );
  });
});
