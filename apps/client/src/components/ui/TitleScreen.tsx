import { version } from '../../../package.json';
import bayWide from '@/assets/images/title/crescent-bay-wide.webp';
import bayTall from '@/assets/images/title/crescent-bay-tall.webp';
import wordmark from '@/assets/images/title/dino-park-tycoon.webp';
import './TitleScreen.css';

interface TitleScreenProps {
  onStart?: () => void;
  error?: boolean;
  offline?: boolean;
}

/** 시작과 파크 로딩 사이에는 같은 장면을 유지한다. */
export default function TitleScreen({ onStart, error, offline }: TitleScreenProps) {
  return (
    <div className="game-title">
      <picture>
        <source media="(max-aspect-ratio: 6/5)" srcSet={bayTall} />
        <img className="game-title__bay" src={bayWide} alt="" draggable={false} />
      </picture>
      <h1 className="game-title__logo" lang="en">
        <img src={wordmark} width="1922" height="818" alt="Dino Park Tycoon" draggable={false} />
      </h1>
      <div className="game-title__actions">
        {error && <p role="alert">파크에 연결하지 못했어요. 다시 시도해 주세요.</p>}
        {offline && <p role="status">인터넷에 연결되면 계속할게요.</p>}
        {onStart ? (
          <button type="button" className="game-title__start" onClick={onStart}>
            {error ? '다시 시도' : '게임 시작'}
            <svg viewBox="0 0 20 24" fill="currentColor" aria-hidden="true">
              <path d="M2 4.4C2 2 4 1 6 2.2l12 7.6c1.8 1.1 1.8 3.3 0 4.4L6 21.8C4 23 2 22 2 19.6Z" />
            </svg>
          </button>
        ) : (
          <div className="game-title__start" role="status">
            <span className="game-title__spinner" aria-hidden="true" />
            불러오는 중
          </div>
        )}
      </div>
      <small className="game-title__version">v{version}</small>
    </div>
  );
}
