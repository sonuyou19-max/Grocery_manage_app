# The way in for the store reviewers

Both stores reject an app whose reviewer cannot sign in. Korb sends its codes by
email, so the reviewers get an account of their own: `review@korb.app`. For that
address the app sends no email, and the code is one you choose.

The account holds invented groceries only.

## Set it up, once

1. Make up a code of **10 digits**. Not a birthday, not 1234567890. Keep it in
   your password manager. Do not put it in this repository or in a chat.
2. Supabase dashboard → **Authentication** → **Users** → **Add user** →
   **Create new user**. Email `review@korb.app`, password: the 10 digits, tick
   **Auto Confirm User**.
3. Supabase dashboard → **SQL Editor**: paste `supabase/review-account.sql` and
   run it. It fills that account with lists, a pantry and purchases. The table at
   the end should say 2 lists, 12 in the pantry, 183 purchases.
4. In Korb, sign in as `review@korb.app` with the 10 digits. Try it before a
   reviewer does.

Run step 3 again before every later review: "running low" and "this month" go by
the date.

To close the door, delete the user in the dashboard. The app then opens nothing
for that address.

## What to paste into the forms

Apple: **App Review Information**. Tick "Sign-in required", user name
`review@korb.app`, password: the code. Google: **App content → App access → All
or some functionality is restricted**, same two values.

Notes, for both:

```
Korb signs people in with a code sent by email. For this review no email is
needed:

1. Settings > Sign in
2. Email: review@korb.app, then "Send code"
3. Code: the password given in this form, then "Verify & sign in"

The account has example lists, a pantry and purchases. All of it is invented.
The lists and the pantry also work without signing in.

AI: reading receipts and recipes, quick add, the weekly text and sorting unknown
items use Anthropic's Claude. Korb asks for permission before the first request,
naming what is sent and to whom. The answer can be changed in Settings > AI help.
To see the question, open a list and tap "Quick add".

Camera and photos: used to photograph a receipt (list > Scan receipt) and to read
the code on a store card (Lists > store cards). Card pictures stay on the phone.

Nothing is sold in this version.

Account deletion: Settings > Delete account. Please do this last, or with an
account of your own.
```
