import { createHash } from "node:crypto";

// Mirrors Swarm's public auth surface without fetching assets during the OAuth callback.
const STYLE = `
:root {
  color-scheme: light dark;
  --surface: #fdfefe;
  --field: rgb(21 118 198 / 4%);
  --ink: #22272a;
  --muted: #626b70;
  --mark: #e1e4e4;
}
@media (prefers-color-scheme: dark) {
  :root {
    --surface: #1b211f;
    --field: rgb(102 189 248 / 4%);
    --ink: #e5ebe7;
    --muted: #a8b4ae;
    --mark: #363f3b;
  }
}
body {
  box-sizing: border-box;
  margin: 0;
  min-height: 100vh;
  min-height: 100svh;
  display: grid;
  place-items: center;
  padding: 24px 20px;
  color: var(--ink);
  background: radial-gradient(ellipse 70% 68% at 49% 54%, var(--field), transparent), var(--surface);
  font: 400 .875rem/1.55 "Helvetica Neue", Helvetica, sans-serif;
  -webkit-font-smoothing: antialiased;
}
main {
  --size: clamp(160px, min(12.75vw, 20svh), 186px);
  display: grid;
  grid-template-columns: calc(.82 * var(--size)) minmax(0, auto);
  align-items: center;
  column-gap: clamp(14px, 1.7vw, 28px);
  overflow-wrap: anywhere;
}
.robot {
  width: var(--size);
  margin-inline-start: calc(-.18 * var(--size));
  color: var(--mark);
}
h1 { font-size: 1.125rem; font-weight: 400; line-height: 1.35; margin: 0; }
p { color: var(--muted); margin: 12px 0 0; text-wrap: balance; }
@media (max-width: 760px) {
  main { --size: 64px; column-gap: 10px; }
  .copy { display: contents; }
  h1 { padding-top: calc(var(--size) / 12); }
  p { grid-column: 2; margin-top: 19px; position: relative; max-width: 32ch; }
  /* Connect the robot's feet to the first line, even when the message wraps. */
  p::before {
    content: "";
    position: absolute;
    left: -42px;
    top: -20px;
    width: 34px;
    height: calc(20px + .5lh);
    border: solid var(--mark);
    border-width: 0 0 1px 1px;
    border-bottom-left-radius: 12px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .status { animation: appear 380ms cubic-bezier(.32, 0, .24, 1); }
  @keyframes appear { from { opacity: 0; } }
}
`;
const STYLE_HASH = createHash("sha256").update(STYLE).digest("base64");
const STATES = Object.freeze({
  received: {
    title: "Swarm access approved",
    message: "You can close this tab and return to your AI app.",
    icon: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>'
  },
  canceled: {
    title: "Connection canceled",
    message: "Return to your app to try connecting to Swarm again.",
    icon: '<circle cx="12" cy="12" r="9"/><path d="m5.64 5.64 12.72 12.72"/>'
  },
  failed: {
    title: "Unable to verify request",
    message: "Return to your app and start a new Swarm connection.",
    icon: '<path d="M12 3 4 6v6c0 4 8 9 8 9s8-5 8-9V6l-8-3Z"/><path d="M12 8v5m0 3v.01"/>'
  }
});

export function writeCallbackPage(response, status, state) {
  // Only fixed copy is rendered. Never reflect OAuth query values or error descriptions.
  const page = Object.hasOwn(STATES, state) ? STATES[state] : STATES.failed;
  const body = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${page.title} | Swarm</title>
<style>${STYLE}</style>
</head>
<body>
<main aria-labelledby="connection-title">
  <svg class="robot" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <rect x="6" y="8" width="12" height="10" rx="3"/>
    <path d="M12 4v4M9 13h.01M15 13h.01M8 18l-2 2M16 18l2 2"/>
    <svg class="status" x="77%" y="5%" width="20%" height="20%" viewBox="0 0 24 24">${page.icon}</svg>
  </svg>
  <div class="copy">
    <h1 id="connection-title">${page.title}</h1>
    <p>${page.message}</p>
  </div>
</main>
</body>
</html>`;
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Security-Policy": `default-src 'none'; style-src 'sha256-${STYLE_HASH}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "Content-Type": "text/html; charset=utf-8",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}
