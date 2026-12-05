import { GoogleLogin } from '@react-oauth/google';
import { setIdToken } from '../auth';

// Shown on any page that requires authentication (admin pages such as the
// tree editor and My Trees) when nobody is signed in. Signing in here
// stores the verified Google ID token for the tab, then hands control back
// to the page that rendered this.
export interface NotLoggedInProps {
  /** What to do once sign-in succeeds (e.g. reload the page's data). */
  onSignedIn?: () => void;
}

export default function NotLoggedIn({ onSignedIn }: NotLoggedInProps) {
  return (
    <div
      data-testid="not-logged-in"
      style={{
        maxWidth: 480,
        margin: '72px auto',
        padding: '32px 28px',
        border: '1px solid #e2e8f0',
        borderRadius: 12,
        backgroundColor: '#ffffff',
        textAlign: 'center',
      }}
    >
      <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: 2, color: '#64748b', fontWeight: 700 }}>
        SIGN IN REQUIRED
      </p>
      <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>You&apos;re not signed in</h2>
      <p style={{ margin: '0 0 24px', fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
        This page is for tree administrators. Sign in with Google to see
        your trees and edit them — collaborators with a shared link can
        still view a tree and suggest changes without signing in.
      </p>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <GoogleLogin
          onSuccess={(credentialResponse) => {
            if (credentialResponse.credential) {
              setIdToken(credentialResponse.credential);
              onSignedIn?.();
            }
          }}
          onError={() => {
            console.error('OAuth Credential was not accepted.');
          }}
        />
      </div>
      <p style={{ margin: '20px 0 0', fontSize: 13 }}>
        <a href={import.meta.env?.BASE_URL ?? '/'} style={{ color: '#0f766e', fontWeight: 600 }}>
          Back to home
        </a>
      </p>
    </div>
  );
}
