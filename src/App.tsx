import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, useNavigate } from "react-router-dom";
import { GoogleOAuthProvider, GoogleLogin } from "@react-oauth/google";
import { setIdToken, clearIdToken, getProfile, isTokenExpired, signOut, type GoogleProfile } from "./auth";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight, faHouse, faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
import InputUI from "./pages/InputUI"; // adjust path if needed
import CollaboratorView from "./pages/CollaboratorView";
import MyTrees from "./pages/MyTrees";
import "./styles/style.css";

const runtimeClientId = window.__ENV__?.VITE_GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_ID =
  runtimeClientId && runtimeClientId !== "__VITE_GOOGLE_CLIENT_ID__"
    ? runtimeClientId
    : import.meta.env?.VITE_GOOGLE_CLIENT_ID || "";

function AppRoutes() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedAction, setSelectedAction] = useState<
    "create" | "open" | null
  >(null);
  const navigate = useNavigate();
  // The signed-in Google profile (null when signed out). An expired token
  // is cleared on sight — the landing page then asks to sign in again
  // instead of sending a dead token.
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

  const enterEditor = (action: "create" | "open") => {
    // Create starts a brand-new tree; open shows the tree manager.
    navigate(action === "create" ? "/input?new=1" : "/input");
  };

  const openLogin = (action: "create" | "open") => {
    // Already signed in? Skip the modal and go straight to the editor.
    if (profile) {
      enterEditor(action);
      return;
    }
    setSelectedAction(action);
    setIsModalOpen(true);
    document.body.style.overflow = "hidden";
  };

  const closeLogin = () => {
    setIsModalOpen(false);
    setSelectedAction(null);
    document.body.style.overflow = "";
  };

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      closeLogin();
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isModalOpen) {
        closeLogin();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen]);

  return (
    <Routes>
      <Route
        path="/"
        element={
          <>
            <header className="navbar">
              <a href="#" className="logo">
                <img
                  src={import.meta.env?.BASE_URL + "images/OhanaLogo.png"}
                  alt="Ohana Family Tree"
                />
              </a>
              <span className="headerCaption">Simplicity.. Creativity...</span>
            </header>

            <main className="details">
              {profile && (
                <section style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                  {profile.picture && (
                    <img
                      src={profile.picture}
                      alt={profile.name ?? 'Your profile picture'}
                      style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }}
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span style={{ fontSize: 15 }}>
                    Signed in as <strong>{profile.name ?? profile.email ?? 'you'}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      signOut();
                      setProfile(null);
                    }}
                    style={{
                      padding: '6px 12px',
                      backgroundColor: 'transparent',
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Sign out
                  </button>
                </section>
              )}
              <section className="hero">
                <h1>
                  Lets write
                  <br />
                  your story on the tree
                </h1>
              </section>

              <section className="options">
                <button
                  className="option-card create-card"
                  //onClick={() => navigate("/input")} //to bypass google account login
                  onClick={() => openLogin("create")}
                >
                  <div className="card-top">
                    <div className="card-icon create-icon"><FontAwesomeIcon icon={faPlus} /></div>
                  </div>
                  <div className="card-content">
                    <span className="card-label">BUILD YOUR OHANA</span>
                    <h2>Create a New Tree</h2>
                  </div>
                  <div className="card-footer">
                    <span>Begin here</span>
                    <span><FontAwesomeIcon icon={faArrowRight} /></span>
                  </div>
                </button>

                <button
                  className="option-card open-card"
                  //onClick={() => navigate("/input")} //to bypass google account login
                  onClick={() => openLogin("open")}
                >
                  <div className="card-top">
                    <div className="card-icon open-icon"><FontAwesomeIcon icon={faHouse} /></div>
                  </div>
                  <div className="card-content">
                    <span className="card-label">WELCOME BACK</span>
                    <h2>Open an Existing Tree</h2>
                  </div>
                  <div className="card-footer">
                    <span>Continue building your tree</span>
                    <span><FontAwesomeIcon icon={faArrowRight} /></span>
                  </div>
                </button>
              </section>
            </main>
            <footer style={{ textAlign: "center", padding: "20px" }}>
              <a
                href="https://github.com/Pixel8edm8/Ohana/blob/main/LICENSE"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#64748b", fontSize: "14px" }}
              >
                License
              </a>
            </footer>

            {isModalOpen && (
              <div className="modal-overlay" onClick={handleOverlayClick}>
                <div
                  className="login-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="modalTitle"
                >
                  <button
                    className="close-button"
                    onClick={closeLogin}
                    aria-label="Close login dialog"
                  >
                    <FontAwesomeIcon icon={faXmark} />
                  </button>
                  <p className="modal-eyebrow">WELCOME TO OHANA</p>
                  <h2 id="modalTitle">
                    {selectedAction === "create"
                      ? "Create your family tree."
                      : "Welcome back."}
                  </h2>
                  <p id="modalDescription">
                    {selectedAction === "create"
                      ? "Sign in to start."
                      : "Sign in to access your existing family trees."}
                  </p>
                  <div>
                    <GoogleLogin
                      onSuccess={(credentialSuccess) => {
                        console.log("Credential Success!");
                        console.log(credentialSuccess.clientId);
                        // Keep the ID token for this tab so the API can
                        // verify who owns each tree (see src/auth.ts).
                        if (credentialSuccess.credential) {
                          setIdToken(credentialSuccess.credential);
                        }
                        const action = selectedAction;
                        closeLogin();
                        enterEditor(action ?? "open");
                      }}
                      onError={() => {
                        console.error("OAuth Credential was not accepted.");
                        clearIdToken();
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        }
      />
      {/* TODO: Fix this later so that we can give links for different trees. */}
      <Route path="/input" element={<InputUI />} />
      <Route path="/trees" element={<MyTrees />} />
      <Route path="/my-trees" element={<MyTrees />} />
      <Route
        path="/tree/:treeId"
        element={<CollaboratorView />}
      />

    </Routes>
  );
}

export default function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <BrowserRouter basename={import.meta.env?.BASE_URL}>
        <AppRoutes />
      </BrowserRouter>
    </GoogleOAuthProvider>
  );
}