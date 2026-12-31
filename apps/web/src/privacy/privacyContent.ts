import { getAppPublicUrl, getAppTitle, getPrivacyContactEmail } from '../appInfo';

export const PRIVACY_EFFECTIVE_DATE = 'December 31, 2026';
export const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';

export interface PrivacyPolicyOptions {
  readonly publicBaseUrl?: string;
  readonly privacyContactEmail?: string;
}

export interface PrivacyPolicySection {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly bullets?: readonly string[];
  readonly links?: readonly {
    readonly label: string;
    readonly href: string;
    readonly text: string;
  }[];
  readonly notes?: readonly { readonly label: string; readonly text: string }[];
}

export function buildPrivacyPolicySections(
  options: PrivacyPolicyOptions = {},
): readonly PrivacyPolicySection[] {
  const appTitle = getAppTitle();
  const appUrl = getAppPublicUrl(options.publicBaseUrl);
  const contactEmail = getPrivacyContactEmail(options.privacyContactEmail);
  const urlParenthetical = appUrl ? ` (${appUrl})` : '';
  const policyUrlPhrase = appUrl ? ` at ${appUrl}/privacy` : ' on this Privacy Policy page';

  return [
    {
      id: 'overview',
      heading: '1. Overview',
      paragraphs: [
        `${appTitle}${urlParenthetical} is an offline-first, kid-safe family collection of puzzles, card games, board games, and dice games. Core gameplay works directly in your browser without requiring an account or network connection.`,
        'This Privacy Policy explains what information is accessed if you choose to sign in with Google, how that information is used and protected, and how you can revoke access or request deletion of your data.',
      ],
    },
    {
      id: 'data-we-access',
      heading: '2. Information We Access',
      paragraphs: [
        `Offline Guest Mode: When you choose “Just Play (Offline)”, ${appTitle} does not collect personal information or send account data to any server. Game saves, settings, and local statistics are stored solely in your browser’s local storage (IndexedDB and localStorage) on your device.`,
        `Optional Google Sign-In: If you sign in with Google, ${appTitle} requests only standard basic identity scopes (openid, email, profile) to identify your household account:`,
      ],
      bullets: [
        'openid — Your unique Google account identifier (used to recognize your account across sessions).',
        'email — Your email address (used for household account approval, sign-in verification, and admin management).',
        'profile — Your display name and profile picture URL (shown in the app header, leaderboards, and online family tables).',
      ],
    },
    {
      id: 'how-we-use-data',
      heading: '3. How We Use Information',
      paragraphs: [
        `Information associated with a signed-in account is used solely to provide core ${appTitle} features:`,
      ],
      bullets: [
        'Authenticating your session and enforcing household account approval.',
        'Syncing game saves, daily puzzle progress, preferences, and lifetime statistics across your devices.',
        'Displaying approved family members on private leaderboards, daily challenges, and online card/board game tables.',
      ],
    },
    {
      id: 'no-selling-no-ads',
      heading: '4. No Selling, No Ads & No Third-Party Data Brokers',
      paragraphs: [
        `${appTitle} is built for families and children. We do not sell, rent, or trade your personal information. We do not serve advertisements, embed third-party analytics or behavioral trackers, or share Google user data with data brokers or marketing networks.`,
        'Google user data is never used to train machine learning models or for targeted advertising.',
      ],
    },
    {
      id: 'security-retention',
      heading: '5. Security & Data Retention',
      paragraphs: [
        `All communication with ${appTitle} servers is encrypted in transit using HTTPS/TLS. Session tokens are stored in HttpOnly cookies protected by CSRF and strict Content Security Policy headers.`,
        `We retain signed-in account data and synced game progress only while your account remains active on the ${appTitle} server. Local Guest data stays on your device until you clear site data or delete saves in Settings.`,
      ],
    },
    {
      id: 'revocation-deletion',
      heading: '6. Revoking Google Access & Deleting Your Data',
      paragraphs: [
        `You may revoke ${appTitle}’s access to your Google account at any time from your Google Account permissions page. Revoking access immediately stops new sign-ins without deleting local saves on your device.`,
        contactEmail
          ? `To request permanent deletion of your server-side account record, synced saves, and leaderboard entries, email ${contactEmail} from the address associated with your account with the subject “${appTitle} Data Deletion Request”. Requests are processed promptly and confirmed by email.`
          : `To request permanent deletion of your server-side account record, synced saves, and leaderboard entries, contact your server administrator.`,
      ],
      links: [
        {
          label: 'Google Account Permissions:',
          href: GOOGLE_PERMISSIONS_URL,
          text: GOOGLE_PERMISSIONS_URL,
        },
        ...(contactEmail
          ? [
              {
                label: 'Privacy & Data Deletion Contact:',
                href: `mailto:${contactEmail}?subject=${encodeURIComponent(`${appTitle} Data Deletion Request`)}`,
                text: contactEmail,
              },
            ]
          : []),
      ],
      notes: contactEmail
        ? undefined
        : [
            {
              label: 'Privacy & Data Deletion Contact:',
              text: 'Contact your server administrator.',
            },
          ],
    },
    {
      id: 'children-and-changes',
      heading: '7. Children’s Privacy & Policy Updates',
      paragraphs: [
        `${appTitle} enforces kid-safe defaults: zero public free-text chat, zero ads, zero trackers, and adult banter strictly disabled for child and guest profiles. Child household accounts are created and approved only by a family administrator.`,
        `We may update this Privacy Policy as ${appTitle} evolves. Any updates will be published${policyUrlPhrase} with a revised effective date.`,
      ],
    },
  ];
}
