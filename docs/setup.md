# Setup: accounts and keys

One-time setup so Shelfware can run on your computer and on the web. About 20 minutes. You do the account steps, because they need your own sign-in. Claude then checks that everything connects.

Both services have free plans. Nothing here costs money.

## 1. Supabase: database, logins, file storage

1. Go to supabase.com and click **Start your project**. Sign in with **GitHub**, using the account that owns the Shelfware repository.
2. If it asks you to create an organization: any name, type **Personal**, plan **Free**.
3. Click **New project**:
   - **Name:** `shelfware-dev`. "dev" means for building and testing. Real client data never goes in this project. It gets its own project before real users start.
   - **Database password:** click **Generate a password** and save it in your password manager. Do not send it to Claude. The app does not use it yet.
   - **Region:** **West US (Oregon)** (decision 8 in `decisions.md`). This cannot be changed later.
   - Leave the other options as they are. Click **Create new project** and wait 1–2 minutes.
4. Find two values: click **Connect** at the top of the project page, or open **Project Settings → API Keys**.
   - **Project URL**: looks like `https://abcdefghij.supabase.co`.
   - **Publishable key**: starts with `sb_publishable_`. (Older screens call it the "anon" key.)
   - Do **not** copy the secret key (starts with `sb_secret_`, older name "service_role"). The app does not need it yet.
5. Open `shelfware/.env.local` in Notepad. If it is empty, first copy in the two lines from `shelfware/.env.example`. Paste each value after its `=` sign, with no spaces or quotes:

   ```
   NEXT_PUBLIC_SUPABASE_URL=https://abcdefghij.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   Save the file. Do not paste the values into chat. These two are safe to show in a browser, but keeping the habit protects the secret keys that come later.
6. Check it: run `npm run check:setup` from the `C:\Shelfware` folder, or tell Claude "Supabase done" and Claude runs it. It prints OK or says what is wrong. It never prints the values.

## 2. Vercel: puts the app on the web

1. Go to vercel.com/signup. Pick **Hobby** (free). Click **Continue with GitHub**.
   - Hobby is for personal, non-commercial use. That is fine while we build with no users. Before real bankers use Shelfware, we move to the Pro plan (about $20 per person per month). Claude will ask you first.
2. When Vercel asks for access to GitHub, choose **Only select repositories** and pick **Shelfware**. Vercel then sees only this one repository.
3. Click **Add New → Project**, then **Import** next to Shelfware.
4. Before you click Deploy:
   - **Root Directory:** click **Edit** and choose `shelfware`. The app lives in that folder.
   - **Framework:** Next.js. Vercel fills this in.
   - **Environment Variables:** add the same two names and values as in Supabase step 5.
5. Click **Deploy** and wait 1–2 minutes. Copy the link it shows (it ends in `.vercel.app`) and send it to Claude. Claude opens it to check that it works.

Leave the server region at Vercel's default, Washington, D.C. (`iad1`). The database is in Oregon. Whether to move the server to Portland (`pdx1`) is decided when the first page reads the database (decision 8).

What you get: each branch Claude pushes (always after your "yes") gets its own preview link. You can look at a change before it reaches `main`.

The main link is public, but the app holds nothing yet. Logins come before any client data.

## Not needed yet

- **An AI provider key.** It comes with the first feature that uses AI, after the provider is chosen (decision 6).
- **The Supabase secret key.** It comes with the first feature that needs server-only database access.

Each new setting is added to `shelfware/.env.example` with a note on where to find it (rule: `.claude/rules/secrets.md`).
