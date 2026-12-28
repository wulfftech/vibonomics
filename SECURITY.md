# Security policy

## Reporting a vulnerability

Use GitHub's private vulnerability reporting on this repository (**Security → Report a
vulnerability**). If that is unavailable, open a minimal issue asking for a private channel and do not
describe the problem in it.

Include the version (`GET /api/system/status`), how Vibonomics is deployed, and the steps that reproduce
the issue. Please leave out real API keys; say which provider's key was involved instead. Expect an
acknowledgement within a few days. There is no bounty.

## What counts

- Reading, extracting or using a stored provider key without the operator's action.
- Escaping the sandbox, or reaching the app, its database or `/config` from code run inside it.
- Bypassing `VIBONOMICS_PASSWORD`, or reading another instance's data through the API.
- Server-side request forgery through provider base URLs, pricing pages, benchmark sources or snippet
  generation.
- Stored or reflected cross-site scripting in the UI, the transcript viewer or the snippet output.
- A dependency with a known exploit that is reachable from Vibonomics's code.

## How Vibonomics handles secrets

- Provider keys are encrypted at rest with Fernet (`crypto.py`). The encryption key comes from
  `VIBONOMICS_SECRET_KEY` when set, otherwise from `secret.key` in the config directory, created on first
  run with owner-only permissions.
- The API returns `*_set` flags and a last-four hint, never a key. Provider connection tests accept
  values from the unsaved form, so a new key can be checked before it is stored.
- Keys are never written to logs or to error messages; request headers are never logged.
- The subscription ingest endpoint accepts only usage snapshots and is authenticated with its own
  token, compared in constant time. It is the one `/api` path that does not require a session, because
  the caller (a status-line command) has none.

- An environment key is sent only to the address it was set for: the provider's own, or for a custom endpoint the
  one in `VIBONOMICS_CUSTOM_OPENAI_API_KEY_URL`. Scheme, host and port must match. Any other address uses a key
  saved in the app. A saved key is dropped when its provider's Base URL moves to another scheme, host or port.

## Exposure to the internet

An instance set up as the README's **On the internet** section says is meant to face the internet. It has one
shared password and no user accounts.

What protects it:

- **Login limit.** 5 wrong passwords from one address (one /64 for IPv6), then a wait of 30 seconds that doubles
  to 15 minutes. An IPv6 /48 waits in the same way after 20. All addresses together get 100 wrong passwords per 15
  minutes. A refused attempt does not check the password, so it says nothing about it. A browser that has logged in
  before carries a signed cookie that gives it its own count, so guesses from elsewhere cannot keep it out. The cookie
  does not log anyone in, and a password change voids it. The counts are in memory and a restart clears them.
- **Sessions.** A signed cookie, `HttpOnly` and `SameSite=Lax`, and `Secure` over HTTPS. It lasts 30 days. Logging
  out ends that session on the server, so a copied cookie stops working. Changing the password ends all of them.
- **Requests from other pages.** A change is refused when `Sec-Fetch-Site` or `Origin` says another page sent it,
  another port or a sibling name included.
- **Host check.** Every route answers only to the allowed host names, against DNS rebinding.
- **No password.** The app refuses requests that visibly come from the internet, unless
  `VIBONOMICS_ALLOW_NO_PASSWORD` is on. This is a guess with gaps, listed below.
- **Response headers.** A content policy that runs only the app's own scripts, no framing by other sites, and no
  content sniffing. API answers are not cached.
- **Size limits.** Login bodies over 4 KB, other bodies over 2 MB, headers over 32 KB and forwarded headers over 2 KB are refused, the headers
  before anything parses them.

Without a session, `/ping`, the login routes, the page's static files and the subscription ingest route (its own
token) answer. The login status says whether a password is set and whether reading is open. With
`VIBONOMICS_OPEN_READ`, visitors also read models, prices, scores and test results, the names of providers and
presets, the model each preset points at, and the instance's name and version. They get no balance, spend, provider
address or provider error text. A test run stored by 1.x may have such text in the judge's assessment, so a visitor
gets no assessment from one where a task failed or went ungraded.

What does not:

- The password is kept as plain text in the environment or `.env`, like the provider keys there. Limit who can read
  that file, and who can use Docker on the host.
- The app speaks plain HTTP. Without HTTPS in front, the password and the session cookie cross the network in the clear.
- The no-password rule goes by the visitor's address and by what a proxy says of it. When the address is hidden, the
  internet looks like the private network and gets full control. An nginx `proxy_pass` without `proxy_set_header`
  hides it, and so can Docker Desktop, rootless Docker and Docker's userland proxy. The host name is no help: the
  visitor writes it. Set a password before you forward a port.
- An address in `VIBONOMICS_FORWARDED_ALLOW_IPS` that direct clients also arrive from, such as the Docker gateway with
  port 2289 published, lets them write the address they are counted under. Set `VIBONOMICS_BIND`.
