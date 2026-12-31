import { getAppPublicUrl, getAppTitle } from '../appInfo';
import { buildPrivacyPolicySections, PRIVACY_EFFECTIVE_DATE } from '../privacy/privacyContent';

export interface PrivacyViewProps {
  readonly publicBaseUrl?: string;
  readonly privacyContactEmail?: string;
  readonly onBack?: () => void;
}

export function PrivacyView({ publicBaseUrl, privacyContactEmail, onBack }: PrivacyViewProps) {
  const appTitle = getAppTitle();
  const appUrl = getAppPublicUrl(publicBaseUrl);
  const sections = buildPrivacyPolicySections({ publicBaseUrl, privacyContactEmail });

  return (
    <div className="hs-privacy-shell" data-view="privacy">
      <div className="hs-privacy-container">
        <header className="hs-privacy-header">
          <nav aria-label="Breadcrumb">
            {onBack ? (
              <a
                className="hs-btn hs-btn-secondary hs-privacy-back"
                href="/"
                onClick={(event) => {
                  event.preventDefault();
                  onBack();
                }}
              >
                &larr; Back to {appTitle}
              </a>
            ) : (
              <a className="hs-btn hs-btn-secondary hs-privacy-back" href="/">
                &larr; Back to {appTitle}
              </a>
            )}
          </nav>
          <span className="hs-privacy-brand">{appTitle}</span>
        </header>

        <main className="hs-card hs-privacy-card" aria-labelledby="hs-privacy-title">
          <h1 id="hs-privacy-title" className="hs-privacy-title">
            {appTitle} Privacy Policy
          </h1>
          <p className="hs-privacy-meta">
            Effective Date: {PRIVACY_EFFECTIVE_DATE}
            {appUrl ? (
              <>
                {' '}
                &middot; Application URL:{' '}
                <a className="hs-legal-link" href={appUrl}>
                  {appUrl}
                </a>
              </>
            ) : null}
          </p>

          {sections.map((section) => (
            <section
              key={section.id}
              className="hs-privacy-section"
              aria-labelledby={`hs-privacy-sec-${section.id}`}
            >
              <h2 id={`hs-privacy-sec-${section.id}`} className="hs-privacy-heading">
                {section.heading}
              </h2>
              {section.paragraphs.map((text, idx) => (
                <p key={idx} className="hs-privacy-text">
                  {text}
                </p>
              ))}
              {section.bullets ? (
                <ul className="hs-privacy-list">
                  {section.bullets.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              ) : null}
              {section.links || section.notes ? (
                <div className="hs-privacy-summary-box">
                  {section.links?.map((link) => (
                    <div key={link.href}>
                      <strong>{link.label}</strong>{' '}
                      <a
                        className="hs-legal-link"
                        href={link.href}
                        rel={link.href.startsWith('https://') ? 'noopener noreferrer' : undefined}
                      >
                        {link.text}
                      </a>
                    </div>
                  ))}
                  {section.notes?.map((note) => (
                    <div key={note.label}>
                      <strong>{note.label}</strong> {note.text}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ))}
        </main>

        <footer className="hs-privacy-footer">
          <p>
            &copy; 2026 {appTitle} &middot;{' '}
            <a className="hs-legal-link" href="/">
              Return to {appTitle}
            </a>
          </p>
        </footer>
      </div>
    </div>
  );
}
