/// <reference types="vite/client" />

interface Window {
  __ENV__: {
    VITE_GOOGLE_CLIENT_ID: string;
    VITE_API_URL?: string;
  };
}