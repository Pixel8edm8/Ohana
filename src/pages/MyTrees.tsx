import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TreeManager } from '../components/TreeManager';
import NotLoggedIn from '../components/NotLoggedIn';
import { clearIdToken, getProfile, isTokenExpired, type GoogleProfile } from '../auth';

// "My trees" — the admin's tree list. Requires a verified sign-in; anyone
// else gets the not-logged-in page instead of a 404 or an empty prompt to
// create yet another tree.
export default function MyTrees() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<GoogleProfile | null>(null);

  useEffect(() => {
    const current = getProfile();
    if (current && isTokenExpired(current)) {
      clearIdToken();
      setProfile(null);
    } else {
      setProfile(current);
    }
  }, []);

  if (!profile) {
    return <NotLoggedIn onSignedIn={() => setProfile(getProfile())} />;
  }

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '32px 20px' }}>
      <TreeManager
        profile={profile}
        onOpen={(treeId) => navigate(`/input?treeId=${encodeURIComponent(treeId)}`)}
      />
    </div>
  );
}
