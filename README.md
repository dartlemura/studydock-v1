# StudyDock V1

A small, responsive study library built with HTML, CSS, vanilla JavaScript and Supabase.

## V1 features

- Email + password account creation and sign in
- Private user-owned folders
- Text notes
- Upload multiple images, PDFs, documents and other files
- Open uploaded files through short-lived signed links
- Pin folders and individual resources
- Rename folders, move items between folders, and delete items/folders
- Search titles, note text, filenames and folder names
- Live database updates between signed-in devices
- Responsive layout for desktop and tablets

## 1. Create a Supabase project

1. Create a project in Supabase.
2. Open **SQL Editor** in the Supabase Dashboard.
3. Paste and run the complete contents of `schema.sql`.
4. In **Project Settings → API**, copy the Project URL and the publishable key (or legacy anon key).
   - Never use the `service_role` or secret key in this browser app.

## 2. Add your Supabase settings

1. Copy `config.example.js` and name the copy `config.js`.
2. Open `config.js` and replace the two placeholder values:

```js
window.STUDYDOCK_CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT-ID.supabase.co",
  SUPABASE_ANON_KEY: "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY"
};
```

3. Keep `config.js` private if you prefer not to publish your project URL/key in your repository. The publishable/anon key is designed to be exposed in a frontend only when RLS policies are correctly enabled; `schema.sql` enables them.

## 3. Run on your PC

Open a terminal in this folder and run:

```powershell
py -m http.server 5500
```

Then open `http://localhost:5500` in your browser.

You can also use VS Code Live Server. Do not open `index.html` directly as a `file://` page; use a local web server.

## 4. Create your account

1. Choose **Create account** in StudyDock.
2. Enter your email and a password of at least 6 characters.
3. If Supabase email confirmation is enabled, open the confirmation email, then sign in.

## 5. Use it on your tablet

The simplest setup is to deploy this static folder to an HTTPS host such as GitHub Pages, Netlify or Cloudflare Pages.

1. Upload the app files to your hosting provider. Include your configured `config.js` in the deployed folder.
2. In Supabase **Authentication → URL Configuration**, add your deployed site URL to the allowed redirect URLs / site URL settings where applicable.
3. Open the same deployed URL on your PC and tablet.
4. Sign in with the same email and password on both devices.

Your files are stored in Supabase Storage and your folders/notes are in the database, so the devices do not need to be paired or on the same Wi-Fi. Realtime keeps changes updated while both devices are online.

## Notes and limitations in V1

- Each file can be up to 50 MB. Change the limit in `schema.sql` if needed, subject to your Supabase plan limits.
- This is an online-first app; offline editing and background uploads are not included yet.
- Files are in a private bucket. Signed viewing links expire after 30 minutes.
- Account access is protected by Supabase Auth and row-level security. Do not remove the RLS policies.
- V1 intentionally skips sharing, tags, nested folders, version history, and collaborative editing.