- With `VIBONOMICS_FORWARDED_ALLOW_IPS=*` a client chooses the address it is counted under. Only the limit over all
  addresses then holds.
- About 7 wrong guesses a minute, spread over 20 IPv4 addresses or 5 IPv6 /48 networks, make a browser that has not
  logged in since the last password change wait for as long as they go on. A higher limit would let that many more
  guesses through. Log in from a second browser in advance, and block the source at the proxy.
- There is no second factor, no separate accounts and no defence against floods of traffic. Use the proxy for those.

## Threat model for the sandbox

The sandbox exists because Vibonomics runs code written by a language model. It is a separate container
with a read-only root filesystem, a tmpfs for `/tmp`, and limits on memory, CPU and process count. Its server
runs as root with three capabilities (`SETUID`, `SETGID`, `CHOWN`) and `no-new-privileges`, and starts each
run of test code under one of two unprivileged uids (`VIBONOMICS_SANDBOX_RUN_UIDS`). The code never runs as
root, has no capabilities, and shares its uid with neither the server nor the other run, so a process it
leaves behind is killed by uid when the run ends and cannot rewrite a later run's files or replace the
socket. Concurrent runs still share `/tmp`'s 256 MB, so one can fill it. It has no provider keys and cannot reach the app's database.

In the default compose layout it has no network at all: the app reaches it through a Unix socket on a
small in-memory volume they share, which is the only thing mounted. Code under test cannot call the
app's API, the host or the internet, so it cannot use a stored key or exfiltrate anything it reads.

The TCP layout (`docker/compose.sandbox-tcp.yml`) puts the sandbox on an internal Docker network with the
app instead, still with no route to the internet. Because the two now share a network, the app refuses
every request that arrives from it (`VIBONOMICS_SANDBOX_GUARD`, on by default). The guard compares the
local address a connection arrived on, which a client cannot forge, so `X-Forwarded-For` and similar
headers do not get round it. It turns itself off, with a warning in the log, when the sidecar's network
also carries other traffic (loopback, or the interface of the default route), because refusing it there
would lock everyone out. `docker/check-sandbox-isolation.sh` checks both layouts.

What it does not do: it is not a hardened multi-tenant sandbox. A container escape or a kernel bug
would matter, and the local `Local` sandbox mode runs model-written code in the app container with no
isolation beyond the executor's limits (time, memory, file size, open files and output size; the
number of processes is capped only by the container's `pids_limit`: 256 on the sidecar, 1024 on the app
container that **Local** runs in, and nothing outside Docker). The
executor kills a run's process group when the run ends, but a process that starts its own session
leaves that group. Do not use **Local** on a host you do not trust, and do not share one instance with
people you do not trust.

Prefer the default socket layout. If you use the TCP layout, keep the guard on, keep the sidecar on its
own internal network, and set `VIBONOMICS_SANDBOX_TOKEN` so only the app can call the sidecar (it is
empty by default).

## What is out of scope

- Wrong or outdated prices, scores or model metadata coming from a provider or benchmark. Report those
  as data bugs with the source and date, not as vulnerabilities.
- A model in a Vibonomics test producing hostile or incorrect output. It is model output running in the
  sandbox; that is the point of the sandbox.
- Anything that depends on the deployment ignoring the documented defaults: a publicly exposed instance
  with `VIBONOMICS_ALLOW_NO_PASSWORD` and no login in front, a sandbox mode set to `Local` on a shared host, or `secret.key` and the
  database copied somewhere else together.

## Hardening checklist for operators

- Set a long random `VIBONOMICS_PASSWORD`. Use `VIBONOMICS_ALLOW_NO_PASSWORD` only behind a reverse proxy that
  authenticates every path.
- Put HTTPS in front, and publish only the proxy: `VIBONOMICS_BIND=127.0.0.1` when it runs on the same host. Have it send `Strict-Transport-Security`.
- Set `VIBONOMICS_ALLOWED_HOSTS` to the public name and `VIBONOMICS_FORWARDED_ALLOW_IPS` to the proxy's address.
- Read the log after a change: it warns about each setting that leaves the instance open. Failed logins are logged
  with their address.
- Set `VIBONOMICS_OPEN_READ` only if the model list, prices, scores and test results can be seen by anyone
  who reaches the instance. Everything else still needs the password.
- Set `VIBONOMICS_SECRET_KEY` from a secret store rather than relying on the generated file.
- Keep the compose default for the sandbox (no network, reached through its socket). With the TCP
  layout, keep `VIBONOMICS_SANDBOX_GUARD` on and set `VIBONOMICS_SANDBOX_TOKEN`.
- Back up the config directory, and treat a copy of it as a copy of your keys.
- If you enable Artificial Analysis, keep that instance private (its terms are shown when you enable it in Settings → Benchmarks).
