# Ohana

## Description

Ohana is a piece of family-tree software that allows multiple people to collaborate on a family tree asynchronously. First, you create a tree, and then you share your link to another person, which allows that person to suggest edits to the tree.

## Running your own version of Ohana

### Pre-requisites

First, clone the ```main``` branch of the GitHub repository. You can do this by running the

```sh
git clone https://github.com/Pixel8edm8/Ohana.git
```

command, which will download the project onto your machine.

You will need to ensure that you have a ```.env``` file in the same directory as the other files you downloaded. This will contain your own credentials for Google OAUTH. The Ohana project does not handle its own login system. The only way that users are retained and authenticated is through the Google OAUTH system. To be able to run Ohana, do the following:

- Copy the ```.env.example``` file in your directory, and name it ```.env```, this will come in useful later.
- Obtain your own Client ID and Client Secret from Google. You can do this by creating a Google Cloud account, creating a new project in Google Cloud, and then navigating to the Google Auth Platform, where you can create a new Client ID.
- Copy the Client ID and the Client Secret to the ```.env``` file in your directory. *For security reasons, you should never share this file, and you should double-check that it is not visible to others.*
- The domain that you are hosting the Ohana project on needs to be authorized as a Javascript Origin. In the Google Auth Platform menu, go to Clients, and add your URI to the "Authorized JavaScript origins", and click save.

You will need to ensure that ```npm``` and ```node``` are installed.

### Admin sign-in and My Trees

Ohana identifies tree administrators through Google sign-in. The backend
verifies the Google ID token and stores a hash of the Google user id as
the tree's owner in `backend/Ohana.xml` (in the `<admins>` registry and
each tree's `adminUserId`); the raw Google id is never stored. One admin
can own many trees, listed under **My Trees** (`/trees`, or "Open an
Existing Tree" on the landing page). Trees created before OAuth are
unclaimed and can be claimed from My Trees by the first signed-in admin.

- `GOOGLE_CLIENT_ID` (backend) and `VITE_GOOGLE_CLIENT_ID` (frontend)
  must be the same value — see `.env.example`. Without the backend
  value, admin actions fail instead of silently treating the caller as
  an admin.
- Admin pages (the editor, My Trees) require sign-in and show a
  sign-in page when nobody is signed in. Shared tree links
  (`/tree/:treeId`) stay public: anyone with the link can view the tree
  and suggest changes.
- The tree's owner edits it directly and cannot suggest changes on
  their own tree; suggestions are for collaborators only.

After changing the server code, rebuild and restart it (`npm run
dev:api` rebuilds the backend from `backend/` and serves it on
`http://localhost:3000`) — the frontend talks to that server, so a
stale server build will keep answering with the old routes.

Ensure that your network has exposed port ```8080``` from your computer, and has a valid SSL certificate, if you would like the Ohana App to be used by others.

### E2E test mode (Selenium)

Google sign-in cannot be automated — Google blocks it as bot traffic — so
end-to-end tests get a login bypass. Set both of these in `.env` to the
same made-up secret:

```
OHANA_E2E_TEST_TOKEN=pick-a-secret
VITE_E2E_TEST_TOKEN=pick-a-secret
```

Restart the API and the frontend. The app is then signed in as a test
admin ("E2E Test Admin") from the first page load, with no Google
involved, and Selenium can drive the admin pages directly. Trees created
in this mode belong to the test admin, not to you.

Under Docker (`npm run dev`, site on :3004) one more line is needed,
because the API container runs with `NODE_ENV=production` by default
and the backend refuses the test token there:

```
OHANA_API_NODE_ENV=development
```

Then restart the containers (`docker compose up -d --force-recreate`)
so the API picks up the new environment.

This is a deliberate backdoor, so it is fenced: the backend only honours
the token when `OHANA_E2E_TEST_TOKEN` is set in its environment and
`NODE_ENV` is not `production`, and it prints a loud warning at startup
while the mode is on. Leave both variables unset for normal use, and
never set them on a deployed server.

### Hosting with the Docker Container

We highly suggest that you use the official docker container to host your own Ohana server.

This will create a docker container that is secure and ready for production. The benefits to using the Docker container are:

- If it fails, you may simply restart the container, and a new server is available.
- It is self-contained, so malicious access to your actual hardware is harder to attain.
- It guarantees that the environment is exactly that of what the maintainers recommend.
- It is already configured to have basic security features, and the server will already be set up for you.

Make sure that the latest version of [Docker](https://www.docker.com/products/docker-desktop/) is installed on your machine.

Run ```docker``` by typing the command:

```sh
docker compose up -d ohana-app
```

### Installing the Ohana App on your own server (bare metal)

If you wish to install the Ohana App on your own server, and you do not wish to use a Docker container:

- Configure your server. We recommend Nginx.
- From the repository root, run the command: ```npm ci```
- Change line 7, in ```vite.config.ts``` in the root directory, to ```base: '/'```
- Run the ```npm run build``` command.
- After building, go to ```dist/index.html```, and run the following command: ```sed -i "s|__VITE_GOOGLE_CLIENT_ID__|YOUR_CLIENT_ID|g" dist/index.html```
- Run ```npx serve -s dist -l 8080``` to start serving the frontend page.
- Run ```npx tsc -b backend``` from the root directory. Then, run the command ```node backend/dist/server.js```

Enjoy!

### Credits

Ohana was built by Team C:

- Regam Baral
- Owen Lytle
- Ahmed Yemliha
- Ethanael Moody
- Sal Palladino

### Becoming a contributor of Ohana

To start contributing to Ohana, you should go to ```docs``` in the root folder, and read how to use the docker containers to develop. Then, create a pull request with your changes.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
