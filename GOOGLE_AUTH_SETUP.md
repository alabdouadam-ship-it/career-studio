# Google sign-in through Supabase

Google is the only sign-in button. The same flow creates a new Supabase Auth
user on first sign-in and signs returning users in. The exported source did
not contain any ChatGPT authentication to remove.

## Google Cloud

1. Create/select a project in https://console.cloud.google.com/.
2. Open Google Auth Platform. Configure Branding with the app name
   Career Studio, your support email, and developer contact email.
3. Choose an External audience for users outside your Google organization.
   While testing, add the Google accounts you will use as test users.
4. Configure only basic identity scopes: openid, email, and profile.
5. Create an OAuth client with type Web application.
6. Set the development JavaScript origin to http://localhost:3000.
7. Add this authorized redirect URI (confirm against Supabase's Google provider page):

   https://qkdefxsbthsqqoqkwoln.supabase.co/auth/v1/callback

8. Copy the Client ID and Client Secret into Supabase, below. The secret does
   not belong in the frontend, source control, or chat.

## Supabase dashboard

Use project qkdefxsbthsqqoqkwoln.

1. Authentication → Sign In / Providers → Google: enable it and enter the
   Google Client ID and Client Secret. Save.
2. Disable Email, Phone, Anonymous, and any other configured sign-in providers
   so registration and login are Google-only. Keep new-user signups enabled.
3. Authentication → URL Configuration:
   - Site URL: http://localhost:3000
   - Redirect URLs: http://localhost:3000/auth/callback
4. Copy the project URL and publishable API key from the Connect dialog or API
   settings. No service-role key is needed for this login integration.

Google redirects to Supabase's /auth/v1/callback; Supabase then redirects to
the application's /auth/callback. These are different URLs.

## Local application

Copy .env.example to .env.local and fill NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
The template contains the project URL and local SITE_URL. Restart the server
after editing environment variables.

The application needs only the Supabase URL, publishable key, and its own
SITE_URL. Google credentials live in Supabase. Google sign-in credentials are
separate from any Gemini model API credentials.

## Account details from Google

The openid, email, and profile scopes give Supabase the user's name, email,
and picture, which it stores in the user's metadata. app/page.tsx reads them
from the verified session claims (lib/account.ts). The sidebar shows the
account picture (or initials), name, and email. A new workspace, or one with
no name and email yet, is prefilled with the Google name and email. Saved
profile values are never overwritten, and everything stays editable.

Supabase may only store the full name. Google's given and family names are
used when present; otherwise the first word of the full name is treated as the
first name. Pictures are accepted only from https *.googleusercontent.com
(next.config.ts images.remotePatterns). No extra Google scopes are requested.

## Production

Once a domain is chosen, configure its HTTPS origin in Google, set the
Supabase Site URL to that origin, and allow its exact /auth/callback URL.
Set the deployment's SITE_URL and both NEXT_PUBLIC_SUPABASE_* values before
building. The hosted Supabase callback in Google remains the same unless you
configure a custom Supabase auth domain. Complete Google's audience/publishing
and branding requirements before opening registration to the public.

## Verification

Without configuration, / redirects to /login and the Google button is disabled.
After configuration, test a new account, returning account, canceling Google
consent, refreshing the workspace, signing out, and switching accounts.
Check that a signed-out request to / redirects to /login.

Career data is still browser-local, now keyed by authenticated user ID. This
is not database persistence or a security boundary against someone with access
to the browser profile. The old unscoped local-storage record is preserved but
not automatically assigned to a Google account. Restore an existing JSON backup
through Settings & privacy to populate the appropriate account.

Cloud career-data persistence, roles, and row-level security are future work.

References:
- https://supabase.com/docs/guides/auth/social-login/auth-google
- https://supabase.com/docs/guides/auth/server-side/creating-a-client
- https://developers.google.com/identity/protocols/oauth2/web-server
