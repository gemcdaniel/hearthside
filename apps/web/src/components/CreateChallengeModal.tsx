import type { FamilyWordChallengeMode } from '@hearthside/game-core';
import { validateWordtilesWord } from '@hearthside/game-wordtiles';
import { useFocusTrap } from '@hearthside/ui';
import { useEffect, useId, useRef, useState } from 'react';

export interface CreateChallengeModalProps {
  readonly open: boolean;
  readonly busy: boolean;
  readonly errorMessage: string | null;
  readonly validateWord?: (length: number, word: string) => Promise<boolean>;
  readonly onSubmit: (input: {
    readonly mode: FamilyWordChallengeMode;
    readonly secretWord: string;
    readonly hardMode: boolean;
  }) => Promise<void>;
  readonly onClose: () => void;
}

const CHALLENGE_MODES: readonly {
  readonly id: FamilyWordChallengeMode;
  readonly length: number;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    id: '4-letter',
    length: 4,
    label: '4-Letter Kid-Friendly',
    hint: 'Uses kid-safe 4-letter list',
  },
  { id: '5-letter', length: 5, label: '5-Letter', hint: 'Standard 5-letter dictionary' },
  { id: '6-letter', length: 6, label: '6-Letter', hint: 'Extended 6-letter dictionary' },
];

export function CreateChallengeModal({
  open,
  busy,
  errorMessage,
  validateWord = validateWordtilesWord,
  onSubmit,
  onClose,
}: CreateChallengeModalProps) {
  const modalRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const wordInputId = useId();

  const [mode, setMode] = useState<FamilyWordChallengeMode>('5-letter');
  const [secretWord, setSecretWord] = useState('');
  const [hardMode, setHardMode] = useState(false);
  const [masked, setMasked] = useState(true);
  const [dictState, setDictState] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');

  const modeCfg = CHALLENGE_MODES.find((m) => m.id === mode) ?? CHALLENGE_MODES[1]!;

  useFocusTrap(modalRef, {
    active: open,
    onEscape: busy ? undefined : onClose,
  });

  useEffect(() => {
    if (!open) {
      setSecretWord('');
      setHardMode(false);
      setMasked(true);
      setDictState('idle');
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const clean = secretWord.trim().toUpperCase();
    if (clean.length !== modeCfg.length) {
      setDictState('idle');
      return;
    }

    let cancelled = false;
    setDictState('checking');
    void validateWord(modeCfg.length, clean)
      .then((valid) => {
        if (!cancelled) {
          setDictState(valid ? 'valid' : 'invalid');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDictState('idle');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, secretWord, modeCfg.length, validateWord]);

  if (!open) {
    return null;
  }

  const canSubmit =
    !busy &&
    secretWord.length === modeCfg.length &&
    dictState !== 'invalid' &&
    dictState !== 'checking';

  function handleFormSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    void onSubmit({
      mode,
      secretWord: secretWord.toUpperCase(),
      hardMode,
    });
  }

  return (
    <div
      className="hs-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <section
        ref={modalRef}
        className="hs-modal hs-challenge-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <form className="hs-challenge-modal-body" onSubmit={handleFormSubmit}>
          <h2 id={titleId} className="hs-section-title">
            Create Family Word Challenge
          </h2>
          <p className="hs-library-caption">
            Pick a dictionary word for your household to solve. You won&rsquo;t be able to play your
            own challenge.
          </p>

          <div className="hs-challenge-field">
            <span className="hs-field-label">Word Length</span>
            <div className="hs-btn-group" role="group" aria-label="Challenge word length">
              {CHALLENGE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={mode === m.id ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'}
                  aria-pressed={mode === m.id}
                  disabled={busy}
                  onClick={() => {
                    setMode(m.id);
                    setSecretWord((prev) => prev.slice(0, m.length));
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <span className="hs-account-meta">{modeCfg.hint}</span>
          </div>

          <div className="hs-challenge-field">
            <label htmlFor={wordInputId} className="hs-field-label">
              Secret Word ({modeCfg.length} letters)
            </label>
            <div className="hs-challenge-word-row">
              <input
                id={wordInputId}
                type={masked ? 'password' : 'text'}
                className="hs-text-input hs-tabular hs-challenge-word-input"
                value={secretWord}
                onChange={(e) => {
                  const lettersOnly = e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase();
                  setSecretWord(lettersOnly.slice(0, modeCfg.length));
                }}
                placeholder={`${modeCfg.length}-letter word`}
                maxLength={modeCfg.length}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy}
              />
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                aria-label={masked ? 'Show secret word' : 'Hide secret word'}
                aria-pressed={!masked}
                disabled={busy}
                onClick={() => setMasked((v) => !v)}
              >
                {masked ? 'Show' : 'Hide'}
              </button>
            </div>

            {dictState === 'checking' ? (
              <p className="hs-account-meta" role="status">
                Checking dictionary…
              </p>
            ) : dictState === 'valid' ? (
              <p className="hs-challenge-valid" role="status">
                Valid word
              </p>
            ) : dictState === 'invalid' ? (
              <p className="hs-auth-error" role="alert">
                {mode === '4-letter'
                  ? 'Not in kid-friendly 4-letter word list'
                  : 'Not in word list'}
              </p>
            ) : null}
          </div>

          <div className="hs-challenge-field">
            <button
              type="button"
              className={hardMode ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'}
              aria-pressed={hardMode}
              disabled={busy}
              onClick={() => setHardMode((v) => !v)}
            >
              {hardMode ? 'Hard Mode: ON' : 'Hard Mode: OFF'}
            </button>
          </div>

          {errorMessage ? (
            <p className="hs-auth-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <div className="hs-btn-group hs-challenge-actions">
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button type="submit" className="hs-btn hs-btn-primary" disabled={!canSubmit}>
              {busy ? 'Creating…' : 'Post Challenge'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
