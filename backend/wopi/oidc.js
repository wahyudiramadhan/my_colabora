// OpenID Connect authorization-code flow (with PKCE) against Keycloak. Node stdlib only.
const crypto = require('crypto');

const jwtPayload = jwt => JSON.parse(Buffer.from(String(jwt).split('.')[1] || '', 'base64url').toString() || 'null');
const random = () => crypto.randomBytes(32).toString('base64url'); // 43 chars: the PKCE minimum (RFC 7636)

// issuer: the browser-facing realm URL (equals the token's iss claim).
// internalUrl: the same realm, as this server reaches it (e.g. over the compose network).
function createOidc({ issuer, internalUrl = issuer, clientId, clientSecret, redirectUri }) {
  if (!issuer || !clientId || !clientSecret) throw new Error('OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required');

  // Returns the URL to send the browser to, plus the values to keep until the callback.
  function start() {
    const pending = { state: random(), nonce: random(), verifier: random() };
    const challenge = crypto.createHash('sha256').update(pending.verifier).digest('base64url');
    const url = `${issuer}/protocol/openid-connect/auth?${new URLSearchParams({
      client_id: clientId, response_type: 'code', scope: 'openid profile email', redirect_uri: redirectUri,
      state: pending.state, nonce: pending.nonce, code_challenge: challenge, code_challenge_method: 'S256',
    })}`;
    return { url, pending };
  }

  async function finish(code, pending) {
    const r = await fetch(`${internalUrl}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: redirectUri,
        client_id: clientId, client_secret: clientSecret, code_verifier: pending.verifier,
      }),
    });
    if (!r.ok) throw new Error(`token endpoint returned ${r.status}`);
    const tokens = await r.json();
    // shortcut: the ID token's signature is not checked. OIDC Core 3.1.3.7 allows this because it came straight
    // from the token endpoint over our own back channel; add JWKS verification if that hop leaves a trusted network.
    const id = jwtPayload(tokens.id_token);
    if (!id || id.iss !== issuer || ![].concat(id.aud).includes(clientId) || id.nonce !== pending.nonce || id.exp * 1000 < Date.now()) {
      throw new Error('invalid id_token');
    }
    const roles = jwtPayload(tokens.access_token)?.realm_access?.roles || [];
    return { sub: id.sub, username: id.preferred_username, name: id.name || id.preferred_username || id.sub, roles };
  }

  const logoutUrl = postLogoutRedirect => `${issuer}/protocol/openid-connect/logout?${new URLSearchParams({
    client_id: clientId, post_logout_redirect_uri: postLogoutRedirect,
  })}`;

  return { start, finish, logoutUrl };
}

module.exports = { createOidc, jwtPayload };
