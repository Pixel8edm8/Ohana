#!/bin/sh
# 99-inject-vars.sh

# Replace the placeholders in index.html with the runtime environment variables
sed -i "s|__VITE_GOOGLE_CLIENT_ID__|${VITE_GOOGLE_CLIENT_ID}|g" /usr/share/nginx/html/index.html
# Only replace the API URL when one is set (e.g. VITE_API_URL=http://localhost:3000
# in .env); otherwise the __VITE_API_URL__ placeholder stays and the app
# falls back to http://localhost:3000 (see src/api.ts).
if [ -n "${VITE_API_URL}" ]; then
  sed -i "s|__VITE_API_URL__|${VITE_API_URL}|g" /usr/share/nginx/html/index.html
fi