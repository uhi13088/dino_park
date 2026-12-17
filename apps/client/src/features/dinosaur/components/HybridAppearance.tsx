import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { hybridAssetUrl } from '@/game/parkArtwork';

interface Props {
  speciesId: string;
  name: string;
  sheetUrl?: string;
  modelUrl?: string;
}

export function HybridAppearance({ speciesId, name, sheetUrl, modelUrl }: Props) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string>();
  const sheet = hybridAssetUrl(speciesId, 'sheet', sheetUrl);
  const model = hybridAssetUrl(speciesId, 'model', modelUrl);
  if (!sheet && !model) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs">
      {sheet && (
        <button
          type="button"
          className="min-h-11 font-bold underline underline-offset-2"
          aria-haspopup="dialog"
          onClick={() => {
            setFailed(undefined);
            setOpen(true);
          }}
        >
          네 방향 시트 보기
        </button>
      )}
      <span>{model ? '파크 3D 모델 등록됨' : '3D 모델 미등록'}</span>
      {open && sheet && (
        <Modal isOpen onClose={() => setOpen(false)} title={name} size="xl">
          {failed === sheet ? (
            <p role="alert">시트를 불러오지 못했어요. 다시 열어주세요.</p>
          ) : (
            <a
              href={sheet}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="원본 시트 새 창에서 보기"
            >
              <img
                alt={`${name} 정면, 왼쪽, 뒤, 오른쪽 모습`}
                className="max-h-[54dvh] w-full object-contain"
                src={sheet}
                onError={() => setFailed(sheet)}
              />
            </a>
          )}
        </Modal>
      )}
    </div>
  );
}
