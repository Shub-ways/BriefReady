# Deployment

How to run BriefReady as one free [Render](https://render.com) web service. The public
app is at https://briefready-0rbe.onrender.com. Render's documentation was checked on
31 December 2026.

## Architecture

```
Browser --HTTPS--> Render's proxy --HTTP--> one container --HTTPS--> Google Gemini
                                            Uvicorn, one worker
                                            /api/*  FastAPI
                                            other   compiled web app
```

The root `Dockerfile` builds the web app, then copies only the compiled files next to the API.
`compose.yaml` and the Dockerfiles in `backend/` and `frontend/` are for development.

- Unknown `/api/` paths return a JSON 404. The web app has one page, so any other unknown path
  is also a 404, never the page.
- The page and the API share an origin. CORS is off, and the API accepts only JSON, so other
  websites cannot make a visitor's browser start an analysis.
- `/docs` and `/openapi.json` are off in this image.
- The container runs as `nobody` and cannot write to its own files.

## Run the production image locally

```powershell
docker build -t briefready-prod .
docker run --rm --name briefready --env-file .env -p 127.0.0.1:10000:10000 briefready-prod
```

Open http://127.0.0.1:10000. Stop it with `docker stop briefready`. Without `--env-file` it
runs without a key, and analysis returns `PROVIDER_NOT_CONFIGURED`. To use another port, add
`-e PORT=8123 -p 127.0.0.1:8123:8123` in place of the `-p` above.

`--env-file` keeps quotes and spaces as part of the value, so write `GEMINI_API_KEY=...`
without them.

## Environment variables

| Name | Value for Render | Meaning |
| --- | --- | --- |
| `GEMINI_API_KEY` | `<your key>`, as a secret | The only secret |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | |
| `PROVIDER_TIMEOUT_SECONDS` | `45` | Per AI call, so an analysis takes at most 90 s |
| `MAX_CONCURRENT_ANALYSES` | `2` | At once, for everyone |
| `GENERATIONS_PER_MINUTE` | `10` | AI calls in any 60 s, for everyone |
| `GENERATIONS_PER_DAY` | `120` | AI calls in any 24 h, for everyone. Enough for up to 60 full two-call analyses, but not a promise that they succeed. Resets on restart |
| `CLIENT_ANALYSES_PER_HOUR` | `120` | Per IP address. High on purpose: see [Identifying visitors](#identifying-visitors) |
| `CLIENT_ANALYSES_PER_DAY` | `120` | The same |
| `CLIENT_IP_HEADER` | do not set | The same |

Do not set `PORT` (Render sets it to 10000) or `FRONTEND_DIR` (the image sets it).

### Secrets

- Enter the key only in Render's environment settings. Never put it in `render.yaml`, a
  Dockerfile, a build command or a variable that starts with `VITE_`.
- Render also passes every environment variable to the build. The Dockerfile does not declare
  the key, so it is not stored in the image. Do not add an `ARG` for it.
- To change the key: create a new one in AI Studio, replace it in Render, deploy, then delete
  the old one.

## Set up Render

The repository must be public on GitHub, as the hackathon requires. The whole commit history,
including the author name and email address, becomes visible. Before publishing, check that
`git ls-files` does not list `.env`.

**First deploy without the key**, so that the setup can be checked without using any quota.

1. In the [Render Dashboard](https://dashboard.render.com), choose **New > Web Service** and
   connect the repository.
2. Fill in the form:

   | Field | Value |
   | --- | --- |
   | Name | `briefready` (becomes part of the URL) |
   | Language | `Docker` |
   | Branch | `main` |
   | Region | `Singapore`, or the one nearest to the judges |
   | Root Directory | leave empty |
   | Dockerfile Path | `./Dockerfile` |
   | Compute plan | **Free** |

3. Add every variable from the table above **except** `GEMINI_API_KEY`.
4. Under **Advanced**, set **Health Check Path** to `/api/health`. Set **Auto-Deploy** to
   **Off**. If the build context (**Docker Build Context Directory**) is shown, set it to `.`.
   Leave **Docker Command** empty.
5. Choose **Deploy web service** and wait for the deploy to be live.
6. Do the checks under [Before adding the key](#before-adding-the-key).
7. Under **Environment**, add `GEMINI_API_KEY`, then save and deploy.
8. Do the checks under [After adding the key](#after-adding-the-key).

`render.yaml` holds the same settings for **New > Blueprint**, which asks for the key when it
creates the service. Use one method or the other, not both.

Free services run one instance and cannot be scaled. If you ever change the plan, keep one
instance: the limits are counted separately in each.

**Later deploys:** on the service's **Deploys** page, choose **Manual Deploy > Deploy latest
commit**. Each deploy resets the limits, and for about a minute the old and new instances run
together, each with its own limits.

## Checks after deploying

Commands are for PowerShell. Replace the address with yours.

```powershell
$site = "https://YOUR-SERVICE.onrender.com"
```

### Before adding the key

These use no Gemini quota.

- [ ] `curl.exe -i "$site/api/health"` returns 200, and the page loads over HTTPS.
- [ ] `curl.exe -i "$site/api/nope"` returns a JSON 404.
- [ ] Analyzing an example on the page says that AI analysis is not set up on this server.

### After adding the key

- [ ] One analysis of an example request finishes and highlights its quotes (2 AI calls).
- [ ] The page asks for consent before sending, and names Google Gemini.
- [ ] Render's logs show `Analysis finished` with counts only: no request text and no key.
- [ ] The page works on a phone.
- [ ] AI Studio shows the calls in the expected project, and billing is still off.

## Limits of the free plan

- **Cold starts.** Render stops a free service after 15 minutes without traffic, and says it
  takes about a minute to start again, showing its own loading page meanwhile. Open the site
  a few minutes before a demo. Do not use a pinging service to keep it awake.
- **Resources.** 0.1 CPU and 512 MB. In local containers with those limits the app started in
  24 to 27 s and used at most 74 MiB. Render's hardware may differ.
- **Hours.** 750 instance hours a month for the whole workspace. Bandwidth and build minutes
  are limited too. Without a payment method Render suspends free services or stops builds when
  they run out. **With one, it bills for extra usage**, so do not add a payment method.
- Render may restart a free service at any time, may suspend one that makes unusually many
  outgoing requests, and says not to use free instances for production.

## Quota protection

| Protection | Survives a restart |
| --- | --- |
| Two analyses at once; 10 AI calls a minute; 120 a day | No |
| Separate limits for each visitor | Off on Render, see below |
| At most two AI calls for each analysis, with no retries | Yes, it is in the code |
| Google's own limits: 15 a minute and 500 a day when last checked | Yes |

Calls are counted before they are made, so failed ones count too. An analysis starts only if
both of its calls fit.

**The budgets are not durable, and they do not enforce quota or billing.** They are kept in
memory and start again from zero whenever the container restarts. On the free plan that is
every idle stop, restart and deploy. They slow down use of the quota. Only Google enforces it.

The demo and the evaluation use the same Google project, so they share its 500 calls a day.
If nothing restarts, 120 a day leaves 380 for the evaluation: 260 after one full reset, 140
after two. Someone who used the whole budget, waited for the idle stop and repeated that could
use up all 500 in about two hours. With billing off, the result is an unavailable demo and a
blocked evaluation, not a cost. To protect the evaluation, run it before sharing the address,
or suspend the service while it runs.

Options for a durable limit. None is set up:

| Option | Cost | Tradeoff |
| --- | --- | --- |
| Lower the project's own daily quota in Google Cloud under **IAM & Admin > Quotas** | Free | Enforced by Google, but not offered for every quota. Whether it covers this one is unverified |
| Count in Render's free Postgres | Free | Survives restarts. Needs a database driver and a new secret, and the database expires after 30 days |
| Count in Render's free Key Value store | Free | Survives the app's restarts, but not its own |
| Paid instance with a disk | Paid | No idle stops, and counts can be stored |
| Monthly spend cap in AI Studio | Needs billing | Limits cost, not calls |

### Identifying visitors

Behind Render's proxy, every connection comes from the proxy. A visitor's own address is
available only in a header, and a header is safe only if the proxy always overwrites it.

**Render documents no such header, so none is trusted and `CLIENT_IP_HEADER` stays unset.**
All visitors then count as the proxy's address. With the normal limits of 10 and 20, a few
judges could lock everyone out, so on Render both `CLIENT_` limits are set to the daily call
budget. In practice only the shared limits apply, and one visitor can use up everyone's
allowance until it refills.

- `X-Forwarded-For` is never used. Users [report](https://feedback.render.com/features/p/send-the-correct-xforwardedfor)
  that Render keeps whatever the client put in it.
- `CF-Connecting-IP` is the only header the app can be told to trust. Cloudflare sets it, and
  Render [uses Cloudflare](https://render.com/docs/ddos-protection), but Render does not
  promise it.

To turn on limits for each visitor, first verify the header **while no key is set**. Set
`CLIENT_IP_HEADER=cf-connecting-ip`, `CLIENT_ANALYSES_PER_HOUR=10` and
`CLIENT_ANALYSES_PER_DAY=20`, deploy, and check all three:

1. This prints `503` ten times, then `429`, so forged `X-Forwarded-For` values are ignored:

   ```powershell
   '{"original_text":"a shop"}' | Set-Content body.json -Encoding ascii
   1..11 | % { curl.exe -s -o NUL -w "%{http_code}`n" -H "Content-Type: application/json" -H "X-Forwarded-For: 1.1.1.$_" -d "@body.json" "$site/api/analyze" }
   ```

2. Straight afterwards, this prints `429`, or `403` from Cloudflare. `503` means that visitors
   can forge the header:

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}`n" -H "Content-Type: application/json" -H "CF-Connecting-IP: 8.8.8.8" -d "@body.json" "$site/api/analyze"
   ```

3. Straight afterwards, an analysis from a phone on mobile data says that AI analysis is not
   set up, not that the limit was reached. Otherwise visitors are not told apart.

If any check fails, go back to the values in the table. Even when they pass, Render could
change this without notice. IPv6 addresses are grouped by /64 network, and people on one
network share an allowance.

## Privacy and security

- Client text passes through Render's proxy and this server to Google. The app does not store
  or log it. The page names Google and asks for consent before each analysis. That consent is
  information for the visitor, not protection against abuse.
- Replies, decisions, edits and project files stay in the visitor's browser and are never uploaded.
  Saved project files hold client text unencrypted, so their owner must protect them.
- The connection's IP address is kept in memory for rate limiting and never logged by the app. Render and
  Cloudflare may keep their own logs.
- Logs hold counts, durations, error codes and which limit refused a request.
- Requests are limited to 256 KiB and 20 s to arrive. Errors never repeat the input.
- `/api/health` says only that the server is running. It does not call Gemini or show whether
  a key is set, so it is safe for Render to call every few seconds.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Loading page for about a minute | Cold start. Wait |
| Deploy never becomes live | Check that the health path is `/api/health`, and read the logs. An invalid setting stops the app at startup and is named there |
| "AI analysis is not set up on this server" | The key is missing or rejected, or the model name is wrong |
| "The analysis limit was reached" | One of the app's limits. The log says which |
| "The Google Gemini limit or quota was reached" | Google's limit. The daily one resets at midnight Pacific time |
| "The server is busy with other analyses" | Two analyses are running. Try again in a few seconds |
| Everyone is limited after 10 analyses in total | The `CLIENT_` limits are not set to `120`, so all visitors share the default of 10 |

## Roll back or shut down

- **Roll back:** on the **Deploys** page, choose **Rollback** next to an earlier deploy. It
  also restores that deploy's environment variables, so check that the key is still valid.
- **Stop AI use at once:** delete the key in AI Studio. The page keeps working, and analysis
  reports that it is not set up.
- **Take the site offline:** in the service's **Settings**, choose **Suspend**. Choose
  **Delete** to remove it for good, then delete the key in AI Studio.
- On a stop, running analyses get 25 s to finish.
