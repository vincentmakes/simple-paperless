---
description: Sign in to Simple Paperless through the OpenID Connect provider of your Paperless-ngx, such as Authentik, Authelia or Keycloak.
---

# Single sign-on

If people sign in to Paperless-ngx through an identity provider (OpenID Connect), such as Authentik, Authelia or
Keycloak, they can do the same here. The sign-in page then has a second button, *Sign in with …*, with the name the
provider has in Paperless-ngx. Password and API token go on working.

1. At the identity provider, open **the client that Paperless-ngx uses** and add one more redirect URI. Do not
    create a client for this app: Paperless-ngx accepts a sign-in for its own client only.

    ```text
    https://<address of this app>/api/v1/auth/sso/callback
    ```

2. Set these in `.env` and start the app again. `SSO_PROVIDER_ID` is the `provider_id` in
    `PAPERLESS_SOCIALACCOUNT_PROVIDERS` of Paperless-ngx. Leave out the secret if the client has none.

    ```ini
    SSO_PROVIDER_ID=authentik
    SSO_CLIENT_SECRET=<the secret of that client, as in Paperless-ngx>
    ```

    If the provider has a `token_auth_method` there, set `SSO_TOKEN_AUTH_METHOD` to the same value
    (`client_secret_basic` or `client_secret_post`).

3. **If Paperless-ngx syncs groups** (`PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS`, or superuser or staff by group), set `SSO_SCOPE` to
    the scopes that Paperless-ngx asks for, for example `openid profile email groups`, and make sure that the ID token has the
    groups claim. Otherwise a sign-in through this app can take all groups from a user in Paperless-ngx. The app notices when
    the ID token and *userinfo* name different groups, but not a scope that it never asked for.

The app learns the rest from Paperless-ngx, and has to reach the identity provider itself, at the address that
Paperless-ngx has for it. If the button does not appear although `SSO_PROVIDER_ID` is set, Paperless-ngx does not answer
or has no OpenID Connect provider with this id.

If the button is there but pressing it says *Single sign-on is not available right now*, the app could not use the
identity provider's discovery document. The commonest cause is a provider behind a TLS proxy that it does not know of:
asked over https, it names `http://` addresses all the same, and the app refuses those, since the client secret would
travel in clear. Correct that at the provider, in its external address or in how it takes the proxy's forwarded headers.

What to know before you turn it on:

- **One provider, and only OpenID Connect.** Other kinds that Paperless-ngx knows, such as a sign-in with GitHub, are
    not offered.
- **An account with a one-time code in Paperless-ngx cannot sign in this way**, even if the identity provider has already
    asked for a second factor: `PAPERLESS_SOCIAL_ACCOUNT_MFA_TRUSTED_AMR` has no effect here. Such an account uses username,
    password and code, or an API token.
- **Paperless-ngx decides who has an account.** Whoever has none is refused, unless `PAPERLESS_SOCIAL_AUTO_SIGNUP` is
    on: then Paperless-ngx may create the account. It does so from the ID token alone, while in a sign-in of its own it
    prefers *userinfo*. If your provider names `preferred_username` and `email` in userinfo only, the new account gets a
    made-up user name and no e-mail address. So have people sign in at Paperless-ngx itself the first time, or put
    those claims into the ID token.
- **Groups have to be the same in the ID token and in *userinfo***, the two places where an identity provider names them. In
    a sign-in through this app, Paperless-ngx sees the ID token alone. If it takes groups from the provider
    (`PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS`, or superuser and staff by group), it would give people other groups than in a
    sign-in of its own, or take groups away. So the app refuses when userinfo has groups and the ID token has different ones
    or none.
    - The sign-in page then says *Single sign-on is not set up completely for this app*, and the log says why.
    - The app cannot see whether your Paperless-ngx uses the groups at all, so it refuses also when it does not.
    - Have the provider put the same `groups` claim into the ID token. If it does that for a scope, ask for it with
      `SSO_SCOPE`, for example `openid profile email groups`.
    - If your groups are in a claim of another name (`PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS_CLAIM`), the app does not compare
      them, and you have to check this yourself.

This is not the same as [a sign-on in front](reverse-proxy.md) of the app. That one decides who can open the page at all, and
people still sign in to Paperless-ngx on it. You can use both.
